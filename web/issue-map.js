import { translator } from "./strings.js";

export const initialMap = { scope: "root", expanded: [], selected: null, mode: "detail" };

function hierarchy(view) {
  const t = translator(view.lang);
  const round = view.topic.rounds.at(-1);
  const assignments = new Map(Object.entries(round?.question_groups ?? {}));
  const nodes = new Map();
  function group(key, label, parent) {
    nodes.set(key, { key, label, parent, kind: "group", children: [], items: [], rejected: [] });
  }
  group("root", t("map.all"), null);
  for (const { id, title, parent } of round?.groups ?? []) {
    group(`g:${id}`, title, parent == null ? "root" : `g:${parent}`);
  }
  const owner = (item) =>
    assignments.has(item.question_id) ? `g:${assignments.get(item.question_id)}` : `round:${item.round}`;
  const used = new Set(view.map.nodes.map(owner));
  for (const { number, subject } of view.topic.rounds) {
    const key = `round:${number}`;
    if (used.has(key)) group(key, t("map.column", { round: number, subject }), "root");
  }
  for (const node of nodes.values()) {
    if (node.parent) nodes.get(node.parent).children.push(node.key);
  }
  for (const item of view.map.nodes) {
    const parent = owner(item);
    const rejected = item.kind === "rejected";
    if (!nodes.has(parent)) continue;
    if (!rejected) {
      nodes.set(item.key, { ...item, parent, items: [item.key] });
      nodes.get(parent).children.push(item.key);
    }
    for (let group = nodes.get(parent); group; group = nodes.get(group.parent)) {
      if (rejected) group.rejected.push(view.topic.records.rejected[Number(item.key.slice(2))]);
      else group.items.push(item.key);
    }
  }
  return nodes;
}

function ancestors(nodes, key) {
  const path = [];
  for (let current = nodes.get(key); current; current = nodes.get(current.parent)) path.push(current);
  return path.reverse();
}

function dependencies(map, nodes) {
  const pairs = new Map();
  for (const { from, to } of map.edges) {
    if (nodes.has(from) && nodes.has(to)) pairs.set(JSON.stringify([from, to]), { from, to });
  }
  return [...pairs.values()];
}

// Group-level arrows can form cycles even for an acyclic decision history.
function levels(items, edges, mode) {
  const adjacent = new Map();
  for (const { from, to } of edges) {
    const [key, next] = mode === "impact" ? [from, to] : [to, from];
    if (!adjacent.has(key)) adjacent.set(key, []);
    adjacent.get(key).push(next);
  }
  const seen = new Set(items);
  const result = [];
  let frontier = items;
  while (frontier.length) {
    const next = [];
    for (const key of frontier) {
      for (const target of adjacent.get(key) ?? []) {
        if (seen.has(target)) continue;
        seen.add(target);
        next.push(target);
      }
    }
    if (next.length) result.push(next);
    frontier = next;
  }
  return result;
}

function bundles(nodes, scope, edges) {
  const owners = new Map();
  for (const key of scope.children) {
    for (const item of nodes.get(key).items) owners.set(item, key);
  }
  const result = new Map();
  for (const edge of edges) {
    const from = owners.get(edge.from);
    const to = owners.get(edge.to);
    if (!from || !to || from === to) continue;
    const key = JSON.stringify([from, to]);
    const count = (result.get(key)?.count ?? 0) + 1;
    result.set(key, { from, to, count });
  }
  return [...result.values()];
}

export function reconcileMap(view) {
  const nodes = hierarchy(view);
  const chooserRound = view.map.nodes.filter((n) => n.kind === "question").length > 1
    ? view.topic.rounds.at(-1).number
    : null;
  return (state) => {
    if (!nodes.has(state.scope) || (state.mode === "choose" && state.chooserRound !== chooserRound)) return null;
    const visible = key => {
      const path = ancestors(nodes, key);
      const scope = path.findIndex((n) => n.key === state.scope);
      return scope >= 0 && scope < path.length - 1 &&
        path.slice(scope + 1, -1).every((n) => state.expanded.includes(n.key));
    };
    if (state.selected && !visible(state.selected)) return null;
    return { ...state, expanded: state.expanded.filter(visible) };
  };
}

export function moveMap(view, state, event) {
  const key = event.key;
  switch (event.type) {
    case "map-toggle": {
      const nodes = hierarchy(view);
      const inside = (id) => ancestors(nodes, id).some((n) => n.key === key);
      const closing = state.expanded.includes(key);
      const expanded = closing ? state.expanded.filter((id) => !inside(id)) : [...state.expanded, key];
      const hide = closing && state.selected !== key && inside(state.selected);
      return { ...state, expanded, ...(hide ? { selected: null, mode: "detail" } : {}) };
    }
    case "map-reset":
      return { ...initialMap, scope: state.scope };
    case "map-open":
      return { ...initialMap, scope: key };
    case "map-link":
      return { ...initialMap, scope: hierarchy(view).get(key).parent, selected: key, mode: event.mode };
    case "map-mode":
      return {
        ...state,
        mode: event.mode,
        chooserRound: event.mode === "choose" ? view.topic.rounds.at(-1).number : null,
      };
    case "select-node":
      return { ...state, selected: key, mode: "detail" };
  }
}

export function issueMap(view, state, describe) {
  const nodes = hierarchy(view);
  const scope = nodes.get(state.scope) ?? nodes.get("root");
  const chosen = nodes.get(state.selected);
  const edges = dependencies(view.map, nodes);
  const related = chosen && ["path", "impact"].includes(state.mode) ? levels(chosen.items, edges, state.mode) : [];
  const lit = new Set(related.flat());
  const own = new Set(chosen?.items);
  const current = view.map.nodes.filter((n) => n.kind === "question");
  const path = (key) => ancestors(nodes, key).slice(1, -1).map((n) => n.label).join(" › ");
  const link = (key) => {
    const { label, round, kind } = nodes.get(key);
    return { key, label, kind, round, path: path(key) };
  };
  function card(key) {
    const node = nodes.get(key);
    const { label, kind, round, items, children } = node;
    const open = state.expanded.includes(key);
    const relation = items.some((id) => lit.has(id)) && !items.some((id) => own.has(id)) ? state.mode : null;
    const base = { key, label, kind, round, relation, selected: key === chosen?.key };
    if (!children) return { ...base, inReview: node.in_review, reviewMark: node.review_mark, ...describe(node) };
    const decisions = items.filter((id) => nodes.get(id).kind === "decision").length;
    const groups = children.filter((id) => nodes.get(id).kind === "group").length;
    return {
      ...base,
      open,
      decisions,
      groups,
      live: items.length > decisions,
      children: open ? children.map(card) : [],
    };
  }
  const selection = chosen && {
    ...link(chosen.key),
    ...(chosen.children ? { links: chosen.items.map(link), rejected: chosen.rejected } : {
      ...describe(chosen),
      rejected: chosen.kind === "decision"
        ? view.topic.records.rejected.filter((r) => r.question === chosen.question_id)
        : [],
    }),
    levels: related.map((level) => level.map(link)),
  };
  return {
    lang: view.lang,
    mode: state.mode,
    selection,
    expanded: state.expanded.length > 0,
    crumbs: ancestors(nodes, scope.key).map(({ key, label }) => ({ key, label })),
    current: current.map((n) => link(n.key)),
    cards: scope.children.map(card),
    edges: bundles(nodes, scope, edges),
  };
}
