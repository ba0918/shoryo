// The Markdown subset a text part's body and a short text are read with
// (docs/spec/text-format.md, "解釈する書式"), each format beside a near miss that stays text.
import { test, expect } from "./fixtures.js";

test.beforeEach(async ({ shoryo, page }) => {
  await page.goto(shoryo.url);
});

/// The body of a text part as the screen builds it, as markup.
const body = (page, text) => page.evaluate(async (text) => {
  const { formattedText } = await import("./components/formatted-text.js");
  const box = document.createElement("div");
  box.append(...formattedText(text));
  return box.innerHTML;
}, text);

/// A short text as the screen builds it, as markup.
const short = (page, text) => page.evaluate(async (text) => {
  const { inlineCode } = await import("./components/formatted-text.js");
  const box = document.createElement("div");
  box.append(...inlineCode(text));
  return box.innerHTML;
}, text);

const plain = (page, text) => page.evaluate(async (text) => (await import("./text-format.js")).plainText(text), text);

const table = (head, rows) =>
  `<div class="table-box"><table style="--columns: ${head.match(/<th/g).length}"><thead><tr>${head}</tr></thead>${rows === undefined ? "" : `<tbody>${rows}</tbody>`}</table></div>`;

test.describe("tables", () => {
  test("a header row followed by a delimiter row is a table", async ({ page }) => {
    expect(await body(page, "| a | b |\n| --- | --- |\n| 1 | 2 |"))
      .toBe(table("<th>a</th><th>b</th>", "<tr><td>1</td><td>2</td></tr>"));
  });

  test("pipe rows without a delimiter row stay text", async ({ page }) => {
    expect(await body(page, "| a | b |\n| 1 | 2 |")).toBe("<p>| a | b |\n| 1 | 2 |</p>");
  });

  test("a delimiter row without a header row stays text", async ({ page }) => {
    expect(await body(page, "| --- | --- |\n| 1 | 2 |")).toBe("<p>| --- | --- |\n| 1 | 2 |</p>");
  });

  test("the outer pipes of the header and delimiter rows may be left out", async ({ page }) => {
    expect(await body(page, "a | b\n--- | ---\n1 | 2"))
      .toBe(table("<th>a</th><th>b</th>", "<tr><td>1</td><td>2</td></tr>"));
  });

  test("a header and a delimiter row with different cell counts stay text", async ({ page }) => {
    expect(await body(page, "| a | b | c |\n| --- | --- |\n| 1 | 2 | 3 |"))
      .toBe("<p>| a | b | c |\n| --- | --- |\n| 1 | 2 | 3 |</p>");
  });

  test("colons in the delimiter row align their columns", async ({ page }) => {
    expect(await body(page, "| l | r | c | n |\n|:--|--:|:-:|---|"))
      .toBe(table('<th data-align="left">l</th><th data-align="right">r</th><th data-align="center">c</th><th>n</th>'));
  });

  test("a table ends at a line without a pipe or at a blank line", async ({ page }) => {
    expect(await body(page, "| a |\n|---|\n| 1 |\nafter\n| b |\n|---|\n| 2 |\n\nend"))
      .toBe(table("<th>a</th>", "<tr><td>1</td></tr>") + "<p>after</p>" + table("<th>b</th>", "<tr><td>2</td></tr>") + "<p>\nend</p>");
  });

  test("a short row gets empty cells and a long row keeps its extra cells as columns without a header", async ({ page }) => {
    expect(await body(page, "| a | b |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |"))
      .toBe(table("<th>a</th><th>b</th><th></th>", "<tr><td>1</td><td></td><td></td></tr><tr><td>1</td><td>2</td><td>3</td></tr>"));
  });

  test("cells hold inline code and bold", async ({ page }) => {
    expect(await body(page, "| a |\n|---|\n| `x` and **y** |"))
      .toBe(table("<th>a</th>", '<tr><td><code class="inline-code">x</code> and <strong>y</strong></td></tr>'));
  });

  test("an escaped pipe is a pipe inside a cell, in inline code or not", async ({ page }) => {
    expect(await body(page, "| a | b |\n|---|---|\n| x \\| y | `p \\| q` |"))
      .toBe(table("<th>a</th><th>b</th>", '<tr><td>x | y</td><td><code class="inline-code">p | q</code></td></tr>'));
  });
});

test.describe("inline code", () => {
  test("text between single backticks is code", async ({ page }) => {
    expect(await body(page, "run `cargo test` now")).toBe('<p>run <code class="inline-code">cargo test</code> now</p>');
  });

  test("double backticks hold a backtick inside", async ({ page }) => {
    expect(await body(page, "`` a`b ``")).toBe('<p><code class="inline-code">a`b</code></p>');
  });

  test("bold and backslashes inside code are kept as written", async ({ page }) => {
    expect(await body(page, "`**x** \\| \\`")).toBe('<p><code class="inline-code">**x** \\| \\</code></p>');
  });

  test("an unmatched backtick stays a character and the text after it is kept", async ({ page }) => {
    expect(await body(page, "a ` b **c**")).toBe("<p>a ` b <strong>c</strong></p>");
  });
});

