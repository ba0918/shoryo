// Where short texts read their inline code, and where text stays as written
// (docs/spec/text-format.md, "対象", "抜き出しと短い表示").
import { test, expect } from "./fixtures.js";
import { option, question, roundWithSwaps } from "./rounds.js";
import { action, card, decisionsPanel, pastRound, sendAll, tab } from "./screen.js";

/// A short text whose `tag` is inline code and whose bold marks and URL stay characters.
const read = (tag) => `Pick \`${tag}\` **${tag}** https://example.com/${tag}`;
/// A text that is never read for formats.
const kept = (tag) => `Keep \`${tag}\` **${tag}**`;

/// `scope` shows `tag` as inline code, and its bold marks and URL as characters.
async function readsCode(scope, tag) {
  await expect(scope.locator("code")).toHaveText([tag]);
  await expect(scope).toContainText(`Pick ${tag} **${tag}** https://example.com/${tag}`);
  await expect(scope.locator("strong")).toHaveCount(0);
  await expect(scope.locator(`a[href="https://example.com/${tag}"]`)).toHaveCount(0);
}

/// `scope` shows the text as written, backticks and all, whatever else in it is read.
async function keepsText(scope, tag) {
  await expect(scope).toContainText(kept(tag));
  await expect(scope.locator("code").filter({ hasText: new RegExp(`^${tag}$`) })).toHaveCount(0);
}

const decisionRecord = (id, name, text, decidedBy) => ({ id, name, text, decided_by: { question: decidedBy } });

/// Round 1 holds q1; round 2, on the screen, holds q2 (resting on d1, decided by q1), the
/// provisional q3, and q4 without a recommendation.
async function rounds(shoryo) {
  const q1 = question("q1", read("q1"), { options: [option(kept("o1"), true, { consequence: read("c1") }), option("No", false)] });
  await shoryo.round({ subject: "First", questions: [q1] });
  await shoryo.submit();
  const q2 = question("q2", read("q2"), {
    premises: ["d1"],
    options: [option(kept("o2"), true, { consequence: read("c2") }), option("No", false)],
    basis: { kind: "observed", note: kept("b2") },
  });
  q2.why_now = kept("w2");
  const q3 = question("q3", read("q3"), { cls: "provisional", options: [option(kept("o3"), true, { consequence: read("c3") }), option("No", false)] });
  const q4 = question("q4", "Which one?", {
    options: [option("A", false), option("B", false)],
    noRecommendation: { reason: kept("nr"), verify: kept("nv") },
  });
  await roundWithSwaps(shoryo, {
    subject: "Second",
    questions: [q2, q3, q4],
    records: { decisions: [decisionRecord("d1", kept("n1"), read("d1"), "q1")] },
  });
}

/// Sends round 2 with q4 answered, as the agent's submit needs every question chosen.
async function sendSecond(shoryo) {
  await shoryo.op({ op: "choose", question: "q4", option: 0 });
  await shoryo.submit();
}

/// Round 2 sent; round 3 revises d1, adds d2 from q2 and every other record, and asks q5.
async function thirdRound(shoryo) {
  await sendSecond(shoryo);
  await shoryo.round({
    subject: "Third",
    questions: [question("q5", read("q5"))],
    records: {
      decisions: [decisionRecord("d1", kept("n1"), read("d1b"), "q1"), decisionRecord("d2", kept("n2"), read("d2"), "q2")],
      rejected: [{ text: kept("rj"), reason: kept("rr"), question: "q2" }],
      not_building: [kept("nb")],
      undecided: [{ text: kept("ud"), decider: kept("de") }],
      delegated: [{ text: kept("dg"), reason: kept("dr") }],
    },
  });
}

test("cards and provisional rows read inline code in the question, the consequence and the prerequisites only", async ({ shoryo, page }) => {
  await rounds(shoryo);
  await page.goto(shoryo.url);
  const q2 = card(page, "q2");
  await readsCode(q2.locator(".question-text"), "q2");
  await readsCode(q2.locator("[data-consequence]"), "c2");
  await keepsText(q2.locator(".option-text").first(), "o2");
  await keepsText(q2.locator(".why-now"), "w2");
  await keepsText(q2.locator("[data-basis-note]"), "b2");
  await keepsText(q2.locator("[data-chain]"), "n1");
  await action(q2, "open").click();
  const premise = q2.locator("[data-premise-text]");
  await readsCode(premise.locator("dd"), "d1");
  await keepsText(premise.locator("dt"), "n1");
  await keepsText(card(page, "q4").locator("[data-no-recommendation]"), "nr");
  await keepsText(card(page, "q4").locator("[data-no-recommendation]"), "nv");
  await page.locator('[data-select-question="q3"]').click();
  const q3 = card(page, "q3");
  await readsCode(q3.locator(".question-text"), "q3");
  await readsCode(q3.locator("[data-consequence]"), "c3");
  await keepsText(q3.locator(".option-text").first(), "o3");
});

