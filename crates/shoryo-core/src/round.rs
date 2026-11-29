//! A round as the agent sends it, the checks it must pass, and how it changes the topic
//! (`docs/spec/server.md`, "ラウンドを出す").

use std::collections::HashSet;
use std::fmt;

use serde::Deserialize;

use crate::ids::{DecisionId, QuestionId};
use crate::state::{
    Answer, BasisKind, Choice, Class, Decision, DecisionChange, DecisionContent, Delegated, Fix,
    NoRecommendation, NodeRef, Origin, Question, RecommendationBasis, Rejected, ReviewConclusion,
    Revision, Round, RoundRecords, Topic, Undecided,
};

/// A round as the agent writes it.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RoundInput {
    pub title: Option<String>,
    pub original_request: Option<String>,
    pub subject: String,
    #[serde(default)]
    pub review: bool,
    #[serde(default)]
    pub fixes: Vec<FixInput>,
    #[serde(default)]
    pub questions: Vec<QuestionInput>,
    #[serde(default)]
    pub records: RecordsInput,
    #[serde(default)]
    pub review_conclusions: Vec<ReviewConclusion>,
    #[serde(default)]
    pub confirmed: Vec<NodeRef>,
    pub finished_picture: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FixInput {
    pub text: String,
    /// The decision this fix changed, sent with its new content in the records.
    pub decision: Option<DecisionId>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct QuestionInput {
    pub id: QuestionId,
    pub text: String,
    pub class: Class,
    pub why_now: String,
    #[serde(default)]
    pub premises: Vec<DecisionId>,
    #[serde(default)]
    pub background: Vec<crate::Part>,
    pub options: Vec<Choice>,
    pub no_recommendation: Option<NoRecommendation>,
    pub recommendation_basis: Option<RecommendationBasis>,
    pub reasks: Option<QuestionId>,
}

/// The records a round carries. Decisions are added or updated by identifier and never
/// removed; each other kind, when present, replaces the stored list of that kind.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RecordsInput {
    #[serde(default)]
    pub decisions: Vec<DecisionInput>,
    pub not_building: Option<Vec<String>>,
    pub undecided: Option<Vec<Undecided>>,
    pub delegated: Option<Vec<Delegated>>,
    pub rejected: Option<Vec<Rejected>>,
    /// Accepted and ignored: the in-review marks are the person's, set on the screen.
    #[serde(default, rename = "in_review")]
    _in_review: serde::de::IgnoredAny,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DecisionInput {
    pub id: DecisionId,
    pub name: String,
    pub text: String,
    pub decided_by: DecidedBy,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DecidedBy {
    Question(QuestionId),
    /// A fix in this review round.
    Fix,
}

/// The round was not valid JSON for a round.
#[derive(Debug)]
pub struct InputError(serde_json::Error);

impl fmt::Display for InputError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "not a valid round: {}", self.0)
    }
}

impl std::error::Error for InputError {}

impl RoundInput {
    pub fn from_json(json: &str) -> Result<Self, InputError> {
        serde_json::from_str(json).map_err(InputError)
    }
}

/// Why a round was not accepted. Returned to the agent, never shown to the person.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RoundRefusal {
    RoundNumberExhausted,
    Explanation(crate::ExplanationError),
    PreviousRoundNotSubmitted {
        round: u32,
    },
    RecommendedCount {
        question: QuestionId,
        count: usize,
    },
    ProvisionalWithoutRecommendation {
        question: QuestionId,
    },
    NoRecommendationOnProvisional {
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
    BlankProvisionalBasisNote {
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
}

impl fmt::Display for RoundRefusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::RoundNumberExhausted => write!(f, "no more round numbers can be allocated"),
            Self::Explanation(error) => error.fmt(f),
            Self::PreviousRoundNotSubmitted { round } => {
                write!(f, "round {round} has not been sent yet")
            }
            Self::RecommendedCount { question, count } => write!(
                f,
                "question {question} has {count} recommended options; mark only one as recommended"
            ),
            Self::ProvisionalWithoutRecommendation { question } => write!(
                f,
                "provisional question {question} has no recommended option; mark exactly one, \
                 or make it a human question with no_recommendation"
            ),
            Self::NoRecommendationOnProvisional { question } => write!(
                f,
                "provisional question {question} has no_recommendation; a provisional question \
                 always has a recommendation, so remove no_recommendation or make it a human \
                 question without a recommended option"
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
            Self::BlankProvisionalBasisNote { question } => write!(
                f,
                "provisional question {question} has recommendation_basis with a blank note; \
                 say in the note what the recommendation rests on, or leave \
                 recommendation_basis out"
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
        }
    }
}

