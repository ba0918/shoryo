import { expect, test } from "./fixtures.js";
import { decision, question } from "./rounds.js";
import { action, node, tab } from "./screen.js";

const q = (id, group, premises = []) => ({ ...question(id, `${id}?`, { premises }), group });
const panel = (page) => page.locator("[data-map-selection]");
const toggle = (page, key) => page.locator(`[data-toggle="${key}"]`);
const link = (page, key) => panel(page).locator(`[data-link="${key}"]`);

async function sample(shoryo, page) {
  await shoryo.round({
    subject: "First",
    groups: [
      { id: "a", title: "Storage" },
      { id: "b", title: "Access" },
      { id: "c", title: "Format", parent: "a" },
      { id: "d", title: "Discarded" },
    ],
    questions: [q("file", "b"), q("read", "b"), q("discard", "d"), q("old")],
  });
  await shoryo.submit();
  await shoryo.round({
    subject: "Second",
    question_groups: { file: "c" },
    records: {
      decisions: [
        decision("x", "JSON", "file"),
        decision("y", "UTF8", "file"),
        decision("z", "Read", "read"),
        decision("u", "Legacy", "old"),
      ],
      rejected: [{ question: "file", text: "Binary", reason: "Opaque" }, {
        question: "discard",
        text: "Remote",
        reason: "Offline only",
      }],
    },
    questions: [q("join", "b", ["x", "y"]), q("reverse", "a", ["z"])],
  });
  await shoryo.submit();
  await shoryo.round({
    subject: "Third",
    records: { decisions: [decision("j", "Together", "join"), decision("r", "Local", "reverse")] },
    questions: [q("next", "a", ["j", "x"]), q("another", "c", ["y"])],
  });
  await page.goto(shoryo.url);
  await tab(page, "map").click();
}

test("only unclassified items use round groups; expansion is independent of scope", async ({ shoryo, page }) => {
  await sample(shoryo, page);
  await expect(page.locator("[data-map-node]")).toHaveCount(4);
  await expect(node(page, "g:a")).toContainText("1 subissue");
  await expect(node(page, "g:a")).toContainText("3 decisions");
  await expect(node(page, "g:a")).toContainText("In discussion");
  await expect(node(page, "round:1")).toContainText("0 subissues · 1 decision");
  await expect(node(page, "round:1")).not.toContainText("1 decisions");
  await expect(node(page, "round:1")).toContainText("First");
  await toggle(page, "g:a").click();
  await toggle(page, "g:c").click();
  await toggle(page, "g:b").click();
  await expect(node(page, "d:x")).toHaveCount(1);
  await expect(node(page, "d:r")).toBeVisible();
  await expect(node(page, "d:j")).toBeVisible();
  await toggle(page, "g:a").click();
  await expect(node(page, "d:x")).toHaveCount(0);
  await expect(node(page, "d:j")).toBeVisible();
  await action(page, "collapse-all").click();
  await expect(page.locator("[data-map-node]")).toHaveCount(4);
  await node(page, "g:a").dblclick();
  await page.locator('[data-open="g:c"]').click();
  await expect(node(page, "d:y")).toBeVisible();
  await page.locator("[data-crumb='g:a']").click();
  await expect(node(page, "g:c")).toBeVisible();
  await page.locator("[data-crumb='root']").click();
  await node(page, "g:d").click();
  await expect(panel(page)).toContainText("Offline only");
  await expect(node(page, "g:d")).toContainText("0 decisions");
  await node(page, "g:a").click();
  await expect(panel(page)).toContainText("Opaque");
  await link(page, "d:x").click();
  await expect(panel(page)).toContainText("Opaque");
});

test("directional counts use pairs but trace and impact use distinct reachable items", async ({ shoryo, page }) => {
  await sample(shoryo, page);
  await expect(page.locator('[data-map-edge="g:a->g:b"]')).toHaveText("2");
  await expect(page.locator('[data-map-edge="g:b->g:a"]')).toHaveText("2");
  await node(page, "g:a").click();
  await action(panel(page), "impact").click();
  await expect(panel(page).locator("[data-link]")).toHaveCount(1);
  await expect(link(page, "d:j")).toContainText("Access");
  await expect(node(page, "g:b")).toHaveAttribute("data-relation", "impact");
  await link(page, "d:j").click();
  await action(panel(page), "show-path").click();
  await expect(panel(page).locator("[data-link]")).toHaveCount(2);
  await link(page, "d:x").click();
  await action(panel(page), "impact").click();
  await expect(panel(page).locator("[data-link]")).toHaveCount(2);
  await expect(link(page, "q:next")).toBeVisible();
  await expect(link(page, "q:another")).toHaveCount(0);
  await action(page, "map-now").click();
  await expect(panel(page).locator("[data-link]")).toHaveCount(2);
  await link(page, "q:next").click();
  await expect(panel(page).locator('[data-level="1"] [data-link]')).toHaveCount(2);
  await expect(panel(page).locator('[data-level="2"] [data-link]')).toHaveCount(1);
  await expect(link(page, "d:y")).toContainText("Format");
  await expect(link(page, "d:x")).toHaveCount(1);
  await action(panel(page), "impact").click();
  await expect(panel(page)).toContainText("No dependents");
});

test("the current question shortcut opens history or stays disabled; narrow details close by keyboard", async ({ shoryo, page }) => {
  await shoryo.round({ subject: "One", questions: [q("one")] });
  await page.goto(shoryo.url);
  await tab(page, "map").click();
  await page.setViewportSize({ width: 390, height: 740 });
  await page.locator('[data-language="ja"]').click();
  await action(page, "map-now").click();
  await expect(panel(page)).toContainText("前提はありません");
  await expect(page.locator("[data-map]")).toHaveAttribute("inert", "");
  await expect(action(panel(page), "show-path")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  await expect(node(page, "q:one")).toBeFocused();
  await shoryo.submit();
  await shoryo.round({ subject: "Result" });
  await expect(action(page, "map-now")).toBeDisabled();
});

test("a double click on the rightmost issue opens it even where the inspector appears", async ({ shoryo, page }) => {
  await sample(shoryo, page);
  await node(page, "round:1").dblclick();
  await expect(node(page, "d:u")).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
});

test("Back skips a selection moved out of the open issue by reclassification", async ({ shoryo, page }) => {
  await sample(shoryo, page);
  await node(page, "g:a").click();
  await link(page, "d:x").click();
  await action(page, "jump").click();
  await shoryo.submit();
  await shoryo.round({ subject: "Update", question_groups: { file: "b" } });
  await expect(page.locator("[data-panel=current] [data-result]")).toBeAttached();
  await action(page, "back").click();
  await expect(node(page, "g:a")).toHaveAttribute("data-selected", "");
  await expect(link(page, "d:x")).toHaveCount(0);
  await node(page, "g:b").click();
  await expect(link(page, "d:x")).toBeVisible();
  await expect(link(page, "d:y")).toBeVisible();
  await expect(panel(page)).toContainText("Opaque");
});