test("the send confirmation reads the question and keeps the answer", async ({ shoryo, page }) => {
  await rounds(shoryo);
  await page.goto(shoryo.url);
  await shoryo.op({ op: "choose", question: "q4", option: 0 });
  for (const id of ["q2", "q3", "q4"]) await shoryo.op({ op: "stamp", question: id, stamped: true });
  await card(page, "q2").locator("[data-field=ask]").fill("check this");
  await action(page.locator("[data-panel=current]"), "send").click();
  await readsCode(page.locator("[data-return-draft=q2]"), "q2");
  const item = page.locator('[data-confirm-send] [data-confirm-question="q2"]');
  await readsCode(item.locator(".confirm-question"), "q2");
  await keepsText(item.locator(".confirm-answer"), "o2");
});

test("the decision dialog from a prerequisite reads the decision and its question, and keeps its name", async ({ shoryo, page }) => {
  await rounds(shoryo);
  await page.goto(shoryo.url);
  await card(page, "q2").locator('[data-chain] [data-decision="d1"]').click();
  const dialog = page.locator('[data-decision-detail="d1"]');
  await readsCode(dialog.locator(".decision-text"), "d1");
  await readsCode(dialog.locator(".decision-source"), "q1");
  await keepsText(dialog.locator(".decision-name"), "n1");
});

test("an unsaved draft keeps its text and reads the question it belongs to", async ({ shoryo, page }) => {
  await rounds(shoryo);
  await page.goto(shoryo.url);
  await page.route("**/api/op", async (route) => {
    if (route.request().postDataJSON().op === "note") await route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "draft save refused" }) });
    else await route.continue();
  });
  const note = card(page, "q2").locator("[data-field=note] textarea");
  await card(page, "q2").locator(".note-fold summary").click();
  await note.fill(kept("draft"));
  await note.blur();
  await expect(page.getByRole("alert")).toBeVisible();
  await sendSecond(shoryo);
  const recovery = page.getByRole("heading", { name: "Unsaved drafts — not sent" }).locator("xpath=..");
  await readsCode(recovery.locator("label > span"), "q2");
  await expect(recovery.locator("textarea")).toHaveValue(kept("draft"));
});

test("the decisions tab reads decision bodies and the questions beside them, and keeps the other records", async ({ shoryo, page }) => {
  await rounds(shoryo);
  await thirdRound(shoryo);
  await shoryo.op({ op: "request_review", decision: "d2" });
  await page.goto(shoryo.url);
  await tab(page, "decisions").click();
  const panel = decisionsPanel(page);
  const d1 = panel.locator('[data-record="decisions"] [data-decision-item="d1"]');
  await readsCode(d1.locator(".decision-text"), "d1b");
  await readsCode(d1.locator(".decision-source"), "q1");
  await keepsText(d1.locator(".decision-name"), "n1");
  const rejected = panel.locator('[data-record="rejected"] .record-item');
  await keepsText(rejected.locator(".record-title"), "rj");
  await keepsText(rejected, "rr");
  await readsCode(rejected.locator(".record-meta"), "q2");
  await keepsText(panel.locator('[data-record="not-building"]'), "nb");
  await keepsText(panel.locator('[data-record="undecided"]'), "ud");
  await keepsText(panel.locator('[data-record="undecided"]'), "de");
  await keepsText(panel.locator('[data-record="delegated"]'), "dg");
  await keepsText(panel.locator('[data-record="delegated"]'), "dr");
  const revision = panel.locator('[data-record="revisions"]');
  await readsCode(revision.locator(".before p"), "d1");
  await readsCode(revision.locator(".after p"), "d1b");
  await keepsText(revision.locator(".before p"), "n1");
  const inReview = panel.locator('[data-record="in-review"] [data-in-review-item="d2"]');
  await readsCode(inReview.locator("p").nth(1), "d2");
  await keepsText(inReview.locator(".record-title"), "n2");
});

test("past rounds and the result read the question and the decisions made there", async ({ shoryo, page }) => {
  await rounds(shoryo);
  await thirdRound(shoryo);
  await shoryo.submit();
  await shoryo.round({ subject: "Result", questions: [] });
  await page.goto(shoryo.url);
  const result = page.locator("[data-panel=current] [data-result]");
  await readsCode(result.locator('[data-decision-item="d2"] .decision-text'), "d2");
  await readsCode(result.locator('[data-decision-item="d2"] .decision-source'), "q2");
  await tab(page, "past").click();
  await action(page.locator('[data-round-choice="2"]'), "choose-round").click();
  const q2 = pastRound(page, 2).locator('[data-past-question="q2"]');
  await readsCode(q2.locator(".question-text"), "q2");
  await keepsText(q2.locator("[data-chosen]"), "o2");
  const decided = q2.locator('.decided-here [data-decision-item="d2"]');
  await readsCode(decided.locator(".decision-text"), "d2");
  await keepsText(decided.locator(".decision-name"), "n2");
});

