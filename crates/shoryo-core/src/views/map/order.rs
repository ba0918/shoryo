use super::{Column, MapEdge};
use std::collections::HashMap;

/// How many times the columns are re-ordered to reduce crossings.
const ORDERING_SWEEPS: usize = 4;

/// Orders each column by the mean position of its neighbours in the connected columns,
/// sweeping left to right and back, which reduces crossings without an exact solution.
pub(super) fn order_columns(mut columns: Vec<Column>, edges: &[MapEdge]) -> Vec<Column> {
    // Keep the last owning column: an earlier occurrence of a duplicate key must not replace it.
    let mut position: HashMap<String, (usize, usize)> = columns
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
    let mut incoming: HashMap<&str, Vec<&str>> = HashMap::new();
    let mut outgoing: HashMap<&str, Vec<&str>> = HashMap::new();
    for edge in edges {
        incoming.entry(&edge.to).or_default().push(&edge.from);
        outgoing.entry(&edge.from).or_default().push(&edge.to);
    }
    for sweep in 0..ORDERING_SWEEPS {
        let forward = sweep % 2 == 0;
        let neighbours = if forward { &incoming } else { &outgoing };
        let indices: Vec<usize> = if forward {
            (1..columns.len()).collect()
        } else {
            (0..columns.len().saturating_sub(1)).rev().collect()
        };
        for index in indices {
            let mut keyed: Vec<(f64, usize, String)> = std::mem::take(&mut columns[index].nodes)
                .into_iter()
                .enumerate()
                .map(|(row, key)| {
                    let (sum, count) = neighbours
                        .get(key.as_str())
                        .into_iter()
                        .flat_map(|keys| keys.iter())
                        .filter_map(|other| position.get(*other).map(|(_, row)| *row))
                        .fold((0_usize, 0_usize), |(sum, count), row| {
                            (sum + row, count + 1)
                        });
                    let centre = if count == 0 {
                        row as f64
                    } else {
                        sum as f64 / count as f64
                    };
                    (centre, row, key)
                })
                .collect();
            keyed.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
            columns[index].nodes = keyed.into_iter().map(|(_, _, key)| key).collect();
            for (row, key) in columns[index].nodes.iter().enumerate() {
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
