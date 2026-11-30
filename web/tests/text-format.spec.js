// The Markdown subset a text part's body and a short text are read with
// (docs/spec/text-format.md, "解釈する書式"), each format beside a near miss that stays text.
import { test, expect } from "./fixtures.js";

test.beforeEach(async ({ shoryo, page }) => {
  await page.goto(shoryo.url);
});

let samples = 0;

/// A text part with `text` as its body, shown on the page the way the screen shows one.
async function body(page, text) {
  const id = `format-sample-${++samples}`;
  await page.evaluate(async ([id, text]) => {
    const { explanation } = await import("./components/explanation.js");
    const box = document.createElement("div");
    box.id = id;
    box.append(explanation([{ type: "text", body: text }], "en", id));
    document.body.append(box);
  }, [id, text]);
  return page.locator(`#${id} [data-part=text]`);
}

/// A short text, shown on the page the way the screen shows one.
async function short(page, text) {
  const id = `format-sample-${++samples}`;
  await page.evaluate(async ([id, text]) => {
    const { inlineCode } = await import("./components/formatted-text.js");
    const box = document.createElement("p");
    box.id = id;
    box.append(...inlineCode(text));
    document.body.append(box);
  }, [id, text]);
  return page.locator(`#${id}`);
}

const plain = (page, text) => page.evaluate(async (text) => (await import("./text-format.js")).plainText(text), text);

/// The characters `scope` shows, whitespace and all.
const characters = (scope) => scope.evaluate((element) => element.textContent);

/// `scope` shows `source` as written, with nothing in it read as a format.
async function asWritten(scope, source) {
  expect(await characters(scope)).toBe(source);
  await expect(scope.locator("table, code, strong, ul, ol, a, blockquote")).toHaveCount(0);
  expect(await boldElements(scope)).toEqual([]);
  expect(await ruledElements(scope)).toEqual([]);
}

/// The texts of the elements in `scope` drawn in a bold weight.
const boldElements = (scope) => scope.evaluate((root) =>
  [...root.querySelectorAll("*")].filter((element) => Number(getComputedStyle(element).fontWeight) >= 600).map((element) => element.textContent));

/// The texts of the elements in `scope` drawn with a line on their start side only.
const ruledElements = (scope) => scope.evaluate((root) =>
  [...root.querySelectorAll("*")].filter((element) => {
    const style = getComputedStyle(element);
    return parseFloat(style.borderInlineStartWidth) > 0 && parseFloat(style.borderTopWidth) === 0;
  }).map((element) => element.textContent));

/// How the line of `scope` showing exactly `text` is drawn: its weight and its size against the part's.
const lineLook = (scope, text) => scope.evaluate((root, text) => {
  const element = [...root.querySelectorAll("*")].find((candidate) => candidate.textContent === text && candidate.children.length === 0)
    ?? [...root.querySelectorAll("*")].find((candidate) => candidate.textContent === text);
  let block = element;
  while (block !== root && getComputedStyle(block).display === "inline") block = block.parentElement;
  const style = getComputedStyle(element);
  return {
    bold: Number(style.fontWeight) >= 600,
    larger: parseFloat(style.fontSize) > parseFloat(getComputedStyle(root).fontSize),
    ownLine: block.textContent === text,
  };
}, text);

/// The numbers an ordered list shows beside its items.
async function numbers(page, list) {
  const handle = await list.elementHandle();
  const session = await page.context().newCDPSession(page);
  const { root } = await session.send("DOM.getDocument");
  const id = await handle.evaluate((element) => element.closest("[id]").id);
  const { nodeId } = await session.send("DOM.querySelector", { nodeId: root.nodeId, selector: `#${id} ol` });
  const { nodes } = await session.send("Accessibility.queryAXTree", { nodeId, role: "ListMarker" });
  return nodes.map((node) => node.name.value.trim());
}

/// The distance from the top of the first item of `list` to the top of the next item that holds text.
const itemSpacing = (list) => list.evaluate((element) => {
  const [first, second] = [...element.children].filter((item) => item.textContent !== "");
  return second.getBoundingClientRect().top - first.getBoundingClientRect().top;
});

