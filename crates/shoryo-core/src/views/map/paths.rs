use super::{Map, MapEdge, MapNode, NodeKind, QuestionId};
use std::collections::{BTreeMap, HashMap, HashSet};

impl Map {
    pub fn node(&self, key: &str) -> Option<&MapNode> {
        self.nodes.iter().find(|node| node.key == key)
    }

    pub fn edge(&self, from: &str, to: &str) -> Option<&MapEdge> {
        self.edges
            .iter()
            .find(|edge| edge.from == from && edge.to == to)
    }

    /// 道筋: the selected node, every node reachable back through prerequisites, and the
    /// options rejected in the questions along the way.
    pub fn path(&self, selected: &str) -> Vec<String> {
        PathIndex::new(self).path(selected)
    }

    /// 道筋 from every node, by node key. The screen receives all of them with each change,
    /// so the index they search is built once, not once per node.
    pub(crate) fn paths(&self) -> BTreeMap<String, Vec<String>> {
        let index = PathIndex::new(self);
        self.nodes
            .iter()
            .map(|node| (node.key.clone(), index.path(&node.key)))
            .collect()
    }
}

/// What finding a 道筋 needs from the map.
struct PathIndex<'a> {
    /// The first node with each key.
    nodes: HashMap<&'a str, &'a MapNode>,
    /// The prerequisites of each node, in the order of the map's solid edges.
    prerequisites: HashMap<&'a str, Vec<&'a str>>,
    /// Map positions preserve order across rejections from different questions.
    rejected: HashMap<&'a QuestionId, Vec<(usize, &'a str)>>,
}

impl<'a> PathIndex<'a> {
    fn new(map: &'a Map) -> Self {
        let mut nodes = HashMap::new();
        let mut rejected = HashMap::<_, Vec<_>>::new();
        for (position, node) in map.nodes.iter().enumerate() {
            nodes.entry(node.key.as_str()).or_insert(node);
            if node.kind == NodeKind::Rejected
                && let Some(question) = &node.question_id
            {
                rejected
                    .entry(question)
                    .or_default()
                    .push((position, node.key.as_str()));
            }
        }
        let mut prerequisites: HashMap<&str, Vec<&str>> = HashMap::new();
        for edge in &map.edges {
            if !edge.dashed {
                prerequisites
                    .entry(edge.to.as_str())
                    .or_default()
                    .push(&edge.from);
            }
        }
        Self {
            nodes,
            prerequisites,
            rejected,
        }
    }

    fn path<'s>(&'s self, selected: &'s str) -> Vec<String> {
        let mut visited = HashSet::new();
        let mut questions = HashSet::new();
        let mut rejected = Vec::new();
        let mut on_path = Vec::new();
        let mut stack = vec![selected];
        while let Some(key) = stack.pop() {
            let Some(node) = self.nodes.get(key) else {
                continue;
            };
            if !visited.insert(key) {
                continue;
            }
            if let Some(question) = &node.question_id
                && let Some(options) = self.rejected.get(question)
                && questions.insert(question)
            {
                rejected.extend_from_slice(options);
            }
            if let Some(previous) = self.prerequisites.get(key) {
                stack.extend(previous.iter().copied());
            }
            on_path.push(key.to_owned());
        }
        rejected.sort_unstable_by_key(|&(position, _)| position);
        on_path.extend(rejected.into_iter().map(|(_, key)| key.to_owned()));
        on_path
    }
}