impl std::error::Error for RoundRefusal {}

impl Topic {
    /// Checks a round and, when it passes, makes it the current round.
    ///
    /// The state is changed in place only after every check has passed, so a refused round
    /// leaves the topic as it was; the server owns the one copy of the state.
    pub fn apply_round(&mut self, input: RoundInput) -> Result<u32, RoundRefusal> {
        self.check_round(&input)?;
        let number = match self.rounds.last() {
            None => 1,
            Some(round) => round
                .number
                .checked_add(1)
                .ok_or(RoundRefusal::RoundNumberExhausted)?,
        };

        if let Some(title) = input.title {
            self.title = title;
        }
        if let Some(request) = input.original_request {
            self.original_request = request;
        }
        if let Some(picture) = input.finished_picture {
            self.finished_picture = Some(picture);
        }
        self.ended = false;

        let changed: Vec<DecisionId> = self.apply_records(number, input.records);
        let fixes = input
            .fixes
            .into_iter()
            .map(|fix| self.fix_with_change(number, fix, &changed))
            .collect();
        self.records.in_review.retain(|mark| {
            !input
                .review_conclusions
                .iter()
                .any(|conclusion| conclusion.decision == mark.decision)
        });

        self.rounds.push(Round {
            number,
            subject: input.subject,
            review: input.review,
            fixes,
            questions: input.questions.into_iter().map(new_question).collect(),
            review_conclusions: input.review_conclusions,
            confirmed: input.confirmed,
            asks: Vec::new(),
            submitted: false,
            finished_picture: self.finished_picture.clone(),
            records: RoundRecords {
                not_building: self.records.not_building.clone(),
                undecided: self.records.undecided.clone(),
                delegated: self.records.delegated.clone(),
                rejected: self.records.rejected.clone(),
            },
            sent_at: None,
            sent_as: None,
        });
        Ok(number)
    }

    fn check_round(&self, input: &RoundInput) -> Result<(), RoundRefusal> {
        if let Some(last) = self.rounds.last()
            && !last.submitted
        {
            return Err(RoundRefusal::PreviousRoundNotSubmitted { round: last.number });
        }

        let mut used: HashSet<&QuestionId> = self
            .rounds
            .iter()
            .flat_map(|round| &round.questions)
            .map(|question| &question.id)
            .collect();
        let known: HashSet<&DecisionId> = self
            .records
            .decisions
            .iter()
            .map(|decision| &decision.id)
            .chain(input.records.decisions.iter().map(|decision| &decision.id))
            .collect();

        let mut budget = 0;
        for question in &input.questions {
            crate::explanation_validation::validate_question(
                &format!("question {}", question.id),
                &question.background,
                &question.options,
                &mut budget,
            )
            .map_err(RoundRefusal::Explanation)?;
        }

        for question in &input.questions {
            if !used.insert(&question.id) {
                return Err(RoundRefusal::QuestionIdReused {
                    question: question.id.clone(),
                });
            }
            check_recommendation(question)?;
            if let Some(option) = question
                .options
                .iter()
                .position(|o| o.consequence.trim().is_empty())
            {
                return Err(RoundRefusal::MissingConsequence {
                    question: question.id.clone(),
                    option,
                });
            }
            if let Some(decision) = question.premises.iter().find(|d| !known.contains(d)) {
                return Err(RoundRefusal::UnknownPremise {
                    question: question.id.clone(),
                    decision: decision.clone(),
                });
            }
        }
        Ok(())
    }

    /// Applies the carried records and returns the decisions whose content changed.
    fn apply_records(&mut self, number: u32, records: RecordsInput) -> Vec<DecisionId> {
        let mut changed = Vec::new();
        for input in records.decisions {
            let content = DecisionContent {
                name: input.name,
                text: input.text,
            };
            match self.records.decisions.iter_mut().find(|d| d.id == input.id) {
                Some(decision) => {
                    if decision.current() != &content {
                        self.records.revisions.push(Revision {
                            decision: input.id.clone(),
                            round: number,
                            before: decision.current().clone(),
                            after: content.clone(),
                        });
                        decision.revise(number, content);
                        changed.push(input.id);
                    }
                }
                None => {
                    let origin = match input.decided_by {
                        DecidedBy::Question(question) => Origin::Question(question),
                        DecidedBy::Fix => Origin::FixRound(number),
                    };
                    self.records.decisions.push(Decision::new(
                        input.id.clone(),
                        origin,
                        number,
                        content,
                    ));
                    changed.push(input.id);
                }
            }
        }
        if let Some(list) = records.not_building {
            self.records.not_building = list;
        }
        if let Some(list) = records.undecided {
            self.records.undecided = list;
        }
        if let Some(list) = records.delegated {
            self.records.delegated = list;
        }
        if let Some(list) = records.rejected {
            self.records.rejected = list;
        }
        changed
    }