test.describe("tables", () => {
  test("a header row followed by a delimiter row is a table", async ({ page }) => {
    const part = await body(page, "| a | b |\n| --- | --- |\n| 1 | 2 |");
    await expect(part.locator("table th")).toHaveText(["a", "b"]);
    await expect(part.locator("table td")).toHaveText(["1", "2"]);
  });

  test("pipe rows without a delimiter row stay text", async ({ page }) => {
    await asWritten(await body(page, "| a | b |\n| 1 | 2 |"), "| a | b |\n| 1 | 2 |");
  });

  test("a delimiter row without a header row stays text", async ({ page }) => {
    await asWritten(await body(page, "| --- | --- |\n| 1 | 2 |"), "| --- | --- |\n| 1 | 2 |");
  });

  test("the outer pipes of the header and delimiter rows may be left out", async ({ page }) => {
    const part = await body(page, "a | b\n--- | ---\n1 | 2");
    await expect(part.locator("table th")).toHaveText(["a", "b"]);
    await expect(part.locator("table td")).toHaveText(["1", "2"]);
  });

  test("a header and a delimiter row with different cell counts stay text", async ({ page }) => {
    const source = "| a | b | c |\n| --- | --- |\n| 1 | 2 | 3 |";
    await asWritten(await body(page, source), source);
  });

  test("colons in the delimiter row align their columns", async ({ page }) => {
    const headers = (await body(page, "| l | r | c | n |\n|:--|--:|:-:|---|")).locator("table th");
    await expect(headers).toHaveText(["l", "r", "c", "n"]);
    await expect(headers.nth(0)).toHaveCSS("text-align", "left");
    await expect(headers.nth(1)).toHaveCSS("text-align", "right");
    await expect(headers.nth(2)).toHaveCSS("text-align", "center");
  });

  test("a table ends at a line without a pipe or at a blank line", async ({ page }) => {
    const part = await body(page, "| a |\n|---|\n| 1 |\nafter\n| b |\n|---|\n| 2 |\n\nend");
    const tables = part.locator("table");
    await expect(tables).toHaveCount(2);
    await expect(tables.nth(0).locator("th, td")).toHaveText(["a", "1"]);
    await expect(tables.nth(1).locator("th, td")).toHaveText(["b", "2"]);
    await expect(part).toContainText("after");
    await expect(part).toContainText("end");
  });

  test("a short row gets empty cells and a long row keeps its extra cells as columns without a header", async ({ page }) => {
    const part = await body(page, "| a | b |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |");
    await expect(part.locator("table th")).toHaveText(["a", "b", ""]);
    await expect(part.locator("table tbody tr").nth(0).locator("td")).toHaveText(["1", "", ""]);
    await expect(part.locator("table tbody tr").nth(1).locator("td")).toHaveText(["1", "2", "3"]);
  });

  test("cells hold inline code and bold", async ({ page }) => {
    const cell = (await body(page, "| a |\n|---|\n| `x` and **y** |")).locator("table td");
    await expect(cell).toHaveText("x and y");
    await expect(cell.locator("code")).toHaveText("x");
    await expect(cell.locator("strong")).toHaveText("y");
  });

  test("an escaped pipe is a pipe inside a cell, in inline code or not", async ({ page }) => {
    const cells = (await body(page, "| a | b |\n|---|---|\n| x \\| y | `p \\| q` |")).locator("table td");
    await expect(cells).toHaveText(["x | y", "p | q"]);
    await expect(cells.nth(1).locator("code")).toHaveText("p | q");
  });
});

test.describe("inline code", () => {
  test("text between single backticks is code", async ({ page }) => {
    const part = await body(page, "run `cargo test` now");
    expect(await characters(part)).toBe("run cargo test now");
    await expect(part.locator("code")).toHaveText(["cargo test"]);
  });

  test("double backticks hold a backtick inside, with the spaces written inside kept", async ({ page }) => {
    const part = await body(page, "`` a`b ``");
    await expect(part.locator("code")).toHaveCount(1);
    expect(await characters(part.locator("code"))).toBe(" a`b ");
  });

  test("bold and backslashes inside code are kept as written", async ({ page }) => {
    const part = await body(page, "`**x** \\| \\`");
    expect(await characters(part.locator("code"))).toBe("**x** \\| \\");
    await expect(part.locator("strong")).toHaveCount(0);
  });

  test("an unmatched backtick stays a character and the text after it is kept", async ({ page }) => {
    const part = await body(page, "a ` b **c**");
    expect(await characters(part)).toBe("a ` b c");
    await expect(part.locator("code")).toHaveCount(0);
    await expect(part.locator("strong")).toHaveText(["c"]);
  });
});

