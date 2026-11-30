// Reading a long line takes time in proportion to its length: a text part written as one line
// full of unclosed marks must not stop the screen.
import { test, expect } from "./fixtures.js";

test.beforeEach(async ({ shoryo, page }) => {
  await page.goto(shoryo.url);
});

/// Lines of millions of characters, each made of one mark that pairs with nothing or with
/// something far away, so a reader that searches from each mark again is slow on every one.
const LINES = {
  "unclosed bold": ["**a ", 500_000],
  "closed bold": ["**a** ", 333_334],
  "unclosed link text": ["[", 2_000_000],
  "unclosed link targets": ["[a](", 500_000],
  "unpaired parentheses after a URL": [")", 2_000_000],
  // Each length of run can stay unclosed once, so this line needs more characters to be slow.
  "backtick runs of growing length": [null, 4_000_000],
};

for (const [name, [unit, count]] of Object.entries(LINES)) {
  test(`a line of ${name} is read in seconds`, async ({ page }) => {
    const elapsed = await page.evaluate(async ([unit, count]) => {
      const { parseText } = await import("./text-format.js");
      let line = "";
      if (unit === null) for (let length = 1; line.length < count; length += 1) line += "`".repeat(length) + "a";
      else line = (unit === ")" ? "http://a.b/" : "") + unit.repeat(count);
      const started = performance.now();
      parseText(line);
      return performance.now() - started;
    }, [unit, count]);
    expect(elapsed).toBeLessThan(5_000);
  });
}
