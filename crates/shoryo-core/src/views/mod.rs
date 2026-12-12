//! Views the screen draws, computed from the state: the prerequisite chains and the 代決 mark
//! here, the map with its paths and review marks in `map` (`docs/spec/screen.md`, "前提の行",
//! "地図").

mod map;

use serde::Serialize;

use crate::ids::{DecisionId, QuestionId};
use crate::lookup::Lookup;
use crate::state::Topic;

pub use map::{Column, Map, MapEdge, MapNode, NodeKind};

/// How many names a chain shows at most.
const CHAIN_LENGTH: usize = 3;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ChainLink {
    pub decision: DecisionId,
    pub name: String,
    pub in_review: bool,
}

impl Topic {
    /// 前提の行: for each direct prerequisite of the question, that decision followed back
    /// through the first prerequisite of the question it was decided in.
    pub fn chains(&self, question: &QuestionId) -> Vec<Vec<ChainLink>> {
        chains(self, question)
    }

    /// 代決の印: a decision from a pre-approved answer loses its mark on revision.
    pub fn decided_pre_approved(&self, id: &DecisionId) -> bool {
        self.pre_approved(id)
    }
}

pub(crate) fn chains(lookup: &impl Lookup, question: &QuestionId) -> Vec<Vec<ChainLink>> {
    let Some((_, question)) = lookup.question(question) else {
        return Vec::new();
    };
    question
        .premises
        .iter()
        .map(|premise| chain_from(lookup, premise))
        .collect()
}

fn chain_from<'a>(lookup: &'a impl Lookup, start: &'a DecisionId) -> Vec<ChainLink> {
    let mut chain = Vec::new();
    let mut next = Some(start);
    while let Some(id) = next.take() {
        if chain.len() == CHAIN_LENGTH {
            break;
        }
        let Some(decision) = lookup.decision(id) else {
            break;
        };
        chain.push(ChainLink {
            name: decision.current().name.clone(),
            in_review: lookup.in_review(id),
            decision: id.clone(),
        });
        next = lookup
            .origin(decision)
            .and_then(|(_, question)| question.premises.first())
            .filter(|premise| !chain.iter().any(|link| &link.decision == *premise));
    }
    chain
}