test.describe("bold", () => {
  test("text between double asterisks is bold", async ({ page }) => {
    const part = await body(page, "a **b** c");
    expect(await characters(part)).toBe("a b c");
    await expect(part.locator("strong")).toHaveText(["b"]);
  });

  test("bold holds inline code", async ({ page }) => {
    const strong = (await body(page, "**use `x`**")).locator("strong");
    await expect(strong).toHaveText("use x");
    await expect(strong.locator("code")).toHaveText("x");
  });

  test("single asterisks and a lone pipe in a sentence stay text", async ({ page }) => {
    await asWritten(await body(page, "2 * 3 * 4 and a | b"), "2 * 3 * 4 and a | b");
  });

  test("an unmatched double asterisk stays text", async ({ page }) => {
    await asWritten(await body(page, "a ** b"), "a ** b");
  });
});

test.describe("escapes", () => {
  test("a backslash before a format character outside code shows that character", async ({ page }) => {
    await asWritten(await body(page, "\\*\\*a\\*\\* \\`b\\` \\\\ \\| \\n"), "**a** `b` \\ | \\n");
  });

  test("a backslash before #, >, [ or ] shows that character, and a line starting with it is no heading or quote", async ({ page }) => {
    await asWritten(await body(page, "\\# not a heading\n\\> not a quote\n\\[a\\](docs/x.md)"), "# not a heading\n> not a quote\n[a](docs/x.md)");
  });
});

test.describe("lists", () => {
  test("lines starting with a dash or an asterisk are bullet items", async ({ page }) => {
    const dashes = await body(page, "- a\n- **b**");
    await expect(dashes.locator("ul > li")).toHaveText(["a", "b"]);
    await expect(dashes.locator("ul > li").nth(1).locator("strong")).toHaveText("b");
    await expect((await body(page, "* a\n* b")).locator("ul > li")).toHaveText(["a", "b"]);
  });

  test("a dash without a space after it is not an item", async ({ page }) => {
    await asWritten(await body(page, "-a\n*b*"), "-a\n*b*");
  });

  test("numbered items count from the first number written", async ({ page }) => {
    const list = (await body(page, "3. a\n7. b")).locator("ol");
    await expect(list.locator("li")).toHaveText(["a", "b"]);
    expect(await numbers(page, list)).toEqual(["3.", "4."]);
  });

  test("indented items are items of the same list, not nested", async ({ page }) => {
    const part = await body(page, "- a\n    - b\n- c");
    await expect(part.locator("ul")).toHaveCount(1);
    await expect(part.locator("ul > li")).toHaveText(["a", "b", "c"]);
  });

  test("blank lines between items stay in the list as blank lines", async ({ page }) => {
    const spaced = (await body(page, "1. a\n\n2. b")).locator("ol");
    const close = (await body(page, "1. a\n2. b")).locator("ol");
    await expect(spaced).toHaveCount(1);
    expect(await numbers(page, spaced)).toEqual(["1.", "2."]);
    expect(await itemSpacing(spaced)).toBeGreaterThan(await itemSpacing(close));
  });

  test("a change of marker starts another list that counts from its own first number", async ({ page }) => {
    const part = await body(page, "- a\n* b\n2. c\n1. d");
    await expect(part.locator("ul")).toHaveCount(2);
    await expect(part.locator("ul").nth(0).locator("li")).toHaveText(["a"]);
    await expect(part.locator("ul").nth(1).locator("li")).toHaveText(["b"]);
    await expect(part.locator("ol li")).toHaveText(["c", "d"]);
    expect(await numbers(page, part.locator("ol"))).toEqual(["2.", "3."]);
  });

  test("a line without a marker after an item ends the list and is not indented", async ({ page }) => {
    const part = await body(page, "  - a\nafter");
    await expect(part.locator("ul > li")).toHaveText(["a"]);
    await expect(part.locator("ul")).not.toContainText("after");
    await expect(part).toContainText("after");
  });
});

