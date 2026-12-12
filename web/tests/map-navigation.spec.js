// The map's labels, details, zoom and pan (docs/spec/screen.md, "地図").
import { test, expect } from "./fixtures.js";
import { translator } from "../strings.js";
import { decision, question, twoRounds } from "./rounds.js";
import { action, inside, intersects, node, tab } from "./screen.js";

const details = (page) => page.locator("[data-map-selection]");

const LONG_NAME = "人が読むカードは、たたんだままでも問いと選択肢と推奨と結果が一目でわかるようにする";

/// Round 3 adds d2 (from q2, on d1) with a long Japanese name and d3 (from q4), and rejects an
/// option of q2; it asks q5 on d2.
const roundThree = {
  subject: "Access",
  questions: [question("q5", "Who may read the file?", { premises: ["d2"] })],
  records: {
    decisions: [decision("d2", LONG_NAME, "q2"), decision("d3", "Only the person deletes", "q4")],
    rejected: [{ text: "A database", reason: "Needs a server", question: "q2" }],
  },
};

const nodeWidth = async (page, key) => (await node(page, key).locator("rect").boundingBox()).width;

async function resize(page, size) {
  await page.setViewportSize(size);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

test("zoom and pan survive switching to narrow layout and back", async ({ shoryo, page }) => {
  await twoRounds(shoryo);
  await page.goto(shoryo.url);
  await tab(page, "map").click();
  await action(page, "map-zoom-in").click();
  const area = await page.locator("[data-map]").boundingBox();
  await page.mouse.move(area.x + 90, area.y + 60);
  await page.mouse.down();
  await page.mouse.move(area.x + 40, area.y + 90);
  await page.mouse.up();
  const first = node(page, "round:1");
  const before = await first.boundingBox();
  const original = page.viewportSize();
  await resize(page, { ...original, width: 600 });
  expect((await first.boundingBox()).width).toBeCloseTo(before.width);
  await resize(page, original);
  await expect.poll(() => first.boundingBox()).toEqual(before);
});

test("an answer change keeps focus on the current issue in the breadcrumb", async ({ shoryo, page }) => {
  await twoRounds(shoryo);
  await page.goto(shoryo.url);
  await tab(page, "map").click();
  await page.locator('[data-open="round:2"]').press("Enter");
  const location = page.getByRole("navigation").getByText(/Storage/);
  await expect(location).toBeFocused();
  await shoryo.op({ op: "choose", question: "q2", option: 1 });
  await expect(page.locator('[data-card="q2"]').getByRole("radio", { name: "A database", includeHidden: true })).toBeChecked();
  await expect(location).toBeFocused();
});

test.describe("with a mouse", () => {
  test.beforeEach(async ({ shoryo, page }) => {
    await twoRounds(shoryo);
    await shoryo.submit();
    await shoryo.round(roundThree);
    await page.goto(shoryo.url);
    await tab(page, "map").click();
    await expect(page.locator("[data-map]")).toBeVisible();
    for (const n of [1,2,3]) await page.locator(`[data-toggle="round:${n}"]`).click();
  });

  test("long_japanese_label_stays_inside_its_node_box", async ({ page }) => {
    const box = await node(page, "d:d2").locator("rect").boundingBox();

    const lines = await node(page, "d:d2").locator("text").all();
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(inside(await line.boundingBox(), box)).toBe(true);
  });

  test("hover_box_is_fully_visible_and_has_no_null_line", async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 600 });
    for (const key of ["q:q5", "d:d2"]) {
      await node(page, key).hover();
      const hover = page.locator("[data-map-hover]");
      await expect(hover).toBeVisible();
      await expect(hover).toBeInViewport({ ratio: 1 });
      await expect(hover).not.toContainText("null");
    }
  });

  test("map_zooms_and_moves_inside_its_area", async ({ page }) => {
    const area = page.locator("[data-map]");
    const before = await node(page, "d:d1").locator("rect").boundingBox();
    const scrolled = await page.evaluate(() => window.scrollY);
    const centre = await area.boundingBox();

    await page.mouse.move(centre.x + centre.width / 2, centre.y + centre.height / 2);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -400);
    await page.keyboard.up("Control");
    await expect.poll(() => nodeWidth(page, "d:d1")).toBeGreaterThan(before.width);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
    const zoomed = await node(page, "d:d1").locator("rect").boundingBox();
    await page.mouse.move(centre.x + 20, centre.y + centre.height - 20);
    await page.mouse.down();
    await page.mouse.move(centre.x + 120, centre.y + centre.height - 60, { steps: 5 });
    await page.mouse.up();

    const moved = await node(page, "d:d1").locator("rect").boundingBox();
    expect(moved.x).toBeGreaterThan(zoomed.x + 50);
    await action(page, "map-fit").click();
    await expect(node(page, "q:q5")).toBeInViewport();
    await expect(node(page, "d:d1")).toBeInViewport();
  });

  test("focusing_a_point_shows_its_details", async ({ page }) => {
    const before = await page.locator("[data-map]").boundingBox();
    await node(page, "d:d2").focus();
    await expect(page.locator("[data-map-hover]")).toBeVisible();
    await expect(page.locator("[data-map-hover]")).toContainText(`${LONG_NAME}, written out in full.`);
    expect(await page.locator("[data-map]").boundingBox()).toEqual(before);
    await tab(page, "map").focus();
    await expect(page.locator("[data-map-hover]")).toBeHidden();
  });

  test("plain_wheel_over_the_map_scrolls_the_page_and_shows_the_hint", async ({ page }) => {
    await page.locator('[data-language="ja"]').click();
    await page.setViewportSize({ width: 900, height: 400 });
    const before = await nodeWidth(page, "d:d1");
    const box = await page.locator("[data-map]").boundingBox();
    await page.mouse.move(box.x + 20, box.y + 30);
    await page.mouse.wheel(0, 100);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    expect(await nodeWidth(page, "d:d1")).toBeCloseTo(before);
    await expect(page.locator("[data-wheel-hint]")).toHaveText("Ctrl＋ホイールで拡大");
  });

  test("ctrl_or_meta_wheel_zooms_the_map_and_prevents_the_default", async ({ page }) => {
    for (const modifier of ["ctrlKey", "metaKey"]) {
      const before = await nodeWidth(page, "d:d1");
      expect(await page.locator("[data-map]").evaluate((el, modifier) => {
        const event = new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true, [modifier]: true });
        el.dispatchEvent(event);
        return event.defaultPrevented;
      }, modifier)).toBe(true);
      await expect.poll(() => nodeWidth(page, "d:d1")).toBeGreaterThan(before);
    }
  });

  test("focusing_a_point_outside_the_view_pans_it_into_view", async ({ page }) => {
    await resize(page, { width: 650, height: 600 });
    const before = await node(page, "q:q5").locator("rect").boundingBox();
    expect(inside(before, await page.locator("[data-map]").boundingBox())).toBe(false);
    await node(page, "q:q5").focus();
    await expect.poll(async () => inside(await node(page, "q:q5").locator("rect").boundingBox(), await page.locator("[data-map]").boundingBox())).toBe(true);
  });

  test("cards_and_edge_counts_do_not_overlap_at_default_zoom", async ({ page }) => {
    await node(page, "d:d2").click();
    await action(details(page), "show-path").click();
    await expect(node(page, "d:d3")).not.toContainText(translator("en")("map.related-path"));

    const boxes = [];
    for (const shape of await page.locator("[data-map] .map-node rect, [data-map] .edge-label").all()) {
      if (await shape.isVisible()) boxes.push(await shape.boundingBox());
    }
    expect(await page.locator("[data-map] .edge-label").count()).toBeGreaterThan(0);
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) expect(intersects(boxes[i], boxes[j])).toBe(false);
    }
  });
});

test.describe("with touch", () => {
  test.use({ hasTouch: true });

  test.beforeEach(async ({ shoryo, page }) => {
    await twoRounds(shoryo);
    await shoryo.submit();
    await shoryo.round(roundThree);
    await page.goto(shoryo.url);
    await tab(page, "map").click();
    await expect(page.locator("[data-map]")).toBeVisible();
    await page.locator('[data-toggle="round:2"]').tap();
  });

  test("tapping a node opens details without collapsing its issue", async ({ page }) => {
    await node(page, "d:d2").tap();

    await expect(details(page)).toBeVisible();
    await expect(details(page)).toContainText(`${LONG_NAME}, written out in full.`);
    await expect(action(details(page), "show-path")).toBeVisible();
    await expect(page.locator('[data-toggle="round:2"]')).toHaveAttribute("aria-expanded", "true");
    await expect(node(page, "d:d3")).toBeVisible();
  });
});
