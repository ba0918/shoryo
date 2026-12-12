use std::collections::HashMap;

use super::{EventKind, OperationRefusal, SentAnswer};
use crate::state::{Answer, AnswerMethod, Question, Round, Stamp, Topic};

impl Round {
    pub fn sent_answers(&self) -> Result<Vec<SentAnswer>, OperationRefusal> {
        check_ready(&self.questions)?;
        self.questions
            .iter()
            .map(Question::project_answer)
            .collect()
    }
}

// Report all questions with the highest-priority refusal, in their original order.
fn check_ready(questions: &[Question]) -> Result<(), OperationRefusal> {
    let matching = |fails: fn(&Answer) -> bool| {
        questions
            .iter()
            .filter(|q| fails(&q.answer))
            .map(|q| q.id.clone())
            .collect::<Vec<_>>()
    };
    let empty = matching(Answer::empty_custom_body);
    if !empty.is_empty() {
        return Err(OperationRefusal::EmptyFreeText { questions: empty });
    }
    let unchosen = matching(Answer::no_choice);
    if !unchosen.is_empty() {
        return Err(OperationRefusal::NoChoice {
            questions: unchosen,
        });
    }
    let unstamped = matching(|answer| answer.stamp.is_none());
    if !unstamped.is_empty() {
        return Err(OperationRefusal::Unstamped {
            questions: unstamped,
        });
    }
    Ok(())
}

impl Answer {
    pub(super) fn empty_custom_body(&self) -> bool {
        self.method == AnswerMethod::Custom && !self.deferred && self.free_text.trim().is_empty()
    }

    /// Answered with the options and not deferred, yet with no option chosen.
    pub(super) fn no_choice(&self) -> bool {
        self.method == AnswerMethod::Choice && !self.deferred && self.selected.is_none()
    }
}

impl Question {
    pub(crate) fn sent_answer(&self) -> Result<SentAnswer, OperationRefusal> {
        check_ready(std::slice::from_ref(self))?;
        self.project_answer()
    }

    fn project_answer(&self) -> Result<SentAnswer, OperationRefusal> {
        let stamp = self
            .answer
            .stamp
            .ok_or_else(|| OperationRefusal::Unstamped {
                questions: vec![self.id.clone()],
            })?;
        self.check_answer()?;
        let custom = self.answer.method == AnswerMethod::Custom;
        Ok(SentAnswer {
            question: self.id.clone(),
            class: self.class,
            choice: (!self.answer.deferred && !custom)
                .then_some(self.answer.selected)
                .flatten(),
            free_text: (!self.answer.deferred && custom).then(|| self.answer.free_text.clone()),
            note: if custom {
                String::new()
            } else {
                self.answer.note.clone()
            },
            deferred: self.answer.deferred,
            stamp,
        })
    }

    fn check_answer(&self) -> Result<(), OperationRefusal> {
        if let Some(option) = self.answer.selected
            && option >= self.options.len()
        {
            return Err(OperationRefusal::UnknownOption { option });
        }
        if self.answer.stamp.is_some() && self.answer.no_choice() {
            return Err(OperationRefusal::NoChoice {
                questions: vec![self.id.clone()],
            });
        }
        if self.answer.method == AnswerMethod::Custom
            && self.answer.stamp == Some(Stamp::PreApproved)
        {
            return Err(OperationRefusal::InvalidAnswer {
                question: self.id.clone(),
            });
        }
        Ok(())
    }
}

impl SentAnswer {
    pub fn validate(&self) -> Result<(), OperationRefusal> {
        let valid = match (self.deferred, self.choice, &self.free_text) {
            (true, None, None) | (false, Some(_), None) => true,
            (false, None, Some(text)) => {
                !text.trim().is_empty() && self.note.is_empty() && self.stamp == Stamp::Person
            }
            _ => false,
        };
        if valid {
            Ok(())
        } else {
            Err(OperationRefusal::InvalidAnswer {
                question: self.question.clone(),
            })
        }
    }
}

impl Topic {
    pub(crate) fn validate_answers(&self) -> Result<(), OperationRefusal> {
        let mut submissions = HashMap::new();
        for event in &self.events {
            if let EventKind::Submitted { round, .. } = &event.kind {
                submissions.entry(*round).or_insert_with(HashMap::new);
            }
        }
        for round in &self.rounds {
            for q in &round.questions {
                q.check_answer()?;
            }
            if round.submitted {
                check_ready(&round.questions)?;
            }
            if let Some(counts) = submissions.get_mut(&round.number) {
                for q in &round.questions {
                    counts.entry(&q.id).or_insert(q.options.len());
                }
            }
        }
        for event in &self.events {
            if let EventKind::Submitted { round, answers } = &event.kind {
                for answer in answers {
                    answer.validate()?;
                    let count = submissions
                        .get(round)
                        .and_then(|counts| counts.get(&answer.question));
                    if count.is_none_or(|count| answer.choice.is_some_and(|i| i >= *count)) {
                        return Err(OperationRefusal::InvalidAnswer {
                            question: answer.question.clone(),
                        });
                    }
                }
            }
        }
        Ok(())
    }
}
