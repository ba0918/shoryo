import { expect, test } from "./fixtures.js";
import { decision, question } from "./rounds.js";
import { action, node, tab } from "./screen.js";

const connections = [[1, 5, 1], [2, 6, 2], [1, 4, 3], [2, 3, 4], [5, 1, 5], [4, 1, 2], [3, 2, 3]];

async function sixIssues(shoryo, page) {
  const groups = ["Registration", "Catalog", "Search", "Access", "Sharing", "Display"]
    .map((title, index) => ({ id: String(index + 1), title }));
  await shoryo.round({
    title: "Reading club",
    subject: "Library",
    groups,
    questions: groups.map(({ id, title }) => ({ ...question(id, `${title}?`), group: id })),
  });
  await shoryo.submit();
  const decisions = [];
  const questions = connections.map(([from, to, count]) => {
    const premises = Array.from({ length: count }, (_, i) => `${from}-${i}`);
    for (const id of premises) {
      if (!decisions.some((d) => d.id === id)) decisions.push(decision(id, `Rule ${id}`, String(from)));
    }
    return {
      ...question(`${from}:${to}`, `How should we handle ${groups[to - 1].title}?`, { premises }),
      group: String(to),
    };
  });
  await shoryo.round({ subject: "Policies", records: { decisions }, questions });
  await page.goto(shoryo.url);
  await tab(page, "map").click();
}

test("Hover and selection distinguish incoming and outgoing connections; a count isolates one arrow", async ({ shoryo, page }) => {
  await sixIssues(shoryo, page);
  await action(page, "map-fit").click();
  const edge = (a, b) => page.locator(`[data-map-edge="g:${a}->g:${b}"]`);
  const stroke = (el) => el.evaluate((item) => getComputedStyle(item).stroke);
  const opacity = (el) => el.evaluate((item) => Number(getComputedStyle(item).opacity));
  const incoming = edge(3, 2), outgoing = edge(2, 6), other = edge(1, 5);
  const normal = await opacity(other);
  const card = node(page, "g:2");
  await card.hover();
  expect(await opacity(other)).toBeLessThan(normal);
  const blue = await stroke(incoming.locator("path").first());
  const orange = await stroke(outgoing.locator("path").first());
  expect(blue).not.toBe(orange);
  expect(await stroke(node(page, "g:6").locator("rect"))).toBe(orange);
  await outgoing.locator("text").hover();
  expect(await opacity(incoming)).toBeLessThan(await opacity(outgoing));
  expect(await stroke(card.locator("rect"))).toBe(blue);
  await card.click();
  await tab(page, "map").hover();
  expect(await opacity(other)).toBeLessThan(normal);
  await action(page, "close-details").click();
  expect(await opacity(other)).toBe(normal);
  await card.focus();
  await page.keyboard.press("Tab");
  expect(await opacity(other)).toBeLessThan(normal);
});

async function readableConnections(page) {
  await action(page, "map-fit").click();
  for (const [from, to, count] of connections) {
    await expect(page.locator(`[data-map-edge="g:${from}->g:${to}"]`)).toHaveText(String(count));
  }
  const conflicts = await page.locator("[data-map]").evaluate((area) => {
    const cards = [...area.querySelectorAll("[data-map-node]")].map((n) => n.parentElement.getBoundingClientRect());
    const wires = [...area.querySelectorAll("[data-map-edge]")].map((edge) => {
      const path = edge.querySelector("path");
      const matrix = path.getScreenCTM();
      const points = [];
      for (let s = 1, length = path.getTotalLength(); s < length; s += 2) {
        points.push(path.getPointAtLength(s).matrixTransform(matrix));
      }
      return {
        id: edge.dataset.mapEdge,
        label: edge.querySelector("text").getBoundingClientRect(),
        points,
        scale: matrix.a,
      };
    });
    const inside = (p, b) => p.x > b.left && p.x < b.right && p.y > b.top && p.y < b.bottom;
    const errors = [];
    for (const { id, label, points, scale } of wires) {
      if (points.some((p) => cards.some((b) => inside(p, b)))) errors.push(`${id} behind a card`);
      for (const other of wires) {
        if (other.id === id) continue;
        const b = other.label;
        if (b.left < label.right && label.left < b.right && b.top < label.bottom && label.top < b.bottom) {
          errors.push(`${id} and ${other.id} counts overlap`);
        }
        if (points.some((p) => inside(p, b))) errors.push(`${id} crosses ${other.id} count`);
        // A crossing is fine. Two paths following each other for a stretch lose their identities.
        let shared = 0;
        for (const p of points) {
          shared = other.points.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 1.2 * scale) ? shared + 1 : 0;
          if (shared > 6) {
            errors.push(`${id} and ${other.id} run together`);
            break;
          }
        }
      }
    }
    return errors;
  });
  expect(conflicts).toEqual([]);
}

for (const width of [1440, 390]) {
  test(`six issues keep crossing and opposing dependencies distinguishable at ${width}px`, async ({ shoryo, page }) => {
    await page.setViewportSize({ width, height: 900 });
    await sixIssues(shoryo, page);
    await readableConnections(page);
    for (const group of [1, 3, 5]) {
      await page.locator(`[data-toggle="g:${group}"]`).press("Enter");
    }
    await readableConnections(page);
  });
}
