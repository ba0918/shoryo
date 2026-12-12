use super::{EventKind, OperationRefusal, SentAnswer};
use crate::{Round, SentAs, Timestamp, Topic};

impl Topic {
    pub(super) fn submit(
        &mut self,
        number: u32,
        expected: Option<&[SentAnswer]>,
        now: Timestamp,
    ) -> Result<(), OperationRefusal> {
        if self
            .current_round()
            .is_some_and(|round| round.number != number)
        {
            return Err(OperationRefusal::NotCurrentRound { round: number });
        }
        let answers = self.open_round()?.confirmed_answers(expected)?;
        let event = self.allocate_event_id()?;
        let sent_as = if self.records.in_review.is_empty() {
            SentAs::Proceeded
        } else {
            SentAs::ReviewRequested
        };
        let round = self.open_round()?;
        round.submitted = true;
        round.sent_at = Some(now);
        round.sent_as = round.questions.is_empty().then_some(sent_as);
        self.push_event(
            event,
            EventKind::Submitted {
                round: number,
                answers,
            },
        );
        Ok(())
    }
}

impl Round {
    fn confirmed_answers(
        &self,
        expected: Option<&[SentAnswer]>,
    ) -> Result<Vec<SentAnswer>, OperationRefusal> {
        let answers = self.sent_answers()?;
        if let Some(expected) = expected {
            for answer in expected {
                answer.validate()?;
            }
            if expected != answers {
                return Err(OperationRefusal::AnswersChanged);
            }
        }
        Ok(answers)
    }
}
