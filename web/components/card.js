// A human question's card: folded at first, opened to the prerequisites, background and
// option details (docs/spec/screen.md, "たたんだカード"). The question, its options with the
// consequence, the note sent with them and the stamp are the body; the defer switch sits by
// the question's mark, and asks to the LLM below.
import { h } from "../dom.js";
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
  stampButton,
} from "./question-parts.js";
import { QuestionComponent } from "./question-component.js";

export class Card extends QuestionComponent {
  draw(question) {
    const t = translator(question.lang);
    this.codeParts.begin();
    this.diagramParts.begin();
    const element = h(
      "article",
      {
        class: `card${this.open ? " open" : ""}${question.landed ? " landed" : ""}${this.past ? " past" : ""}`,
        "data-card": question.id,
        "data-focus-scope": `question-${question.id}`,
        "data-past-question": this.past ? question.id : undefined,
        "data-landed": question.landed,
      },
      h(
        "header",
        { class: "card-head" },
        h("h3", { class: "question-text" }, inlineCode(question.text)),
        h(
          "div",
          { class: "badges", "data-question-marks": true },
          h("span", { class: "badge human", "data-mark": "human" }, t("card.human")),
          deferSwitch(question, this.emit),
          pastMarks(question),
        ),
      ),
      h("p", { class: "why-now" }, h("span", { class: "why-now-label" }, t("card.why-now")), question.why_now),
      chainLine(question, this.emit),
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
          noteField(question, this.customDraft),
        ),
        h("div", { class: "card-stamp" }, stampButton(question, this.emit, this.stampTime())),
      ),
      pastAnswer(question, this.emit),
      h(
        "footer",
        { class: "card-foot" },
        this.threadFor(question),
        h(
          "div",
          { class: "card-links" },
          this.past || !question.swappable
            ? null
            : h(
                "button",
                {
                  type: "button",
                  class: "btn quiet small",
                  "data-action": "swap",
                  disabled: question.locked,
                  onclick: () => this.emit({ type: "op", op: { op: "swap_class", question: question.id } }),
                },
                t("card.make-provisional"),
              ),
        ),
      ),
    );
    this.codeParts.end();
    this.diagramParts.end();
    return element;
  }
}
