// The top-level component: holds the server's view and the screen-wide state (the tab, the
// open dialog, the language and theme), turns them into each region's view data, and
// carries the person's actions to the server. No region talks to another; everything
// passes through here.
import { h, focusSelector } from "./dom.js";
import { AskDrafts, upload } from "./ask-drafts.js";
import { imageDialog } from "./components/image-dialog.js";
import { knows, translator } from "./strings.js";
import { CurrentRound } from "./components/current-round.js";
import { DialogLayer } from "./components/dialog.js";
import { CodePart } from "./components/code-part.js";
import { Header, Tabs } from "./components/header.js";
import { DecisionsTab } from "./components/decisions.js";
import { MapTab } from "./components/map.js";
import { initialMap, moveMap, reconcileMap } from "./issue-map.js";
import { diagramView } from "./components/diagram-view.js";
import { PastRounds } from "./components/past-rounds.js";
import { Toasts } from "./components/toasts.js";
import { WaitFooter } from "./components/wait-footer.js";
import { confirmSend } from "./components/confirm-send.js";
import { confirmLink } from "./components/confirm-link.js";
import {
  agentStatus,
  arrivalsBetween,
  arrivalText,
  confirmData,
  currentRoundData,
  decisionDetail,
  decisionsTabData,
  flowData,
  mapData,
  pastRoundsData,
  placeReachable,
  reviewConfirmData,
  waitFooterData,
} from "./view-data.js";

const TABS = [{ id: "current" }, { id: "past" }, { id: "map" }, { id: "decisions" }];

/// What the screen shows until the config is read, and when it cannot be.
const DEFAULT_CONFIG = { language: "en", theme: "system", unreadable: false };

const wideScreen = matchMedia("(min-width: 821px)");
const ui = {
  tab: "current",
  selected: null,
  chatOpen: wideScreen.matches,
  dialog: null,
  error: null,
  pastRound: null,
  mapState: initialMap,
  /// The map's zoom and position; null is the default view.
  mapView: null,
  /// The question a jump landed on, highlighted until the person moves on.
  landed: null,
  /// The places jumps left, newest last, so "Back" can return there (docs/spec/screen.md,
  /// "移動と現在地").
  history: [],
  /// The language and theme, read from the config when the page opens.
  config: null,
  arrivals: [],
  toasts: [],
  arrivalsOpen: false,
  backgroundCount: 0,
};
let pendingArrivals = [];
let arrivalFrame = null;
let toastTimer = null;
let waitTimer = null;
let view = null;
let drafts = null;
window.addEventListener("pagehide", () => drafts?.rememberEdits());
/// Where the focus was when the open dialog opened, so closing it can return there.
let dialogOpener = null;
let pendingExplanationFocus = null;

const emit = (event) => handle(event);
wideScreen.addEventListener("change", event => {
  if (current.el.classList.contains("reading-chat")) return;
  ui.chatOpen = event.matches;
  render();
});

const header = new Header(emit);
const toasts = new Toasts(emit);
const waitFooter = new WaitFooter(emit);
const tabs = new Tabs(emit);
const current = new CurrentRound(emit);
const past = new PastRounds(emit);
const decisions = new DecisionsTab(emit);
const ended = h("p", { class: "ended", "data-ended": true, hidden: true });
const map = new MapTab(emit);
const dialogs = new DialogLayer(emit, {
  image: imageDialog,
  part: ({ part, identity, lang }) => ({
    label: part.title ?? part.language,
    attrs: { "data-reading-part": part.type },
    body: part.type === "code" ? new CodePart().update({ part, lang, identity: `dialog-${identity}` }).el
      : [h("h2", {}, part.title), h("span", { class: "badge" }, translator(lang)(`part.role.${part.role}`)), diagramView(part.source, lang, "canvas")],
  }),
  explanation: data => ({ label: data.part.title, attrs: { "data-explanation-dialog": data.identity }, body: null }),
  "confirm-send": confirmSend,
  "confirm-link": confirmLink,
  "finished-picture": ({ picture, links, lang }) => {
    const t = translator(lang);
    return {
      label: t("header.finished-picture"),
      attrs: { "data-finished-picture": true },
      body: [
        h("h2", { class: "dialog-title" }, t("header.finished-picture")),
        picture ? diagramView(picture, lang, "canvas", links, emit) : h("p", { class: "empty" }, t("dialog.no-picture")),
        links.length ? h("details", { class: "picture-links" },
          h("summary", {}, t("focus.related")),
          links.map(link => h("button", { class: "btn", onclick: () => emit(link.event) }, link.text))) : null,
      ],
    };
  },
});
const error = h("p", { class: "error", role: "alert", hidden: true });
const panels = Object.fromEntries(
  TABS.map((tab) => [tab.id, h("section", { class: "panel", role: "tabpanel", "data-panel": tab.id, "data-focus-scope": `tab-${tab.id}` })]),
);
panels.current.appendChild(current.el);
panels.past.appendChild(past.el);
panels.decisions.appendChild(decisions.el);
panels.map.appendChild(map.el);