test.describe("headings", () => {
  test("one to six hashes and a space or a tab make a bold line, larger for one and two hashes", async ({ page }) => {
    const part = await body(page, "# h1\n## h2\n### h3\n#### h4\n##### h5\n######\th6\nbody");
    await expect(part).not.toContainText("#");
    for (const [text, larger] of [["h1", true], ["h2", true], ["h3", false], ["h4", false], ["h5", false], ["h6", false]]) {
      expect(await lineLook(part, text)).toEqual({ bold: true, larger, ownLine: true });
    }
    expect(await lineLook(part, "body")).toEqual({ bold: false, larger: false, ownLine: true });
  });

  test("a hash without a space, a full-width space, seven hashes and hashes alone stay text", async ({ page }) => {
    const source = "#tag\n#\u3000x\n####### x\n#\n##  ";
    await asWritten(await body(page, source), source);
  });

  test("hashes at the end of a heading stay characters", async ({ page }) => {
    const part = await body(page, "## a ##");
    expect(await characters(part)).toBe("a ##");
    expect(await lineLook(part, "a ##")).toMatchObject({ bold: true });
  });

  test("an indented heading is a heading", async ({ page }) => {
    const part = await body(page, "   ### deep");
    expect(await characters(part)).toBe("deep");
    expect(await lineLook(part, "deep")).toMatchObject({ bold: true, ownLine: true });
  });

  test("a heading reads inline code and bold", async ({ page }) => {
    const part = await body(page, "# use `x` **now**");
    await expect(part.locator("code")).toHaveText("x");
    await expect(part.locator("strong")).toHaveText("now");
  });

  test("a heading line ends a table and a list, and a heading with pipes is not a table header", async ({ page }) => {
    const part = await body(page, "| a |\n|---|\n| 1 |\n# after table\n- x\n# after list\n# h | i\n|---|---|");
    await expect(part.locator("table td")).toHaveText(["1"]);
    await expect(part.locator("li")).toHaveText(["x"]);
    await expect(part.locator("table")).toHaveCount(1);
    for (const text of ["after table", "after list", "h | i"]) expect(await lineLook(part, text)).toMatchObject({ bold: true, ownLine: true });
    await expect(part).toContainText("|---|---|");
  });

  test("a hash in a list item or a table cell stays a character", async ({ page }) => {
    const part = await body(page, "- # x\n\n| # y |\n|---|");
    await expect(part.locator("li")).toHaveText(["# x"]);
    await expect(part.locator("th")).toHaveText("# y");
  });
});

test.describe("quotes", () => {
  test("lines starting with > and a space are one indented block with a line on its left", async ({ page }) => {
    const part = await body(page, "before\n> one\n> two\nafter");
    await expect(part).not.toContainText(">");
    expect(await ruledElements(part)).toEqual(["one\ntwo"]);
    const indent = await part.evaluate((root) => {
      const ruled = [...root.querySelectorAll("*")].find((element) => element.textContent === "one\ntwo");
      const range = document.createRange();
      range.selectNodeContents(ruled);
      return range.getBoundingClientRect().left - root.getBoundingClientRect().left;
    });
    expect(indent).toBeGreaterThan(0);
  });

  test("a > alone inside a quote is a blank line of the block", async ({ page }) => {
    const part = await body(page, "> one\n>\n> two");
    expect(await ruledElements(part)).toEqual(["one\n\ntwo"]);
  });

  test("> without a space stays text", async ({ page }) => {
    await asWritten(await body(page, ">x"), ">x");
  });

  test("a quote reads inline code and bold, and leaves list, table, heading and second > marks as characters", async ({ page }) => {
    const part = await body(page, "> `c` **b**\n> - item\n> | a |\n> |---|\n> # h\n> > again");
    await expect(part.locator("code")).toHaveText("c");
    await expect(part.locator("strong")).toHaveText("b");
    await expect(part.locator("ul, ol, table")).toHaveCount(0);
    expect(await ruledElements(part)).toEqual(["c b\n- item\n| a |\n|---|\n# h\n> again"]);
    expect(await boldElements(part)).toEqual(["b"]);
  });

  test("a quote line ends a table and a list", async ({ page }) => {
    const part = await body(page, "| a |\n|---|\n| 1 |\n> q | r\n- x\n> s");
    await expect(part.locator("table td")).toHaveText(["1"]);
    await expect(part.locator("li")).toHaveText(["x"]);
    expect(await ruledElements(part)).toEqual(["q | r", "s"]);
  });

  test("an indented quote is a quote", async ({ page }) => {
    expect(await ruledElements(await body(page, "  > q"))).toEqual(["q"]);
  });
});

