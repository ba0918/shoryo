// The map, the finished picture, and moving around without losing one's place
// (docs/spec/screen.md, "地図", "完成図", "画面の構成").
import { expect, test } from "./fixtures.js";
import { translator } from "../strings.js";
import { decision, question, twoRounds } from "./rounds.js";
import { action, mark, node, reviewAndConfirm, tab } from "./screen.js";

/// Round 3 adds d2 (from q2, on d1) and d3 (from q4, on nothing), and rejects an option of q2.
const roundThree = {
  subject: "Access",
  questions: [question("q5", "Who may read the file?", { premises: ["d2"] })],
  records: {
    decisions: [decision("d2", "Data in one file", "q2"), decision("d3", "Only the person deletes", "q4")],
    rejected: [{ text: "A database", reason: "Needs a server", question: "q2" }],
  },
  finished_picture: "a = Screen\nb = One file\nc = ? Who reads\n| a | b | c |\na -> b : saves",
};

test.beforeEach(async ({ shoryo, page }) => {
  await twoRounds(shoryo);
  await shoryo.submit();
  await shoryo.round(roundThree);
  await page.goto(shoryo.url);
  await tab(page, "map").click();
  await expect(page.locator("[data-map]")).toBeVisible();
});

async function expand(page, ...numbers) {
  for (const n of numbers) await page.locator(`[data-toggle="round:${n}"]`).click();
}

test("hover details on an older saved topic do not move the map", async ({ shoryo, page }) => {
  await shoryo.restartWithStoredState((topic) => {
    for (const round of topic.rounds) {
      delete round.groups;
      delete round.question_groups;
    }
  });
  await page.goto(shoryo.url);
  await tab(page, "map").click();
  await expand(page, 2);
  const map = page.locator("[data-map]");
  const heading = page.getByRole("heading", { level: 1 });
  const before = [await map.boundingBox(), await heading.boundingBox()];

  await node(page, "d:d2").hover();

  const detail = page.locator("[data-map-hover]");
  await expect(detail).toBeVisible();
  await expect(detail).toContainText("Data in one file, written out in full.");
  await expect(detail).toContainText("Where does the data live?");
  await expect(detail).toContainText("One JSON file");
  expect([await map.boundingBox(), await heading.boundingBox()]).toEqual(before);
});

test("jump_highlights_the_destination_card", async ({ page }) => {
  await expand(page, 2);
  await node(page, "d:d2").click();
  await action(page, "jump").click();

  await expect(page.locator("[data-panel=past]")).toBeVisible();
  await expect(page.locator('[data-past-round="2"] [data-past-question="q2"]')).toHaveAttribute("data-landed", "");
});

test("back_from_past_round_restores_expansion_history_selection_and_zoom", async ({ page }) => {
  await expand(page, 1, 2, 3);
  await node(page, "d:d2").click();
  await action(page, "show-path").click();
  await action(page, "map-zoom-in").click();
  const placement = async () => {
    const area = await page.locator("[data-map]").boundingBox();
    const { x, y, width, height } = await node(page, "d:d2").boundingBox();
    return { x: x - area.x, y: y - area.y, width, height };
  };
  const position = await placement();
  await action(page, "jump").click();
  await expect(page.locator("[data-panel=past]")).toBeVisible();

  await action(page, "back").click();

  await expect(page.locator("[data-panel=map]")).toBeVisible();
  await expect(action(page, "show-path")).toHaveAttribute("aria-pressed", "true");
  expect(await placement()).toEqual(position);
  await expect(node(page, "q:q5")).toBeVisible();
  await expect(node(page, "d:d2")).toHaveAttribute("data-selected", "");
});

test("rejected options appear only in the originating details", async ({ page }) => {
  await expand(page, 2);
  await expect(node(page, "r:0")).toHaveCount(0);
  await expect(page.locator('[data-to="r:0"]')).toHaveCount(0);
  await node(page, "d:d2").click();
  await expect(page.locator("[data-map-selection]")).toContainText("Needs a server");
  await node(page, "d:d3").click();
  await expect(page.locator("[data-map-selection]")).not.toContainText("A database");
});

test("decision_in_review_is_marked_on_the_map", async ({ shoryo, page }) => {
  await expand(page, 1, 2);
  await shoryo.op({ op: "request_review", decision: "d1" });

  await expect(mark(node(page, "d:d1"), "in-review")).toBeVisible();
  await expect(mark(node(page, "d:d2"), "in-review")).toHaveCount(0);
});

test("finished_picture_opens_from_every_tab", async ({ page }) => {
  for (const id of ["current", "past", "map", "decisions"]) {
    await tab(page, id).click();
    await action(page, "finished-picture").click();
    const picture = page.locator("[data-finished-picture]");
    await expect(picture.locator('[data-node="b"]')).toContainText("One file");
    await action(picture, "close").click();
    await expect(picture).toHaveCount(0);
  }
});

