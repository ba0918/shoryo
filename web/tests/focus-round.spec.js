import { test, expect } from "./fixtures.js";
import { decision, question, twoRounds } from "./rounds.js";
import { action, card, node, tab } from "./screen.js";

test.beforeEach(async ({ shoryo, page }) => {
  await twoRounds(shoryo);
  await page.goto(shoryo.url);
  await expect(card(page, "q2")).toBeVisible();
});

test("switching questions preserves the conversation draft and focuses the selected heading", async ({ page }) => {
  const first = card(page, "q2");
  const field = first.locator("[data-field=ask]");
  await field.fill("Why?");
  await expect(card(page, "q4")).toBeHidden();
  await page.locator("[data-select-question=q4]").click();
  await expect(card(page, "q4").getByRole("heading").first()).toBeFocused();
  await expect(card(page, "q4").locator("[data-field=ask]")).toHaveValue("");
  await page.locator("[data-select-question=q2]").click();
  await expect(field).toHaveValue("Why?");
});

test("presets append to the question being composed", async ({ page }) => {
  const first = card(page, "q2");
  const field = first.locator("[data-field=ask]");
  await field.fill("Why?");
  await first.locator(".quick-fold summary").click();
  await action(first, "quick-ask").first().click();
  await expect(field).toHaveValue("Why?\nExplain more");
});

