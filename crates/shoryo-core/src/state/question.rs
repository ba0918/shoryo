use super::{Part, Timestamp};
use crate::ids::{DecisionId, QuestionId};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Class {
    /// 人が決める問い
    Human,
    /// 仮決め
    Provisional,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Question {
    pub id: QuestionId,
    pub text: String,
    /// The current class: the person's choice once they swapped it.
    pub class: Class,
    pub why_now: String,
    pub premises: Vec<DecisionId>,
    /// 前提知識: terms and background needed to read the question.
    #[serde(default)]
    pub background: Vec<Part>,
    pub options: Vec<Choice>,
    /// Why the question has no recommended option; only a human question can lack one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub no_recommendation: Option<NoRecommendation>,
    /// 推奨の根拠: what the recommended option rests on.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recommendation_basis: Option<RecommendationBasis>,
    /// The deferred question this one asks again.
    pub reasks: Option<QuestionId>,
    pub answer: Answer,
}

// The agent writes it inside a round, where a misspelt field must be refused.
/// 推奨なしの問い: why no option is recommended, and what would verify an answer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NoRecommendation {
    pub reason: String,
    /// What to read, prototype or measure to verify an answer.
    pub verify: String,
}

// The agent writes it inside a round, where a misspelt field must be refused.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RecommendationBasis {
    pub kind: BasisKind,
    /// What was observed, or what the recommendation was inferred from.
    pub note: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BasisKind {
    /// Rests on something observed in this LLM session: a file read, a command run, a
    /// measurement, current official documentation, or the person's own words used as stated.
    Observed,
    /// Rests on anything else: reasoning, remembered knowledge, an unchecked report, or an
    /// interpretation of the person's words.
    Inference,
}

impl Question {
    /// The index of the recommended option, if the question has one.
    pub fn recommended(&self) -> Option<usize> {
        self.options.iter().position(|option| option.recommended)
    }

    /// Whether the selected option is the recommendation and that recommendation was not
    /// verified: its basis is inference only, or there is no basis.
    pub fn selects_unverified_recommendation(&self) -> bool {
        let observed = self
            .recommendation_basis
            .as_ref()
            .is_some_and(|basis| basis.kind == BasisKind::Observed);
        !observed && self.answer.selected.is_some() && self.answer.selected == self.recommended()
    }
}

// The agent writes it inside a round, where a misspelt field must be refused.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Choice {
    pub text: String,
    pub description: Vec<Part>,
    pub recommended: bool,
    /// この答えだと: what follows from choosing this option.
    pub consequence: String,
}

/// The answer as it stands: the pre-submit state until the round is sent, the answer after.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Answer {
    #[serde(default)]
    pub method: AnswerMethod,
    #[serde(default)]
    pub free_text: String,
    /// Index into the question's options; `None` while no option is chosen.
    pub selected: Option<usize>,
    pub note: String,
    pub deferred: bool,
    /// 判子: whether the answer (deferring included) has been confirmed, and by whom.
    pub stamp: Option<Stamp>,
    /// When the person last pressed the stamp; only the person's stamp has one.
    pub stamped_at: Option<Timestamp>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AnswerMethod {
    #[default]
    Choice,
    Custom,
}

/// Who put the 判子 on an answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Stamp {
    /// The person pressed it.
    Person,
    /// 代決: pressed in advance on a provisional question — when the person moved the question
    /// there, or, in topics stored by earlier versions, by the LLM — and left by the person.
    PreApproved,
}

impl Stamp {
    /// The stamp a question of `class` starts with: none for a human question, 代決 for a
    /// provisional one.
    pub fn initial(class: Class) -> Option<Self> {
        match class {
            Class::Human => None,
            Class::Provisional => Some(Self::PreApproved),
        }
    }
}

impl Answer {
    /// The initial answer of a question of `class`: `selected` chosen, with the stamp that
    /// class starts with.
    pub fn initial(selected: Option<usize>, class: Class) -> Self {
        Self {
            selected,
            method: AnswerMethod::Choice,
            free_text: String::new(),
            note: String::new(),
            deferred: false,
            stamp: Stamp::initial(class),
            stamped_at: None,
        }
    }

    /// Puts `stamp` on the answer; the time is kept only for the person's stamp.
    pub(crate) fn set_stamp(&mut self, stamp: Option<Stamp>, at: Timestamp) {
        self.stamped_at = match stamp {
            Some(Stamp::Person) => Some(at),
            Some(Stamp::PreApproved) | None => None,
        };
        self.stamp = stamp;
    }
}
