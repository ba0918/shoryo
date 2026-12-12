// A human question's card: folded at first, opened to the prerequisites, background and
// option details (docs/spec/screen.md, "たたんだカード"). The question, its options with the
// consequence, the note and the stamp share the answer pane. History keeps its inline thread.
import { Component, h } from "../dom.js";
import { inlineCode } from "./formatted-text.js";
import { translator } from "../strings.js";
import {
  chainLine,
  consequence,
  deferSwitch,
  details,
  noRecommendation,
  noteField,
  optionList,
  pastAnswer,
  pastMarks,
} from "./question-parts.js";
import { QuestionComponent } from "./question-component.js";

class RoundActions extends Component {
  draw(navigation) {
    if (!navigation) return h("div", { hidden: true });
    const t = translator(navigation.lang);
    if (!navigation.remaining) return h("button", {
      type: "button", class: "btn primary", "data-action": "send",
      onclick: () => this.emit({ type: "confirm-send" }),
    }, t("send.all"));
    return h("div", { class: "round-actions" },
      h("button", {
        type: "button", class: "send-status warn link-like", "data-unstamped-count": true,
        title: t("send.go-unstamped"), onclick: () => this.emit({ type: "go-unstamped" }),
      }, t("send.unstamped", { count: navigation.remaining })),
      navigation.next ? h("button", {
        type: "button", class: "btn", "data-action": "next-question",
        onclick: () => this.emit({ type: "select-question", question: navigation.next }),
      }, t("focus.next"), " →") : null);
  }
}

export class Card extends QuestionComponent {
  actions = new RoundActions(this.emit);

  update({ navigation, ...data }) {
    this.actions.update(navigation);
    if (data.stamp) {
      this.approved = true;
      this.changed = false;
    }
    else if (this.approved) {
      this.changed = this.data && ["method", "selected", "free_text", "deferred"].some(key => this.data[key] !== data[key]);
      this.approved = false;
    }
    const result = super.update(data);
    const message = this.el.querySelector(".approval-message");
    const notice = this.changed ? translator(data.lang)("focus.changed") : "";
    if (message && message.textContent !== notice) message.textContent = notice;
    return result;
  }

  redraw() {
    const previous = this.el.querySelector?.(".exchanges");
    if (previous?.clientHeight) {
      this.historyOffset = previous.scrollTop;
      this.atEnd = previous.scrollHeight - previous.scrollTop - previous.clientHeight < 8;
    }
    super.redraw();
    const history = this.el.querySelector(".chat-pane .exchanges");
    if (history) history.scrollTop = this.atEnd === false ? this.historyOffset : history.scrollHeight;
  }

  draw(question) {
    const t = translator(question.lang);
    this.codeParts.begin();
    this.diagramParts.begin();
    const chat = !this.past && (!question.locked || question.asks.length > 0);
    const toggle = open => h("button", {
      type: "button", class: "btn chat-control", "data-action": open ? "open-chat" : "close-chat",
      onclick: () => this.emit({ type: "chat", open }),
    }, open ? t("focus.chat") : t("focus.close"));
    const thread = this.threadFor(question);
    const mode = (action, label) => h("button", {
      type: "button", class: "btn chat-control", "data-action": action,
      onclick: () => this.emit({ type: action }),
    }, t(label));
    const content = h(
      "div",
      {
        class: `card${this.open ? " open" : ""}${question.landed ? " landed" : ""}${this.past ? " past" : ""}`,
      },
      this.past ? null : h("div", { class: "question-meta" },
        t("focus.question", { number: question.number, total: question.total }),
        h("div", { class: "badges", "data-question-marks": true },
          question.provisional
            ? h("span", { class: "badge", "data-mark": "provisional" }, t("provisional.title"))
            : h("span", { class: "badge human", "data-mark": "human" }, t("card.human")),
          question.swappable && !question.locked ? h("button", {
            type: "button", class: "link", "data-action": "swap", "data-focus": `swap-${question.id}`,
            onclick: () => this.emit({ type: "op", op: { op: "swap_class", question: question.id } }),
          }, t(question.provisional ? "provisional.decide-myself" : "card.make-provisional")) : null),
        chat && !question.chatOpen ? toggle(true) : null),
      h(
        "header",
        { class: "card-head" },
        h("h3", { class: "question-text", tabindex: -1 }, inlineCode(question.text)),
        this.past ? h(
          "div",
          { class: "badges", "data-question-marks": true },
          h("span", { class: "badge human", "data-mark": "human" }, t("card.human")),
          deferSwitch(question, this.emit),
          pastMarks(question),
        ) : null,
      ),
      h("p", { class: "why-now" }, h("span", { class: "why-now-label" }, t("card.why-now")), question.why_now),
      this.past ? chainLine(question, this.emit) : question.chains.length ? h("div", { class: "trace" },
        chainLine(question, this.emit),
        h("button", { class: "link", "data-action": "question-path",
          onclick: () => this.emit({ type: "question-path", question: question.id }),
        }, t("focus.path"))) : null,
      h(
        "button",
        { type: "button", class: "link details-toggle", "data-action": "open", "data-focus": `details-${question.id}`, "aria-expanded": String(this.open), onclick: () => this.toggle() },
        this.open ? t("card.hide-details") : t("card.show-details"),
      ),
      this.open ? details(question, this.emit, this.codeParts, this.diagramParts) : null,
      h(
        "div",
        { class: "card-body" },
        h(
          "div",
          { class: "card-answer" },
          noRecommendation(question),
          optionList(question, this.emit, this.open, this.codeParts, this.diagramParts),
          this.customDraft.draw(question),
          consequence(question),
          noteField(question, this.customDraft, this.el.querySelector?.(".note-fold")?.open),
          this.past ? null : deferSwitch(question, this.emit),
          this.past ? null : h("div", { class: "approval-message", role: "status" }),
        ),
        h("div", { class: "card-stamp" }, this.stamp.el, this.actions.el),
      ),
      pastAnswer(question, this.emit),
      this.past ? h("footer", { class: "card-foot" }, thread) : null,
    );
    this.codeParts.end();
    this.diagramParts.end();
    return h("article", {
      class: this.past ? "past-entry" : "focus-entry", hidden: question.active === false,
      "data-card": question.id, "data-focus-scope": `question-${question.id}`,
      "data-past-question": this.past ? question.id : undefined, "data-landed": question.landed,
    }, content, chat ? h("section", {
      class: "chat-pane", hidden: !question.chatOpen, "aria-label": t("focus.chat"),
    }, h("div", { class: "chat-header" },
      h("strong", {}, t("focus.chat")),
      h("span", { class: "reading-subject" }, inlineCode(question.text)),
      h("div", { class: "chat-controls" },
        mode("expand-chat", "focus.wide"), mode("restore-chat", "focus.normal"),
        mode("fullscreen-chat", "focus.full"), mode("return-chat", "focus.return"), toggle(false))),
    thread, question.locked ? null : h("small", {}, t("focus.hint"))) : null);
  }
}
