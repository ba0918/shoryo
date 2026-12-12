// What a recommendation rests on, and questions asked without one (docs/spec/screen.md,
// "たたんだカード", "答え欄の初期値", "判子", "仮決めの一覧", "過去のラウンド").
import { test, expect } from "./fixtures.js";
import { option, question, roundOne } from "./rounds.js";
import { action, card, mark, sendAll, storedView } from "./screen.js";

const inference = { kind: "inference", note: "Reasoned from how similar tools store data." };
const noRecommendation = {
  reason: "Nothing was measured yet.",
  verify: "Time both stores on the sample data.",
};

const round = {
  ...roundOne,
  questions: [
    question("q1", "Which store keeps the data?"),
    question("q2", "Which format is written?"),
    question("q3", "How fast must reading be?", {
      options: [option("Under a second", false), option("Any speed", false)],
      noRecommendation,
    }),
    question("q4", "What is the file called?"),
    question("q6", "Which folder holds it?"),
  ],
};

test.beforeEach(async ({ shoryo, page }) => {
  await shoryo.round(round);
  // Provisional questions resting on inference, or on nothing, exist only in topics stored by
  // earlier versions: the agent sent them pre-approved.
  await shoryo.restartWithStoredState((topic) => {
    for (const question of topic.rounds[0].questions) {
      const basis = { q2: inference, q4: inference, q6: null }[question.id];
      if (basis === undefined) continue;
      question.class = "provisional";
      question.answer.selected = 0;
      question.answer.stamp = "pre_approved";
      if (basis) question.recommendation_basis = basis;
      else delete question.recommendation_basis;
    }
  });
  await page.goto(shoryo.url);
  await page.locator('[data-select-question="q2"]').click();
  await action(card(page, "q2"), "swap").click();
  await expect(mark(card(page, "q2"), "human")).toBeVisible();
});

test("an observed recommendation is chosen and shows what it rests on while folded", async ({ page }) => {
  const q1 = card(page, "q1");
  await page.locator("[data-select-question=q1]").click();
  await expect(q1.getByRole("radio", { name: /q1 yes/ })).toBeChecked();
  await expect(mark(q1, "basis-observed")).toHaveText("Observed");
  await expect(q1.locator("[data-basis-note]")).toHaveText("Read in the project's README.");
});

