use crate::ids::{DecisionId, QuestionId};
use serde::{Deserialize, Serialize};

/// The six records and the decisions in review.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Records {
    pub decisions: Vec<Decision>,
    /// 作らないもの
    pub not_building: Vec<String>,
    /// 未決
    pub undecided: Vec<Undecided>,
    /// 任せたこと
    pub delegated: Vec<Delegated>,
    /// 見送った案
    pub rejected: Vec<Rejected>,
    /// 改めたこと
    pub revisions: Vec<Revision>,
    /// 見直し中のもの
    pub in_review: Vec<InReview>,
}

// The agent writes it inside a round, where a misspelt field must be refused.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Undecided {
    pub text: String,
    /// Who decides it.
    pub decider: String,
}

// The agent writes it inside a round, where a misspelt field must be refused.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Delegated {
    pub text: String,
    pub reason: String,
}

// The agent writes it inside a round, where a misspelt field must be refused.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rejected {
    pub text: String,
    pub reason: String,
    /// The question in which it was rejected.
    pub question: QuestionId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Revision {
    pub decision: DecisionId,
    pub round: u32,
    pub before: DecisionContent,
    pub after: DecisionContent,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InReview {
    pub decision: DecisionId,
    /// The round that was current when the person asked for the review.
    pub since_round: u32,
}

/// 決まったこと, with every content it has had.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Decision {
    pub id: DecisionId,
    pub origin: Origin,
    /// Each content with the round it took effect in, oldest first; never empty.
    #[serde(deserialize_with = "nonempty_history")]
    history: Vec<Version>,
}

/// Where a decision was decided.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Origin {
    Question(QuestionId),
    /// A fix in the review round with this number.
    FixRound(u32),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DecisionContent {
    /// The short name used in chains and on the map.
    pub name: String,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Version {
    round: u32,
    content: DecisionContent,
}

fn nonempty_history<'de, D>(deserializer: D) -> Result<Vec<Version>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let history = Vec::<Version>::deserialize(deserializer)?;
    if history.is_empty() {
        return Err(serde::de::Error::custom(
            "a decision must have at least one content",
        ));
    }
    Ok(history)
}

impl Decision {
    pub fn new(id: DecisionId, origin: Origin, round: u32, content: DecisionContent) -> Self {
        Self {
            id,
            origin,
            history: vec![Version { round, content }],
        }
    }

    /// Records a new content that takes effect in `round`.
    pub fn revise(&mut self, round: u32, content: DecisionContent) {
        self.history.push(Version { round, content });
    }

    pub fn current(&self) -> &DecisionContent {
        &self
            .history
            .last()
            .expect("a decision is created with one content and never loses it")
            .content
    }

    /// The content the decision had as of `round`, or `None` before it was decided.
    pub fn content_as_of(&self, round: u32) -> Option<&DecisionContent> {
        self.history
            .iter()
            .rev()
            .find(|version| version.round <= round)
            .map(|version| &version.content)
    }

    /// Whether the content changed after it was first decided.
    pub fn was_revised(&self) -> bool {
        self.history.len() > 1
    }

    /// The round the decision was first decided in.
    pub fn decided_in(&self) -> u32 {
        self.history.first().map_or(0, |version| version.round)
    }
}
