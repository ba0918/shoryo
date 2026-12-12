//! Editing a draft and keeping its stamp consistent with what the person confirmed.

use super::OperationRefusal;
use crate::state::{Answer, AnswerMethod, Class, Question, Stamp, Timestamp};

impl Answer {
    pub(super) fn change_method(&mut self, method: AnswerMethod, now: Timestamp) {
        if self.method != method {
            self.method = method;
            self.set_stamp(None, now);
        }
    }

    pub(super) fn edit_text(&mut self, text: String, now: Timestamp) {
        if self.free_text != text {
            self.free_text = text;
            self.set_stamp(None, now);
        }
    }

    pub(super) fn defer(&mut self, deferred: bool, now: Timestamp) {
        if self.deferred != deferred {
            self.deferred = deferred;
            self.set_stamp(None, now);
        }
    }
}

impl Question {
    pub(super) fn choose(&mut self, option: usize, now: Timestamp) -> Result<(), OperationRefusal> {
        if option >= self.options.len() {
            return Err(OperationRefusal::UnknownOption { option });
        }
        let answer = &mut self.answer;
        if answer.selected != Some(option) || answer.method != AnswerMethod::Choice {
            answer.selected = Some(option);
            answer.method = AnswerMethod::Choice;
            answer.set_stamp(None, now);
        }
        Ok(())
    }

    pub(super) fn stamp(&mut self, stamped: bool, now: Timestamp) -> Result<(), OperationRefusal> {
        if !stamped {
            self.answer.set_stamp(None, now);
        } else if self.answer.empty_custom_body() {
            return Err(OperationRefusal::EmptyFreeText {
                questions: vec![self.id.clone()],
            });
        } else if self.answer.no_choice() {
            return Err(OperationRefusal::NoChoice {
                questions: vec![self.id.clone()],
            });
        } else if self.answer.stamp.is_none() {
            self.answer.set_stamp(Some(Stamp::Person), now);
        }
        Ok(())
    }

    pub(super) fn swap_class(&mut self, recommended: Option<usize>, now: Timestamp) -> Class {
        self.class = match self.class {
            Class::Human => Class::Provisional,
            Class::Provisional => Class::Human,
        };
        match self.class {
            Class::Provisional if self.answer.selected.is_none() => {
                self.answer.selected = recommended;
            }
            // An unverified recommendation must not sit selected on a human question;
            // an option the person chose stays theirs.
            Class::Human if self.selects_unverified_recommendation() => {
                self.answer.selected = None;
            }
            Class::Provisional | Class::Human => {}
        }
        let stamp = match self.answer.method {
            AnswerMethod::Choice => Stamp::initial(self.class),
            AnswerMethod::Custom => None,
        };
        self.answer.set_stamp(stamp, now);
        self.class
    }
}
