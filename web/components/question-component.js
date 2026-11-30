// What a human question's card and a provisional row share: the fold, the thread of asks,
// the stamp's time and the drafts saved before folding. Each draws its own body.
import { Component } from "../dom.js";
import { AnswerDrafts } from "./question-parts.js";
import { thread } from "./thread.js";
import { CodeParts } from "./code-part.js";
import { DiagramParts } from "./explanation-viewport.js";

export class QuestionComponent extends Component {
  /// `past` draws a question of a past round: read only.
  constructor(emit, { past = false, drafts = new AnswerDrafts(emit) } = {}) {
    super(emit);
    this.past = past;
    this.customDraft = drafts;
    this.open = false;
    this.thread = { open: null, expanded: false, follows: null };
    this.timeShown = false;
    this.codeParts = new CodeParts();
    this.diagramParts = new DiagramParts(emit);
  }

  /// Whether a stamp that can no longer be pressed shows its time, and the tap that toggles it.
  stampTime() {
    return {
      timeShown: this.timeShown,
      toggleTime: () => {
        this.timeShown = !this.timeShown;
        this.redraw();
      },
    };
  }

  threadFor(question) {
    const onLocal = (change) => {
      this.thread = { ...this.thread, ...change };
      this.redraw();
    };
    return thread(question, { ...this.thread, canAsk: !question.locked }, onLocal, this.emit, this.codeParts, this.diagramParts);
  }

  /// Opens or folds; an answer still being written is saved first, and a refused save keeps
  /// it open.
  async toggle() {
    if (this.open && !this.data.locked) {
      const saved = await this.customDraft.save();
      if (!saved && !this.data.locked) return;
    }
    this.open = !this.open;
    this.redraw();
  }

  revealReply() {
    this.open = true;
    this.thread = { ...this.thread, open: true, expanded: true };
    this.redraw();
  }

  update(question) {
    this.customDraft.update(question);
    return super.update(question);
  }
}
