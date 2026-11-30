// Builds the DOM for the formats text-format.js reads (docs/spec/text-format.md). Every piece of
// the text goes in through `h` as text, so nothing the LLM wrote can become markup.
import { h } from "../dom.js";
import { parseShortText, parseText } from "../text-format.js";

/// A text part's body, as the blocks that go inside its element.
export function formattedText(body) {
  return parseText(body).map(block);
}

/// A short text, with only its inline code read: strings and code elements, for `h`.
export function inlineCode(text) {
  return parseShortText(text).map(inline);
}

function block(node) {
  switch (node.kind) {
    case "table":
      return table(node);
    case "list":
      return list(node);
    case "heading":
      // A bold line, not h1–h6: a heading element inside a card would break the page's outline.
      return h("p", { class: "text-heading", "data-level": String(node.level) }, node.inlines.map(inline));
    case "quote":
      return h("blockquote", { class: "text-quote" }, lines(node.lines));
    default:
      return lines(node.lines);
  }
}

function lines(rows) {
  // Under pre-wrap a final newline adds no line, so a closing blank line needs one more.
  const closingBlank = rows.length > 0 && rows.at(-1).length === 0;
  return h("p", {}, rows.map((row, index) => [index > 0 ? "\n" : null, row.map(inline)]), closingBlank ? "\n" : null);
}

function table({ head, align, rows }) {
  const width = Math.max(head.length, ...rows.map(row => row.length));
  const cells = (tag, row) =>
    Array.from({ length: width }, (_, column) => h(tag, { "data-align": align[column] ?? null }, (row[column] ?? []).map(inline)));
  return h(
    "div",
    { class: "table-box" },
    h(
      "table",
      { style: `--columns: ${width}` },
      h("thead", {}, h("tr", {}, cells("th", head))),
      rows.length > 0 ? h("tbody", {}, rows.map(row => h("tr", {}, cells("td", row)))) : null,
    ),
  );
}

function list({ ordered, start, entries }) {
  let number = start;
  const items = entries.map(entry => {
    if (entry.blank) return h("li", { class: "list-blank", "aria-hidden": "true" });
    // Each item carries its number, so the blank lines between items do not count.
    const value = ordered ? number++ : null;
    return h("li", { value }, entry.item.map(inline));
  });
  return ordered ? h("ol", { start: String(start) }, items) : h("ul", {}, items);
}

function inline(node) {
  if ("code" in node) return h("code", { class: "inline-code" }, node.code);
  if ("bold" in node) return h("strong", {}, node.bold.map(inline));
  if ("link" in node) return h("a", { href: node.href, target: "_blank", rel: "noopener noreferrer", class: "text-link" }, node.link.map(inline));
  return node.text;
}