const page = h("main", { class: "page" }, ended, h("div", { class: "nav-row" }, tabs.el), error, ...Object.values(panels));
document.body.append(header.el, page, waitFooter.el, toasts.el, dialogs.el);

function render() {
  if (!view || !ui.config) return;
  const active = document.activeElement;
  const explanationFocus = active?.dataset.focus?.startsWith("enlarge-") ? focusKey(active) : null;
  const lang = ui.config.language;
  const t = translator(lang);
  const shown = { ...view, lang };
  const agent = agentStatus(view.agent, view.topic);
  const title = view.topic.title || t("header.untitled");
  document.title = document.hidden && ui.backgroundCount ? `(${ui.backgroundCount}) ${title}` : title;
  header.update({
    title: view.topic.title,
    original_request: view.topic.original_request,
    lang,
    theme: ui.config.theme,
    unreadable: ui.config.unreadable,
    canGoBack: ui.history.length > 0,
    agent,
    arrivals: {
      count: ui.arrivals.filter(arrival => !arrival.seen).length,
      open: ui.arrivalsOpen,
      entries: ui.arrivals.slice(-10).reverse().map(arrival => ({ id: arrival.id, kind: arrival.kind, text: arrivalText(arrival, lang) })),
    },
  });
  tabs.update({ tabs: TABS, current: ui.tab, lang });
  for (const [id, panel] of Object.entries(panels)) panel.hidden = id !== ui.tab;
  ended.hidden = !view.topic.ended;
  ended.textContent = t("screen.ended");
  const round = currentRoundData(shown, ui.landed);
  for (const question of round?.questions ?? []) {
    if (question.locked || !drafts) continue;
    const draft = drafts.records.get(question.id);
    question.askDraft = { get text() { return draft.text; }, get follows() { return draft.follows; },
      images: draft.images, busy: drafts.submitting || drafts.busy.has(question.id),
      error: drafts.errors.get(question.id), unavailable: drafts.unavailable };
  }
  current.update(round, lang, ui.selected, ui.chatOpen);
  if (ui.tab !== "current" || !current.el.querySelector(".focus-entry:not([hidden]) .chat-pane:not([hidden])")) {
    current.el.classList.remove("reading-chat", "wide-chat");
  }
  updateWaitFooter();
  past.update(pastRoundsData(shown, ui.pastRound, ui.landed));
  map.update({ ...mapData(shown, ui.mapState), view: ui.mapView, visible: ui.tab === "map", narrow: !wideScreen.matches });
  decisions.update(decisionsTabData(shown));
  error.hidden = !ui.error;
  error.textContent = ui.error ? (ui.error.text ?? t(ui.error.key, ui.error.vars)) : "";
  const dialog = dialogData(shown);
  dialogs.update(dialog);
  dialogs.updateStorage?.(drafts.unavailable);
  holdFocusInDialog(dialog !== null);
  if (!dialog && explanationFocus && !explanationFocus.element.isConnected) restoreExplanationFocus(explanationFocus);
  toasts.update(ui.toasts.map(id => {
    const arrival = ui.arrivals.find(arrival => arrival.id === id);
    return { id, text: arrivalText(arrival, lang), lang };
  }));
  if (pendingArrivals.length && arrivalFrame === null) {
    arrivalFrame = requestAnimationFrame(() => {
      arrivalFrame = null;
      const pending = pendingArrivals;
      pendingArrivals = [];
      for (const arrival of pending) announce(arrival);
      expireToasts();
      render();
    });
  }
}

function updateWaitFooter() {
  clearTimeout(waitTimer);
  if (!view || !ui.config) return;
  const pending = waitFooterData({ ...view, lang: ui.config.language }, ui.tab, Date.now());
  const { changesIn, ...data } = pending ?? {};
  const inert = waitFooter.el.inert;
  waitFooter.update(pending ? data : null);
  waitFooter.el.inert = inert;
  if (changesIn != null) waitTimer = setTimeout(updateWaitFooter, Math.min(changesIn, 2147483647));
}

