import { Component, h } from "../dom.js";
import { clamp, PanZoom, wheelHintKey } from "../pan-zoom.js";
import { translator } from "../strings.js";
import { board } from "./map-board.js";
import { inlineCode } from "./formatted-text.js";
import { zoomControls } from "./diagram-controls.js";
import { reviewControls } from "./decision-item.js";

const title = (node) => node.kind === "question" ? inlineCode(node.label) : node.label;

function details(node, t) {
  const detail = node.detail;
  return [
    detail.text ? h("p", {}, inlineCode(detail.text)) : null,
    node.kind === "decision" && detail.question
      ? h("p", {}, h("span", { class: "meta-label" }, t("map.question")), " ", inlineCode(detail.question))
      : null,
    detail.answer ? h("p", {}, h("span", { class: "meta-label" }, t("map.answer-then")), " ", detail.answer) : null,
  ];
}

function inspector(map, t, emit) {
  const node = map.selection;
  const choose = map.mode === "choose";
  if (!choose && !node) return null;
  const button = (action, label, event, attrs = {}) =>
    h("button", {
      type: "button",
      class: "btn small",
      "data-action": action,
      ...attrs,
      onclick: () => emit(event),
    }, label);
  const location = (item) => [item.path, item.round ? `R${item.round}` : ""].filter(Boolean).join(" · ");
  const link = (item) =>
    button("map-link", [h("small", {}, location(item)), h("span", {}, title(item), " ↗")], {
      type: "map-link",
      key: item.key,
      mode: choose ? "path" : "detail",
    }, { class: "map-link", "data-link": item.key, "data-focus": `link-${item.key}` });
  const panel = h(
    "aside",
    {
      class: "map-details",
      "data-map-selection": true,
      "data-focus-scope": "map-details",
      "aria-label": choose ? t("map.choose") : node.label,
    },
    h(
      "div",
      { class: "map-detail-head" },
      h("small", {}, choose ? "" : location(node)),
      button("close-details", t("dialog.close"), { type: "select-node", key: null }),
    ),
    h("h2", { class: "details-title" }, choose ? t("map.choose") : title(node)),
  );
  if (choose) {
    panel.append(...map.current.map(link));
    return panel;
  }
  panel.append(
    h(
      "div",
      { class: "seg-group" },
      ["detail", "path", "impact"].map((mode) =>
        button(mode === "path" ? "show-path" : mode, t(`map.${mode}`), { type: "map-mode", mode }, {
          class: `seg${map.mode === mode ? " on" : ""}`,
          "aria-pressed": String(map.mode === mode),
        })
      ),
    ),
  );
  if (map.mode === "detail") {
    if (node.links) {
      panel.append(button("open-group", t("map.open"), { type: "map-open", key: node.key }), ...node.links.map(link));
    } else panel.append(...details(node, t).filter(Boolean));
    for (const rejected of node.rejected) {
      panel.append(
        h("p", { class: "map-rejected" }, h("b", {}, rejected.text), " · ", t("map.rejected-because", rejected)),
      );
    }
  } else {
    if (!node.levels.length) panel.append(h("p", {}, t(`map.empty-${map.mode}`)));
    else if (map.mode === "impact") panel.append(h("p", {}, t("map.candidates")));
    node.levels.forEach((level, i) =>
      panel.append(
        h(
          "section",
          { "data-level": i + 1 },
          h("h3", {}, t(`map.${i ? "indirect" : "direct"}-${map.mode}`, { steps: i + 1 }), ` · ${level.length}`),
          level.map(link),
        ),
      )
    );
  }
  if (node.jump || node.review) {
    panel.append(
      h(
        "div",
        { class: "details-actions" },
        node.jump ? button("jump", t("map.go-to-question"), { type: "jump", target: node.jump }) : null,
        reviewControls(node.review, emit),
      ),
    );
  }
  return panel;
}

export class MapTab extends Component {
  constructor(emit) {
    super(emit);
    this.hover = h("div", { class: "map-hover", "data-map-hover": true, role: "tooltip", hidden: true });
    document.body.append(this.hover);
    this.narrow = matchMedia("(max-width: 820px)");
    this.narrow.addEventListener("change", () => {
      if (this.data) this.redraw();
    });
    window.addEventListener("resize", () => {
      this.hover.hidden = true;
      if (this.data?.visible && this.centered) this.center();
    });
    window.addEventListener("scroll", () => {
      this.hover.hidden = true;
    }, { passive: true });
  }

  position() {
    return this.zoom ? { ...this.zoom.view } : null;
  }

  focusCard(key) {
    const card = key && this.wrap.querySelector(`[data-map-node="${CSS.escape(key)}"]`);
    (card || this.el.querySelector("[data-action=map-now]"))?.focus({ preventScroll: true });
  }

  focusStart() {
    this.el.querySelector("[aria-current=location]")?.focus({ preventScroll: true });
  }

  focusDetails() {
    const selected = this.wrap.querySelector("[data-selected]");
    if (selected) this.zoom.reveal(selected);
    this.details?.querySelector("button")?.focus({ preventScroll: true });
  }