test("a review round reads the decision bodies before and after a fix, and keeps what the fix says", async ({ shoryo, page }) => {
  await rounds(shoryo);
  await sendSecond(shoryo);
  await shoryo.round({
    subject: "Review",
    review: true,
    fixes: [{ text: kept("fx"), decision: "d1" }],
    questions: [question("q6", "Is the review complete?")],
    records: { decisions: [decisionRecord("d1", kept("n1"), read("fixed"), "q1")] },
  });
  await page.goto(shoryo.url);
  const fix = page.locator("[data-fixes] [data-fix]").first();
  await keepsText(fix.locator(".fix-text"), "fx");
  await readsCode(fix.locator(".before p"), "d1");
  await readsCode(fix.locator(".after p"), "fixed");
  await keepsText(fix.locator(".after p"), "n1");
});

test("map details read the decision body and the question, while the point labels keep their backticks", async ({ shoryo, page }) => {
  await rounds(shoryo);
  await thirdRound(shoryo);
  await page.goto(shoryo.url);
  await tab(page, "map").click();
  const node = (key) => page.locator(`[data-map] [data-map-node="${key}"]`);
  for (const n of [2,3]) await page.locator(`[data-toggle="round:${n}"]`).click();
  await expect(node("q:q5")).toContainText("`q5`");
  await expect(node("r:0")).toHaveCount(0);
  await expect(page.locator("[data-map] svg code, [data-map] svg strong")).toHaveCount(0);

  const hover = page.locator("[data-map-hover]");
  await node("d:d2").hover();
  await expect(hover.locator("code")).toHaveText(["d2", "q2"]);
  await keepsText(hover.locator(".details-title"), "n2");
  await keepsText(hover, "o2");

  await node("d:d2").click();
  const rejected = page.locator("[data-map-selection] .map-rejected").first();
  await keepsText(rejected, "rj");
  await keepsText(rejected, "rr");
  await action(page,"close-details").click();

  await node("q:q5").click();
  const selection = page.locator("[data-map-selection]");
  await readsCode(selection.locator(".details-title"), "q5");
});

test("an answer written under Other keeps its text on the card, after sending and on the map", async ({ shoryo, page }) => {
  await shoryo.round({ subject: "Own", questions: [question("q1", "Your answer?")] });
  await shoryo.op({ op: "answer_method", question: "q1", method: "custom" });
  await shoryo.op({ op: "free_text", question: "q1", text: kept("own") });
  await page.goto(shoryo.url);
  await sendAll(page);
  await shoryo.round({ subject: "Next", questions: [question("q2", "Next?")], records: { decisions: [decisionRecord("d1", "Own answer", "Taken", "q1")] } });
  await tab(page, "past").click();
  await action(page.locator('[data-round-choice="1"]'), "choose-round").click();
  await keepsText(pastRound(page, 1).locator("[data-sent-answer]"), "own");
  await tab(page, "map").click();
  await page.locator('[data-toggle="round:1"]').click();
  await page.locator('[data-map] [data-map-node="d:d1"]').hover();
  await keepsText(page.locator("[data-map-hover]"), "own");
});

test.describe("arrivals", () => {
  async function replyArrives(shoryo, page, text) {
    await shoryo.round({ subject: "Asks", questions: [question("q1", text)] });
    await page.goto(shoryo.url);
    await shoryo.op({ op: "ask", question: "q1", text: "Explain" });
    const id = (await shoryo.wait()).filter((event) => event.kind === "ask").at(-1).ask;
    await expect(page.locator(`[data-panel=current] [data-ask="${id}"]`)).toBeAttached();
    await tab(page, "decisions").click();
    await shoryo.reply(id, { text: "Here" });
    await expect(page.locator("[data-toast]")).toHaveCount(1);
  }

  test("the toast and the arrivals list read inline code in the cut question", async ({ shoryo, page }) => {
    await replyArrives(shoryo, page, "Is `cfg` the file name to keep?");
    const toast = page.locator("[data-toast] p");
    await expect(toast).toHaveText("A reply to “Is cfg the file na…” has arrived");
    await expect(toast.locator("code")).toHaveText(["cfg"]);
    await action(page, "arrivals").click();
    const entry = page.locator("[data-arrival-body]").first();
    await expect(entry.locator("code")).toHaveText(["cfg"]);
  });

  test("a backtick left alone by the cut stays a character", async ({ shoryo, page }) => {
    await replyArrives(shoryo, page, "Should we name it `config_file_name`?");
    const toast = page.locator("[data-toast] p");
    await expect(toast).toHaveText("A reply to “Should we name it `c…” has arrived");
    await expect(toast.locator("code")).toHaveCount(0);
  });
});