    fn fix_with_change(&self, number: u32, fix: FixInput, changed: &[DecisionId]) -> Fix {
        let change = fix
            .decision
            .filter(|id| changed.contains(id))
            .and_then(|id| {
                let decision = self.find_decision(&id)?;
                Some(DecisionChange {
                    before: decision.content_as_of(number - 1).cloned(),
                    after: decision.current().clone(),
                    decision: id,
                })
            });
        Fix {
            text: fix.text,
            change,
        }
    }
}

/// Whether the question has a recommendation, and what it says about it, agree with its class
/// (`docs/spec/server.md`, "ラウンドを出す").
fn check_recommendation(question: &QuestionInput) -> Result<(), RoundRefusal> {
    let id = || question.id.clone();
    let count = question.options.iter().filter(|o| o.recommended).count();
    if count > 1 {
        return Err(RoundRefusal::RecommendedCount {
            question: id(),
            count,
        });
    }
    let recommended = count == 1;
    let basis_note_blank = question
        .recommendation_basis
        .as_ref()
        .is_some_and(|basis| blank(&basis.note));
    match question.class {
        Class::Provisional => {
            if !recommended {
                return Err(RoundRefusal::ProvisionalWithoutRecommendation { question: id() });
            }
            if question.no_recommendation.is_some() {
                return Err(RoundRefusal::NoRecommendationOnProvisional { question: id() });
            }
            if basis_note_blank {
                return Err(RoundRefusal::BlankProvisionalBasisNote { question: id() });
            }
        }
        Class::Human if recommended => {
            if question.no_recommendation.is_some() {
                return Err(RoundRefusal::NoRecommendationWithRecommendation { question: id() });
            }
            if question.recommendation_basis.is_none() || basis_note_blank {
                return Err(RoundRefusal::MissingRecommendationBasis { question: id() });
            }
            if question
                .recommendation_basis
                .as_ref()
                .is_some_and(|basis| basis.kind == BasisKind::Inference)
            {
                return Err(RoundRefusal::InferenceOnHumanQuestion { question: id() });
            }
        }
        Class::Human => {
            if question.recommendation_basis.is_some() {
                return Err(RoundRefusal::BasisWithoutRecommendation { question: id() });
            }
            let explained = question
                .no_recommendation
                .as_ref()
                .is_some_and(|none| !blank(&none.reason) && !blank(&none.verify));
            if !explained {
                return Err(RoundRefusal::MissingNoRecommendation { question: id() });
            }
        }
    }
    Ok(())
}

fn blank(text: &str) -> bool {
    text.trim().is_empty()
}

/// The option a question starts with chosen: the recommendation, unless the person decides
/// the question and the recommendation is not observed. A human question sent with an
/// inference basis is refused before this, so that arm serves a human question without a
/// recommendation; a human question with an inference basis exists only after the person
/// swaps a provisional one, which `SwapClass` handles, or in stored state.
fn preselected(
    class: Class,
    recommended: Option<usize>,
    basis: Option<BasisKind>,
) -> Option<usize> {
    match (class, basis) {
        (Class::Provisional, _) | (Class::Human, Some(BasisKind::Observed)) => recommended,
        (Class::Human, Some(BasisKind::Inference) | None) => None,
    }
}

fn new_question(input: QuestionInput) -> Question {
    let recommended = input.options.iter().position(|option| option.recommended);
    let basis = input.recommendation_basis.as_ref().map(|basis| basis.kind);
    Question {
        answer: Answer::initial(preselected(input.class, recommended, basis), input.class),
        id: input.id,
        text: input.text,
        class: input.class,
        why_now: input.why_now,
        premises: input.premises,
        background: input.background,
        options: input.options,
        no_recommendation: input.no_recommendation,
        recommendation_basis: input.recommendation_basis,
        reasks: input.reasks,
    }
}
