// Text parts read for every format: in the background, the option details and the replies, in
// past rounds, in topics stored before, at every width (docs/spec/text-format.md, "対象",
// "表の表示", "解釈の仕方と安全境界", "抜き出しと短い表示", "データと LLM に渡すもの").
import { test, expect } from "./fixtures.js";
import { question } from "./rounds.js";
import { action, card, storedTopic } from "./screen.js";

const formatted = [
  "Compare:",
  "| Kind | Size |",
  "|:--|--:|",
  "| `json` | **small** |",
  "- one",
  "- two",
  "3. three",
  "## Heading",
  "> quoted",
  "See [the guide](https://example.com/guide).",
].join("\n");

const text = (body) => [{ type: "text", body }];

/// Round 1 with q1, whose background and first option's details are `body`, its card open.
async function prepare(shoryo, page, body) {
  const q = question("q1", "Which store?");
  q.background = text(body);
  q.options[0].description = text(body);
  await shoryo.round({ subject: "Formats", questions: [q] });
  await page.goto(shoryo.url);
  await action(card(page, "q1"), "open").click();
  return card(page, "q1");
}

async function readsEveryFormat(part) {
  await expect(part.locator("table th")).toHaveText(["Kind", "Size"]);
  await expect(part.locator("table td").first().locator("code")).toHaveText("json");
  await expect(part.locator("table td").nth(1).locator("strong")).toHaveText("small");
  await expect(part.locator("table th").nth(1)).toHaveCSS("text-align", "right");
  await expect(part.locator("ul > li")).toHaveText(["one", "two"]);
  await expect(part.locator("ol")).toHaveAttribute("start", "3");
  await expect(part).not.toContainText("|");
  expect(Number(await part.getByText("Heading", { exact: true }).evaluate((line) => getComputedStyle(line).fontWeight))).toBeGreaterThanOrEqual(600);
  await expect(part).not.toContainText("#");
  await expect(part.getByText("quoted", { exact: true })).toBeVisible();
  await expect(part).not.toContainText(">");
  await expect(part.locator("a")).toHaveText("the guide");
  await expect(part.locator("a")).toHaveAttribute("href", "https://example.com/guide");
}

test("the background, the option details and a reply read every format, in past rounds too", async ({ shoryo, page }) => {
  const scope = await prepare(shoryo, page, formatted);
  await readsEveryFormat(scope.locator(".context [data-part=text]"));
  await readsEveryFormat(scope.locator(".option-description [data-part=text]").first());
  await shoryo.op({ op: "ask", question: "q1", text: "Explain" });
  await shoryo.reply(1, { text: formatted });
  await readsEveryFormat(scope.locator("[data-reply] [data-part=text]"));

  await shoryo.submit();
  await shoryo.round({ subject: "Next", questions: [question("q2", "Next?")] });
  await page.getByRole("tab", { name: "Past rounds" }).click();
  const past = page.locator("[data-past-question=q1]");
  await action(past, "open").click();
  await readsEveryFormat(past.locator(".context [data-part=text]"));
  await readsEveryFormat(past.locator(".option-description [data-part=text]").first());
  await readsEveryFormat(past.locator("[data-reply] [data-part=text]"));
});

test("a follow-up quotes a reply that starts with a table without its pipes and dashes", async ({ shoryo, page }) => {
  const scope = await prepare(shoryo, page, "Plain");
  await shoryo.op({ op: "ask", question: "q1", text: "Explain" });
  await shoryo.reply(1, { text: "| 回 | 1 |\n|---|---|\n| `a` | **b** |" });
  await action(scope.locator("[data-ask='1']"), "follow-up").click();
  await expect(scope.locator(".following-text")).toHaveText("回 1\na b");
  await shoryo.op({ op: "ask", question: "q1", text: "Continue", follows: 1 });
  await expect(scope.locator("[data-quote]")).toHaveText("回 1\na b");
});

test("a follow-up quotes a reply that starts with a link by its text only, as characters", async ({ shoryo, page }) => {
  const scope = await prepare(shoryo, page, "Plain");
  await shoryo.op({ op: "ask", question: "q1", text: "Explain" });
  await shoryo.reply(1, { text: "[the guide](https://example.com/guide) says so" });
  await action(scope.locator("[data-ask='1']"), "follow-up").click();
  await expect(scope.locator(".following-text")).toHaveText("the guide says so");
  await expect(scope.locator(".following-text a")).toHaveCount(0);
  await shoryo.op({ op: "ask", question: "q1", text: "Continue", follows: 1 });
  await expect(scope.locator("[data-quote]")).toHaveText("the guide says so");
  await expect(scope.locator("[data-quote] a")).toHaveCount(0);
});

