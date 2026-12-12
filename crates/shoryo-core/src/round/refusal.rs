use crate::ids::{DecisionId, QuestionId};
use std::fmt;

/// Why a round was not accepted. Returned to the agent, never shown to the person.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RoundRefusal {
    BlankGroup,
    DuplicateGroup(crate::GroupId),
    GroupCycle(crate::GroupId),
    UnknownGroup(crate::GroupId),
    UnknownPastQuestion(QuestionId),
    RoundNumberExhausted,
    Explanation(crate::ExplanationError),
    PreviousRoundNotSubmitted {
        round: u32,
    },
    RecommendedCount {
        question: QuestionId,
        count: usize,
    },
    ProvisionalQuestion {
        question: QuestionId,
    },
    MissingNoRecommendation {
        question: QuestionId,
    },
    BasisWithoutRecommendation {
        question: QuestionId,
    },
    NoRecommendationWithRecommendation {
        question: QuestionId,
    },
    MissingRecommendationBasis {
        question: QuestionId,
    },
    InferenceOnHumanQuestion {
        question: QuestionId,
    },
    MissingConsequence {
        question: QuestionId,
        option: usize,
    },
    UnknownPremise {
        question: QuestionId,
        decision: DecisionId,
    },
    QuestionIdReused {
        question: QuestionId,
    },
    /// The delegated point at this position in `records.delegated` gives no grounds.
    DelegatedWithoutReason {
        index: usize,
    },
}

impl fmt::Display for RoundRefusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::BlankGroup => write!(f, "group id and title must not be blank"),
            Self::DuplicateGroup(id) => write!(f, "duplicate group id: {}", id.0),
            Self::GroupCycle(id) => write!(f, "parent cycle at group {}", id.0),
            Self::UnknownGroup(id) => write!(f, "unknown group: {:?}", id.0),
            Self::UnknownPastQuestion(id) => write!(f, "unknown past question: {id}"),
            Self::RoundNumberExhausted => write!(f, "no more round numbers can be allocated"),
            Self::Explanation(error) => error.fmt(f),
            Self::PreviousRoundNotSubmitted { round } => {
                write!(f, "round {round} has not been sent yet")
            }
            Self::RecommendedCount { question, count } => write!(
                f,
                "question {question} has {count} recommended options; mark only one as recommended"
            ),
            Self::ProvisionalQuestion { question } => write!(
                f,
                "question {question} is provisional; send only questions the person must decide, \
                 with class \"human\" (a question you ask again is one of them). A point the \
                 person need not decide is not asked: settle it yourself (read, run, measure), \
                 decide it, and record it in records.delegated with the grounds as its reason"
            ),
            Self::MissingNoRecommendation { question } => write!(
                f,
                "human question {question} has no recommended option; give no_recommendation \
                 with a non-blank reason and verify (what to read, prototype or measure), or \
                 mark one option recommended and give recommendation_basis"
            ),
            Self::BasisWithoutRecommendation { question } => write!(
                f,
                "question {question} has recommendation_basis but no recommended option; mark \
                 the recommended option, or replace recommendation_basis with no_recommendation"
            ),
            Self::NoRecommendationWithRecommendation { question } => write!(
                f,
                "question {question} has a recommended option and no_recommendation; remove \
                 one of them"
            ),
            Self::InferenceOnHumanQuestion { question } => write!(
                f,
                "human question {question} has a recommendation resting on inference only; \
                 verify it first (read the code or documents, run it, measure, or check current \
                 documentation) and give recommendation_basis kind \"observed\" naming what you \
                 observed, or send the question with no recommended option, without \
                 recommendation_basis, and with no_recommendation"
            ),
            Self::MissingRecommendationBasis { question } => write!(
                f,
                "human question {question} has a recommended option but no recommendation_basis \
                 with a non-blank note; verify the recommendation first (read the code or \
                 documents, run it, measure, or check current documentation) and give \
                 recommendation_basis with kind \"observed\" and a note naming what you \
                 observed, or send the question with no recommended option, without \
                 recommendation_basis, and with no_recommendation"
            ),
            Self::MissingConsequence { question, option } => write!(
                f,
                "option {option} of question {question} has no consequence text"
            ),
            Self::UnknownPremise { question, decision } => write!(
                f,
                "question {question} rests on decision {decision}, which is not in the records"
            ),
            Self::QuestionIdReused { question } => {
                write!(f, "question id {question} is already used in this topic")
            }
            Self::DelegatedWithoutReason { index } => write!(
                f,
                "delegated item {index} has a blank reason; state the grounds you decided it on: \
                 what you read or measured, or the existing convention you followed"
            ),
        }
    }
}

impl std::error::Error for RoundRefusal {}
