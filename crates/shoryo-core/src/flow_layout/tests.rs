use super::*;
use serde_json::json;
fn graph(labels: &[usize], links: &[(usize, usize, usize)], path: &[usize]) -> crate::Part {
    let id = |i: usize| format!("step_{i}");
    let nodes = labels
        .iter()
        .enumerate()
        .map(|(i, &n)| json!({"kind":"process","id":id(i),"label":"処".repeat(n)}))
        .collect::<Vec<_>>();
    let edges = links
        .iter()
        .map(|&(a, b, n)| {
            let mut edge = json!({"from":id(a),"to":id(b)});
            if n > 0 {
                edge["label"] = json!({"text":"条".repeat(n)});
            }
            edge
        })
        .collect::<Vec<_>>();
    serde_json::from_value(json!({"type":"flow","role":"proposal","title":"案","layout":"auto","nodes":nodes,"edges":edges,"main_path":path.iter().copied().map(id).collect::<Vec<_>>() })).unwrap()
}
#[test]
fn generated_routes_keep_the_trunk_and_minimize_turns() {
    for (part, max) in [
        (
            graph(
                &[4, 18, 18, 8, 10],
                &[
                    (0, 1, 2),
                    (0, 2, 8),
                    (0, 3, 10),
                    (1, 3, 10),
                    (1, 2, 11),
                    (2, 3, 10),
                    (3, 4, 7),
                ],
                &[0, 2, 3, 4],
            ),
            4,
        ),
        (
            graph(
                &[6, 7, 7, 7, 7],
                &[(0, 1, 0), (1, 2, 0), (0, 3, 0), (3, 4, 0)],
                &[0, 1, 2],
            ),
            1,
        ),
    ] {
        let pages = layout(&part, None).unwrap();
        assert_eq!(pages.len(), 1);
        let s = &pages[0][0].score;
        assert_eq!((s.folds, s.turns, s.crossings), (0, 0, 0));
        assert!(s.bends <= max);
    }
}
#[test]
fn long_trunk_snakes_and_dense_search_is_bounded() {
    let path = (0..32).collect::<Vec<_>>();
    let mut links = (0..31).map(|i| (i, i + 1, 0)).collect::<Vec<_>>();
    let long = graph(&[156; 32], &links, &path);
    assert!(layout(&long, None).unwrap()[0][0].score.folds > 0);
    links.push((31, 0, 2));
    links.extend((0..32).map(|i| (i, (i + 16) % 32, 2)));
    let dense = graph(&[1; 32], &links, &path);
    let Part::Flow {
        nodes,
        edges,
        main_path,
        ..
    } = &dense
    else {
        unreachable!()
    };
    let groups = groups(nodes, edges, main_path.as_deref(), None).unwrap();
    let sizes = dimensions(nodes, edges);
    let run = || search::place(&groups[0], nodes, &sizes, false).unwrap_err();
    let failure = run();
    assert!((1..=32).contains(&failure.attempts));
    assert_eq!(run(), failure);
}

#[test]
fn five_connections_identify_the_overloaded_node() {
    let links = [(0, 1, 0), (0, 2, 0), (3, 0, 0), (4, 0, 0), (0, 5, 0)];
    let err = layout(&graph(&[1; 6], &links, &[0, 1]), None).unwrap_err();
    assert!(err.contains("step_0"), "{err}");
}

#[test]
fn only_straight_interior_crossings_are_legal() {
    let line = route(&[(0, 100), (200, 100)]);
    for path in [
        vec![(50, 100), (260, 100)],
        vec![(100, 0), (100, 100), (250, 100)],
        vec![(100, 0), (100, 105)],
        vec![(198, 0), (198, 200)],
    ] {
        assert!(pair(&line, &route(&path)).is_err());
    }
    assert_eq!(pair(&line, &route(&[(100, 0), (100, 200)])), Ok(1));
}

#[test]
fn one_crossing_passes_for_three_edges_with_an_aligned_trunk() {
    let nodes = [(400, 100), (400, 600), (100, 300), (700, 300), (400, 900)]
        .into_iter()
        .enumerate()
        .map(|(index, center)| Node {
            index,
            center,
            size: (120, 80),
            kind: FlowKind::Process,
            column: 0,
        })
        .collect::<Vec<_>>();
    let routes = [
        route(&[(400, 140), (400, 560)]),
        Route {
            index: 1,
            from: 2,
            to: 3,
            ..route(&[(160, 300), (640, 300)])
        },
        Route {
            index: 2,
            from: 1,
            to: 4,
            ..route(&[(400, 640), (400, 860)])
        },
    ];
    for (i, r) in routes.iter().enumerate() {
        check_route(&nodes, &routes[..i], r).unwrap();
    }
    assert_eq!(
        score(&nodes, &routes, &[0, 1, 4], true).unwrap().crossings,
        1
    );
    assert!(score(&nodes, &routes[..2], &[0, 1], true).is_err());
}
fn route(p: &[(i32, i32)]) -> Route {
    Route {
        index: 0,
        from: 0,
        to: 1,
        points: p.to_vec(),
        label: None,
    }
}
#[test]
fn four_units_between_visible_edges() {
    let a = rect((0, 0), (20, 20));
    assert_eq!(a.gap(&rect((24, 0), (20, 20))), 4.);
    assert!(a.gap(&rect((24, 0), (21, 20))) < 4.);
    let mut r = route(&[(0, 0), (0, 200)]);
    r.label = Some(((3, 80), (20, 20)));
    assert!(check_route(&[], &[], &r).is_err());
}