test("a table in a topic stored before shows as a table without changing the stored text", async ({ shoryo, page }) => {
  await prepare(shoryo, page, "Plain");
  const stored = "Before\n| a | b |\n|---|---|\n| 1 | 2 |";
  await shoryo.restartWithStoredState((topic) => {
    topic.rounds[0].questions[0].background = text(stored);
  });
  await page.goto(shoryo.url);
  await action(card(page, "q1"), "open").click();
  await expect(card(page, "q1").locator(".context table td")).toHaveText(["1", "2"]);
  expect((await storedTopic(shoryo)).rounds[0].questions[0].background).toEqual(text(stored));
});

test("markup written in cells and items stays characters and fetches nothing", async ({ shoryo, page }) => {
  const requested = [];
  page.on("request", (request) => { if (request.url().includes("untrusted.invalid")) requested.push(request.url()); });
  const markup = '<img src="https://untrusted.invalid/i" onerror="window.formatExecuted=true"><script>window.formatExecuted=true</script>';
  const scope = await prepare(shoryo, page, `| ${markup} |\n|---|\n| **${markup}** |\n- \`${markup}\``);
  const part = scope.locator(".context [data-part=text]");
  await expect(part.locator("th")).toHaveText(markup);
  await expect(part.locator("td strong")).toHaveText(markup);
  await expect(part.locator("li code")).toHaveText(markup);
  await expect(scope.locator("img, script")).toHaveCount(0);
  expect(await page.evaluate(() => window.formatExecuted)).toBeUndefined();
  expect(requested).toEqual([]);
});

test.describe("tables fit the card", () => {
  const path = `/srv/${"a".repeat(36)}/${"b".repeat(38)}`;
  const tables = {
    seven: `| ${[1, 2, 3, 4, 5, 6, 7].map((n) => `Column ${n}`).join(" | ")} |\n|${"---|".repeat(7)}\n| ${[1, 2, 3, 4, 5, 6, 7].map((n) => `value ${n} with words`).join(" | ")} |`,
    long: `| Item | Note |\n|---|---|\n| one | ${"word ".repeat(23)}end |`,
    path: `| File | Kind |\n|---|---|\n| ${path} | log |`,
  };

  for (const [width, label] of [[1280, "wide"], [360, "narrow"]]) {
    test(`at a ${label} width no table spills out or scrolls, and the text keeps its size`, async ({ shoryo, page }) => {
      await page.setViewportSize({ width, height: 900 });
      const q = question("q1", "Which store?");
      q.background = Object.values(tables).map((body) => ({ type: "text", body }));
      q.options[0].description = text(tables.path);
      await shoryo.round({ subject: "Tables", questions: [q] });
      await page.goto(shoryo.url);
      await action(card(page, "q1"), "open").click();
      await shoryo.op({ op: "ask", question: "q1", text: "Explain" });
      await shoryo.reply(1, { text: tables.seven });
      const scope = card(page, "q1");
      if (width === 360) await action(scope, "open-chat").click();
      await expect(scope.locator("[data-reply] table")).toBeVisible();
      const measured = await scope.evaluate((cardElement) => {
        return [...cardElement.querySelectorAll("[data-part=text] table")].map((table) => {
          const cardBox = table.closest(".chat-pane, .card").getBoundingClientRect();
          const box = table.getBoundingClientRect();
          const part = table.closest("[data-part=text]");
          return {
            inside: box.left >= cardBox.left - 0.5 && box.right <= cardBox.right + 0.5,
            withinPart: table.scrollWidth <= part.clientWidth + 0.5 && part.scrollWidth <= part.clientWidth + 0.5,
            cellSize: getComputedStyle(table.querySelector("td")).fontSize,
            partSize: getComputedStyle(part).fontSize,
            headers: table.querySelectorAll("thead th").length,
          };
        });
      });
      expect(measured.length).toBe(5);
      for (const table of measured) {
        expect(table).toMatchObject({ inside: true, withinPart: true });
        expect(table.cellSize).toBe(table.partSize);
        expect(table.headers).toBeGreaterThan(0);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }
});
