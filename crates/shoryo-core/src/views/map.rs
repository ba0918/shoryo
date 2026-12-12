//! 地図: the decisions, the questions and the rejected options by round, the order of each
//! column, and the 道筋 back from a node (`docs/spec/screen.md`, "地図").

use std::collections::{HashMap, HashSet};

use serde::Serialize;

use crate::ids::{DecisionId, QuestionId};
use crate::lookup::{Index, Lookup};
use crate::state::{NodeRef, Origin, Question, Topic};

mod order;
mod paths;
use order::order_columns;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum NodeKind {
    Decision,
    Question,
    Rejected,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct MapNode {
    /// `d:<decision id>`, `q:<question id>` or `r:<index into the rejected records>`.
    pub key: String,
    pub kind: NodeKind,
    /// The decision's short name, the question's text or the rejected option's text.
    pub label: String,
    /// The text of the question the node came from (decisions and rejected options).
    pub question: Option<String>,
    pub question_id: Option<QuestionId>,
    pub round: u32,
    pub in_review: bool,
    pub review_mark: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct MapEdge {
    pub from: String,
    pub to: String,
    pub label: String,
    pub dashed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Column {
    pub round: u32,
    pub subject: String,
    /// Node keys from top to bottom.
    pub nodes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Map {
    pub columns: Vec<Column>,
    pub nodes: Vec<MapNode>,
    pub edges: Vec<MapEdge>,
}

impl Topic {
    /// 地図: the decisions, the current round's questions and the rejected options, by round.
    pub fn map(&self) -> Map {
        self.indexed_map(&Index::new(self))
    }

    pub(crate) fn indexed_map(&self, lookup: &Index<'_>) -> Map {
        let mut nodes = Vec::new();
        let mut edges = Vec::new();
        let marked = self.review_marked(lookup);

        for decision in &self.records.decisions {
            let origin = lookup.origin(decision);
            let key = decision_key(&decision.id);
            nodes.push(MapNode {
                kind: NodeKind::Decision,
                label: decision.current().name.clone(),
                question: origin.map(|(_, question)| question.text.clone()),
                question_id: origin.map(|(_, question)| question.id.clone()),
                round: match &decision.origin {
                    Origin::FixRound(number) => *number,
                    Origin::Question(_) => {
                        origin.map_or_else(|| decision.decided_in(), |(round, _)| round.number)
                    }
                },
                in_review: lookup.in_review(&decision.id),
                review_mark: marked.contains(&NodeRef::Decision(decision.id.clone())),
                key: key.clone(),
            });
            if let Some((_, question)) = origin {
                edges.extend(premise_edges(question, &key, false));
            }
        }

        if let Some(current) = self.current_round() {
            for question in &current.questions {
                let key = question_key(&question.id);
                nodes.push(MapNode {
                    kind: NodeKind::Question,
                    label: question.text.clone(),
                    question: None,
                    question_id: Some(question.id.clone()),
                    round: current.number,
                    in_review: false,
                    review_mark: marked.contains(&NodeRef::Question(question.id.clone())),
                    key: key.clone(),
                });
                edges.extend(premise_edges(question, &key, false));
            }
        }

        for (index, rejected) in self.records.rejected.iter().enumerate() {
            let key = format!("r:{index}");
            let origin = lookup.question(&rejected.question);
            nodes.push(MapNode {
                kind: NodeKind::Rejected,
                label: rejected.text.clone(),
                question: origin.map(|(_, question)| question.text.clone()),
                question_id: Some(rejected.question.clone()),
                round: origin.map_or(0, |(round, _)| round.number),
                in_review: false,
                review_mark: false,
                key: key.clone(),
            });
            if let Some((_, question)) = origin {
                edges.extend(premise_edges(question, &key, true));
            }
        }

        let known: HashSet<&str> = nodes.iter().map(|node| node.key.as_str()).collect();
        edges.retain(|edge| known.contains(edge.from.as_str()));
        let columns = order_columns(self.columns(&nodes), &edges);
        Map {
            columns,
            nodes,
            edges,
        }
    }

    fn columns(&self, nodes: &[MapNode]) -> Vec<Column> {
        let mut by_round = HashMap::<u32, Vec<&str>>::new();
        for node in nodes {
            by_round.entry(node.round).or_default().push(&node.key);
        }
        self.rounds
            .iter()
            .map(|round| Column {
                round: round.number,
                subject: round.subject.clone(),
                nodes: by_round
                    .get(&round.number)
                    .into_iter()
                    .flatten()
                    .map(|key| (*key).to_owned())
                    .collect(),
            })
            .collect()
    }

    /// Nodes resting directly on a revised decision, unless confirmed since the revision.
    fn review_marked(&self, lookup: &Index<'_>) -> HashSet<NodeRef> {
        if self.records.revisions.is_empty() {
            return HashSet::new();
        }
        let mut revised = HashMap::new();
        for revision in &self.records.revisions {
            let latest = revised.entry(&revision.decision).or_insert(revision.round);
            *latest = (*latest).max(revision.round);
        }
        let mut confirmed = HashMap::new();
        for round in &self.rounds {
            for node in &round.confirmed {
                let latest = confirmed.entry(node).or_insert(round.number);
                *latest = (*latest).max(round.number);
            }
        }
        let decisions = self.records.decisions.iter().filter_map(|decision| {
            let (_, question) = lookup.origin(decision)?;
            Some((NodeRef::Decision(decision.id.clone()), question))
        });
        let questions = self
            .current_round()
            .into_iter()
            .flat_map(|round| &round.questions)
            .map(|q| (NodeRef::Question(q.id.clone()), q));
        decisions
            .chain(questions)
            .filter_map(|(node, question)| {
                let latest = question
                    .premises
                    .iter()
                    .filter_map(|id| revised.get(id))
                    .max()?;
                confirmed
                    .get(&node)
                    .is_none_or(|round| round < latest)
                    .then_some(node)
            })
            .collect()
    }
}

fn decision_key(id: &DecisionId) -> String {
    format!("d:{id}")
}

fn question_key(id: &QuestionId) -> String {
    format!("q:{id}")
}

/// Edges from each prerequisite of `question` to `to`, named after the question.
fn premise_edges<'a>(
    question: &'a Question,
    to: &'a str,
    dashed: bool,
) -> impl Iterator<Item = MapEdge> + 'a {
    question.premises.iter().map(move |premise| MapEdge {
        from: decision_key(premise),
        to: to.to_string(),
        label: question.text.clone(),
        dashed,
    })
}
