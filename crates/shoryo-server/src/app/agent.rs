use std::sync::Arc;
use std::time::Duration;

use axum::extract::State;
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::{Deserialize, Serialize};
use serde_json::json;
use shoryo_core::{AskId, Event, EventId, Reply, RoundInput};

use super::{ApiError, ApiResult, Shared, ok, parse};
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Measure {
    location: shoryo_core::LayoutLocation,
    dimensions: shoryo_core::Measurements,
    fold_group: Option<usize>,
}
pub(super) async fn layout(State(shared): State<Arc<Shared>>, body: String) -> ApiResult {
    let Measure {
        location,
        dimensions,
        fold_group,
    } = parse(&body)?;
    let result = shared
        .snapshot()
        .topic
        .measured_flow(&location, dimensions, fold_group)
        .map_err(|e| ApiError::refused(&e))?;
    ok(result)
}

#[derive(Deserialize)]
struct Report {
    #[serde(flatten)]
    location: shoryo_core::LayoutLocation,
    reason: String,
}
pub(super) async fn failed(State(shared): State<Arc<Shared>>, body: String) -> ApiResult {
    let Report { location, reason } = parse(&body)?;
    shared.change(|s| s.topic.report_layout(location, reason))?;
    ok(json!({}))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Repair {
    event: EventId,
    proposal: serde_json::Value,
}
pub(super) async fn relayout(State(shared): State<Arc<Shared>>, body: String) -> ApiResult {
    let Repair { event, proposal } = parse(&body)?;
    shared.heard_from_agent();
    if let Some(error) = shared.change(|s| s.topic.relayout(event, proposal))? {
        return Err(ApiError::refused(&error));
    }
    ok(json!({}))
}

pub(super) async fn round(State(shared): State<Arc<Shared>>, body: String) -> ApiResult {
    shared.heard_from_agent();
    let input = RoundInput::from_json(&body)
        .map_err(|error| ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, error))?;
    let number = shared.change(|state| state.topic.apply_round(input))?;
    ok(json!({ "round": number, "url": shared.url }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WaitRequest {
    #[serde(default)]
    ack: Vec<EventId>,
    timeout: Option<u64>,
}

#[derive(Serialize)]
struct WaitResponse<'a> {
    events: &'a [Event],
}

fn wait_deadline(seconds: u64) -> Result<tokio::time::Instant, ApiError> {
    tokio::time::Instant::now()
        .checked_add(Duration::from_secs(seconds))
        .ok_or_else(|| {
            ApiError::new(
                StatusCode::UNPROCESSABLE_ENTITY,
                "the wait timeout is too large to represent",
            )
        })
}

pub(super) async fn wait(State(shared): State<Arc<Shared>>, body: String) -> ApiResult {
    let request: WaitRequest = parse(&body)?;
    let deadline = request.timeout.map(wait_deadline).transpose()?;
    let _in_progress = shared.wait_started();
    if !request.ack.is_empty() {
        shared.change(|state| {
            state.topic.check_wait()?;
            state.topic.acknowledge(&request.ack);
            Ok::<(), shoryo_core::OperationRefusal>(())
        })?;
    }
    let mut version = shared.version.subscribe();
    let mut shutdown = shared.shutdown.subscribe();
    let timed_out = async {
        match deadline {
            Some(deadline) => tokio::time::sleep_until(deadline).await,
            None => std::future::pending().await,
        }
    };
    tokio::pin!(timed_out);
    loop {
        version.borrow_and_update();
        {
            let state = shared.snapshot();
            state
                .topic
                .check_wait()
                .map_err(|error| ApiError::new(StatusCode::CONFLICT, error))?;
            let pending = state.topic.pending_events();
            if !pending.is_empty() {
                return ok(WaitResponse { events: pending });
            }
        }
        tokio::select! {
            _ = version.changed() => {}
            () = &mut timed_out => return ok(WaitResponse { events: &[] }),
            _ = shutdown.wait_for(|stop| *stop) => {
                return Err(ApiError::new(StatusCode::SERVICE_UNAVAILABLE, "the server is stopping"));
            }
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ReplyRequest {
    ask: AskId,
    parts: Vec<shoryo_core::Part>,
}

pub(super) async fn reply(State(shared): State<Arc<Shared>>, body: String) -> ApiResult {
    shared.heard_from_agent();
    let request: ReplyRequest = parse(&body)?;
    let reply = Reply {
        parts: request.parts,
    };
    shared.change(|state| state.topic.reply(request.ask, reply))?;
    ok(json!({}))
}

pub(super) async fn end(State(shared): State<Arc<Shared>>) -> ApiResult {
    shared.heard_from_agent();
    shared.change(|state| state.topic.end())?;
    ok(json!({}))
}

pub(super) async fn result(State(shared): State<Arc<Shared>>) -> Response {
    let body = shared.snapshot().to_json();
    ([(header::CONTENT_TYPE, "application/json")], body).into_response()
}

pub(super) async fn selected_result(State(shared): State<Arc<Shared>>, body: String) -> ApiResult {
    let selection = parse::<shoryo_core::ResultSelection>(&body)?;
    let body = shared
        .snapshot()
        .topic
        .selected_result(&selection)
        .map_err(|error| {
            let status = match &error {
                shoryo_core::ResultReadError::InvalidAnswer(_) => StatusCode::INTERNAL_SERVER_ERROR,
                shoryo_core::ResultReadError::RoundNotFound(_)
                | shoryo_core::ResultReadError::DecisionNotFound(_)
                | shoryo_core::ResultReadError::QuestionNotFound(_)
                | shoryo_core::ResultReadError::LayoutNotFound(_)
                | shoryo_core::ResultReadError::AskNotFound(_) => StatusCode::NOT_FOUND,
            };
            ApiError::new(status, error)
        })?;
    Ok(([(header::CONTENT_TYPE, "application/json")], body).into_response())
}

pub(super) async fn stop(State(shared): State<Arc<Shared>>) -> ApiResult {
    shared.shutdown.send_replace(true);
    ok(json!({}))
}