test.describe("bold", () => {
  test("text between double asterisks is bold", async ({ page }) => {
    expect(await body(page, "a **b** c")).toBe("<p>a <strong>b</strong> c</p>");
  });

  test("bold holds inline code", async ({ page }) => {
    expect(await body(page, "**use `x`**")).toBe('<p><strong>use <code class="inline-code">x</code></strong></p>');
  });

  test("single asterisks and a lone pipe in a sentence stay text", async ({ page }) => {
    expect(await body(page, "2 * 3 * 4 and a | b")).toBe("<p>2 * 3 * 4 and a | b</p>");
  });

  test("an unmatched double asterisk stays text", async ({ page }) => {
    expect(await body(page, "a ** b")).toBe("<p>a ** b</p>");
  });
});

test.describe("escapes", () => {
  test("a backslash before a format character outside code shows that character", async ({ page }) => {
    expect(await body(page, "\\*\\*a\\*\\* \\`b\\` \\\\ \\| \\n")).toBe("<p>**a** `b` \\ | \\n</p>");
  });
});

test.describe("lists", () => {
  test("lines starting with a dash or an asterisk are bullet items", async ({ page }) => {
    expect(await body(page, "- a\n- **b**")).toBe("<ul><li>a</li><li><strong>b</strong></li></ul>");
    expect(await body(page, "* a\n* b")).toBe("<ul><li>a</li><li>b</li></ul>");
  });

  test("a dash without a space after it is not an item", async ({ page }) => {
    expect(await body(page, "-a\n*b*")).toBe("<p>-a\n*b*</p>");
  });

  test("numbered items count from the first number written", async ({ page }) => {
    expect(await body(page, "3. a\n7. b")).toBe('<ol start="3"><li value="3">a</li><li value="4">b</li></ol>');
  });

  test("indented items are items of the same list, not nested", async ({ page }) => {
    expect(await body(page, "- a\n    - b\n- c")).toBe("<ul><li>a</li><li>b</li><li>c</li></ul>");
  });

  test("blank lines between items stay in the list as blank lines", async ({ page }) => {
    expect(await body(page, "1. a\n\n2. b"))
      .toBe('<ol start="1"><li value="1">a</li><li class="list-blank" aria-hidden="true"></li><li value="2">b</li></ol>');
  });

  test("a change of marker starts another list that counts from its own first number", async ({ page }) => {
    expect(await body(page, "- a\n* b\n2. c\n1. d"))
      .toBe('<ul><li>a</li></ul><ul><li>b</li></ul><ol start="2"><li value="2">c</li><li value="3">d</li></ol>');
  });

  test("a line without a marker after an item ends the list and is not indented", async ({ page }) => {
    expect(await body(page, "  - a\nafter")).toBe("<ul><li>a</li></ul><p>after</p>");
  });
});

test.describe("lines", () => {
  test("a single newline stays a line break", async ({ page }) => {
    expect(await body(page, "one\ntwo")).toBe("<p>one\ntwo</p>");
  });

  test("blank lines are kept however many there are", async ({ page }) => {
    expect(await body(page, "one\n\n\ntwo")).toBe("<p>one\n\n\ntwo</p>");
    expect(await body(page, "one\n\n")).toBe("<p>one\n\n</p>");
  });

  test("a final newline ends the last line without adding a blank one, and an empty body shows nothing", async ({ page }) => {
    expect(await body(page, "one\n")).toBe("<p>one</p>");
    expect(await body(page, "")).toBe("");
  });

  test("links, images, headings, fences, quotes, strikethrough and tags stay text", async ({ page }) => {
    const source = "# Title\n[a](https://example.invalid) ![i](x.png)\n```js\nx\n```\n> quote ~~gone~~ <b>tag</b>";
    expect(await page.evaluate(async (text) => {
      const { formattedText } = await import("./components/formatted-text.js");
      const box = document.createElement("div");
      box.append(...formattedText(text));
      return { text: box.textContent, elements: box.querySelectorAll("*").length };
    }, source)).toEqual({ text: source, elements: 1 });
  });
});

test.describe("short texts", () => {
  test("inline code is code", async ({ page }) => {
    expect(await short(page, "Is `x` right?")).toBe('Is <code class="inline-code">x</code> right?');
  });

  test("tables, bold and lists stay text", async ({ page }) => {
    const source = "- **a** | b\n|---|\n1. c";
    expect(await short(page, source)).toBe(source);
  });

  test("a backslash is not an escape", async ({ page }) => {
    expect(await short(page, "\\`a\\`")).toBe('\\<code class="inline-code">a\\</code>');
  });

  test("an unmatched backtick stays a character", async ({ page }) => {
    expect(await short(page, "a `b")).toBe("a `b");
  });

  test("a missing text shows nothing, as before", async ({ page }) => {
    expect(await short(page, null)).toBe("");
    expect(await short(page, undefined)).toBe("");
  });
});

test.describe("plain text for a quote", () => {
  test("format characters are left out and table cells are joined with spaces", async ({ page }) => {
    expect(await plain(page, "| 回 | 1 |\n|---|---|\n| `a` | **b** |\n- x\n2. y\n\\*z"))
      .toBe("回 1\na b\nx\ny\n*z");
  });
});
