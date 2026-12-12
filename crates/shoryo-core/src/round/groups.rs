use std::collections::{HashMap, HashSet};

use crate::{Classification, LoadError, RoundInput, RoundRefusal, Topic};

impl Topic {
    pub(crate) fn validate_classifications(&self) -> Result<(), LoadError> {
        let mut questions = HashSet::new();
        let mut previous = &Classification::default();
        for round in &self.rounds {
            questions.extend(round.questions.iter().map(|q| &q.id));
            let current = &round.classification;
            current
                .validate(&questions)
                .map_err(LoadError::Classification)?;
            if !current.retains(previous) {
                return Err(LoadError::IncompleteClassification(round.number));
            }
            previous = current;
        }
        Ok(())
    }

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

        let mut questions: HashSet<_> = self
            .rounds
            .iter()
            .flat_map(|r| &r.questions)
            .map(|q| &q.id)
            .collect();
        if let Some(id) = input
            .question_groups
            .keys()
            .find(|id| !questions.contains(id))
        {
            return Err(RoundRefusal::UnknownPastQuestion(id.clone()));
        }
        questions.extend(input.questions.iter().map(|q| &q.id));
        let new = input
            .questions
            .iter()
            .filter_map(|q| Some((&q.id, q.group.as_ref()?)));
        for (question, group) in input.question_groups.iter().chain(new) {
            next.question_groups.insert(question.clone(), group.clone());
        }
        next.validate(&questions)?;
        Ok(next)
    }
}

impl Classification {
    fn retains(&self, prior: &Self) -> bool {
        let groups: HashSet<_> = self.groups.iter().map(|group| &group.id).collect();
        prior.groups.iter().all(|group| groups.contains(&group.id))
            && prior
                .question_groups
                .keys()
                .all(|id| self.question_groups.contains_key(id))
    }

    fn validate(&self, questions: &HashSet<&crate::QuestionId>) -> Result<(), RoundRefusal> {
        let mut parents = HashMap::new();
        for group in &self.groups {
            if group.id.0.trim().is_empty() || group.title.trim().is_empty() {
                return Err(RoundRefusal::BlankGroup);
            }
            if parents.insert(&group.id, group.parent.as_ref()).is_some() {
                return Err(RoundRefusal::DuplicateGroup(group.id.clone()));
            }
        }
        let mut checked = HashSet::new();
        for group in &self.groups {
            let mut path = HashSet::new();
            let mut current = Some(&group.id);
            while let Some(id) = current {
                if checked.contains(id) {
                    break;
                }
                if !path.insert(id) {
                    return Err(RoundRefusal::GroupCycle(id.clone()));
                }
                current = *parents
                    .get(id)
                    .ok_or_else(|| RoundRefusal::UnknownGroup(id.clone()))?;
            }
            checked.extend(path);
        }
        for (question, group) in &self.question_groups {
            if !questions.contains(question) {
                return Err(RoundRefusal::UnknownPastQuestion(question.clone()));
            }
            if !parents.contains_key(group) {
                return Err(RoundRefusal::UnknownGroup(group.clone()));
            }
        }
        Ok(())
    }
}