function arrivalElement(arrival) {
  const panel = panels[ui.tab];
  if (arrival.kind === "reply") {
    return panel.querySelector(`[data-ask="${CSS.escape(String(arrival.ask))}"] [data-reply]`);
  }
  if (ui.tab !== "current" || view.topic.rounds.at(-1)?.number !== arrival.round) return null;
  return arrival.kind === "result" ? panel.querySelector("[data-result]") :
    [...panel.querySelectorAll("[data-fixes], [data-card], [data-provisional-row], [data-result]")].find(element => element.getBoundingClientRect().height > 0);
}

function arrivalVisible(arrival) {
  const element = arrivalElement(arrival);
  if (!element) return false;
  const box = element.getBoundingClientRect();
  const clip = element.closest(".chat-pane .exchanges")?.getBoundingClientRect();
  if (clip && (box.bottom <= clip.top || box.top >= clip.bottom)) return false;
  const footer = waitFooter.el.getBoundingClientRect();
  const bottom = footer.height > 0 ? Math.min(innerHeight, footer.top) : innerHeight;
  return box.height > 0 && box.width > 0 && box.bottom > header.el.getBoundingClientRect().bottom && box.top < bottom && box.right > 0 && box.left < innerWidth;
}

function announce(arrival) {
  const seen = !document.hidden && arrivalVisible(arrival);
  const entry = { ...arrival, seen, deferred: document.hidden, pointer: false, focus: false, expires: Date.now() + 6000 };
  ui.arrivals = [...ui.arrivals, entry];
  if (document.hidden) ui.backgroundCount++;
  else if (!seen) ui.toasts.push(entry.id);
}

function expireToasts() {
  clearTimeout(toastTimer);
  const held = entry => entry.pointer || entry.focus;
  ui.toasts = ui.toasts.filter(id => {
    const entry = ui.arrivals.find(entry => entry.id === id);
    return held(entry) || entry.expires > Date.now();
  });
  while (ui.toasts.length > 3) {
    const index = ui.toasts.slice(0, -1).findIndex(id => !held(ui.arrivals.find(entry => entry.id === id)));
    if (index < 0) break;
    ui.toasts.splice(index, 1);
  }
  const deadlines = ui.toasts.map(id => ui.arrivals.find(entry => entry.id === id)).filter(entry => !held(entry)).map(entry => entry.expires);
  if (deadlines.length) toastTimer = setTimeout(() => { expireToasts(); render(); }, Math.max(0, Math.min(...deadlines) - Date.now()));
}

function viewArrival(id) {
  const arrival = ui.arrivals.find(entry => entry.id === id);
  if (!arrival) return;
  remember();
  arrival.seen = true;
  ui.toasts = ui.toasts.filter(entry => entry !== id);
  ui.arrivalsOpen = false;
  ui.dialog = null;
  const round = view.topic.rounds.find(round => round.number === arrival.round);
  ui.tab = round?.submitted ? "past" : "current";
  if (ui.tab === "past") ui.pastRound = arrival.round;
  ui.landed = arrival.question ?? null;
  if (ui.tab === "current" && ui.landed) {
    selectQuestion(ui.landed);
    if (arrival.kind === "reply") ui.chatOpen = true;
  }
  render();
  if (arrival.kind === "reply") (ui.tab === "past" ? past : current).revealReply(arrival.question);
  const element = arrivalElement(arrival) ?? panels[ui.tab].querySelector("[data-result], [data-past-round]");
  element?.scrollIntoView({ block: "center" });
  expireToasts();
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    ui.backgroundCount = 0;
    for (const entry of ui.arrivals.filter(entry => entry.deferred)) {
      entry.deferred = false;
      entry.seen = arrivalVisible(entry);
      if (!entry.seen) {
        entry.expires = Date.now() + 6000;
        ui.toasts.push(entry.id);
      }
    }
    expireToasts();
  }
  render();
});

/// While a dialog is open, the rest of the page cannot be reached and the focus starts on the
/// dialog's first control; closing it returns the focus to what opened it.
function holdFocusInDialog(open) {
  const wasOpen = dialogOpener !== null;
  for (const part of document.body.children) part.inert = open && part !== dialogs.el;
  if (open && !wasOpen) {
    dialogOpener = focusKey(document.activeElement);
    (dialogs.el.querySelector("[data-explanation-viewer], #screen") ?? dialogs.el.querySelector("button, [href], input, select, textarea, [tabindex]"))?.focus();
  } else if (!open && wasOpen) {
    const opener = dialogOpener;
    dialogOpener = null;
    if (opener.element.dataset?.focus?.startsWith("enlarge-")) restoreExplanationFocus(opener);
    else if (opener.element.isConnected) opener.element.focus();
    else if (opener.selector) document.querySelector(opener.selector)?.focus();
  }
}

