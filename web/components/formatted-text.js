// Builds the DOM for the formats text-format.js reads (docs/spec/text-format.md). Every piece of
// the text goes in through `h` as text, so nothing the LLM wrote can become markup.
import { h } from "../dom.js";
import { parseShortText, parseText } from "../text-format.js";

/// A text part's body, as the blocks that go inside its element. A link that asks before it
/// opens reports `confirm-link` through `emit` instead of opening. `identity` names the part, so
/// each link keeps a focus key that finds it again after the part is redrawn.
export function formattedText(body, emit, identity) {
  const inline = inlineWith(emit, identity);
  return parseText(body).map(node => block(node, inline));
}

/// A short text, with only its inline code read: strings and code elements, for `h`.
export function inlineCode(text) {
  return parseShortText(text).map(inlineWith(null));
}

function block(node, inline) {
  switch (node.kind) {
    case "table":
      return table(node, inline);
    case "list":
      return list(node, inline);
    case "heading":
      // A bold line, not h1–h6: a heading element inside a card would break the page's outline.
      return h("p", { class: "text-heading", "data-level": String(node.level) }, node.inlines.map(inline));
    case "quote":
      return h("blockquote", { class: "text-quote" }, lines(node.lines, inline));
    default:
      return lines(node.lines, inline);
  }
}

function lines(rows, inline) {
  // Under pre-wrap a final newline adds no line, so a closing blank line needs one more.
  const closingBlank = rows.length > 0 && rows.at(-1).length === 0;
  return h("p", {}, rows.map((row, index) => [index > 0 ? "\n" : null, row.map(inline)]), closingBlank ? "\n" : null);
}

function table({ head, align, rows }, inline) {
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

function list({ ordered, start, entries }, inline) {
  let number = start;
  const items = entries.map(entry => {
    if (entry.blank) return h("li", { class: "list-blank", "aria-hidden": "true" });
    // Each item carries its number, so the blank lines between items do not count.
    const value = ordered ? number++ : null;
    return h("li", { value }, entry.item.map(inline));
  });
  return ordered ? h("ol", { start: String(start) }, items) : h("ul", {}, items);
}

function inlineWith(emit, identity) {
  let links = 0;
  const inline = (node) => {
    if ("code" in node) return h("code", { class: "inline-code" }, node.code);
    if ("bold" in node) return h("strong", {}, node.bold.map(inline));
    if ("link" in node) return link(node, emit, inline, identity ? `link-${identity}-${links++}` : null);
    return node.text;
  };
  return inline;
}

/// A real link, so hovering shows where it goes and it can be copied. One that asks first stops
/// every way the page sees it being opened (a click with or without modifier keys, Enter, a
/// middle click, dragging it to the tab strip); the browser's context menu does not pass
/// through the page.
function link(node, emit, inline, focus) {
  const asks = node.asks && emit;
  const ask = (event) => {
    event.preventDefault();
    event.currentTarget.focus();
    emit({ type: "confirm-link", url: node.href });
  };
  return h(
    "a",
    {
      href: node.href,
      target: "_blank",
      rel: "noopener noreferrer",
      class: "text-link",
      "data-focus": focus,
      draggable: asks ? "false" : null,
      onclick: asks ? ask : null,
      onauxclick: asks ? (event) => event.button === 1 && ask(event) : null,
      ondragstart: asks ? (event) => event.preventDefault() : null,
    },
    node.link.map(inline),
  );
}
