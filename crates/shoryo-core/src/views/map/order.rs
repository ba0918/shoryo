use super::{Column, MapEdge};
use std::collections::HashMap;

/// How many times the columns are re-ordered to reduce crossings.
const ORDERING_SWEEPS: usize = 4;
type Positions = HashMap<String, (usize, usize)>;
type Neighbours<'a> = HashMap<&'a str, Vec<&'a str>>;

/// Orders each column by the mean position of its neighbours in the connected columns,
/// sweeping left to right and back, which reduces crossings without an exact solution.
pub(super) fn order_columns(mut columns: Vec<Column>, edges: &[MapEdge]) -> Vec<Column> {
    // Keep the last owning column: an earlier occurrence of a duplicate key must not replace it.
    let mut position: Positions = columns
        .iter()
        .enumerate()
        .flat_map(|(column, value)| {
            value
                .nodes
                .iter()
                .enumerate()
                .map(move |(row, key)| (key.clone(), (column, row)))
        })
        .collect();
    let mut incoming = Neighbours::new();
    let mut outgoing = Neighbours::new();
    for edge in edges {
        incoming.entry(&edge.to).or_default().push(&edge.from);
        outgoing.entry(&edge.from).or_default().push(&edge.to);
    }
    let mut keyed = Vec::new();
    for sweep in 0..ORDERING_SWEEPS {
        let forward = sweep % 2 == 0;
        let neighbours = if forward { &incoming } else { &outgoing };
        for step in 1..columns.len() {
            let index = if forward {
                step
            } else {
                columns.len() - 1 - step
            };
            let nodes = &mut columns[index].nodes;
            for (row, key) in nodes.drain(..).enumerate() {
                let centre = neighbour_centre(&key, neighbours, &position).unwrap_or(row as f64);
                keyed.push((centre, row, key));
            }
            keyed.sort_unstable_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
            nodes.extend(keyed.drain(..).map(|(_, _, key)| key));
            for (row, key) in nodes.iter().enumerate() {
                if let Some((column, previous_row)) = position.get_mut(key)
                    && *column == index
                {
                    *previous_row = row;
                }
            }
        }
    }
    columns
}

fn neighbour_centre(key: &str, neighbours: &Neighbours<'_>, positions: &Positions) -> Option<f64> {
    let mut sum = 0;
    let mut count = 0usize;
    for neighbour in neighbours.get(key)? {
        if let Some((_, row)) = positions.get(*neighbour) {
            sum += row;
            count += 1;
        }
    }
    (count > 0).then(|| sum as f64 / count as f64)
}
