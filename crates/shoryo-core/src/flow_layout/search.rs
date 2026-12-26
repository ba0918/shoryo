use super::*;

#[derive(Debug, PartialEq, Eq)]
pub(super) struct Exhausted {
    pub(super) attempts: usize,
    pub(super) reason: String,
}

pub(super) fn place(
    group: &Group,
    input: &[FlowNode],
    m: &Measurements,
    folded_only: bool,
) -> Result<Vec<Page>, Exhausted> {
    let mut pages = vec![];
    let mut attempts = 0;
    let mut last = String::new();
    for variant in (if folded_only { 16 } else { 0 })..32 {
        if variant == 16 && !pages.is_empty() {
            break;
        }
        attempts += 1;
        match candidate(group, input, m, variant) {
            Ok(page) => pages.push(page),
            Err(e) => last = e,
        }
    }
    if pages.is_empty() {
        return Err(Exhausted {
            attempts,
            reason: last,
        });
    }
    pages.sort_by(|a, b| a.score.cmp(&b.score));
    Ok(pages)
}
fn ranks(g: &Group, variant: usize) -> Vec<(usize, usize, i32)> {
    let mut placed: Vec<_> = g
        .trunk
        .iter()
        .enumerate()
        .map(|(row, &i)| (i, row, 0))
        .collect();
    let mut order = g.nodes.clone();
    if variant & 2 != 0 {
        order.reverse()
    }
    let mut lane = 0;
    while placed.len() < order.len() {
        let pending = || {
            order
                .iter()
                .copied()
                .filter(|i| !placed.iter().any(|p| p.0 == *i))
        };
        let parent = |i| {
            placed
                .iter()
                .find(|p| g.links.iter().any(|&(_, a, b)| a == p.0 && b == i))
        };
        let Some(i) = pending()
            .find(|&i| parent(i).is_some())
            .or_else(|| pending().next())
        else {
            break;
        };
        let (_, row, col) = parent(i).copied().unwrap_or((0, 0, 0));
        let row = if parent(i).is_some() { row + 1 } else { 0 };
        let col = if col != 0 && !placed.iter().any(|p| p.1 == row && p.2 == col) {
            col
        } else {
            lane += 1;
            if (lane % 2 == 1) == (variant & 1 == 0) {
                -((lane + 1) / 2)
            } else {
                (lane + 1) / 2
            }
        };
        placed.push((i, row, col));
    }
    placed
}
fn candidate(g: &Group, input: &[FlowNode], m: &Measurements, v: usize) -> Result<Page, String> {
    let ranks = ranks(g, v);
    let (mut w, mut h) = (0, 0);
    for &i in &g.nodes {
        let (a, b) = m.nodes[i];
        if a != if input[i].kind == FlowKind::Decision {
            400
        } else {
            240
        } || !(32..=640).contains(&b)
            || b % 2 != 0
        {
            return Err(format!(
                "node {} invalid width or height outside 32–640",
                i + 1
            ));
        }
        w = w.max(a);
        h = h.max(b);
    }
    let labels = g.links.iter().filter_map(|&(i, _, _)| m.edges[i]);
    let gap = if v & 8 == 0 { 64 } else { 112 };
    let dx = w + gap + labels.clone().map(|p| p.0).max().unwrap_or(0);
    let dy = h + gap + labels.map(|p| p.1).max().unwrap_or(0);
    let rows = ranks.iter().map(|p| p.1).max().unwrap_or(0) + 1;
    let capacity = ((8192 - 50 - h) / dy + 1) as usize;
    let chunk = if v < 16 {
        rows
    } else if capacity < rows {
        capacity
    } else {
        rows.div_ceil(2)
    };
    let span = ranks.iter().map(|p| p.2).max().unwrap_or(0)
        - ranks.iter().map(|p| p.2).min().unwrap_or(0)
        + 1;
    let nodes: Vec<_> = ranks
        .iter()
        .map(|&(index, row, lane)| {
            let column = row / chunk;
            let y = if column.is_multiple_of(2) {
                row % chunk
            } else {
                chunk - 1 - row % chunk
            };
            Node {
                index,
                center: ((lane + column as i32 * span) * dx, y as i32 * dy),
                column,
                size: m.nodes[index],
                kind: input[index].kind,
            }
        })
        .collect();
    for (i, n) in nodes.iter().enumerate() {
        if nodes[..i].iter().any(|o| n.hull().gap(&o.hull()) < 4.) {
            return Err(format!("node {} overlaps another box", n.index + 1));
        }
    }
    let mut order = g.links.clone();
    if v & 4 != 0 {
        order.reverse()
    }
    order.sort_by_key(|&(_, a, b)| !g.trunk.windows(2).any(|p| p == [a, b]));
    let mut routes = vec![];
    for (index, from, to) in order {
        let node = |i| {
            nodes
                .iter()
                .find(|n| n.index == i)
                .expect("endpoints included by grouping")
        };
        let paths = paths(node(from), node(to), w, v);
        let mut reason = String::new();
        let mut best = None;
        for points in paths {
            let points = match normalize(&points) {
                Ok(points) => points,
                Err(e) => {
                    reason = e;
                    continue;
                }
            };
            let mut r = Route {
                index,
                from,
                to,
                points,
                label: None,
            };
            if let Err(e) = check_route(&nodes, &routes, &r) {
                reason = e;
                continue;
            }
            let crosses: usize = routes.iter().map(|o| pair(&r, o).unwrap_or(0)).sum();
            if let Some(size) = m.edges[index] {
                let mut found = false;
                for c in centers(&r.points, size) {
                    r.label = Some((c, size));
                    match check_route(&nodes, &routes, &r) {
                        Ok(()) => {
                            found = true;
                            break;
                        }
                        Err(e) => reason = e,
                    }
                }
                if !found {
                    continue;
                }
            }
            if crosses == 0 {
                best = Some((0, r));
                break;
            }
            if best.as_ref().is_none_or(|(count, _)| crosses < *count) {
                best = Some((crosses, r))
            }
        }
        routes.push(
            best.ok_or_else(|| format!("edge {} has no clear route: {reason}", index + 1))?
                .1,
        );
    }
    routes.sort_by_key(|r| r.index);
    let score = score(&nodes, &routes, &g.trunk, g.explicit)?;
    fit(Page {
        folded_search: v >= 16,
        nodes,
        routes,
        width: 0,
        height: 0,
        score,
    })
}
fn paths(a: &Node, b: &Node, w: i32, v: usize) -> Vec<Vec<Point>> {
    let (x, y) = a.center;
    let (u, z) = b.center;
    let p = a.ports();
    let q = b.ports();
    let i = if x < u { 1 } else { 3 };
    let j = if y < z { 2 } else { 0 };
    let mut paths = vec![];
    if x == u && y != z {
        paths.push(vec![p[j], q[2 - j]])
    } else if y == z && x != u {
        paths.push(vec![p[i], q[4 - i]])
    } else if x != u && y != z {
        paths.push(vec![p[i], (u, y), q[2 - j]]);
        paths.push(vec![p[j], (x, z), q[4 - i]]);
        let (mx, my) = mid(a.center, b.center);
        paths.push(vec![p[i], (mx, y), (mx, z), q[4 - i]]);
        paths.push(vec![p[j], (x, my), (u, my), q[2 - j]]);
    }
    for gap in [40, 112] {
        for sign in if v & 1 == 0 { [1, -1] } else { [-1, 1] } {
            let k = if sign == 1 { 1 } else { 3 };
            let side = if sign == 1 { x.max(u) } else { x.min(u) } + sign * (w / 2 + gap);
            let k2 = if sign == 1 { 2 } else { 0 };
            let outer = if sign == 1 {
                p[2].1.max(q[2].1) + gap
            } else {
                p[0].1.min(q[0].1) - gap
            };
            if x != u && y != z && gap == 112 {
                let side = if x < u {
                    x - w / 2 - 40
                } else {
                    x + w / 2 + 40
                };
                let outer = if y < z { q[2].1 + 40 } else { q[0].1 - 40 };
                if sign == 1 {
                    paths.push(vec![p[4 - i], (side, y), (side, outer), (u, outer), q[j]]);
                } else {
                    let outer = if y < z { p[0].1 - 40 } else { p[2].1 + 40 };
                    let side = if x < u {
                        u + w / 2 + 40
                    } else {
                        u - w / 2 - 40
                    };
                    paths.push(vec![p[2 - j], (x, outer), (side, outer), (side, z), q[i]]);
                }
            } else if a.index == b.index {
                paths.push(vec![p[k], (side, y), (side, outer), (x, outer), q[k2]])
            } else {
                if y != z {
                    paths.push(vec![p[k], (side, y), (side, z), q[k]])
                }
                if x != u {
                    paths.push(vec![p[k2], (x, outer), (u, outer), q[k2]])
                }
            }
        }
    }
    paths
}
fn centers(points: &[Point], (w, h): Point) -> Vec<Point> {
    let mut segments = points.windows(2).collect::<Vec<_>>();
    segments.sort_by_key(|p| -length(p[0], p[1]));
    let mut result = vec![];
    for p in segments.iter().take(4) {
        let (x, y) = mid(p[0], p[1]);
        for s in [1, -1] {
            result.push(if p[0].0 == p[1].0 {
                (x + s * (8 + (w + 1) / 2), y)
            } else {
                (x, y - s * (8 + (h + 1) / 2))
            })
        }
    }
    result
}
fn fit(mut page: Page) -> Result<Page, String> {
    let (mut left, mut top, mut right, mut bottom) = (i32::MAX, i32::MAX, i32::MIN, i32::MIN);
    let mut include = |(x, y): Point, (w, h): Point| {
        left = left.min(x - (w + 1) / 2);
        right = right.max(x + (w + 1) / 2);
        top = top.min(y - (h + 1) / 2);
        bottom = bottom.max(y + (h + 1) / 2);
    };
    for n in &page.nodes {
        include(n.center, n.size)
    }
    for r in &page.routes {
        for &p in &r.points {
            include(p, (6, 6))
        }
        if let Some((c, s)) = r.label {
            include(c, s)
        }
    }
    page.width = right - left + 50;
    page.height = bottom - top + 50;
    if page.width > 8192 || page.height > 8192 {
        return Err(format!(
            "canvas {}×{} exceeds 8192",
            page.width, page.height
        ));
    }
    let shift = |p: &mut Point| {
        p.0 += 25 - left;
        p.1 += 25 - top;
    };
    for n in &mut page.nodes {
        shift(&mut n.center)
    }
    for r in &mut page.routes {
        for p in &mut r.points {
            shift(p)
        }
        if let Some((c, _)) = &mut r.label {
            shift(c)
        }
    }
    Ok(page)
}