function restoreExplanationFocus(opener) {
  const element = opener.element.isConnected ? opener.element : opener.selector ? document.querySelector(opener.selector) : null;
  if (!element) { pendingExplanationFocus = null; return; }
  if (element.hidden) { pendingExplanationFocus = opener; return; }
  element.focus({ preventScroll: true });
  pendingExplanationFocus = null;
}

/// An element and a way to find its redrawn replacement.
function focusKey(element) {
  const selector = element ? focusSelector(element) : null;
  return { element: element ?? document.body, selector };
}

function dialogData(shown) {
  const dialog = ui.dialog;
  if (dialog?.kind === "image") return dialog;
  if (dialog?.kind === "part") return { kind: "part", data: { ...dialog, lang: shown.lang }, lang: shown.lang };
  if (dialog?.kind === "explanation") return { kind: "explanation", data: { part: dialog.part, identity: dialog.identity, lang: shown.lang }, lang: shown.lang };
  if (dialog?.kind === "decision") {
    const detail = decisionDetail(shown, dialog.decision);
    return detail ? { kind: "decision", data: detail, lang: shown.lang } : null;
  }
  if (dialog?.kind === "confirm-send") {
    const data = { ...dialog.data, lang: shown.lang, reviews: confirmData(shown).reviews };
    return { kind: "confirm-send", data, lang: shown.lang };
  }
  if (dialog?.kind === "confirm-review") {
    return { kind: "confirm-review", data: reviewConfirmData(shown, dialog.decision, dialog.resultWording), lang: shown.lang };
  }
  if (dialog?.kind === "confirm-link") return { kind: "confirm-link", data: { url: dialog.url, lang: shown.lang }, lang: shown.lang };
  if (dialog?.kind === "finished-picture") {
    const links = [
      ...(view.topic.rounds.at(-1)?.questions ?? []).map(q => ({
        id: q.id, slot: true, text: q.text, event: { type: "jump", target: { tab: "current", round: null, question: q.id } },
      })),
      ...view.topic.records.decisions.map(d => ({
        id: d.id, slot: false, text: decisionDetail(shown, d.id).name, event: { type: "show-decision", decision: d.id },
      })),
    ];
    return { kind: "finished-picture", data: { picture: view.topic.finished_picture, links, lang: shown.lang }, lang: shown.lang };
  }
  return null;
}

/// Puts the theme on the root element, where the colour tokens switch; "system" leaves it
/// to the OS's setting.
function applyConfig() {
  const root = document.documentElement;
  if (ui.config.theme === "system") delete root.dataset.theme;
  else root.dataset.theme = ui.config.theme;
  root.lang = ui.config.language;
}

async function loadConfig() {
  try {
    const response = await fetch("./api/config");
    ui.config = response.ok ? await response.json() : { ...DEFAULT_CONFIG, unreadable: true };
  } catch {
    ui.config = { ...DEFAULT_CONFIG, unreadable: true };
  }
  applyConfig();
  render();
}

/// A switch takes effect on this page at once; it is kept in the config file unless the file
/// cannot be read, and a failed write leaves it for this page only.
let configQueue = Promise.resolve();
function changeConfig(change) {
  ui.config = { ...ui.config, ...change };
  applyConfig();
  render();
  if (ui.config.unreadable) return;
  configQueue = configQueue.then(async () => {
    const response = await fetch("./api/config", { method: "POST", body: JSON.stringify(change) }).catch(() => null);
    if (!response?.ok) {
      ui.config = { ...ui.config, unreadable: true };
      ui.error = { key: "screen.config-not-saved" };
      render();
    }
  });
}

// Actions go to the server one at a time, in the order the person made them, so a quick
// "Send all" can never overtake the choice made just before it.
let queue = Promise.resolve();
function enqueue(op) {
  queue = queue.then(() => operate(op)).catch((failure) => {
    ui.error = { key: "screen.unreachable", vars: { reason: failure.message } };
    render();
    return false;
  });
  return queue;
}

async function operate(op) {
  if (!["submit", "ask"].includes(op.op)) return requestOperation(op);
  // The live view can arrive before the POST response. Publish the receipt only
  // after the corresponding local draft deletion has committed.
  const pending = requestOperation(op);
  receiving = receiving.then(() => pending.catch(() => false));
  return pending;
}