/// The links `scope` shows, as [text, href] pairs.
const links = (scope) => scope.locator("a").evaluateAll((anchors) => anchors.map((anchor) => [anchor.textContent, anchor.getAttribute("href")]));

test.describe("links", () => {
  test("[text](URL) is a link to the URL showing the text", async ({ page }) => {
    const part = await body(page, "see [the guide](https://example.com/guide) now");
    expect(await characters(part)).toBe("see the guide now");
    expect(await links(part)).toEqual([["the guide", "https://example.com/guide"]]);
  });

  test("a bare URL is a link to itself, http and HTTPS in any case", async ({ page }) => {
    const part = await body(page, "at http://example.com/a and HTTPS://example.com/b");
    expect(await characters(part)).toBe("at http://example.com/a and HTTPS://example.com/b");
    expect(await links(part)).toEqual([["http://example.com/a", "http://example.com/a"], ["HTTPS://example.com/b", "HTTPS://example.com/b"]]);
  });

  test("a destination other than http or https stays text whole, a URL in its text included", async ({ page }) => {
    const source = "[x](javascript:alert(1)) [m](mailto:a@example.com) [f](file:///etc/passwd) [see https://example.com](docs/guide.md)";
    await asWritten(await body(page, source), source);
  });

  test("an image stays text with its ! and its URL is no link", async ({ page }) => {
    const source = "![chart](https://example.com/chart.png)";
    await asWritten(await body(page, source), source);
  });

  test("empty link text, a [ inside the text and a space in the URL stay text", async ({ page }) => {
    const source = "[](https://example.com) [a [b](https://example.com) [c](https://example.com \"title\")";
    await asWritten(await body(page, source), source);
  });

  test("the link text ends at the first ] not escaped", async ({ page }) => {
    expect(await links(await body(page, "[a\\]b](https://example.com)"))).toEqual([["a]b", "https://example.com"]]);
  });

  test("parentheses paired inside the URL stay in it", async ({ page }) => {
    expect(await links(await body(page, "[w](https://example.com/a_(b)) after"))).toEqual([["w", "https://example.com/a_(b)"]]);
  });

  test("the link text reads inline code and bold, and a URL in it is no second link", async ({ page }) => {
    const part = await body(page, "[**b** `c` https://example.org](https://example.com)");
    expect(await links(part)).toEqual([["b c https://example.org", "https://example.com"]]);
    await expect(part.locator("a strong")).toHaveText("b");
    await expect(part.locator("a code")).toHaveText("c");
  });

  test("a bare URL ends before whitespace, a non-ASCII character, <, >, quote or backtick", async ({ page }) => {
    const part = await body(page, "http://127.0.0.1:7721）で持ち https://example.com/a\u3000b https://example.com/c<d https://example.com/e\"f https://example.com/g`h` https://example.com/i\tj");
    expect((await links(part)).map(([, href]) => href)).toEqual([
      "http://127.0.0.1:7721", "https://example.com/a", "https://example.com/c", "https://example.com/e", "https://example.com/g", "https://example.com/i",
    ]);
    await expect(part).toContainText("）で持ち");
  });

  test("trailing punctuation and an unpaired ) are left out of a bare URL, again and again", async ({ page }) => {
    const part = await body(page, "(see https://example.com/a_(b)). and https://example.com/x.,:;!?'*]");
    expect((await links(part)).map(([, href]) => href)).toEqual(["https://example.com/a_(b)", "https://example.com/x"]);
    expect(await characters(part)).toBe("(see https://example.com/a_(b)). and https://example.com/x.,:;!?'*]");
  });

  test("a URL right after an ASCII letter or digit, and https:// alone, are no links", async ({ page }) => {
    await asWritten(await body(page, "xhttps://example.com 1http://example.com https:// http://"), "xhttps://example.com 1http://example.com https:// http://");
  });

  test("a bare URL in bold is a link in bold", async ({ page }) => {
    const part = await body(page, "**https://example.com**");
    expect(await characters(part)).toBe("https://example.com");
    await expect(part.locator("strong a")).toHaveAttribute("href", "https://example.com");
  });

  test("the characters of a URL are not read as bold or escapes", async ({ page }) => {
    const part = await body(page, "https://example.com/a**b**c\\|d");
    expect(await links(part)).toEqual([["https://example.com/a**b**c\\|d", "https://example.com/a**b**c\\|d"]]);
    await expect(part.locator("strong")).toHaveCount(0);
  });

  test("angle brackets around a URL stay characters and the link ends before >", async ({ page }) => {
    const part = await body(page, "<https://example.com>");
    expect(await characters(part)).toBe("<https://example.com>");
    expect(await links(part)).toEqual([["https://example.com", "https://example.com"]]);
  });

  test("a URL inside inline code is no link", async ({ page }) => {
    const part = await body(page, "`https://example.com` and `[a](https://example.com)`");
    await expect(part.locator("a")).toHaveCount(0);
    await expect(part.locator("code")).toHaveText(["https://example.com", "[a](https://example.com)"]);
  });

  test("links are read in table cells, list items, headings and quotes", async ({ page }) => {
    const part = await body(page, "| [c](https://example.com/c) |\n|---|\n\n- https://example.com/i\n\n# [h](https://example.com/h)\n> https://example.com/q");
    expect((await links(part)).map(([, href]) => href)).toEqual([
      "https://example.com/c", "https://example.com/i", "https://example.com/h", "https://example.com/q",
    ]);
  });
});