test("history highlights only prerequisites", async ({ page }) => {
  await expand(page, 1, 2, 3);
  await node(page, "d:d2").click();

  await action(page, "show-path").click();

  await expect(node(page, "d:d2")).toBeVisible();
  const premise = translator("en")("map.related-path");
  await expect(node(page, "d:d1")).toContainText(premise);
  await expect(page.locator("[data-map-selection] [data-link]")).toHaveCount(1);
  await expect(node(page, "d:d3")).not.toContainText(premise);
  await expect(node(page, "q:q5")).not.toContainText(premise);
});

test("review_marks_appear_on_dependents", async ({ shoryo, page }) => {
  await expand(page, 1, 2);
  await shoryo.submit();
  await shoryo.round({
    subject: "Revisit",
    questions: [question("q6", "Anything else?")],
    records: { decisions: [decision("d1", "Person and agent read cards", "q1")] },
  });

  await expect(mark(node(page, "d:d2"), "review")).toBeVisible();
  await expect(mark(node(page, "d:d3"), "review")).toHaveCount(0);
  await expect(mark(node(page, "d:d1"), "review")).toHaveCount(0);
});

test("finished_picture_draws_empty_slots_dashed", async ({ page }) => {
  await action(page, "finished-picture").click();

  const slot = page.locator('[data-finished-picture] [data-node="c"] rect');
  await expect(slot).toBeVisible();
  expect(await slot.evaluate((r) => getComputedStyle(r).strokeDasharray)).not.toBe("none");
  const filled = page.locator('[data-finished-picture] [data-node="b"] rect');
  expect(await filled.evaluate((r) => getComputedStyle(r).strokeDasharray)).toBe("none");
});

test("decision_source_link_jumps_to_its_question", async ({ page }) => {
  await page.locator('[data-tab="decisions"]').click();
  const item = page.locator('[data-panel=decisions] [data-record=decisions] [data-decision-item="d2"]');

  await action(item, "go-to-source").click();

  await expect(page.locator('[data-past-round="2"] [data-past-question="q2"]')).toHaveAttribute("data-landed", "");
  await action(page, "back").click();
  await expect(page.locator("[data-panel=decisions]")).toBeVisible();
});

test("selected_decision_can_be_put_in_review_and_stopped_from_the_map", async ({ shoryo, page }) => {
  await expand(page, 1);
  await node(page, "d:d1").click();
  const selection = page.locator("[data-map-selection]");

  await reviewAndConfirm(page, selection);
  await expect(mark(node(page, "d:d1"), "in-review")).toBeVisible();
  await action(selection, "stop-review").click();

  await expect(mark(node(page, "d:d1"), "in-review")).toHaveCount(0);
  const kinds = (await shoryo.wait()).map((event) => event.kind).filter((kind) => kind.startsWith("review"));
  expect(kinds).toEqual(["review_requested", "review_stopped"]);
});

test("Back restores the selected decision, the open issue and then the overview", async ({ page }) => {
  await page.locator('[data-open="round:2"]').click();
  await node(page, "d:d3").click();
  await action(page, "jump").click();
  await expect(page.locator('[data-past-round="2"] [data-past-question="q4"]')).toHaveAttribute("data-landed", "");

  await action(page, "back").click();
  await expect(page.locator("[data-panel=map]")).toBeVisible();
  await expect(node(page, "d:d3")).toHaveAttribute("data-selected", "");
  await action(page, "back").click();

  await expect(page.locator("[data-map-selection]")).toHaveCount(0);
  await expect(node(page, "d:d3")).toBeVisible();
  await action(page, "back").click();
  await expect(node(page, "round:2")).toBeVisible();
  await expect(action(page, "back")).toHaveCount(0);
});

test("switching tabs or zooming does not show Back", async ({ page }) => {
  await action(page, "map-zoom-in").click();
  for (const id of ["past", "decisions", "current", "map"]) await tab(page, id).click();

  await expect(page.locator("[data-panel=map]")).toBeVisible();
  await expect(action(page, "back")).toHaveCount(0);
});

test("unstamped_button_can_be_returned_from_with_back", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await tab(page, "current").click();
  const remaining = page.locator("[data-unstamped-count]");
  await remaining.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);

  await remaining.click();
  await expect(page.locator('[data-card="q5"]')).toHaveAttribute("data-landed", "");
  await expect.poll(() => page.evaluate(() => window.scrollY)).not.toBe(before);
  await action(page, "back").click();

  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before);
  await expect(action(page, "back")).toHaveCount(0);
});

test("back_skips_a_place_whose_card_is_gone", async ({ shoryo, page }) => {
  await tab(page, "current").click();
  await page.locator('[data-panel=current] [data-card="q5"] [data-decision="d2"]').click();
  await action(page.locator("[data-decision-detail]"), "go-to-source").click();
  await expect(page.locator('[data-past-round="2"] [data-past-question="q2"]')).toHaveAttribute("data-landed", "");
  await expect(action(page, "back")).toBeVisible();

  await shoryo.submit();
  await shoryo.round({ subject: "Next", questions: [question("q6", "Anything else?")] });

  await expect(page.locator('[data-panel=current] [data-card="q6"]')).toBeAttached();
  await expect(action(page, "back")).toHaveCount(0);
});