async function requestOperation(op) {
  const { images, cleanup, ...operation } = op;
  const body = images?.length ? { question: op.question, follows: op.follows, text: op.text,
    images: await Promise.all(images.map(upload)) } : operation;
  const response = await fetch(images?.length ? "./api/ask" : "./api/op", { method: "POST", body: JSON.stringify(body) });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    ui.error = refusalError(body) ?? { key: "screen.refused", vars: { status: response.status } };
    // The action may have been made on what the screen showed before a change; show the
    // current state with the reason.
    const current = await fetch("./api/view").catch(() => null);
    if (current?.ok) await accept(await current.json());
    if (op.op === "submit") {
      if (body.refusal?.kind === "answers_changed" && drafts?.round === op.round && view.expected_answers !== null) {
        await drafts.refresh();
        ui.dialog = frozenConfirmation();
      }
    }
    render();
    return false;
  } else {
    ui.error = null;
    await cleanup?.();
    await accept(await response.json());
  }
  render();
  return true;
}

function frozenConfirmation() {
  const data = structuredClone(confirmData({ ...view, lang: ui.config.language }));
  data.unsent = view.topic.rounds.at(-1).questions.filter(q => drafts?.unsent(q.id)).map(({ id, text }) => ({ id, text }));
  return { kind: "confirm-send", data, expected: structuredClone(view.expected_answers), revisions: drafts.snapshot() };
}

async function sendAsk(id) {
  const owner = drafts;
  if (owner.submitting || owner.busy.has(id) || !owner.unsent(id)) return false;
  const { text, follows, images, revision, edit } = owner.records.get(id);
  if (edit) {
    openEditor(id, edit);
    render();
    return false;
  }
  owner.busy.add(id);
  owner.errors.delete(id);
  render();
  const sent = await questionOperation({ op: "ask", question: id, text, follows, images,
    cleanup: () => owner.clear(id, revision) });
  owner.busy.delete(id);
  if (!sent && images.length) {
    const t = translator(ui.config.language);
    const reason = ui.error?.text ?? t(ui.error?.key ?? "image.failed", ui.error?.vars);
    owner.errors.set(id, `${images.map(i => i.label).join(", ")}: ${reason}`);
    ui.error = null;
  }
  render();
  return sent;
}

function openEditor(id, requested) {
  const draft = drafts.records.get(id);
  const edit = draft.edit ?? requested;
  const image = draft.images.find(i => i.label === edit.label);
  if (!draft.edit) drafts.edit(id, edit, drafts.mode);
  ui.dialog = { kind: "image", data: { id, images: [image], edit: structuredClone(edit), mode: drafts.mode,
    lang: ui.config.language } };
}

let actions = Promise.resolve(true);
let pendingActions = 0;
function sequenceAction(task, requiresPreviousSuccess = true) {
  const dependent = requiresPreviousSuccess && pendingActions > 0;
  pendingActions++;
  actions = actions.then(success => dependent && !success ? false : task())
    .finally(() => { pendingActions--; });
  return actions;
}

async function answerOperation(op) {
  return sequenceAction(async () => {
    if (!await current.flush()) return false;
    await queue;
    if (current.hasDirty()) return false;
    if (op.op === "stamp") {
      const question = view.topic.rounds.at(-1)?.questions.find(q => q.id === op.question);
      op = { ...op, stamped: question?.answer.stamp == null };
    }
    return enqueue(op);
  }, op.op === "stamp");
}

function questionOperation(op) {
  const previousAnswerOutcome = actions;
  const result = sequenceAction(() => enqueue(op), false);
  // An unrelated question's success must not authorize a stamp after a failed answer operation.
  actions = result.then(() => previousAnswerOutcome);
  return result;
}

async function openConfirmation() {
  return sequenceAction(async () => {
    if (!await current.flush()) return false;
    await queue;
    const owner = drafts;
    if (!owner || owner.submitting) return false;
    await owner.refresh();
    if (drafts !== owner || ui.dialog || current.hasDirty() || view.expected_answers === null || view.topic.rounds.at(-1)?.submitted) return false;
    ui.dialog = frozenConfirmation();
    render();
    return true;
  });
}

