//! `shoryo ps`: every topic in the data directory and whether its server runs, read from the
//! topic's files only (`docs/spec/ps.md`).

mod endpoint;
mod fields;
mod render;
mod select;
mod state;

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use serde::Serialize;
use shoryo_core::Timestamp;

use crate::ServerError;
use crate::clock;
use crate::location::{ENDPOINT_FILE, GUARD_FILE, LOCK_FILE, STATE_FILE, TopicName};
use crate::store::{is_running, lock_pid};

use endpoint::EndpointValues;
pub use render::{render_json, render_text};
pub use select::{Range, Selection, Target};

use state::StateValues;

/// One topic as `ps` lists it. Serialized, it is one element of the JSON output.
#[derive(Debug, Clone, Serialize)]
pub struct ListedTopic {
    /// The repository's directory in the data directory, which decides the topic's range.
    #[serde(skip)]
    pub repository_dir: PathBuf,
    pub repository: Option<String>,
    pub topic: String,
    pub title: Option<String>,
    pub ended: Option<bool>,
    pub latest_round: Option<LatestRound>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub data_dir: String,
    /// `None` when no server runs for the topic.
    pub server: Option<ListedServer>,
    /// Why some values could not be read; they are `None` above.
    #[serde(skip)]
    pub unreadable: Vec<String>,
}

impl ListedTopic {
    /// One line saying what of this topic could not be read, if anything.
    pub fn warning(&self) -> Option<String> {
        (!self.unreadable.is_empty())
            .then(|| format!("{}: {}", self.data_dir, self.unreadable.join("; ")))
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct LatestRound {
    pub number: u64,
    /// Whether the person has sent the round.
    pub submitted: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct ListedServer {
    /// `None` when the lock does not say, as in the instant a server is taking it.
    pub pid: Option<u32>,
    pub url: Option<String>,
    pub started_at: Option<Timestamp>,
    pub version: Option<String>,
}

/// What `ps` lists, and what it found it could not read above the topics.
#[derive(Debug)]
pub struct Listing {
    pub selection: Selection,
    /// One line for each repository's directory that could not be read, saying which and why.
    /// Its topics are left out, and the others are still listed.
    pub unreadable_repositories: Vec<String>,
}

/// The topics under `root` (`<data dir>/shoryo`) in `range` that `target` asks for, in listing
/// order. No data directory yet means no topics; only `root` itself not being readable fails.
///
/// Whether a topic is listed depends on its directory and its lock alone, so only the topics
/// listed have their state and endpoint files read: the data directory keeps every topic ever
/// started, and reading all of them for a listing of one repository's servers is wasted.
pub fn list(root: &Path, range: &Range, target: Target) -> Result<Listing, ServerError> {
    let (found, unreadable_repositories) = discover(root)?;
    let (chosen, running_outside) = select::choose(found, range, target);
    let mut topics: Vec<ListedTopic> = chosen.into_iter().map(read_topic).collect();
    select::order(&mut topics);
    Ok(Listing {
        selection: Selection {
            topics,
            running_outside,
        },
        unreadable_repositories,
    })
}

/// A topic's directory, and whether its server runs, before its other files are read.
struct Found {
    repository_dir: PathBuf,
    dir: PathBuf,
    name: TopicName,
    running: bool,
    /// The PID the lock names while the server runs.
    pid: Option<u32>,
    /// Why some of the topic's files could not be read.
    unreadable: Vec<String>,
}

/// Every topic directory under `root`, with its lock read, and a line for each repository's
/// directory that could not be read.
fn discover(root: &Path) -> Result<(Vec<Found>, Vec<String>), ServerError> {
    let mut found = Vec::new();
    let mut unreadable_repositories = Vec::new();
    for repository_dir in subdirectories(root)? {
        let topic_dirs = match subdirectories(&repository_dir) {
            Ok(topic_dirs) => topic_dirs,
            Err(error) => {
                unreadable_repositories.push(error.to_string());
                continue;
            }
        };
        for dir in topic_dirs {
            let Some(name) = dir
                .file_name()
                .and_then(|name| name.to_str())
                .and_then(|name| TopicName::parse(name).ok())
            else {
                continue;
            };
            let mut unreadable = Vec::new();
            let running =
                is_running(&dir.join(GUARD_FILE), &dir.join(LOCK_FILE)).unwrap_or_else(|error| {
                    unreadable.push(format!(
                        "whether its server runs cannot be checked: {error}"
                    ));
                    false
                });
            // Only a running server's lock is read: a lock left behind may name any process.
            let pid = if running {
                lock_pid(&dir.join(LOCK_FILE)).unwrap_or_else(|error| {
                    unreadable.push(format!("{LOCK_FILE} cannot be read: {error}"));
                    None
                })
            } else {
                None
            };
            found.push(Found {
                repository_dir: repository_dir.clone(),
                dir,
                name,
                running,
                pid,
                unreadable,
            });
        }
    }
    Ok((found, unreadable_repositories))
}

/// The directories directly in `dir`; none when `dir` does not exist.
fn subdirectories(dir: &Path) -> Result<Vec<PathBuf>, ServerError> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(ServerError::io(dir, error)),
    };
    let mut found = Vec::new();
    for entry in entries {
        let path = entry.map_err(|error| ServerError::io(dir, error))?.path();
        if path.is_dir() {
            found.push(path);
        }
    }
    Ok(found)
}

/// The topic `found` with the values of its state and endpoint files.
fn read_topic(found: Found) -> ListedTopic {
    let Found {
        repository_dir,
        dir,
        name,
        running,
        pid,
        mut unreadable,
    } = found;
    let endpoint = if running {
        EndpointValues::read(&dir.join(ENDPOINT_FILE), &mut unreadable)
    } else {
        EndpointValues::default()
    };
    let state_file = dir.join(STATE_FILE);
    let state = StateValues::read(&state_file, &mut unreadable);
    let updated_at = last_written(&state_file, &mut unreadable);
    let EndpointValues {
        url,
        started_at,
        version,
        repository,
    } = endpoint;
    ListedTopic {
        repository_dir,
        // Both files are written from the same location; the state's is there after a server
        // stops, the endpoint's before the first round.
        repository: state.repository.or(repository),
        topic: name.to_string(),
        title: state.title,
        ended: state.ended,
        latest_round: state.latest_round,
        created_at: state.created_at,
        updated_at,
        data_dir: dir.display().to_string(),
        // Its endpoint values are all `None` in the instant between taking the lock and writing
        // the endpoint.
        server: running.then_some(ListedServer {
            pid,
            url,
            started_at,
            version,
        }),
        unreadable,
    }
}

/// When the state file at `path` was last written; `None` when the topic has none yet, and
/// also when that cannot be read, which is added to `unreadable`.
fn last_written(path: &Path, unreadable: &mut Vec<String>) -> Option<String> {
    match fs::metadata(path).and_then(|metadata| metadata.modified()) {
        Ok(modified) => Some(clock::rfc3339(modified)),
        Err(error) if error.kind() == ErrorKind::NotFound => None,
        Err(error) => {
            unreadable.push(format!(
                "when {STATE_FILE} was written cannot be read: {error}"
            ));
            None
        }
    }
}

#[cfg(test)]
mod tests;