  redraw() {
    const scroll = this.details?.scrollTop;
    const previous = this.details?.getAttribute("aria-label");
    super.redraw();
    if (this.details && previous === this.details.getAttribute("aria-label")) this.details.scrollTop = scroll;
    this.centered = !this.data.view;
    if (this.data.visible && this.centered) this.center();
  }

  center() {
    const x = Math.max(0, (this.wrap.clientWidth - this.size.width) / 2);
    const y = Math.max(0, (this.wrap.clientHeight - this.size.height) / 2);
    this.zoom.set({ x, y, k: 1 });
    const focused = document.activeElement;
    if (this.wrap.contains(focused)) this.zoom.reveal(focused);
  }

  draw(map) {
    const t = translator(map.lang);
    this.hover.hidden = true;
    const view = map.view ?? { x: 0, y: 0, k: 1 };
    const drawing = board(map, t, {
      emit: this.emit,
      dragged: () => this.zoom.dragged,
      reveal: (el) => this.zoom.reveal(el),
      select: (card, event) => {
        const unchanged = card.selected && map.mode === "detail";
        if (unchanged) this.focusDetails();
        else this.emit({ type: "select-node", key: card.key });
        if (event.type === "click" && card.kind === "group") this.awaitSecondClick(event, card.key, unchanged);
      },
      hover: (el, card) => this.attachHover(el, card, t),
    }, this.narrow.matches);
    this.size = drawing.size;
    this.content = drawing.content;
    this.wrap = h("div", { class: "map-wrap", "data-map": true }, drawing.svg);
    this.zoom = new PanZoom(this.wrap, view, (next, commit) => this.apply(next, commit), { hint: t(wheelHintKey()) });
    this.controls = zoomControls({
      lang: map.lang,
      scale: view.k,
      prefix: "map",
      out: () => this.zoom.zoomBy(1 / 1.25),
      whole: () => this.zoom.fit(this.size, 1.5),
      into: () => this.zoom.zoomBy(1.25),
    });
    this.apply(view);
    this.details = inspector(map, t, this.emit);
    this.wrap.inert = this.narrow.matches && !!this.details;
    return h(
      "div",
      { class: "map-tab" },
      h(
        "div",
        { class: "map-toolbar" },
        h(
          "nav",
          { class: "map-crumbs" },
          map.crumbs.map(({ key, label }, i) => [
            i ? " › " : null,
            i === map.crumbs.length - 1 ? h("b", { tabindex: -1, "aria-current": "location", "data-focus": `location-${key}` }, label) : h("button", {
              class: "link",
              "data-crumb": key,
              "data-focus": `crumb-${key}`,
              onclick: () => this.emit({ type: "map-open", key }),
            }, label),
          ]),
        ),
        h("button", {
          class: "btn small",
          disabled: !map.current.length,
          "data-action": "map-now",
          onclick: () =>
            this.emit(
              map.current.length === 1
                ? { type: "map-link", key: map.current[0].key, mode: "path" }
                : { type: "map-mode", mode: "choose" },
            ),
        }, t("map.now")),
        h("button", {
          class: "btn quiet small",
          disabled: !map.expanded,
          "data-action": "collapse-all",
          onclick: () => this.emit({ type: "map-reset" }),
        }, t("map.reset")),
        this.controls.el,
      ),
      h("div", { class: "map-body" }, this.wrap, this.details),
      h("span", { class: "map-hint" }, t("map.legend")),
    );
  }

  awaitSecondClick(first, key, unchanged) {
    // Selection can replace the SVG or leave it intact; the inspector can cover the second click.
    this.el.addEventListener("click", (event) => {
      if (
        !event.detail || event.timeStamp - first.timeStamp > 500 ||
        Math.hypot(event.clientX - first.clientX, event.clientY - first.clientY) > 5
      ) return;
      event.stopPropagation();
      this.emit({ type: "map-open", key, alreadyRemembered: !unchanged });
    }, { capture: true, once: true });
  }

  attachHover(el, node, t) {
    const show = () => {
      if (node.selected || this.zoom.panning || this.details) return;
      const box = this.hover;
      box.replaceChildren(h("p", { class: "details-title" }, title(node)), ...details(node, t).filter(Boolean));
      box.hidden = false;
      const anchor = el.getBoundingClientRect();
      const top = document.querySelector(".topbar").getBoundingClientRect().bottom + 8;
      box.style.maxHeight = `${window.innerHeight - top - 8}px`;
      const left = anchor.right + box.offsetWidth + 16 < window.innerWidth
        ? anchor.right + 8
        : anchor.left - box.offsetWidth - 8;
      box.style.left = `${clamp(left, 8, window.innerWidth - box.offsetWidth - 8)}px`;
      box.style.top = `${clamp(anchor.top, top, window.innerHeight - box.offsetHeight - 8)}px`;
    };
    el.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "mouse") show();
    });
    el.addEventListener("focus", show);
    for (const name of ["blur", "pointerleave"]) {
      el.addEventListener(name, () => {
        this.hover.hidden = true;
      });
    }
  }

  apply(view, commit) {
    this.controls.setScale(view.k);
    this.content.setAttribute("transform", `translate(${view.x} ${view.y}) scale(${view.k})`);
    this.hover.hidden = true;
    if (commit) {
      this.centered = false;
      this.emit({ type: "map-view", view: { ...view } });
    }
  }
}