async function sendConfirmed() {
  const snapshot = ui.dialog;
  return sequenceAction(async () => {
    if (snapshot?.kind !== "confirm-send" || !await current.flush()) return false;
    await queue;
    const owner = drafts;
    if (owner?.round !== snapshot.data.round || ui.dialog !== snapshot) return false;
    await owner.refresh();
    if (owner !== drafts || ui.dialog !== snapshot || current.hasDirty()) return false;
    if (owner.busy.size || [...snapshot.revisions].some(([id, version]) => owner.records.get(id).revision !== version)) {
      ui.dialog = frozenConfirmation();
      ui.dialog.data.changed = true;
      render();
      return false;
    }
    owner.submitting = true;
    ui.dialog = null;
    render();
    try {
      return await enqueue({ op: "submit", round: snapshot.data.round, expected_answers: snapshot.expected,
        cleanup: () => Promise.all([...snapshot.revisions].map(([id, version]) => owner.clear(id, version))) });
    } finally {
      owner.submitting = false;
      render();
    }
  });
}

/// A refusal in the screen's language when its kind is known; otherwise the server's words.
function refusalError(body) {
  const refusal = body.refusal;
  const key = refusal ? `refusal.${refusal.kind}` : null;
  if (key && knows(key)) return { key, vars: { ...refusal, questions: refusal.questions?.join(", ") } };
  return body.error ? { text: body.error } : null;
}

/// Keeps the newest view: the answer to an action and the live stream may arrive in either order.
async function accept(next) {
  if (view && next.version < view.version) return;
  const round = next.topic.rounds.at(-1);
  const restore = round && !round.submitted && round.number !== drafts?.round;
  const owner = restore ? new AskDrafts(next.topic, round, render) : null;
  if (owner) await Promise.all([configured, owner.restore()]);
  if (!view || next.version >= view.version) {
    pendingArrivals.push(...arrivalsBetween(view, next));
    view = next;
    if (ui.dialog?.kind === "explanation" && ui.dialog.part.location) {
      const { original, location, page } = ui.dialog.part;
      const updated = flowData(next.topic, original, location);
      if (updated.location.revision !== location.revision) {
        const index = Math.min(page, updated.groups.length - 1);
        ui.dialog = { ...ui.dialog, identity:ui.dialog.identity.replace(/-page-\d+$/, `-page-${index}`), part:{ ...updated, page:index } };
      }
    }
    if (round?.submitted || round?.number !== drafts?.round) {
      if (ui.dialog?.kind === "confirm-send" || ui.dialog?.data?.edit) ui.dialog = null;
      drafts = owner;
    }
    const questions = next.topic.rounds.at(-1)?.questions ?? [];
    if (!questions.some(q => q.id === ui.selected)) ui.selected = questions[0]?.id ?? null;
    if (owner && drafts === owner) {
      for (const [id, draft] of owner.records) {
        if (!draft.edit) continue;
        ui.selected = id;
        ui.chatOpen = true;
        openEditor(id, draft.edit);
        break;
      }
    }
    // A place whose card went with its round can no longer be returned to.
    const reconcile = reconcileMap(view);
    ui.history = ui.history.flatMap(place => {
      if (place.tab !== "map") return placeReachable(view, place) ? [place] : [];
      const mapState = reconcile(place.mapState);
      return mapState ? [{ ...place, mapState }] : [];
    });
    const mapState = reconcile(ui.mapState);
    ui.mapState = mapState ?? initialMap;
    if (!mapState) ui.mapView = null;
  }
}

/// What a place is anchored on: the card, provisional row, decision or result nearest the
/// top of the page below the header, and how far from the top it was.
const ANCHORS = [
  ["[data-card]", "question", "card"],
  ["[data-provisional-row]", "question", "provisionalRow"],
  ["[data-decision-item]", "decision", "decisionItem"],
  ["[data-result]", "result", null],
];

function anchorNow() {
  const top = header.el.getBoundingClientRect().bottom;
  const panel = panels[ui.tab];
  const candidates = panel.querySelectorAll(ANCHORS.map(([selector]) => selector).join(","));
  for (const element of candidates) {
    const box = element.getBoundingClientRect();
    if (box.height === 0 || box.bottom <= top) continue;
    const [, kind, field] = ANCHORS.find(([selector]) => element.matches(selector));
    return { kind, key: field ? element.dataset[field] : null, offset: box.top };
  }
  return null;
}

function anchorElement(anchor) {
  const panel = panels[ui.tab];
  const key = anchor.key === null ? null : CSS.escape(anchor.key);
  switch (anchor.kind) {
    case "question":
      return panel.querySelector(`[data-card="${key}"], [data-provisional-row="${key}"]`);
    case "decision":
      return panel.querySelector(`[data-decision-item="${key}"]`);
    default:
      return panel.querySelector("[data-result]");
  }
}

