//! The topic's state: everything `docs/spec/server.md` ("状態データ") lists, and its JSON form.

use serde::{Deserialize, Serialize};

use crate::explanation::Part;
use crate::ids::{AskId, DecisionId, EventId, IdExhaustion, QuestionId};
use crate::operations::Event;

/// One topic: the unit shoryo starts for and keeps data for.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Topic {
    pub title: String,
    /// The topic in the person's own words.
    pub original_request: String,
    pub ended: bool,
    pub rounds: Vec<Round>,
    pub records: Records,
    /// The latest finished picture, as diagram text.
    pub finished_picture: Option<String>,
    /// Events the agent has not acknowledged yet.
    pub(crate) events: Vec<Event>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) layout_failures: Vec<crate::operations::Failure>,
    next_ask: u64,
    next_event: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Round {
    pub number: u32,
    pub subject: String,
    #[serde(flatten)]
    pub classification: Classification,
    pub review: bool,
    pub fixes: Vec<Fix>,
    pub questions: Vec<Question>,
    pub review_conclusions: Vec<ReviewConclusion>,
    /// Points the agent confirmed are still right after a premise changed.
    pub confirmed: Vec<NodeRef>,
    pub asks: Vec<Ask>,
    pub submitted: bool,
    /// The finished picture as it stood once this round was applied.
    pub finished_picture: Option<String>,
    /// The records other than decisions as they stood once this round was applied.
    pub records: RoundRecords,
    /// When the person sent the round.
    pub sent_at: Option<Timestamp>,
    /// For a sent result round: whether the person proceeded or asked for reviews.
    pub sent_as: Option<SentAs>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Classification {
    #[serde(default)]
    pub groups: Vec<Group>,
    #[serde(default)]
    pub question_groups: std::collections::BTreeMap<QuestionId, GroupId>,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct GroupId(pub String);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Group {
    pub id: GroupId,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent: Option<GroupId>,
}

/// The records a round showed besides decisions, kept so a past result can be drawn as it
/// was sent. Decisions need no copy: their history gives the content as of any round.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct RoundRecords {
    pub not_building: Vec<String>,
    pub undecided: Vec<Undecided>,
    pub delegated: Vec<Delegated>,
    pub rejected: Vec<Rejected>,
}

/// How the person sent a result round.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SentAs {
    /// この結果で進める: sent with no decision in review.
    Proceeded,
    /// 見直しを頼む: sent while some decision was in review.
    ReviewRequested,
}

/// 直したこと: a fix the agent derived from the records in a review round.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Fix {
    pub text: String,
    pub change: Option<DecisionChange>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DecisionChange {
    pub decision: DecisionId,
    pub before: Option<DecisionContent>,
    pub after: DecisionContent,
}

/// A moment as the server's clock read it when it accepted something, in UTC. The domain
/// never reads a clock: the server passes the time in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Timestamp(String);

impl Timestamp {
    /// `text` is an RFC 3339 time in UTC, as the server writes it.
    pub fn new(text: impl Into<String>) -> Self {
        Self(text.into())
    }
}

// The agent writes it inside a round, where a misspelt field must be refused.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ReviewConclusion {
    pub decision: DecisionId,
    pub outcome: ReviewOutcome,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReviewOutcome {
    /// そのままでいい
    Unchanged,
    /// The content was revised in this round.
    Changed,
}

/// A point on the map: a decision or a question.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NodeRef {
    Question(QuestionId),
    Decision(DecisionId),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MarkKind {
    Pin,
    Rect,
    Arrow,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Annotation {
    pub number: u32,
    pub kind: MarkKind,
    pub comment: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AskImage {
    pub label: String,
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub original_path: Option<String>,
    pub annotations: Vec<Annotation>,
}

/// 質問: a question the person asked the LLM about one question before sending.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Ask {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub images: Vec<AskImage>,
    pub id: AskId,
    pub question: QuestionId,
    pub text: String,
    /// The ask whose reply this one follows up on.
    pub follows: Option<AskId>,
    pub state: AskState,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum AskState {
    Waiting,
    Replied(Reply),
    /// The topic ended before a reply came.
    NoReply,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Reply {
    pub parts: Vec<Part>,
}

/// The stored state could not be read.
#[derive(Debug)]
pub enum LoadError {
    IncompleteClassification(u32),
    Classification(crate::RoundRefusal),
    Answer(crate::OperationRefusal),
    Json(serde_json::Error),
    Explanation(crate::ExplanationError),
}

impl std::fmt::Display for LoadError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::IncompleteClassification(round) => {
                write!(f, "round {round} lost a group or question assignment")
            }
            Self::Classification(error) => error.fmt(f),
            Self::Answer(error) => error.fmt(f),
            Self::Json(error) => error.fmt(f),
            Self::Explanation(error) => error.fmt(f),
        }
    }
}

