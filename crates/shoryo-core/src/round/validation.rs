use super::{QuestionInput, RoundInput, RoundRefusal};
use crate::{BasisKind, Class, DecisionId, QuestionId, Topic};
use std::collections::HashSet;

impl Topic {
    pub(super) fn check_round(&self, input: &RoundInput) -> Result<(), RoundRefusal> {
        if let Some(last) = self.rounds.last()
            && !last.submitted
        {
            return Err(RoundRefusal::PreviousRoundNotSubmitted { round: last.number });
        }

        if let Some(index) = input
            .records
            .delegated
            .iter()
            .flatten()
            .position(|item| blank(&item.reason))
        {
            return Err(RoundRefusal::DelegatedWithoutReason { index });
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
            crate::explanation_validation::preflight(
                &question.background,
                &format!("question {} background", question.id),
            )
            .map_err(RoundRefusal::Explanation)?;
            for (i, option) in question.options.iter().enumerate() {
                crate::explanation_validation::preflight(
                    &option.description,
                    &format!("question {} option {i} description", question.id),
                )
                .map_err(RoundRefusal::Explanation)?;
            }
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
}

/// Whether the question has a recommendation, and what it says about it, agree with its class
/// (`docs/spec/server.md`, "ラウンドを出す").
fn check_recommendation(question: &QuestionInput) -> Result<(), RoundRefusal> {
    let id = || question.id.clone();
    match question.class {
        Class::Human => {}
        Class::Provisional => return Err(RoundRefusal::ProvisionalQuestion { question: id() }),
    }
    let count = question.options.iter().filter(|o| o.recommended).count();
    if count > 1 {
        return Err(RoundRefusal::RecommendedCount {
            question: id(),
            count,
        });
    }
    if count == 1 {
        if question.no_recommendation.is_some() {
            return Err(RoundRefusal::NoRecommendationWithRecommendation { question: id() });
        }
        let basis = question
            .recommendation_basis
            .as_ref()
            .filter(|basis| !blank(&basis.note))
            .ok_or_else(|| RoundRefusal::MissingRecommendationBasis { question: id() })?;
        if basis.kind == BasisKind::Inference {
            return Err(RoundRefusal::InferenceOnHumanQuestion { question: id() });
        }
    } else {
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
    Ok(())
}

fn blank(text: &str) -> bool {
    text.trim().is_empty()
}