test("reading modes fit diagrams, keep manual zoom and return to a draft", async ({ page, shoryo }) => {
  const scope = card(page, "q2");
  const pane = scope.locator(".chat-pane");
  await shoryo.op({ op: "ask", question: "q2", text: "How?" });
  await shoryo.reply(1, { parts: [
    { type: "flow", title: "Path", role: "example", nodes: [
      { id: "start", label: "First", kind: "start", position: { x: 130, y: 100 } },
      { id: "end", label: "Last", kind: "end", position: { x: 800, y: 100 } },
    ], edges: [], canvas: { width: 960, height: 220 } },
    { type: "code", role: "example", language: "pseudocode", body: "if ready:\n    notify()" },
  ] });
  const svg = pane.locator(".explanation-inline-surface svg");
  await expect(svg).toBeVisible();
  const width = async el => (await el.boundingBox()).width;
  const initial = await width(pane);
  await expect.poll(() => width(svg)).toBeLessThan(initial);
  const field = pane.locator("[data-field=ask]");
  await field.fill("Another question");
  await action(pane, "expand-chat").click();
  expect(await width(pane)).toBeGreaterThan(initial);
  await expect.poll(() => width(svg)).toBeGreaterThan(initial);
  await pane.getByRole("button", { name: "Zoom in", exact: true }).click();
  const zoomed = await width(svg);
  await action(pane, "fullscreen-chat").click();
  await expect(scope.locator(".options")).toBeHidden();
  await expect.poll(() => width(svg)).toBeCloseTo(zoomed);
  await action(pane, "enlarge-code").click();
  await expect(page.getByRole("dialog").locator("pre")).toHaveText("if ready:\n    notify()");
  await page.keyboard.press("Escape");
  await expect(scope.locator(".options")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(scope.locator(".options")).toBeVisible();
  await expect(field).toHaveValue("Another question");
  expect(await width(pane)).toBeGreaterThan(initial);
});

test("one finger over a chat diagram scrolls the conversation without opening the diagram", async ({ page, shoryo, context }) => {
  const pane = card(page, "q2").locator(".chat-pane");
  await shoryo.op({ op: "ask", question: "q2", text: "Example?" });
  await shoryo.reply(1, { parts: [
    { type: "flow", title: "Steps", role: "example", nodes: [{ id: "a", kind: "process", label: "Work" }], edges: [] },
    { type: "text", body: "Details\n".repeat(80) },
  ] });
  const surface = pane.locator(".explanation-inline-surface");
  await expect(surface.locator("svg")).toBeVisible();
  const log = pane.locator(".exchanges");
  await log.evaluate(el => { el.scrollTop = 0; });
  const box = await surface.boundingBox();
  const cdp = await context.newCDPSession(page);
  const touch = (type, y) => cdp.send("Input.dispatchTouchEvent", { type,
    touchPoints: y ? [{ x: box.x + 50, y: box.y + y }] : [] });
  await touch("touchStart", 70);
  await touch("touchMove", 20);
  await touch("touchEnd");
  await expect.poll(() => log.evaluate(el => el.scrollTop)).toBeGreaterThan(30);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("chat is alongside the options and closing it widens the answer", async ({ page }) => {
  const first = card(page, "q2");
  const options = first.locator(".options");
  const box = await options.boundingBox();
  const ask = first.locator("[data-field=ask]");
  expect((await ask.boundingBox()).x).toBeGreaterThanOrEqual(box.x + box.width);
  await action(first, "close-chat").click();
  await expect(ask).toBeHidden();
  expect((await options.boundingBox()).width).toBeGreaterThan(box.width);
  await action(first, "open-chat").click();
  await expect(ask).toBeFocused();
});

test("the question path excludes unrelated questions and Back restores the selection", async ({ page }) => {
  await action(card(page, "q2"), "question-path").click();
  await expect(node(page, "q:q2")).toBeVisible();
  await expect(page.locator('[data-map-selection] [data-link="q:q4"]')).toHaveCount(0);
  await expect(page.locator('[data-map-selection] [data-link="d:d1"]')).toBeVisible();
  await page.locator('[data-map-selection] [data-link="d:d1"]').click();
  await action(page,"jump").click();
  await expect(page.locator('[data-past-question="q1"]')).toHaveAttribute("data-landed","");
  await action(page,"back").click();
  await expect(node(page,"d:d1")).toHaveAttribute("data-selected","");
  await action(page,"back").click();
  await expect(action(page,"show-path")).toHaveAttribute("aria-pressed","true");
  await action(page, "back").click();
  await expect(tab(page, "current")).toHaveAttribute("aria-selected", "true");
  await expect(card(page, "q2")).toBeVisible();
});

test("edit from confirmation returns directly to the answer without sending", async ({ page }) => {
  await action(card(page, "q2"), "stamp").click();
  await page.locator("[data-select-question=q4]").click();
  await action(card(page, "q4"), "stamp").click();
  await action(page, "send").click();
  await action(page.locator("[data-confirm-question=q2]"), "edit-answer").click();
  await expect(card(page, "q2").getByRole("heading").first()).toBeFocused();
  await expect(action(card(page, "q2"), "stamp")).toBeEnabled();
});

test("finished picture links open the matching current question and decision", async ({ shoryo, page }) => {
  await shoryo.submit();
  await shoryo.round({
    subject: "Rollout",
    questions: [question("q5", "When?"), question("q6", "Where?")],
    records: { decisions: [decision("d2", "One file", "q2")] },
    finished_picture: "d2 = File\nq6 = ? Location\n| d2 | q6 |\nd2 -> q6",
  });
  await expect(card(page, "q5")).toBeVisible();
  await action(page, "finished-picture").click();
  await page.locator("[data-finished-picture] [data-node=q6]").click();
  await expect(card(page, "q6")).toBeVisible();
  await expect(page.getByRole("dialog")).toBeHidden();
  await action(page, "finished-picture").click();
  await page.locator("[data-finished-picture] [data-node=d2]").press("Enter");
  await expect(page.locator("[data-decision-detail=d2]")).toContainText("One file");
});

test("phone chat slides over the bottom and the index remains reachable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const scope = card(page, "q2");
  await action(scope, "open-chat").click();
  const pane = scope.locator(".chat-pane");
  const top = (await pane.boundingBox()).y;
  expect(top).toBeGreaterThan(350);
  const choice = await scope.getByRole("radio", { checked: true }).boundingBox();
  expect(choice.y).toBeGreaterThan((await page.getByRole("banner").boundingBox()).height);
  expect(choice.y + choice.height).toBeLessThan(top);
  await action(scope, "close-chat").click();
  await page.locator(".index-title").click();
  await page.locator("[data-select-question=q4]").click();
  await expect(card(page, "q4").getByRole("heading").first()).toBeInViewport();
  await expect(page.locator(".index-title")).toHaveAttribute("aria-expanded", "false");
});

test("scrolling through long replies leaves the selected option in place", async ({ page, shoryo }) => {
  const scope = card(page, "q2");
  await shoryo.op({ op: "ask", question: "q2", text: "Why?" });
  await shoryo.reply(1, { text: "More details about the file. ".repeat(80) });
  await expect(scope.locator("[data-reply]")).toContainText("More details");
  const choice = scope.getByRole("radio", { checked: true });
  const before = await choice.boundingBox();
  const scroll = await scope.locator("[data-exchanges]").evaluate(el => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop;
  });
  expect(scroll).toBeGreaterThan(0);
  expect(await choice.boundingBox()).toEqual(before);
});
