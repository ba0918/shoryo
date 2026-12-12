import { fitLines } from "../measure.js";

const GAP = 58;
const PAD = 22;
const INSET = 10;
const height = (card) => card.kind === "group" ? 150 : 110;

function measure(card) {
  const children = (card.children ?? []).map(measure);
  return {
    card,
    children,
    width: Math.max(244, ...children.map((child) => child.width + INSET * 2)),
    height: height(card) + children.reduce((sum, child) => sum + child.height + INSET, 0),
  };
}

const TRACK = 12;
const labelRadius = (count) => Math.max(13, String(count).length * 5 + 4);

function layout(cards, edges, narrow) {
  const count = narrow ? 1 : Math.min(3, cards.length);
  const columns = Array.from({ length: count }, () => []);
  cards.forEach((card, index) => {
    const column = Math.floor((index + .5) * count / cards.length);
    columns[column].push({ ...measure(card), column, index, left: [], right: [] });
  });
  const boxes = columns.flat();
  const spacing = Math.max(13, ...edges.map((edge) => labelRadius(edge.count))) * 2 + 6;
  const at = new Map(boxes.map((box) => [box.card.key, box]));
  const gaps = Array.from({ length: count + 1 }, () => ({ tracks: [], left: 16, right: 16 }));
  const outside = { top: [], bottom: [] };
  function port(box, side, radius) {
    const gap = gaps[box.column + Number(side === "right")];
    const point = { gap, radius };
    box[side].push(point);
    if (radius) gap[side] = Math.max(gap[side], radius * 2 + 14);
    return point;
  }
  function track(tracks) {
    const lane = {};
    tracks.push(lane);
    return lane;
  }
  const routes = edges.map((edge) => {
    const a = at.get(edge.from), b = at.get(edge.to);
    const same = a.column === b.column;
    const right = same ? a.index < b.index : a.column < b.column;
    const sourceSide = right ? "right" : "left";
    const targetSide = same ? sourceSide : (right ? "left" : "right");
    const start = port(a, sourceSide, labelRadius(edge.count));
    const end = port(b, targetSide, 0);
    const first = track(start.gap.tracks);
    if (start.gap === end.gap) return { edge, start, end, first };
    // A connection skipping a column must leave the card rows before crossing it.
    const bypass = track(a.index + b.index < cards.length ? outside.top : outside.bottom);
    return { edge, start, end, first, bypass, last: track(end.gap.tracks) };
  });
  for (const box of boxes) {
    box.height = Math.max(box.height, spacing * (Math.max(box.left.length, box.right.length) + 1));
  }
  const heights = columns.map((col) => col.reduce((sum, box) => sum + box.height + GAP, -GAP));
  const tallest = Math.max(0, ...heights);
  const top = PAD + outside.top.length * TRACK;
  outside.top.forEach((lane, i) => lane.y = PAD + i * TRACK);
  outside.bottom.forEach((lane, i) => lane.y = top + tallest + (i + 1) * TRACK);
  let x = 0;
  function placeGap(gap, outer) {
    if (!gap.tracks.length) {
      x += outer ? PAD : GAP;
      return;
    }
    x += gap.right;
    gap.tracks.forEach((lane, i) => lane.x = x + i * TRACK);
    x += (gap.tracks.length - 1) * TRACK + gap.left;
  }
  columns.forEach((col, i) => {
    placeGap(gaps[i], i === 0);
    const width = Math.max(...col.map((box) => box.width));
    let y = top + (tallest - heights[i]) / 2;
    for (const box of col) {
      box.x = x;
      box.y = y;
      box.width = width;
      for (const side of [box.left, box.right]) {
        // Opposite banks of the same gap use interleaved rows, even after expansion.
        const offset = (i % 2) * spacing / 2;
        const center = y + box.height / 2 - (side.length - 1) * spacing / 2;
        const first = Math.round((center - offset) / spacing) * spacing + offset;
        side.forEach((point, index) => {
          point.x = side === box.left ? x : x + width;
          point.y = first + index * spacing;
        });
      }
      y += box.height + GAP;
    }
    x += width;
  });
  placeGap(gaps[count], true);
  return { boxes, routes, size: { width: x, height: top + tallest + PAD + outside.bottom.length * TRACK } };
}

