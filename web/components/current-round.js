// The current round's tab: the cards, the provisional list and sending, in that order
// (docs/spec/screen.md, "並び").
import { Component, KeyedList, h } from "../dom.js";
import { inlineCode } from "./formatted-text.js";
import { translator } from "../strings.js";
import { Card } from "./card.js";
import { ProvisionalRow } from "./provisional.js";
import { Fixes } from "./fixes.js";
import { ResultView } from "./result.js";
import { AnswerDrafts } from "./question-parts.js";

class QuestionIndex extends Component {
  redraw() {
    const offset = this.el.scrollTop ?? 0;
    super.redraw();
    this.el.scrollTop = offset;
    const active = this.el.querySelector("[aria-current=true]");
    if (active && active.offsetHeight && this.el.clientHeight) {
      const bounds = this.el.getBoundingClientRect();
      const box = active.getBoundingClientRect();
      if (box.bottom > bounds.bottom) this.el.scrollTop += box.bottom - bounds.bottom;
      else if (box.top < bounds.top) this.el.scrollTop -= bounds.top - box.top;
    }
  }

  draw({ entries, lang, subject, selected, locked }) {
    const t = translator(lang);
    const done = entries.filter(entry => entry.approved).length;
    const progress = t("focus.progress", { done, total: entries.length });
    return h("div", { class: "question-index", hidden: !entries.length },
      h("button", { class: "index-title", "aria-expanded": String(!!this.open),
        onclick: () => { this.open = !this.open; this.redraw(); }, "data-focus": "index-title",
      }, h("strong", {}, subject), h("span", {}, progress)),
      h("div", { class: "index-items" },
        h("div", { class: "index-caption" }, h("strong", {}, subject), h("span", {}, progress)),
        h("progress", { max: entries.length || 1, value: done, "aria-label": progress }),
        entries.map(({ id, text, approved, provisional }, i) => h("button", {
          class: approved ? "approved" : "", "data-select-question": id,
          "aria-current": String(id === selected), "data-focus": `pick-${id}`,
          onclick: () => {
            if (this.open) { this.open = false; this.redraw(); }
            this.emit({ type: "select-question", question: id });
          },
        }, h("span", {}, approved ? "✓" : i + 1), h("span", {},
          provisional ? h("small", { class: "badge" }, t("provisional.title")) : null, inlineCode(text)))),
        locked ? null : h("p", {}, t("focus.instructions"))));
  }
}

const MAX_ROUND_DRAIN_PASSES = 3;

class RecoverableDrafts extends Component {
  draw({ entries, lang }) {
    const t = translator(lang);
    return h("section", { hidden: entries.length === 0 },
      h("h2", {}, t("draft.unsent")),
      entries.map(({ question, kind, text }) => h("label", { class: "note" },
        h("span", {}, inlineCode(question), `: ${t(kind === "note" ? "draft.note" : "draft.answer")}`),
        h("textarea", { rows: 3, value: text, readonly: true }))));
  }
}

class SendBar extends Component {
  draw(bar) {
    const t = translator(bar.lang);
    const status = bar.unstamped > 0
        ? h(
            "button",
            {
              type: "button",
              class: "send-status warn link-like",
              "data-unstamped-count": true,
              title: t("send.go-unstamped"),
              onclick: () => this.emit({ type: "go-unstamped" }),
            },
            t("send.unstamped", { count: bar.unstamped }),
          )
        : h("p", { class: "send-status" }, bar.locked || bar.result ? "" : t("send.ready"));
    return h(
      "div",
      { class: "send-bar" },
      status,
      h(
        "button",
        {
          type: "button",
          class: "btn primary",
          "data-action": "send",
          disabled: bar.locked || bar.unstamped > 0,
          onclick: () => this.emit({ type: "confirm-send" }),
        },
        t(bar.label),
      ),
    );
  }
}

