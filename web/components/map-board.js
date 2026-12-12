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

function layout(cards, narrow) {
  const count = narrow ? 1 : Math.min(3, cards.length);
  const columns = Array.from({ length: count }, () => []);
  cards.forEach((card, index) => {
    const column = Math.floor((index + .5) * count / cards.length);
    columns[column].push(measure(card));
  });
  const heights = columns.map((col) => col.reduce((sum, box) => sum + box.height + GAP, -GAP));
  const tallest = Math.max(0, ...heights);
  let x = PAD;
  columns.forEach((col, i) => {
    let y = PAD + (tallest - heights[i]) / 2;
    for (const box of col) {
      box.x = x;
      box.y = y;
      y += box.height + GAP;
    }
    x += GAP + Math.max(...col.map((box) => box.width));
  });
  return { boxes: columns.flat(), size: { width: Math.max(1, x + PAD - GAP), height: tallest + 2 * PAD } };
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
    svg("rect", { x, y, width, height: 110, rx: 11 }),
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

function wire(edge, a, b, reverse, size) {
  const { from, to, count } = edge;
  const ax = a.x + a.width / 2, ay = a.y + a.height / 2;
  const bx = b.x + b.width / 2, by = b.y + b.height / 2;
  let d, x, y;
  if (a.x === b.x) {
    const down = ay < by;
    x = ax + (reverse ? (down ? -18 : 18) : 0);
    const start = down ? a.y + a.height : a.y;
    const end = down ? b.y - 3 : b.y + b.height + 3;
    y = (start + end) / 2;
    if (Math.abs(start - end) > GAP + 4) {
      x = down ? a.x - 15 : Math.max(a.x + a.width, b.x + b.width) + 15;
      d = `M${ax} ${start} V${start + (down ? 14 : -14)} H${x} V${end + (down ? -14 : 14)} H${bx} V${end}`;
    } else d = `M${x} ${start} V${end}`;
  } else if (Math.abs(a.x - b.x) > Math.max(a.width, b.width) + GAP + 4) {
    const down = ax < bx;
    y = down ? size.height - 14 : 14;
    x = (ax + bx) / 2;
    d = `M${ax} ${down ? a.y + a.height : a.y} V${y} H${bx} V${down ? b.y + b.height + 3 : b.y - 3}`;
  } else {
    const right = ax < bx;
    const offset = reverse ? (right ? -17 : 17) : 0;
    const start = right ? a.x + a.width : a.x;
    const end = right ? b.x - 3 : b.x + b.width + 3;
    x = (start + end) / 2;
    y = (ay + by) / 2 + offset;
    d = `M${start} ${ay + offset} C${x} ${ay + offset} ${x} ${by + offset} ${end} ${by + offset}`;
  }
  return svg(
    "g",
    { class: "map-edge", "data-map-edge": `${from}->${to}`, "data-from": from, "data-to": to },
    svg("path", { d, "marker-end": "url(#map-arrow)" }),
    svg("circle", { cx: x, cy: y, r: 13 }),
    text(x, y + 4, String(count), "edge-label", "middle"),
  );
}

export function board(map, t, handlers, narrow) {
  const { boxes, size } = layout(map.cards, narrow);
  const at = new Map(boxes.map((box) => [box.card.key, box]));
  const pairs = new Set(map.edges.map((e) => JSON.stringify([e.from, e.to])));
  const content = svg(
    "g",
    { class: "map-content" },
    svg(
      "defs",
      {},
      svg(
        "marker",
        { id: "map-arrow", markerWidth: 8, markerHeight: 8, refX: 7, refY: 4, orient: "auto" },
        svg("path", { d: "M0 0 L8 4 L0 8Z", fill: "var(--muted)" }),
      ),
    ),
    map.edges.map((edge) =>
      wire(edge, at.get(edge.from), at.get(edge.to), pairs.has(JSON.stringify([edge.to, edge.from])), size)
    ),
    boxes.map((box) => drawCard(box, t, handlers)),
  );
  return { content, size, svg: svg("svg", { class: "map", width: "100%", height: "100%" }, content) };
}