function svg(tag, attrs, ...children) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value != null && value !== false) el.setAttribute(name, value === true ? "" : value);
  }
  for (const child of children.flat()) if (child != null) el.append(child);
  return el;
}

function text(x, y, value, cls = "node-meta", anchor = "start") {
  return svg("text", { x, y, class: cls, "text-anchor": anchor }, value);
}

function button(attrs, label, run, handlers, ...content) {
  const el = svg("g", { ...attrs, tabindex: 0, role: "button", "aria-label": label }, ...content);
  el.addEventListener("click", (e) => {
    if (!handlers.dragged()) run(e);
  });
  el.addEventListener("focus", () => handlers.reveal(el));
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      run(e);
    }
  });
  return el;
}

function drawCard(box, t, handlers) {
  const { card, x, y, width, children } = box;
  const { key, label, kind, selected, relation } = card;
  const group = kind === "group";
  const frame = svg("g", { class: `map-card ${kind}` });
  const left = x + 14;
  const right = x + width - 14;
  if (group) frame.append(svg("rect", { class: "group-shell", x, y, width, height: box.height, rx: 12 }));
  const lines = fitLines(label, "node-label", width - 28, 2);
  const count = (name, count) => t(`map.${name}${count === 1 ? "" : "s"}`, { count });
  const main = button(
    {
      class: `map-node ${kind}${selected ? " selected" : ""}`,
      "data-map-node": key,
      "data-focus": `map-node-${key}`,
      "data-selected": selected,
      "data-relation": relation,
    },
    label,
    (e) => handlers.select(card, e),
    handlers,
    svg("rect", { x, y, width, height: group ? 110 : box.height, rx: 11 }),
    text(left, y + 22, group ? "◇" : `R${card.round}`),
    card.live || kind === "question"
      ? text(right, y + 22, `● ${t(group ? "map.live" : "map.current")}`, "live", "end")
      : null,
    lines.map((line, i) => text(left, y + 46 + 18 * i, line, "node-label")),
    group ? text(left, y + 85, `${count("group", card.groups)} · ${count("decision", card.decisions)}`) : null,
    relation ? text(left, y + 102, t(`map.related-${relation}`), "node-relation") : null,
  );
  for (
    const [active, name, value, pos] of [
      [card.inReview, "in-review", "in-review", 82],
      [card.reviewMark, "review", "premise-changed", 100],
    ]
  ) {
    if (active) {
      main.append(
        svg("text", {
          x: right,
          y: y + pos,
          "text-anchor": "end",
          class: `node-mark ${name === "review" ? "recheck" : "review"}`,
          "data-mark": name,
        }, t(`map.${value}`)),
      );
    }
  }
  frame.append(main);
  if (!group) {
    handlers.hover(main, card);
    return frame;
  }
  const toggle = t(card.open ? "map.collapse" : "map.expand");
  const open = t("map.open");
  const action = (name, start, title, caption) =>
    button(
      {
        class: "group-action",
        [`data-${name}`]: key,
        "data-focus": `${name}-${key}`,
        "aria-expanded": name === "toggle" ? String(card.open) : null,
      },
      `${title} · ${label}`,
      () => handlers.emit({ type: `map-${name}`, key }),
      handlers,
      svg("rect", { x: start, y: y + 110, width: width / 2, height: 40, rx: 8 }),
      text(start + width / 4, y + 135, caption, "action-label", "middle"),
    );
  frame.append(
    action("toggle", x, toggle, `${card.open ? "−" : "＋"} ${toggle}`),
    action("open", x + width / 2, open, `${open} ↗`),
  );
  let top = y + height(card);
  for (const child of children) {
    frame.append(drawCard({ ...child, x: x + INSET, y: top, width: width - INSET * 2 }, t, handlers));
    top += child.height + INSET;
  }
  return frame;
}

