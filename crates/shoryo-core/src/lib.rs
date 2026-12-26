//! The domain of shoryo: a topic's state and the rules that change it. No I/O lives here.
#![deny(clippy::print_stdout, clippy::print_stderr)]

mod explanation;
mod explanation_validation;
mod flow_layout;
mod ids;
mod lookup;
mod operations;
mod result;
mod round;
mod screen;
mod state;
mod views;

pub use explanation::{Part, Role};
pub use explanation_validation::{EXPLANATION_BUDGET_BYTES, ExplanationError, ExplanationRule};
pub use flow_layout::Measurements;
pub use ids::{AskId, DecisionId, EventId, IdExhaustion, QuestionId};
pub use operations::{Event, EventKind, Operation, OperationRefusal, SentAnswer};
pub use operations::{Location as LayoutLocation, MeasuredLayout};
pub use result::{ResultReadError, ResultSelection};
pub use round::{
    DecidedBy, DecisionInput, FixInput, InputError, QuestionInput, RecordsInput, RoundInput,
    RoundRefusal,
};
pub use screen::ScreenView;
pub use state::{
    Annotation, Answer, AnswerMethod, Ask, AskImage, AskState, BasisKind, Choice, Class,
    Classification, Decision, DecisionChange, DecisionContent, Delegated, Fix, Group, GroupId,
    InReview, LoadError, MarkKind, NoRecommendation, NodeRef, Origin, Question,
    RecommendationBasis, Records, Rejected, Reply, ReviewConclusion, ReviewOutcome, Revision,
    Round, RoundRecords, SentAs, Stamp, Timestamp, Topic, Undecided,
};
pub use views::{ChainLink, Column, Map, MapEdge, MapNode, NodeKind};
