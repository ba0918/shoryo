use super::{EventId, EventKind, OperationRefusal, QuestionId, Topic};
use crate::{AskState, Part, flow_layout};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Location {
    round: u32,
    question: QuestionId,
    part: String,
    revision: u8,
}
impl Location {
    fn same_part(&self, b: &Self) -> bool {
        self.round == b.round && self.question == b.question && self.part == b.part
    }
    fn original<'a>(&self, topic: &'a Topic) -> Option<&'a Part> {
        let r = topic.rounds.iter().find(|r| r.number == self.round)?;
        let q = r.questions.iter().find(|q| q.id == self.question)?;
        let (area, index) = self.part.strip_suffix(']')?.rsplit_once('[')?;
        let number = |s: &str| s.parse::<usize>().ok().filter(|n| n.to_string() == s);
        let parts = if area == "background" {
            &q.background
        } else if let Some(i) = area
            .strip_prefix("option[")
            .and_then(|v| v.strip_suffix("].description"))
        {
            &q.options.get(number(i)?)?.description
        } else {
            let id = area.strip_prefix("reply[")?.strip_suffix(']')?;
            let ask = r
                .asks
                .iter()
                .find(|a| a.question == q.id && a.id.to_string() == id)?;
            let AskState::Replied(reply) = &ask.state else {
                return None;
            };
            &reply.parts
        };
        parts.get(number(index)?).filter(|p| {
            matches!(
                p,
                Part::Flow {
                    layout: Some(_),
                    ..
                }
            )
        })
    }
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Failure {
    id: EventId,
    #[serde(flatten)]
    location: Location,
    reason: String,
    rejected: bool,
    edge_groups: Option<Vec<Vec<usize>>>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Proposal {
    edge_groups: Vec<Vec<usize>>,
}
fn refusal(reason: &str) -> OperationRefusal {
    OperationRefusal::Layout {
        reason: reason.into(),
    }
}
impl Topic {
    pub fn measured_flow(
        &self,
        location: &Location,
        dimensions: flow_layout::Measurements,
        fold_group: Option<usize>,
    ) -> Result<MeasuredLayout, OperationRefusal> {
        let part = self.effective_flow(location)?;
        Ok(
            match flow_layout::search_groups(&part, Some(dimensions), fold_group) {
                Ok(pages) => MeasuredLayout::Ready { pages },
                Err(reason) => MeasuredLayout::Failed { reason },
            },
        )
    }
    fn correction(&self, location: &Location) -> Option<&Vec<Vec<usize>>> {
        self.layout_failures
            .iter()
            .find(|f| f.location.same_part(location) && f.location.revision == 0)?
            .edge_groups
            .as_ref()
    }
    pub(crate) fn effective_flow(&self, location: &Location) -> Result<Part, OperationRefusal> {
        let mut part = location
            .original(self)
            .ok_or_else(|| refusal("unknown automatic flow"))?
            .clone();
        let correction = self.correction(location);
        if location.revision != u8::from(correction.is_some()) {
            return Err(refusal("stale flow revision"));
        }
        if let (Some(split), Part::Flow { edge_groups, .. }) = (correction, &mut part) {
            *edge_groups = Some(split.clone())
        }
        Ok(part)
    }
    pub fn report_layout(
        &mut self,
        location: Location,
        reason: String,
    ) -> Result<(), OperationRefusal> {
        self.check_wait()?;
        self.effective_flow(&location)?;
        if reason.trim().is_empty() || reason.chars().count() > 512 {
            return Err(refusal("expected a reason of 1–512 characters"));
        }
        if self.layout_failures.iter().any(|f| f.location == location) {
            return Ok(());
        }
        let id = self.allocate_event_id()?;
        self.layout_failures.push(Failure {
            id,
            location: location.clone(),
            reason: reason.clone(),
            rejected: false,
            edge_groups: None,
        });
        self.push_event(id, EventKind::LayoutFailed { location, reason });
        Ok(())
    }
    pub(crate) fn layout_result(&self, id: EventId) -> Option<serde_json::Value> {
        let f = self.layout_failures.iter().find(|f| f.id == id)?;
        let correction = self.correction(&f.location);
        let mut result = serde_json::json!(f);
        result["original"] = serde_json::json!(f.location.original(self)?);
        result["corrected"] = correction.is_some().into();
        result["edge_groups"] = serde_json::json!(correction);
        Some(result)
    }
    // A rejected proposal must commit its marker before the caller receives the refusal.
    pub fn relayout(
        &mut self,
        id: EventId,
        value: serde_json::Value,
    ) -> Result<Option<OperationRefusal>, OperationRefusal> {
        self.check_wait()?;
        let i = self
            .layout_failures
            .iter()
            .position(|f| f.id == id)
            .ok_or_else(|| refusal("unknown layout failure event"))?;
        let location = &self.layout_failures[i].location;
        if location.revision != 0 {
            return Err(refusal("a corrected flow cannot be repaired again"));
        }
        let mut original = self.effective_flow(location)?;
        let proposal = serde_json::from_value::<Proposal>(value)
            .map_err(|e| e.to_string())
            .and_then(|p| {
                if let Part::Flow { edge_groups, .. } = &mut original {
                    *edge_groups = Some(p.edge_groups.clone())
                }
                flow_layout::layout(&original, None)?;
                Ok(p.edge_groups)
            });
        let failure = &mut self.layout_failures[i];
        match proposal {
            Ok(groups) => {
                failure.edge_groups = Some(groups);
                Ok(None)
            }
            Err(reason) => {
                failure.rejected = true;
                Ok(Some(refusal(&reason)))
            }
        }
    }
}
#[derive(Serialize)]
#[serde(untagged)]
pub enum MeasuredLayout {
    Ready { pages: Vec<Vec<flow_layout::Page>> },
    Failed { reason: String },
}
