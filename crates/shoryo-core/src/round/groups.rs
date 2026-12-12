use std::collections::{HashMap, HashSet};

use crate::{Classification, RoundInput, RoundRefusal, Topic};

impl Topic {
    pub(super) fn classify(&self, input: &RoundInput) -> Result<Classification, RoundRefusal> {
        let mut next = self
            .current_round()
            .map(|r| r.classification.clone())
            .unwrap_or_default();
        let mut positions: HashMap<_, _> = next
            .groups
            .iter()
            .enumerate()
            .map(|(i, g)| (g.id.clone(), i))
            .collect();
        let mut changed = HashSet::new();
        for group in &input.groups {
            if group.id.0.trim().is_empty() || group.title.trim().is_empty() {
                return Err(RoundRefusal::BlankGroup);
            }
            if !changed.insert(&group.id) {
                return Err(RoundRefusal::DuplicateGroup(group.id.clone()));
            }
            if let Some(&i) = positions.get(&group.id) {
                next.groups[i] = group.clone();
            } else {
                positions.insert(group.id.clone(), next.groups.len());
                next.groups.push(group.clone());
            }
        }

        let mut checked = HashSet::new();
        for group in &next.groups {
            let mut path = HashSet::new();
            let mut current = Some(&group.id);
            while let Some(id) = current {
                if checked.contains(id) {
                    break;
                }
                if !path.insert(id) {
                    return Err(RoundRefusal::GroupCycle(id.clone()));
                }
                let i = positions
                    .get(id)
                    .ok_or_else(|| RoundRefusal::UnknownGroup(id.clone()))?;
                current = next.groups[*i].parent.as_ref();
            }
            checked.extend(path);
        }
        let past: HashSet<_> = self
            .rounds
            .iter()
            .flat_map(|r| &r.questions)
            .map(|q| &q.id)
            .collect();
        if let Some(id) = input.question_groups.keys().find(|id| !past.contains(id)) {
            return Err(RoundRefusal::UnknownPastQuestion(id.clone()));
        }
        let new = input
            .questions
            .iter()
            .filter_map(|q| Some((&q.id, q.group.as_ref()?)));
        for (question, group) in input.question_groups.iter().chain(new) {
            if !positions.contains_key(group) {
                return Err(RoundRefusal::UnknownGroup(group.clone()));
            }
            next.question_groups.insert(question.clone(), group.clone());
        }
        Ok(next)
    }
}