test.describe("lines", () => {
  test("a single newline stays a line break", async ({ page }) => {
    await asWritten(await body(page, "one\ntwo"), "one\ntwo");
  });

  test("blank lines are kept however many there are", async ({ page }) => {
    await asWritten(await body(page, "one\n\n\ntwo"), "one\n\n\ntwo");
    await asWritten(await body(page, "one\n\n"), "one\n\n");
  });

  test("a final newline ends the last line without adding a blank one, and an empty body shows nothing", async ({ page }) => {
    await asWritten(await body(page, "one\n"), "one");
    await asWritten(await body(page, ""), "");
  });

  test("images, fences, strikethrough and tags stay text", async ({ page }) => {
    const source = "![i](x.png)\n```js\nx\n```\n~~gone~~ <b>tag</b>";
    const part = await body(page, source);
    await asWritten(part, source);
    await expect(part.locator("a, img, h1, pre, blockquote, del, s, b")).toHaveCount(0);
  });
});

test.describe("short texts", () => {
  test("inline code is code", async ({ page }) => {
    const text = await short(page, "Is `x` right?");
    expect(await characters(text)).toBe("Is x right?");
    await expect(text.locator("code")).toHaveText(["x"]);
  });

  test("tables, bold and lists stay text", async ({ page }) => {
    const source = "- **a** | b\n|---|\n1. c";
    await asWritten(await short(page, source), source);
  });

  test("headings, quotes and links stay text", async ({ page }) => {
    const source = "# h\n> q\n[a](https://example.com) https://example.com";
    await asWritten(await short(page, source), source);
  });

  test("a backslash is not an escape", async ({ page }) => {
    const text = await short(page, "\\`a\\`");
    expect(await characters(text)).toBe("\\a\\");
    expect(await characters(text.locator("code"))).toBe("a\\");
  });

  test("an unmatched backtick stays a character", async ({ page }) => {
    await asWritten(await short(page, "a `b"), "a `b");
  });
});

test.describe("plain text for a quote", () => {
  test("format characters are left out and table cells are joined with spaces", async ({ page }) => {
    expect(await plain(page, "| 回 | 1 |\n|---|---|\n| `a` | **b** |\n- x\n2. y\n\\*z"))
      .toBe("回 1\na b\nx\ny\n*z");
  });

  test("heading and quote marks are left out, a link keeps its text and a bare URL stays the URL", async ({ page }) => {
    expect(await plain(page, "# T\n> q\n[a](https://example.com) https://example.org \\[x\\]"))
      .toBe("T\nq\na https://example.org [x]");
  });
});
