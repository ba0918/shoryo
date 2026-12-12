//! Bulk reads build an index for one snapshot. Single-item reads can scan without allocating.

use std::collections::{HashMap, HashSet};

use crate::{Decision, DecisionId, Origin, Question, QuestionId, Round, Stamp, Topic};

pub(crate) trait Lookup {
    fn question(&self, id: &QuestionId) -> Option<(&Round, &Question)>;
    fn decision(&self, id: &DecisionId) -> Option<&Decision>;
    fn in_review(&self, id: &DecisionId) -> bool;

    fn origin(&self, decision: &Decision) -> Option<(&Round, &Question)> {
        match &decision.origin {
            Origin::Question(id) => self.question(id),
            Origin::FixRound(_) => None,
        }
    }

    fn pre_approved(&self, id: &DecisionId) -> bool {
        self.decision(id).is_some_and(|decision| {
            !decision.was_revised()
                && self
                    .origin(decision)
                    .is_some_and(|(_, q)| q.answer.stamp == Some(Stamp::PreApproved))
        })
    }
}

impl Lookup for Topic {
    fn question(&self, id: &QuestionId) -> Option<(&Round, &Question)> {
        self.find_question(id)
    }

    fn decision(&self, id: &DecisionId) -> Option<&Decision> {
        self.find_decision(id)
    }

    fn in_review(&self, id: &DecisionId) -> bool {
        self.is_in_review(id)
    }
}

pub(crate) struct Index<'a> {
    questions: HashMap<&'a QuestionId, (&'a Round, &'a Question)>,
    decisions: HashMap<&'a DecisionId, &'a Decision>,
    reviews: HashSet<&'a DecisionId>,
}

impl<'a> Index<'a> {
    pub(crate) fn new(topic: &'a Topic) -> Self {
        // As with a linear search, the first occurrence wins even for duplicate stored IDs.
        let mut questions = HashMap::new();
        for round in &topic.rounds {
            for question in &round.questions {
                questions.entry(&question.id).or_insert((round, question));
            }
        }
        let mut decisions = HashMap::new();
        for decision in &topic.records.decisions {
            decisions.entry(&decision.id).or_insert(decision);
        }
        let reviews = topic
            .records
            .in_review
            .iter()
            .map(|mark| &mark.decision)
            .collect();
        Self {
            questions,
            decisions,
            reviews,
        }
    }
}

impl Lookup for Index<'_> {
    fn question(&self, id: &QuestionId) -> Option<(&Round, &Question)> {
        self.questions.get(id).copied()
    }

    fn decision(&self, id: &DecisionId) -> Option<&Decision> {
        self.decisions.get(id).copied()
    }

    fn in_review(&self, id: &DecisionId) -> bool {
        self.reviews.contains(id)
    }
}
