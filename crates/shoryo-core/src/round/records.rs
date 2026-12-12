use std::collections::HashMap;

use super::{DecidedBy, DecisionInput, FixInput, RecordsInput};
use crate::DecisionId;
use crate::state::{Decision, DecisionChange, DecisionContent, Fix, Origin, Records, Revision};

impl Records {
    pub(super) fn apply_updates(
        &mut self,
        round: u32,
        input: RecordsInput,
        fixes: Vec<FixInput>,
    ) -> Vec<Fix> {
        if let Some(list) = input.not_building {
            self.not_building = list;
        }
        if let Some(list) = input.undecided {
            self.undecided = list;
        }
        if let Some(list) = input.delegated {
            self.delegated = list;
        }
        if let Some(list) = input.rejected {
            self.rejected = list;
        }
        let changed = self.update_decisions(round, input.decisions);
        fixes
            .into_iter()
            .map(|fix| {
                let change = fix.decision.and_then(|id| {
                    let decision = &self.decisions[*changed.get(&id)?];
                    Some(DecisionChange {
                        before: decision.content_as_of(round - 1).cloned(),
                        after: decision.current().clone(),
                        decision: id,
                    })
                });
                Fix {
                    text: fix.text,
                    change,
                }
            })
            .collect()
    }

    fn update_decisions(
        &mut self,
        round: u32,
        inputs: Vec<DecisionInput>,
    ) -> HashMap<DecisionId, usize> {
        let mut changed = HashMap::new();
        if inputs.is_empty() {
            return changed;
        }
        // Index only incoming IDs: a long topic can receive just one correction.
        let mut positions: HashMap<_, _> = inputs
            .iter()
            .map(|input| (input.id.clone(), None))
            .collect();
        for (index, decision) in self.decisions.iter().enumerate() {
            if let Some(position) = positions.get_mut(&decision.id) {
                position.get_or_insert(index);
            }
        }
        for input in inputs {
            let content = DecisionContent {
                name: input.name,
                text: input.text,
            };
            let position = positions
                .get_mut(&input.id)
                .expect("every incoming ID was indexed");
            let index = if let Some(index) = *position {
                let decision = &mut self.decisions[index];
                if decision.current() == &content {
                    continue;
                }
                self.revisions.push(Revision {
                    decision: input.id.clone(),
                    round,
                    before: decision.current().clone(),
                    after: content.clone(),
                });
                decision.revise(round, content);
                index
            } else {
                let origin = match input.decided_by {
                    DecidedBy::Question(question) => Origin::Question(question),
                    DecidedBy::Fix => Origin::FixRound(round),
                };
                let index = self.decisions.len();
                self.decisions
                    .push(Decision::new(input.id.clone(), origin, round, content));
                *position = Some(index);
                index
            };
            changed.insert(input.id, index);
        }
        changed
    }
}