impl std::error::Error for LoadError {}

impl Topic {
    pub fn new(title: impl Into<String>, original_request: impl Into<String>) -> Self {
        Self {
            title: title.into(),
            original_request: original_request.into(),
            ended: false,
            rounds: Vec::new(),
            records: Records::default(),
            finished_picture: None,
            events: Vec::new(),
            layout_failures: Vec::new(),
            next_ask: 1,
            next_event: 1,
        }
    }

    pub fn to_json(&self) -> String {
        serde_json::to_string_pretty(self)
            .expect("the state holds only strings, numbers, booleans and lists of them")
    }

    pub fn from_json(json: &str) -> Result<Self, LoadError> {
        let topic: Self = serde_json::from_str(json).map_err(LoadError::Json)?;
        topic.validate()?;
        Ok(topic)
    }

    pub fn validate(&self) -> Result<(), LoadError> {
        self.validate_classifications()?;
        self.validate_explanations()
            .map_err(LoadError::Explanation)?;
        self.validate_answers().map_err(LoadError::Answer)
    }

    fn validate_explanations(&self) -> Result<(), crate::ExplanationError> {
        for round in &self.rounds {
            let mut budget = 0;
            for question in &round.questions {
                crate::explanation_validation::validate_question(
                    &format!("round {} question {}", round.number, question.id),
                    &question.background,
                    &question.options,
                    &mut budget,
                )?;
            }
            for ask in &round.asks {
                if let AskState::Replied(reply) = &ask.state {
                    crate::explanation_validation::validate_reply(
                        &reply.parts,
                        &format!("round {} ask {} reply", round.number, ask.id),
                    )?;
                }
            }
        }
        Ok(())
    }

    /// Allocates an event ID, or refuses without changing state when the counter is exhausted.
    pub(crate) fn allocate_event_id(&mut self) -> Result<EventId, IdExhaustion> {
        let next = self.next_event.checked_add(1).ok_or(IdExhaustion::Event)?;
        let id = EventId(self.next_event);
        self.next_event = next;
        Ok(id)
    }

    pub(crate) fn allocate_ask_event_ids(&mut self) -> Result<(AskId, EventId), IdExhaustion> {
        let next_ask = self.next_ask.checked_add(1).ok_or(IdExhaustion::Ask)?;
        let next_event = self.next_event.checked_add(1).ok_or(IdExhaustion::Event)?;
        let ids = (AskId(self.next_ask), EventId(self.next_event));
        self.next_ask = next_ask;
        self.next_event = next_event;
        Ok(ids)
    }

    /// The question with `id`, and the round it was asked in.
    pub(crate) fn find_question(&self, id: &QuestionId) -> Option<(&Round, &Question)> {
        self.rounds.iter().find_map(|round| {
            round
                .questions
                .iter()
                .find(|question| &question.id == id)
                .map(|question| (round, question))
        })
    }

    pub(crate) fn find_decision(&self, id: &DecisionId) -> Option<&Decision> {
        self.records
            .decisions
            .iter()
            .find(|decision| &decision.id == id)
    }

    /// The ask with `id`, in whichever round it was asked.
    pub fn find_ask(&self, id: AskId) -> Option<&Ask> {
        self.rounds
            .iter()
            .flat_map(|round| &round.asks)
            .find(|ask| ask.id == id)
    }
}

mod question;
mod records;
pub use question::{
    Answer, AnswerMethod, BasisKind, Choice, Class, NoRecommendation, Question,
    RecommendationBasis, Stamp,
};
pub use records::{
    Decision, DecisionContent, Delegated, InReview, Origin, Records, Rejected, Revision, Undecided,
};