export class CurrentRound {
  hasDirty() {
    return [...this.cards.items.values(), ...this.rows.items.values()].some(component => component.customDraft.dirty.size > 0);
  }
  async flush() {
    for (let pass = 0; pass < MAX_ROUND_DRAIN_PASSES; pass++) {
      for (const component of [...this.cards.items.values(), ...this.rows.items.values()]) {
        if (!await component.customDraft.save()) return false;
      }
      if (!this.hasDirty()) return true;
    }
    return false;
  }
  revealReply(question) {
    (this.cards.items.get(question) ?? this.rows.items.get(question))?.revealReply();
  }

  constructor(emit) {
    this.drafts = new Map();
    const draftsFor = id => {
      if (!this.drafts.has(id)) this.drafts.set(id, new AnswerDrafts(emit));
      return this.drafts.get(id);
    };
    this.empty = h("p", { class: "empty" });
    this.cardBox = h("div", { class: "cards" });
    this.index = new QuestionIndex(emit);
    this.workspace = h("div", { class: "workspace" }, this.index.el, this.cardBox);
    this.rowBox = h("div", { class: "provisional-rows" });
    this.list = h(
      "section",
      { class: "provisional-list", "data-provisional-list": true },
      h(
        "header",
        { class: "list-head" },
        (this.listTitle = h("h2")),
        (this.listHint = h("p", { class: "list-hint" })),
      ),
      this.rowBox,
    );
    this.send = new SendBar(emit);
    this.result = new ResultView(emit);
    this.fixes = new Fixes(emit);
    this.cards = new KeyedList(this.cardBox, id => new Card(emit, { drafts: draftsFor(id) }));
    this.rows = new KeyedList(this.rowBox, id => new ProvisionalRow(emit, { drafts: draftsFor(id) }));
    this.recovery = new RecoverableDrafts(emit);
    this.el = h("div", { class: "current-round" }, this.empty, this.fixes.el, this.result.el, this.workspace, this.list, this.send.el, this.recovery.el);
  }

  /// `round` is null before the first round; `lang` is the screen's language.
  update(round, lang, selected, chatOpen) {
    const t = translator(lang);
    this.empty.textContent = t("current.waiting");
    this.listTitle.textContent = t("provisional.title");
    this.listHint.textContent = t("provisional.hint");
    this.empty.hidden = round !== null;
    this.list.hidden = round === null || round.provisional.length === 0;
    this.fixes.update({ fixes: round?.fixes ?? [], lang });
    this.result.update(round?.result ?? null);
    const human = round?.human ?? [];
    const entries = [...human, ...(round?.provisional ?? [])].map((q, i) => ({
      id: q.id, text: q.text, approved: q.stamp !== null, provisional: i >= human.length,
    }));
    this.workspace.hidden = human.length === 0;
    this.index.update({ entries, lang, subject: round?.subject, selected, locked: round?.send.locked });
    this.cards.update(human.map((q, i) => ({
      key: q.id,
      data: {
        ...q, active: selected === q.id, chatOpen: selected === q.id && chatOpen, number: i + 1, total: entries.length,
        next: selected === q.id && !q.locked && entries.find(e => !e.approved && e.id !== q.id)?.id,
      },
    })));
    this.rows.update((round?.provisional ?? []).map((q) => ({ key: q.id, data: q })));
    const active = new Set([...(round?.human ?? []), ...(round?.provisional ?? [])].map(q => q.id));
    for (const [id, drafts] of this.drafts) {
      if (!active.has(id)) {
        drafts.retire();
        if (drafts.dirty.size === 0) this.drafts.delete(id);
      }
    }
    this.recovery.update({ lang, entries: [...this.drafts.values()]
      .filter(drafts => !drafts.available)
      .flatMap(drafts => [...drafts.dirty].map(([kind, text]) => ({ question: drafts.question.text, kind, text }))) });
    this.send.update(round ? round.send : { round: 0, locked: true, unstamped: 0, label: "send.all", lang });
    this.send.el.hidden = !round?.showSend;
  }
}