/// Keeps where the person is, for "Back": the tab, the past round, the map's range,
/// selection and view, the round the current tab showed, and what the page was scrolled to.
function remember() {
  ui.history.push({
    tab: ui.tab,
    selected: ui.selected,
    chatOpen: ui.chatOpen,
    pastRound: ui.pastRound,
    ...(ui.tab === "map" ? { mapState: ui.mapState, mapView: map.position() } : {}),
    detailScroll: map.details?.scrollTop ?? 0,
    returnFocus: focusSelector(document.activeElement, panels[ui.tab]),
    currentRound: view.topic.rounds[view.topic.rounds.length - 1]?.number ?? null,
    anchor: anchorNow(),
  });
}

function goBack() {
  const place = ui.history.pop();
  if (!place) return;
  const { anchor, currentRound: _round, detailScroll, returnFocus, ...shown } = place;
  const { selected, ...rest } = shown;
  Object.assign(ui, rest, { landed: null });
  selectQuestion(selected);
  render();
  if (returnFocus) panels[ui.tab].querySelector(returnFocus)?.focus({ preventScroll: true });
  if (ui.tab === "map" && map.details) map.details.scrollTop = detailScroll;
  const element = anchor ? anchorElement(anchor) : null;
  if (element) window.scrollBy(0, element.getBoundingClientRect().top - anchor.offset);
}

function selectQuestion(id) {
  if (view.topic.rounds.at(-1)?.questions.some(q => q.id === id)) ui.selected = id;
}

function focusQuestion(id) {
  if (!id) return;
  const element = anchorElement({ kind: "question", key: id });
  const heading = element?.querySelector(".question-text");
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  window.scrollBy(0, element.getBoundingClientRect().top - header.el.getBoundingClientRect().bottom - 12);
}

function toggleChat(open) {
  ui.chatOpen = open;
  render();
  const active = panels.current.querySelector(".focus-entry:not([hidden])");
  if (!open) {
    active.querySelector("[data-action=open-chat]")?.focus({ preventScroll: true });
    return;
  }
  const target = active.querySelector("[data-field=ask]") ?? active.querySelector(".chat-header button");
  target?.focus({ preventScroll: true });
  if (wideScreen.matches) return;

  // The bottom sheet covers part of the viewport, which scrollIntoView cannot see.
  const selected = active.querySelector(".option.chosen") ?? active.querySelector(".option, .sent-answer-card");
  if (!selected) return;
  const top = header.el.getBoundingClientRect().bottom;
  const bottom = active.querySelector(".chat-pane").getBoundingClientRect().top;
  const box = selected.getBoundingClientRect();
  if (box.top < top || box.bottom > bottom) {
    window.scrollBy(0, box.top - top - Math.max(8, (bottom - top - box.height) / 2));
  }
}