#[test]
fn redundant_points_do_not_hide_an_overlap_or_create_a_corner() {
    let clean = normalize(&[(0, 0), (0, 5), (0, 5), (0, 100)]).unwrap();
    assert_eq!(clean, [(0, 0), (0, 100)]);
    assert!(normalize(&[(0, 0), (0, 100), (0, 10)]).is_err());
}

#[test]
fn a_route_must_keep_clear_of_unrelated_shapes_and_text() {
    for kind in [FlowKind::Decision, FlowKind::Start, FlowKind::Process] {
        let n = Node {
            index: 2,
            center: (100, 100),
            size: (120, 80),
            kind,
            column: 0,
        };
        let mut r = route(&[(0, 100), (200, 100)]);
        assert!(check_route(std::slice::from_ref(&n), &[], &r).is_err());
        r.points = vec![(0, 150), (200, 150)];
        check_route(std::slice::from_ref(&n), &[], &r).unwrap();
        r.label = Some(((100, 132), (32, 20)));
        assert!(check_route(&[n], &[], &r).is_err());
    }
}

fn fixed(
    positions: &[(i32, i32)],
    paths: &[&[(i32, i32)]],
    trunk: &[usize],
) -> Result<Score, String> {
    let nodes: Vec<_> = positions
        .iter()
        .enumerate()
        .map(|(index, &center)| Node {
            index,
            center,
            size: (240, 80),
            kind: FlowKind::Process,
            column: 0,
        })
        .collect();
    let pairs = if paths.len() == 4 {
        vec![(0, 1), (1, 2), (0, 3), (3, 4)]
    } else {
        vec![(0, 1), (0, 2), (0, 3), (1, 3), (1, 2), (2, 3), (3, 4)]
    };
    let mut routes = vec![];
    for (index, (&path, (from, to))) in paths.iter().zip(pairs).enumerate() {
        let mut r = Route {
            index,
            from,
            to,
            ..route(path)
        };
        if paths.len() == 7 {
            let w = [2, 8, 10, 10, 11, 10, 7][index] * 16;
            let s = path.windows(2).max_by_key(|s| length(s[0], s[1])).unwrap();
            let (x, y) = mid(s[0], s[1]);
            let y = if x == 800 && y == 900 { 750 } else { y };
            r.label = Some((
                if s[0].0 == s[1].0 {
                    (x + 8 + w / 2, y)
                } else {
                    (x, y - 19)
                },
                (w, 22),
            ));
        }
        check_route(&nodes, &routes, &r)?;
        routes.push(r);
    }
    score(&nodes, &routes, trunk, true)
}
#[test]
fn trunk_turns_fail_even_without_collisions() {
    let a = fixed(
        &[
            (1200, 100),
            (1200, 500),
            (1200, 900),
            (1200, 1300),
            (1200, 1700),
        ],
        &[
            &[(1200, 140), (1200, 460)],
            &[(1080, 100), (500, 100), (500, 900), (1080, 900)],
            &[(1320, 100), (1800, 100), (1800, 1300), (1320, 1300)],
            &[(1080, 500), (800, 500), (800, 1300), (1080, 1300)],
            &[(1200, 540), (1200, 860)],
            &[(1200, 940), (1200, 1260)],
            &[(1200, 1340), (1200, 1660)],
        ],
        &[0, 2, 3, 4],
    );
    let b = fixed(
        &[
            (1000, 100),
            (300, 600),
            (1000, 600),
            (1700, 600),
            (1000, 1400),
        ],
        &[
            &[(880, 100), (300, 100), (300, 560)],
            &[(1000, 140), (1000, 560)],
            &[(1120, 100), (1700, 100), (1700, 560)],
            &[(300, 640), (300, 1000), (1700, 1000), (1700, 640)],
            &[(420, 600), (880, 600)],
            &[(1120, 600), (1580, 600)],
            &[(1820, 600), (2100, 600), (2100, 1400), (1120, 1400)],
        ],
        &[0, 2, 3, 4],
    );
    for result in [a, b] {
        assert!(
            result.as_ref().unwrap_err().contains("main_path"),
            "{result:?}"
        );
    }
}
#[test]
fn aligned_merge_and_branch_pass() {
    let c = fixed(
        &[
            (1000, 100),
            (300, 600),
            (1000, 600),
            (1000, 1100),
            (1000, 1600),
        ],
        &[
            &[(880, 100), (300, 100), (300, 560)],
            &[(1000, 140), (1000, 560)],
            &[(1120, 100), (1500, 100), (1500, 1100), (1120, 1100)],
            &[(300, 640), (300, 1100), (880, 1100)],
            &[(420, 600), (880, 600)],
            &[(1000, 640), (1000, 1060)],
            &[(1000, 1140), (1000, 1560)],
        ],
        &[0, 2, 3, 4],
    )
    .unwrap();
    let d = fixed(
        &[(300, 100), (300, 500), (300, 900), (900, 500), (900, 900)],
        &[
            &[(300, 140), (300, 460)],
            &[(300, 540), (300, 860)],
            &[(420, 100), (900, 100), (900, 460)],
            &[(900, 540), (900, 860)],
        ],
        &[0, 1, 2],
    )
    .unwrap();
    assert_eq!((c.crossings, c.bends, d.crossings, d.bends), (0, 4, 0, 1));
}
