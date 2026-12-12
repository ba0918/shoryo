use super::{EventKind, OperationRefusal};
use crate::{DecisionId, InReview, Topic};

impl Topic {
    pub fn is_in_review(&self, decision: &DecisionId) -> bool {
        self.records
            .in_review
            .iter()
            .any(|mark| &mark.decision == decision)
    }

    pub(super) fn request_review(&mut self, decision: DecisionId) -> Result<(), OperationRefusal> {
        if self.current_round().is_some_and(|round| round.submitted) {
            return Err(OperationRefusal::ReviewWhileRoundSent);
        }
        if self.find_decision(&decision).is_none() {
            return Err(OperationRefusal::UnknownDecision { decision });
        }
        if self.is_in_review(&decision) {
            return Ok(());
        }
        let since_round = self.current_round().map_or(0, |round| round.number);
        let event = self.allocate_event_id()?;
        self.records.in_review.push(InReview {
            decision: decision.clone(),
            since_round,
        });
        self.push_event(event, EventKind::ReviewRequested { decision });
        Ok(())
    }

    pub(super) fn stop_review(&mut self, decision: DecisionId) -> Result<(), OperationRefusal> {
        if !self.is_in_review(&decision) {
            return Err(OperationRefusal::NotInReview { decision });
        }
        let event = self.allocate_event_id()?;
        self.records
            .in_review
            .retain(|mark| mark.decision != decision);
        self.push_event(event, EventKind::ReviewStopped { decision });
        Ok(())
    }
}