function handle(event) {
  if (event.type === "explanation-ready") {
    if (!ui.dialog && pendingExplanationFocus) {
      const element = pendingExplanationFocus.selector ? document.querySelector(pendingExplanationFocus.selector) : pendingExplanationFocus.element;
      if (element?.dataset.focus === `enlarge-${event.identity}`) restoreExplanationFocus(pendingExplanationFocus);
    }
    return;
  }
  switch (event.type) {
    case "toggle-arrivals":
      ui.arrivalsOpen = !ui.arrivalsOpen;
      if (ui.arrivalsOpen) ui.arrivals.forEach(entry => { entry.seen = true; });
      break;
    case "view-arrival":
      viewArrival(event.id);
      return;
    case "hold-toast": {
      const entry = ui.arrivals.find(entry => entry.id === event.id);
      if (!entry) return;
      entry[event.kind] = event.held;
      // Removing a focused toast emits blur during removal; finish that DOM change first.
      if (!event.held) queueMicrotask(() => { expireToasts(); render(); });
      return;
    }
    case "ask-change":
      if (drafts.submitting || drafts.busy.has(event.id)) return;
      drafts.save(event.id, event.changes);
      return;
    case "attach":
      return drafts.attach(event.id, event.files, translator(ui.config.language));
    case "remove-image":
      return drafts.remove(event.id, event.label);
    case "send-ask":
      return sendAsk(event.id);
    case "edit-image":
      openEditor(event.id, { label: event.image.label, annotations: event.image.annotations,
        next: event.image.next, selected: event.number, tool: "point", history: [] });
      break;
    case "view-image":
      ui.dialog = { kind: "image", data: { images: event.images, index: event.index, lang: ui.config.language } };
      break;
    case "editing":
      drafts.edit(event.id, event.edit, event.mode);
      return;
    case "finish-image":
      drafts.finish(event.id, true);
      ui.dialog = null;
      toggleChat(true);
      return;
    case "return-draft":
      ui.dialog = null;
      selectQuestion(event.id);
      toggleChat(true);
      if (drafts.records.get(event.id).edit) {
        openEditor(event.id, drafts.records.get(event.id).edit);
        render();
      }
      return;
    case "op":
      return answerOperation(event.op);
    case "save-draft":
      return enqueue(event.op);
    case "draft-unavailable":
      ui.error = { key: "refusal.round_submitted" };
      break;
    case "tab":
      ui.tab = event.tab;
      ui.landed = null;
      break;
    case "expand-chat":
    case "restore-chat":
    case "fullscreen-chat":
    case "return-chat":
      return current.resizeChat(event.type);
    case "chat":
      return toggleChat(event.open);
    case "question-path":
      return handle({ type: "map-link", key: `q:${event.question}`, mode: "path" });
    case "select-question":
      ui.landed = null;
      ui.dialog = null;
      selectQuestion(event.question);
      render();
      focusQuestion(event.question);
      return;
    case "map-link":
    case "map-open":
    case "map-toggle":
    case "map-reset":
    case "map-mode":
    case "select-node": {
      const old = ui.mapState;
      const close = event.type === "select-node" && event.key === null;
      if (!close && !event.alreadyRemembered && event.type !== "map-mode") remember();
      ui.mapState = moveMap(view, old, event);
      if (["map-open","map-link","map-reset"].includes(event.type)) ui.mapView = null;
      else if (event.type !== "map-toggle") ui.mapView = map.position();
      ui.tab = "map";
      render();
      if (close) map.focusCard(old.selected);
      else if (event.type === "map-open" || event.type === "map-reset") map.focusStart();
      else if (event.type === "map-link" || event.type === "select-node" || event.mode === "choose") {
        map.focusDetails();
      }
      return;
    }
    case "map-view":
      ui.mapView = event.view;
      return;
    case "jump":
      remember();
      ui.tab = event.target.tab;
      if (event.target.round !== null) ui.pastRound = event.target.round;
      ui.landed = event.target.question;
      if (ui.tab === "current") selectQuestion(ui.landed);
      ui.dialog = null;
      render();
      focusQuestion(ui.landed);
      return;
    case "back":
      goBack();
      return;
    case "choose-round":
      ui.pastRound = event.round;
      break;
    case "show-decision":
      ui.dialog = { kind: "decision", decision: event.decision };
      break;
    case "show-finished-picture":
      ui.dialog = { kind: "finished-picture" };
      break;
    case "show-part":
      ui.dialog = { kind: "part", part: event.part, identity: event.identity };
      break;
    case "show-explanation":
      ui.dialog = { kind: "explanation", identity: event.identity, part: event.part };
      break;
    case "config":
      changeConfig(event.change);
      return;
    case "confirm-send":
      return openConfirmation();
    case "send":
      return sendConfirmed();
    case "go-unstamped":
      remember();
      ui.tab = "current";
      ui.landed = view.unstamped[0] ?? null;
      selectQuestion(ui.landed);
      render();
      focusQuestion(ui.landed);
      return;
    case "confirm-review":
      ui.dialog = { kind: "confirm-review", decision: event.decision, resultWording: event.resultWording };
      break;
    case "review":
      ui.dialog = null;
      enqueue({ op: "request_review", decision: event.decision });
      break;
    case "close-dialog":
      if (ui.dialog?.kind === "image" && ui.dialog.data.edit) {
        drafts.finish(ui.dialog.data.id, false);
        ui.dialog = null;
        toggleChat(true);
        return;
      }
      ui.dialog = null;
      break;
    // A link opens in another tab and leaves this screen as it is, so no place is remembered for Back.
    case "confirm-link":
      ui.dialog = { kind: "confirm-link", url: event.url };
      break;
    case "open-link":
      ui.dialog = null;
      window.open(event.url, "_blank", "noopener,noreferrer");
      break;
    default:
      return;
  }
  render();
}

// Escape closes the open dialog, the way its close button does.
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
  if (ui.dialog) handle({ type: "close-dialog" });
  else if (current.el.classList.contains("reading-chat")) current.resizeChat("return-chat");
});

const configured = loadConfig();
const stream = new EventSource("./api/events");
let receiving = Promise.resolve();
stream.addEventListener("view", (message) => {
  receiving = receiving.then(async () => {
    await accept(JSON.parse(message.data));
    render();
  });
});
