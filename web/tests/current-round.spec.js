// The current round: reading and answering it (docs/spec/screen.md, "今のラウンド").
//
// Controls are found by their data-* hooks, not by their wording: the specification fixes
// that the screen's own text is English, not what it says.
import { test, expect } from "./fixtures.js";
import { roundOne, twoRounds } from "./rounds.js";
import { action, card, mark, sendAll, storedTopic } from "./screen.js";

const printableAscii = /^[\x20-\x7E]+$/;

test.beforeEach(async ({ shoryo, page }) => {
  await twoRounds(shoryo);
  await page.goto(shoryo.url);
});

test("four_tabs_with_english_fixed_text", async ({ page }) => {
  const tabs = page.getByRole("tab");
  await expect(tabs).toHaveCount(4);
  const fixed = [
    ...(await tabs.all()),
    page.locator("[data-unstamped-count]"),
    action(page, "finished-picture"),
    action(card(page, "q2"), "open"),
    action(card(page, "q2"), "swap"),
    mark(card(page, "q2"), "human"),
    mark(card(page, "q2"), "recommended"),
    action(card(page, "q2"), "stamp"),
  ];
  for (const element of fixed) {
    await expect(element).toBeVisible();
    expect((await element.textContent()).trim()).toMatch(printableAscii);
  }
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(roundOne.title);
});

test("next follows the original question order including provisional answers", async ({ page }) => {
  await action(card(page, "q2"), "next-question").click();
  await expect(card(page, "q3")).toBeVisible();
  await action(card(page, "q3"), "next-question").click();
  await expect(card(page, "q4")).toBeVisible();
  await expect(action(page, "send")).toHaveCount(0);
});

test("card_starts_folded_and_opens_to_premise_and_option_details", async ({ page }) => {
  const q2 = card(page, "q2");
  await expect(q2.getByRole("heading", { name: "Where does the data live?" })).toBeVisible();
  await expect(mark(q2, "human")).toBeVisible();
  await expect(q2.getByText("Later questions rest on q2.")).toBeVisible();
  await expect(q2.locator("[data-chain]")).toContainText("Person reads cards");
  await expect(mark(q2, "recommended")).toBeVisible();
  await expect(q2.getByText("With One JSON file, the topic goes this way.")).toBeVisible();
  await expect(action(q2, "stamp")).toBeVisible();
  const details = [
    q2.locator("[data-premise-text]").getByText("Person reads cards, written out in full."),
    q2.getByText("Background for q2: the terms it uses."),
    q2.getByText("A database: what it means in practice."),
  ];
  for (const detail of details) await expect(detail).toBeHidden();

  await action(q2, "open").click();

  for (const detail of details) await expect(detail).toBeVisible();
});

test("recommended_option_is_preselected", async ({ page }) => {
  await expect(card(page, "q2").getByRole("radio", { name: /One JSON file/ })).toBeChecked();
  await page.locator("[data-select-question=q4]").click();
  await expect(card(page, "q4").getByRole("radio", { name: /q4 yes/ })).toBeChecked();
});

test("consequence_follows_selected_option", async ({ page }) => {
  const q2 = card(page, "q2");

  await q2.getByRole("radio", { name: /A database/ }).check();

  await expect(q2.locator("[data-consequence]")).toHaveText(
    "With A database, the topic goes this way.",
  );
});

test("chain_shows_short_names_and_opens_full_text", async ({ page }) => {
  const link = card(page, "q2")
    .locator("[data-chain]")
    .getByRole("button", { name: "Person reads cards" });

  await link.click();

  const detail = page.locator("[data-decision-detail]");
  await expect(detail).toContainText("Person reads cards, written out in full.");
  await expect(detail).toContainText("Who reads the screen?");
});

test("provisional_answers_use_the_same_controls_as_other_questions", async ({ page }) => {
  await page.locator('[data-select-question="q3"]').click();
  const q3 = card(page, "q3");
  await expect(q3.getByRole("heading", { name: "What is the file called?" })).toBeVisible();
  await q3.getByRole("radio", { name: /q3 no/ }).check();
  await expect(q3.locator("[data-consequence]")).toHaveText("With q3 no, the topic goes this way.");
  await expect(q3.locator("[data-field=ask]")).toBeVisible();

  await q3.locator(".note-fold summary").click();

  await expect(q3.locator("[data-field=defer]")).toBeVisible();
  await expect(q3.locator("[data-field=note]")).toBeVisible();
});

test("switching to provisional and back keeps the same question, place and chat draft", async ({ page }) => {
  const scope = card(page, "q2");
  const draft = scope.locator("[data-field=ask]");
  await draft.fill("Why this choice?");
  await page.evaluate(() => window.scrollTo(0, 0));
  const heading = scope.getByRole("heading").first();
  const y = (await heading.boundingBox()).y;
  await action(scope, "swap").click();
  await expect(action(scope, "stamp")).toHaveAttribute("data-stamp", "pre_approved");
  await expect(draft).toHaveValue("Why this choice?");
  expect((await heading.boundingBox()).y).toBeCloseTo(y);
  await expect(action(scope, "next-question")).toBeVisible();
  await action(scope, "swap").click();
  await expect(action(scope, "stamp")).toHaveAttribute("data-stamp", "none");
  await expect(draft).toHaveValue("Why this choice?");
  expect((await heading.boundingBox()).y).toBeCloseTo(y);
});

test("send_locks_the_round", async ({ page }) => {
  await sendAll(page);

  await expect(page.locator("[data-wait-footer]")).toBeVisible();
  await page.locator('[data-select-question="q2"]').click();
  await expect(card(page, "q2").getByRole("radio", { name: /A database/ })).toBeDisabled();
  await page.locator('[data-select-question="q3"]').click();
  await expect(card(page, "q3").getByRole("radio", { name: /q3 no/ })).toBeDisabled();
  await expect(action(page, "send")).not.toBeVisible();
});

test("note_typed_is_kept_when_the_page_is_reopened_without_leaving_the_field", async ({ shoryo, page }) => {
  const note = card(page, "q2").locator("[data-field=note] textarea");
  await expect(note).toBeHidden();
  await card(page, "q2").locator(".note-fold summary").click();
  await note.fill("Only while testing.");
  await expect.poll(async () => (await storedTopic(shoryo)).rounds.at(-1).questions.find(question => question.id === "q2").answer.note).toBe("Only while testing.");

  await page.reload();

  await expect(card(page, "q2").locator("[data-field=note] textarea")).toHaveValue("Only while testing.");
});