function wire({ edge, start, end, first, bypass, last }) {
  const { from, to, count } = edge;
  const x = start.x + Math.sign(first.x - start.x) * (start.radius + 6);
  const y = start.y;
  const target = end.x + Math.sign((last ?? first).x - end.x) * 3;
  const cross = bypass ? `V${bypass.y} H${last.x}` : "";
  const d = `M${start.x} ${y} H${first.x} ${cross} V${end.y} H${target}`;
  return svg(
    "g",
    { class: "map-edge", "data-map-edge": `${from}->${to}`, "data-from": from, "data-to": to },
    svg("path", { d, "marker-end": "url(#map-arrow)" }),
    svg("path", { d, class: "edge-hit" }),
    svg("circle", { cx: x, cy: y, r: start.radius }),
    text(x, y + 4, String(count), "edge-label", "middle"),
  );
}

function highlightConnections(content, selection) {
  const cards = new Map([...content.querySelectorAll(":scope > .map-card > .map-node")]
    .map((node) => [node.dataset.mapNode, node]));
  const edges = [...content.querySelectorAll(".map-edge")];
  const pinned = cards.get(selection?.key);
  let active;
  function paint(target) {
    if (target === active) return;
    active = target;
    const key = target?.dataset.mapNode;
    const roles = new Map();
    for (const edge of edges) {
      const { from, to } = edge.dataset;
      let direction;
      if (edge === target) {
        roles.set(from, "in");
        roles.set(to, "out");
        direction = "out";
      } else if (key === to || key === from) {
        direction = key === to ? "in" : "out";
        const peer = key === to ? from : to;
        roles.set(peer, roles.has(peer) ? "both" : direction);
      }
      if (direction) edge.dataset.direction = direction;
      else delete edge.dataset.direction;
    }
    content.classList.toggle("tracing", roles.size > 0);
    for (const [id, node] of cards) {
      if (roles.has(id)) node.dataset.peer = roles.get(id);
      else delete node.dataset.peer;
    }
  }

  if (pinned) return paint(pinned);
  function connectionAt(el) {
    const area = el.closest(".map-card, .map-edge");
    if (area?.parentNode !== content) return null;
    return area.matches(".map-edge") ? area : area.querySelector(".map-node");
  }
  content.addEventListener("pointerover", (event) => {
    if (event.pointerType !== "touch") paint(connectionAt(event.target));
  });
  content.addEventListener("pointerleave", () => paint(null));
  content.addEventListener("focusin", ({ target }) => {
    if (target.matches(":focus-visible")) paint(connectionAt(target));
  });
  content.addEventListener("focusout", () => paint(null));
}

export function board(map, t, handlers, narrow) {
  const { boxes, routes, size } = layout(map.cards, map.edges, narrow);
  const content = svg(
    "g",
    { class: "map-content" },
    svg(
      "defs",
      {},
      svg("linearGradient", { id: "map-both" },
        svg("stop", { offset: "50%", "stop-color": "var(--premise)" }),
        svg("stop", { offset: "50%", "stop-color": "var(--dependent)" })),
      ...[["map-arrow", "--muted"], ["map-in", "--premise"], ["map-out", "--dependent"]].map(([id, color]) => svg(
        "marker",
        { id, markerUnits: "userSpaceOnUse", markerWidth: 12, markerHeight: 12, refX: 11, refY: 6, orient: "auto" },
        svg("path", { d: "M0 0 L12 6 L0 12Z", fill: `var(${color})` }),
      )),
    ),
    routes.map(wire),
    boxes.map((box) => drawCard(box, t, handlers)),
  );
  if (map.edges.length && map.mode === "detail") highlightConnections(content, map.selection);
  return { content, size, svg: svg("svg", { class: "map", width: "100%", height: "100%" }, content) };
}
