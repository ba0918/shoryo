use super::{FlowKind, Node, Point, Route, length};
type P = (f64, f64);
pub(super) fn normalize(points: &[Point]) -> Result<Vec<Point>, String> {
    let mut clean: Vec<Point> = Vec::with_capacity(points.len());
    for &p in points {
        if clean.last() == Some(&p) {
            continue;
        }
        if let [.., a, b] = clean.as_slice()
            && ((a.0 == b.0 && b.0 == p.0) || (a.1 == b.1 && b.1 == p.1))
        {
            if length(*a, *b) + length(*b, p) != length(*a, p) {
                return Err("route doubles back".into());
            }
            clean.pop();
        }
        clean.push(p);
    }
    if clean.len() < 2 {
        return Err("empty route".into());
    }
    Ok(clean)
}
fn delta(a: P, b: P) -> P {
    (a.0 - b.0, a.1 - b.1)
}
fn dot(a: P, b: P) -> f64 {
    a.0 * b.0 + a.1 * b.1
}
fn float((x, y): Point) -> P {
    (x.into(), y.into())
}
// A capsule is exactly a segment expanded by its radius; a bounding box would reject legal corners.
pub(super) struct Hull {
    points: Vec<P>,
    radius: f64,
}
impl Hull {
    fn edges(&self) -> impl Iterator<Item = (P, P)> + '_ {
        self.points
            .iter()
            .copied()
            .zip(self.points.iter().copied().cycle().skip(1))
    }
    pub(super) fn gap(&self, b: &Self) -> f64 {
        let mut separated = false;
        let mut d = f64::INFINITY;
        for (a, b) in [(self, b), (b, self)] {
            for (p, q) in a.edges() {
                let u = delta(q, p);
                let axis = (-u.1, u.0);
                if b.points.iter().all(|&v| dot(delta(v, p), axis) < 0.) {
                    separated = true;
                }
                for &v in &b.points {
                    let w = delta(v, p);
                    let t = (dot(w, u) / dot(u, u).max(f64::EPSILON)).clamp(0., 1.);
                    let e = (w.0 - u.0 * t, w.1 - u.1 * t);
                    d = d.min(dot(e, e));
                }
            }
        }
        if !separated {
            let parallel = self.points.len() == 2 && b.points.len() == 2 && {
                let u = delta(self.points[1], self.points[0]);
                let v = delta(b.points[1], b.points[0]);
                u.0 * v.1 == u.1 * v.0
            };
            if !parallel {
                d = 0.;
            }
        }
        d.sqrt() - self.radius - b.radius
    }
}
pub(super) fn rect(c: Point, size: Point) -> Hull {
    let (x, y) = float(c);
    let (w, h) = float(size);
    let (w, h) = (w / 2., h / 2.);
    Hull {
        points: vec![
            (x - w, y - h),
            (x + w, y - h),
            (x + w, y + h),
            (x - w, y + h),
        ],
        radius: 0.,
    }
}
fn line(p: &[Point]) -> Hull {
    Hull {
        points: vec![float(p[0]), float(p[1])],
        radius: 0.75,
    }
}
impl Node {
    pub(super) fn hull(&self) -> Hull {
        let mut h = match self.kind {
            FlowKind::Process => rect(self.center, self.size),
            FlowKind::Decision => Hull {
                points: self.ports().map(float).to_vec(),
                radius: 0.,
            },
            FlowKind::Start | FlowKind::End => {
                let (w, h) = self.size;
                let r = w.min(h) / 2;
                let (x, y) = self.center;
                let (dx, dy) = (w / 2 - r, h / 2 - r);
                Hull {
                    points: vec![float((x - dx, y - dy)), float((x + dx, y + dy))],
                    radius: r.into(),
                }
            }
        };
        h.radius += 0.75;
        h
    }
}
impl Route {
    fn head(&self) -> Hull {
        let n = self.points.len();
        let (x, y) = self.points[n - 1];
        let (a, b) = self.points[n - 2];
        let (dx, dy) = ((a - x).signum(), (b - y).signum());
        Hull {
            points: [
                (x, y),
                (x + 8 * dx + 3 * dy, y + 8 * dy - 3 * dx),
                (x + 8 * dx - 3 * dy, y + 8 * dy + 3 * dx),
            ]
            .map(float)
            .to_vec(),
            radius: 0.,
        }
    }
    pub(super) fn distance(&self, h: &Hull) -> f64 {
        self.points
            .windows(2)
            .map(|p| line(p).gap(h))
            .fold(self.head().gap(h), f64::min)
    }
}
pub(super) fn pair(a: &Route, b: &Route) -> Result<usize, String> {
    let mut count = 0;
    for (a, b) in [(a, b), (b, a)] {
        if b.distance(&a.head()) < 4. {
            return Err("arrowhead collision".into());
        }
        if let Some((c, z)) = a.label {
            let h = rect(c, z);
            if b.distance(&h) <= a.distance(&h)
                || b.label.is_some_and(|(p, w)| h.gap(&rect(p, w)) < 4.)
            {
                return Err("ambiguous or overlapping label".into());
            }
        }
    }
    for p in a.points.windows(2) {
        for q in b.points.windows(2) {
            if line(p).gap(&line(q)) >= 4. {
                continue;
            }
            let (v, h) = if p[0].0 == p[1].0 { (p, q) } else { (q, p) };
            let interior = |a: i32, b: i32, x: i32| a.min(b) + 6 <= x && x <= a.max(b) - 6;
            if !interior(v[0].1, v[1].1, h[0].1) || !interior(h[0].0, h[1].0, v[0].0) {
                return Err("shared segment or corner collision".into());
            }
            count += 1;
        }
    }
    Ok(count)
}
pub(super) fn check_route(nodes: &[Node], others: &[Route], r: &Route) -> Result<(), String> {
    let n = r.points.len();
    let label = r.label.map(|(c, z)| rect(c, z));
    for (i, p) in r.points.windows(2).enumerate() {
        if length(p[0], p[1]) < if i + 2 == n { 13 } else { 6 }
            || p[0].0 != p[1].0 && p[0].1 != p[1].1
        {
            return Err("short or diagonal segment".into());
        }
        for node in nodes {
            let hull = node.hull();
            let start = i == 0 && node.index == r.from;
            let end = i + 2 == n && node.index == r.to;
            if start || end {
                let (port, out) = if start { (p[0], p[1]) } else { (p[1], p[0]) };
                if !node.ports().contains(&port)
                    || length(node.center, out) != length(node.center, port) + length(port, out)
                    || (port.0 == node.center.0) != (port.0 == out.0)
                {
                    return Err("invalid port".into());
                }
            } else if hull.gap(&line(p)) < 4. {
                return Err(format!("line enters node {}", node.index + 1));
            }
            if i + 2 == n && !end && hull.gap(&r.head()) < 4.
                || i == 0 && label.as_ref().is_some_and(|l| l.gap(&hull) < 4.)
            {
                return Err(format!("arrowhead or label near node {}", node.index + 1));
            }
        }
        for q in r.points.windows(2).take(i.saturating_sub(1)) {
            if line(p).gap(&line(q)) < 4. || i + 2 == n && r.head().gap(&line(q)) < 4. {
                return Err("self collision".into());
            }
        }
    }
    if let (Some((c, _)), Some(h)) = (r.label, label)
        && (!(4. ..=24.).contains(&r.distance(&h))
            || !r.points.windows(2).any(|p| {
                let (a, b, x) = if p[0].0 == p[1].0 {
                    (p[0].1, p[1].1, c.1)
                } else {
                    (p[0].0, p[1].0, c.0)
                };
                (a.min(b)..=a.max(b)).contains(&x) && line(p).gap(&h) <= 24.
            }))
    {
        return Err("label outside its lane".into());
    }
    for other in others {
        pair(r, other)?;
    }
    Ok(())
}