test("a provisional question resting on inference, made human, is marked with nothing chosen", async ({ page }) => {
  const q2 = card(page, "q2");
  await expect(mark(q2, "recommended")).toBeVisible();
  await expect(mark(q2, "basis-inference")).toHaveText("Inference only");
  await expect(q2.locator("[data-basis-note]")).toHaveText(inference.note);
  await expect(q2.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(q2.locator("[data-no-choice]")).toBeVisible();
});

test("a question without a recommendation says why and how to verify, with nothing chosen", async ({ page }) => {
  await page.locator("[data-select-question=q3]").click();
  const q3 = card(page, "q3");
  await expect(mark(q3, "no-recommendation")).toHaveText("No recommendation");
  await expect(q3.locator("[data-no-recommendation]")).toContainText(noRecommendation.reason);
  await expect(q3.locator("[data-no-recommendation]")).toContainText(noRecommendation.verify);
  await expect(mark(q3, "recommended")).toHaveCount(0);
  await expect(q3.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(q3.locator("[data-no-choice]")).toBeVisible();
  await expect(q3.locator("[data-consequence]")).toHaveCount(0);
});

test("stamping with nothing chosen is refused with the reason, and choosing allows it", async ({ page }) => {
  await page.locator("[data-select-question=q3]").click();
  const q3 = card(page, "q3");
  await action(q3, "stamp").click();
  await expect(page.getByRole("alert")).toContainText("Choose an option before approving (q3).");
  await expect(action(q3, "stamp")).toHaveAttribute("data-stamp", "none");

  await q3.getByRole("radio", { name: /Any speed/ }).check();
  await expect(q3.locator("[data-no-choice]")).toHaveCount(0);
  await expect(q3.locator("[data-consequence]")).toHaveText("With Any speed, the topic goes this way.");
  await action(q3, "stamp").click();
  await expect(action(q3, "stamp")).toHaveAttribute("data-stamp", "person");
});

test("deferring a question with nothing chosen drops the hint and allows the stamp", async ({ page }) => {
  await page.locator("[data-select-question=q3]").click();
  const q3 = card(page, "q3");
  await q3.getByRole("switch").focus();
  await q3.getByRole("switch").press("Space");
  await expect(q3.locator("[data-no-choice]")).toHaveCount(0);
  await action(q3, "stamp").click();
  await expect(action(q3, "stamp")).toHaveAttribute("data-stamp", "person");
});

test("a question without a recommendation offers neither the swap nor the quick ask about the recommendation", async ({ page }) => {
  const quickAsks = (id) => action(card(page, id), "quick-ask");
  await expect(action(card(page, "q3"), "swap")).toHaveCount(0);
  await expect(quickAsks("q3")).toHaveText(["Explain more", "Simplify with a diagram"]);
  await expect(action(card(page, "q2"), "swap")).toBeVisible();
  await expect(quickAsks("q2")).toContainText(["What does the recommendation mean?"]);
});

test("making the inference-only question provisional again chooses and pre-approves the recommendation", async ({ page }) => {
  await action(card(page, "q2"), "swap").click();
  const q2 = card(page, "q2");
  await expect(q2.getByRole("radio", { name: /q2 yes/ })).toBeChecked();
  await expect(action(q2, "stamp")).toHaveAttribute("data-stamp", "pre_approved");
});

test("an option the person chose on a provisional question stays chosen and unstamped when made human", async ({ page }) => {
  await page.locator('[data-select-question="q4"]').click();
  await card(page, "q4").getByRole("radio", { name: /q4 no/ }).check();
  await action(card(page, "q4"), "swap").click();
  const q4 = card(page, "q4");
  await expect(q4.getByRole("radio", { name: /q4 no/ })).toBeChecked();
  await expect(action(q4, "stamp")).toHaveAttribute("data-stamp", "none");
});

test("a provisional question without a basis, made human, has nothing chosen", async ({ page }) => {
  await page.locator('[data-select-question="q6"]').click();
  await expect(card(page, "q6").getByRole("radio", { name: /q6 yes/ })).toBeChecked();
  await action(card(page, "q6"), "swap").click();
  const q6 = card(page, "q6");
  await expect(mark(q6, "recommended")).toBeVisible();
  await expect(q6.locator("[data-basis-note]")).toHaveCount(0);
  await expect(q6.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(action(q6, "stamp")).toHaveAttribute("data-stamp", "none");
});

test("a provisional question shows what its recommendation rests on", async ({ page }) => {
  await page.locator('[data-select-question="q4"]').click();
  const q4 = card(page, "q4");
  await expect(q4.getByRole("radio", { name: /q4 yes/ })).toBeChecked();
  await action(q4, "open").click();
  await expect(mark(q4, "basis-inference")).toBeVisible();
  await expect(q4.locator("[data-basis-note]")).toHaveText(inference.note);
});

test("a past round shows no recommendation, or the recommendation with its basis", async ({ shoryo, page }) => {
  await card(page, "q2").getByRole("radio", { name: /q2 no/ }).check();
  await page.locator("[data-select-question=q3]").click();
  await card(page, "q3").getByRole("radio", { name: /Any speed/ }).check();
  await sendAll(page);
  await shoryo.round({ subject: "Next", questions: [question("q5", "Anything else?")] });

  await page.locator('[data-tab="past"]').click();
  const past = (id) => page.locator(`[data-past-question="${id}"] [data-recommended]`);
  await expect(past("q3")).toContainText("No recommendation");
  await expect(past("q2")).toContainText("q2 yes");
  await expect(past("q2")).toContainText("Inference only");
  await expect(past("q2")).toContainText(inference.note);
});

test("the marks are in Japanese when the screen is", async ({ page }) => {
  await page.getByRole("banner").locator("[data-language=ja]").click();
  await expect(mark(card(page, "q1"), "basis-observed")).toHaveText("AI が根拠を確認済み");
  await expect(mark(card(page, "q2"), "basis-inference")).toHaveText("推論のみ");
  await expect(mark(card(page, "q3"), "no-recommendation")).toHaveText("推奨なし");
  await page.locator("[data-select-question=q3]").click();
  await action(card(page, "q3"), "stamp").click();
  await expect(page.getByRole("alert")).toContainText("選択肢を選んでから判子を押してね（q3）。");
});

test("a question stored before bases existed is drawn recommended and chosen, with no basis mark", async ({ shoryo, page }) => {
  const view = await storedView(shoryo);
  const drawn = await page.evaluate(async (view) => {
    const { currentRoundData } = await import("./view-data.js");
    const { Card } = await import("./components/card.js");
    const legacy = view.topic.rounds[0].questions[0];
    delete legacy.recommendation_basis;
    const data = currentRoundData({ ...view, lang: "en" }).questions.find((q) => q.id === "q1");
    const component = new Card(() => {});
    component.update(data);
    const el = component.el;
    return {
      recommended: el.querySelectorAll('[data-mark="recommended"]').length,
      basis: el.querySelectorAll("[data-basis-note]").length,
      checked: el.querySelector('input[type="radio"]:checked')?.value ?? null,
      swap: el.querySelectorAll('[data-action="swap"]').length,
    };
  }, view);
  expect(drawn).toEqual({ recommended: 1, basis: 0, checked: "0", swap: 1 });
});
