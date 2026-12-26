mod geometry;
mod search;
use crate::explanation::{FlowEdge, FlowNode, Part};
use serde::Deserialize;
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Measurements {
    nodes: Vec<Point>,
    edges: Vec<Option<Point>>,
}
#[derive(Debug, Serialize)]
pub struct Page {
    folded_search: bool,
    nodes: Vec<Node>,
    routes: Vec<Route>,
    width: i32,
    height: i32,
    #[serde(skip)]
    score: Score,
}
pub(crate) struct Group {
    nodes: Vec<usize>,
    links: Vec<(usize, usize, usize)>,
    trunk: Vec<usize>,
    explicit: bool,
}
pub(crate) fn groups(
    nodes: &[FlowNode],
    edges: &[FlowEdge],
    path: Option<&[String]>,
    split: Option<&[Vec<usize>]>,
) -> Result<Vec<Group>, String> {
    let resolve = |id: &String| {
        nodes
            .iter()
            .position(|n| n.id == *id)
            .ok_or_else(|| format!("main_path or edge references unknown node {id:.64}"))
    };
    let mut main = vec![];
    if let Some(path) = path {
        if !(2..=32).contains(&path.len()) {
            return Err("main_path needs 2–32 nodes".into());
        }
        for id in path {
            let i = resolve(id)?;
            if main.contains(&i) {
                return Err(format!("main_path repeats {id}"));
            }
            main.push(i);
        }
        for p in path.windows(2) {
            if !edges.iter().any(|e| e.from == p[0] && e.to == p[1]) {
                return Err(format!("main_path missing forward edge {}→{}", p[0], p[1]));
            }
        }
    }
    let mut membership = vec![0; edges.len()];
    if let Some(split) = split {
        if split.is_empty() || split.len() > edges.len() {
            return Err("edge_groups needs 1 to edge count groups".into());
        }
        membership.fill(usize::MAX);
        for (g, group) in split.iter().enumerate() {
            if group.is_empty() || group.len() > edges.len() {
                return Err(format!("edge_groups[{g}] invalid length"));
            }
            for &number in group {
                if number == 0 || number > edges.len() || membership[number - 1] != usize::MAX {
                    return Err(format!(
                        "edge_groups[{g}] repeated or unknown edge {number}"
                    ));
                }
                membership[number - 1] = g;
            }
        }
    }
    let mut result: Vec<_> = (0..split.map_or(1, <[Vec<usize>]>::len))
        .map(|g| Group {
            nodes: vec![],
            links: vec![],
            trunk: if g == 0 { main.clone() } else { vec![] },
            explicit: g == 0 && path.is_some(),
        })
        .collect();
    for (i, e) in edges.iter().enumerate() {
        let g = membership[i];
        if g == usize::MAX {
            return Err(format!("edge_groups missing edge {}", i + 1));
        }
        let (a, b) = (resolve(&e.from)?, resolve(&e.to)?);
        if g != 0 && main.windows(2).any(|p| p == [a, b]) {
            return Err(format!(
                "edge_groups[{g}] edge {} belongs to main_path",
                i + 1
            ));
        }
        result[g].links.push((i, a, b));
    }
    for (g, group) in result.iter_mut().enumerate() {
        group.nodes = (0..nodes.len())
            .filter(|&i| {
                group.links.iter().any(|&(_, a, b)| a == i || b == i)
                    || g == 0
                        && !edges
                            .iter()
                            .any(|e| e.from == nodes[i].id || e.to == nodes[i].id)
            })
            .collect();
        if !group.explicit {
            let mut next = group
                .nodes
                .iter()
                .copied()
                .find(|&i| !group.links.iter().any(|&(_, _, b)| i == b))
                .or(group.nodes.first().copied());
            while let Some(i) = next {
                group.trunk.push(i);
                next = group
                    .links
                    .iter()
                    .find(|&&(_, a, b)| a == i && !group.trunk.contains(&b))
                    .map(|&(_, _, b)| b);
            }
        }
    }
    Ok(result)
}
fn estimate(text: &str, columns: i32) -> Point {
    let mut width = 0;
    let mut lines = 0;
    for line in text.split('\n') {
        let len = line.chars().count() as i32;
        lines += ((len + columns - 1) / columns).max(1);
        width = width.max(len.min(columns));
    }
    (width * 16, lines * 22)
}
fn dimensions(nodes: &[FlowNode], edges: &[FlowEdge]) -> Measurements {
    Measurements {
        nodes: nodes
            .iter()
            .map(|n| {
                let decision = n.kind == FlowKind::Decision;
                let (w, h) = estimate(&n.label, if decision { 11 } else { 13 });
                match n.kind {
                    FlowKind::Decision => (400, 96.max(2 * (h + 24))),
                    FlowKind::Process => (240, 64.max(h + 24)),
                    FlowKind::Start | FlowKind::End => {
                        let mut height = 64.max(h + 54);
                        while height <= 640 {
                            let radius = height.min(240) / 2;
                            let fits = |x: i32, y: i32| {
                                (x - 120 + radius).max(0).pow(2)
                                    + (y - height / 2 + radius).max(0).pow(2)
                                    <= radius.pow(2)
                            };
                            if fits(w / 2, (h + 30) / 2) && fits(40, (h + 30) / 2) {
                                break;
                            }
                            height += 2;
                        }
                        (240, height)
                    }
                }
            })
            .collect(),
        edges: edges
            .iter()
            .map(|e| e.label.as_ref().map(|l| estimate(&l.text, 12)))
            .collect(),
    }
}
pub(crate) fn layout(
    part: &Part,
    measured: Option<Measurements>,
) -> Result<Vec<Vec<Page>>, String> {
    search_groups(part, measured, None)
}
pub(crate) fn search_groups(
    part: &Part,
    measured: Option<Measurements>,
    fold_group: Option<usize>,
) -> Result<Vec<Vec<Page>>, String> {
    let Part::Flow {
        layout: Some(_),
        nodes,
        edges,
        main_path,
        edge_groups,
        ..
    } = part
    else {
        return Err("expected automatic flow".into());
    };
    let groups = groups(nodes, edges, main_path.as_deref(), edge_groups.as_deref())?;
    if fold_group.is_some_and(|i| i >= groups.len()) {
        return Err("unknown group".into());
    }
    let m = measured.unwrap_or_else(|| dimensions(nodes, edges));
    if m.nodes.len() != nodes.len() || m.edges.len() != edges.len() {
        return Err("incorrect measurement count".into());
    }
    for (i, e) in edges.iter().enumerate() {
        if m.edges[i].is_some() != e.label.is_some()
            || m.edges[i].is_some_and(|(w, h)| !(1..=8192).contains(&w) || !(1..=8192).contains(&h))
        {
            return Err(format!("edge {} invalid label size", i + 1));
        }
    }
    groups
        .iter()
        .enumerate()
        .filter(|(g, _)| fold_group.is_none_or(|i| i == *g))
        .map(|(g, group)| {
            let mut connections = vec![0; nodes.len()];
            for &(_, from, to) in &group.links {
                connections[from] += 1;
                connections[to] += 1;
            }
            for &i in &group.nodes {
                if connections[i] > PORT_COUNT {
                    return Err(format!(
                        "group {}: node {} needs {} connections but has only {PORT_COUNT} distinct ports per drawing; split the edges with edge_groups",
                        g + 1, nodes[i].id, connections[i]
                    ));
                }
            }
            search::place(group, nodes, &m, fold_group.is_some()).map_err(|e| {
                format!(
                    "group {}: {}; search exhausted after {} placements",
                    g + 1,
                    e.reason,
                    e.attempts
                )
            })
        })
        .collect()
}
#[cfg(test)]
mod tests;
use crate::explanation::FlowKind;
use geometry::*;
use serde::Serialize;
type Point = (i32, i32);
#[derive(Clone, Debug, Serialize)]
struct Node {
    index: usize,
    center: Point,
    size: Point,
    kind: FlowKind,
    column: usize,
}
#[derive(Clone, Debug, Serialize)]
struct Route {
    index: usize,
    from: usize,
    to: usize,
    points: Vec<Point>,
    label: Option<(Point, Point)>,
}
fn length(a: Point, b: Point) -> i32 {
    (a.0 - b.0).abs() + (a.1 - b.1).abs()
}
fn mid(a: Point, b: Point) -> Point {
    ((a.0 + b.0) / 2, (a.1 + b.1) / 2)
}
const PORT_COUNT: usize = 4;
impl Node {
    fn ports(&self) -> [Point; PORT_COUNT] {
        let (x, y) = self.center;
        let (w, h) = self.size;
        [
            (x, y - h / 2),
            (x + w / 2, y),
            (x, y + h / 2),
            (x - w / 2, y),
        ]
    }
}
#[derive(Debug, Default, PartialEq, Eq, PartialOrd, Ord)]
struct Score {
    folds: usize,
    turns: usize,
    branches: usize,
    crossings: usize,
    reverse: usize,
    bends: usize,
    detour: i32,
    distance: i32,
}
fn score(
    nodes: &[Node],
    routes: &[Route],
    trunk: &[usize],
    explicit: bool,
) -> Result<Score, String> {
    let node = |i| {
        nodes
            .iter()
            .find(|n| n.index == i)
            .expect("group contains all endpoints")
    };
    let mut s = Score {
        folds: nodes.iter().map(|n| n.column).max().unwrap_or(0),
        ..Score::default()
    };
    for p in trunk.windows(2) {
        let a = node(p[0]);
        let b = node(p[1]);
        if a.column == b.column
            && !routes.iter().any(|r| {
                r.from == p[0]
                    && r.to == p[1]
                    && r.points.len() == 2
                    && a.center.0 == b.center.0
                    && (a.center.1 < b.center.1) == a.column.is_multiple_of(2)
            })
        {
            if explicit {
                return Err(format!(
                    "main_path nodes {}→{} must go straight",
                    p[0] + 1,
                    p[1] + 1
                ));
            }
            s.turns += 1;
        }
    }
    for (i, r) in routes.iter().enumerate() {
        let a = node(r.from);
        let b = node(r.to);
        if !trunk.contains(&a.index)
            && a.center.0 != b.center.0
            && routes.iter().filter(|e| e.from == r.from).count() == 1
        {
            s.branches += 1;
        }
        let mut total = 0;
        for p in r.points.windows(2) {
            total += length(p[0], p[1]);
            if p[0].1 != p[1].1 && (p[0].1 > p[1].1) == a.column.is_multiple_of(2) {
                s.reverse += 1;
            }
        }
        let direct = length(r.points[0], r.points[r.points.len() - 1]);
        if total - direct > 512.max(2 * direct) || r.points.len() > 6 {
            return Err(format!("edge {} exceeds detour or bend limit", r.index + 1));
        }
        s.detour += total - direct;
        s.bends += r.points.len() - 2;
        if let Some((c, z)) = r.label {
            s.distance += (r.distance(&rect(c, z)) * 1000.).round() as i32;
        }
        for other in &routes[..i] {
            s.crossings += pair(r, other)?;
        }
    }
    if s.crossings > routes.len() / 3 || s.bends > routes.len() * 2 {
        return Err(format!(
            "{} crossings, {} bends exceed readability limits",
            s.crossings, s.bends
        ));
    }
    Ok(s)
}
