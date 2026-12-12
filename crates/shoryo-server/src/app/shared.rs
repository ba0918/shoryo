use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard};
use tokio::time::Instant;

use axum::http::StatusCode;
use serde::Serialize;
use shoryo_core::{ChainLink, DecisionId, Map, QuestionId, ScreenView, SentAnswer};
use tokio::sync::watch;

use super::ApiError;
use crate::clock;
use crate::config::ConfigFile;
use crate::location::TopicLocation;
use crate::store::{self, Loaded, StoredTopic};

struct State {
    snapshot: Arc<StoredTopic>,
    // Older saved topics have no creation time either, so created_at alone cannot tell.
    loaded: Loaded,
}

pub(crate) struct Shared {
    state: Mutex<State>,
    pub(super) location: TopicLocation,
    pub(super) config: ConfigFile,
    pub(super) url: String,
    agent: Mutex<AgentActivity>,
    pub(super) version: watch::Sender<u64>,
    pub(crate) shutdown: watch::Sender<bool>,
}

impl Shared {
    pub(crate) fn new(
        state: StoredTopic,
        loaded: Loaded,
        location: TopicLocation,
        config: ConfigFile,
        url: String,
    ) -> Arc<Self> {
        Arc::new(Self {
            state: Mutex::new(State {
                snapshot: Arc::new(state),
                loaded,
            }),
            location,
            config,
            url,
            agent: Mutex::new(AgentActivity {
                waits: 0,
                heard: Instant::now(),
            }),
            version: watch::channel(0).0,
            shutdown: watch::channel(false).0,
        })
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub(super) fn snapshot(&self) -> Arc<StoredTopic> {
        Arc::clone(&self.lock().snapshot)
    }

    /// Runs a change on a copy; it becomes the state only after the copy is saved.
    pub(super) fn change<T, E: std::fmt::Display>(
        &self,
        change: impl FnOnce(&mut StoredTopic) -> Result<T, E>,
    ) -> Result<T, ApiError> {
        self.change_or(change, |error| ApiError::new(StatusCode::CONFLICT, error))
    }

    pub(super) fn change_or<T, E>(
        &self,
        change: impl FnOnce(&mut StoredTopic) -> Result<T, E>,
        refuse: impl FnOnce(E) -> ApiError,
    ) -> Result<T, ApiError> {
        let mut state = self.lock();
        let mut changed = (*state.snapshot).clone();
        let value = change(&mut changed).map_err(refuse)?;
        if state.loaded == Loaded::New {
            changed.created_at = Some(clock::now());
        }
        store::save(&self.location, &changed)
            .map_err(|error| ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, error))?;
        state.loaded = Loaded::FromFile;
        state.snapshot = Arc::new(changed);
        drop(state);
        self.version.send_modify(|version| *version += 1);
        Ok(value)
    }

    fn agent(&self) -> MutexGuard<'_, AgentActivity> {
        self.agent
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub(super) fn heard_from_agent(&self) {
        self.agent().heard = Instant::now();
        self.version.send_modify(|version| *version += 1);
    }

    pub(super) fn wait_started(self: &Arc<Self>) -> WaitInProgress {
        self.agent().waits += 1;
        self.heard_from_agent();
        WaitInProgress(Arc::clone(self))
    }

    pub(super) fn view(&self) -> View {
        let agent = self.agent().view();
        let (topic, version) = {
            let state = self.lock();
            (Arc::clone(&state.snapshot), *self.version.borrow())
        };
        let ScreenView {
            chains,
            map,
            paths,
            unstamped,
            pre_approved,
            expected_answers,
            sent_answers,
        } = topic.topic.screen_view();
        View {
            version,
            agent,
            map,
            paths,
            chains,
            unstamped,
            pre_approved,
            expected_answers,
            sent_answers,
            topic,
        }
    }
}

struct AgentActivity {
    waits: usize,
    heard: Instant,
}

impl AgentActivity {
    fn view(&self) -> AgentView {
        AgentView {
            waiting: self.waits > 0,
            quiet_ms: u64::try_from(self.heard.elapsed().as_millis()).unwrap_or(u64::MAX),
        }
    }
}

#[derive(Serialize)]
struct AgentView {
    waiting: bool,
    quiet_ms: u64,
}

pub(super) struct WaitInProgress(Arc<Shared>);

impl Drop for WaitInProgress {
    fn drop(&mut self) {
        self.0.agent().waits -= 1;
        self.0.heard_from_agent();
    }
}

#[derive(Serialize)]
pub(super) struct View {
    expected_answers: Option<Vec<SentAnswer>>,
    sent_answers: BTreeMap<u32, Vec<SentAnswer>>,
    version: u64,
    agent: AgentView,
    #[serde(serialize_with = "StoredTopic::serialize")]
    topic: Arc<StoredTopic>,
    chains: BTreeMap<QuestionId, Vec<Vec<ChainLink>>>,
    map: Map,
    paths: BTreeMap<String, Vec<String>>,
    unstamped: Vec<QuestionId>,
    pre_approved: Vec<DecisionId>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::app::{agent, operate};
    use axum::extract::State;
    use std::time::Duration;

    fn new_topic(dir: &std::path::Path) -> Arc<Shared> {
        let location = store::location_in(dir);
        let (state, loaded) = store::load(&location).unwrap();
        Shared::new(
            state,
            loaded,
            location,
            ConfigFile::per_user(),
            String::new(),
        )
    }

    #[tokio::test(start_paused = true)]
    async fn round_reply_and_end_restart_quiet_time_but_result_does_not() {
        let dir = tempfile::tempdir().unwrap();
        let shared = new_topic(dir.path());
        let state = || State(Arc::clone(&shared));
        let quiet = || shared.view().agent.quiet_ms;
        let tick = || tokio::time::advance(Duration::from_secs(5));
        tick().await;
        assert_eq!(quiet(), 5000);
        let round = r#"{"subject":"Format","questions":[{
            "id":"q1","class":"human","text":"Format?","why_now":"Needed",
            "options":[],"no_recommendation":{"reason":"Open","verify":"Ask"}
        }]}"#;
        agent::round(state(), round.into()).await.unwrap();
        assert_eq!(quiet(), 0);
        operate(
            state(),
            r#"{"op":"ask","question":"q1","text":"Why?"}"#.into(),
        )
        .await
        .unwrap();
        tick().await;
        agent::reply(
            state(),
            r#"{"ask":1,"parts":[{"type":"text","body":"For export"}]}"#.into(),
        )
        .await
        .unwrap();
        assert_eq!(quiet(), 0);
        tick().await;
        let _ = agent::result(state()).await;
        assert_eq!(quiet(), 5000);
        for op in [
            r#"{"op":"defer","question":"q1","deferred":true}"#,
            r#"{"op":"stamp","question":"q1","stamped":true}"#,
            r#"{"op":"submit","round":1}"#,
        ] {
            operate(state(), op.into()).await.unwrap();
        }
        tick().await;
        agent::end(state()).await.unwrap();
        assert_eq!(quiet(), 0);
    }

    #[test]
    fn waiting_stays_visible_until_the_last_wait_finishes() {
        let dir = tempfile::tempdir().unwrap();
        let shared = new_topic(dir.path());
        let first = shared.wait_started();
        let second = shared.wait_started();
        drop(first);
        assert!(shared.view().agent.waiting);
        drop(second);
        assert!(!shared.view().agent.waiting);
    }
}
