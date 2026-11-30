// The Markdown subset the screen reads in text the LLM wrote (docs/spec/text-format.md): a text
// part's body is read for tables, inline code, bold, one level of lists, headings, quotes and
// links; a short text for inline code only. Everything else stays the characters written, so a
// near miss never hides text. This module only parses, into plain data;
// components/formatted-text.js builds the DOM.
//
// A block is { kind: "lines", lines: [inline[]] } (text kept line by line, blank lines included),
// { kind: "table", head: cell[], align: (null|"left"|"right"|"center")[], rows: cell[][] },
// { kind: "list", ordered, start, entries: ({ item: inline[] } | { blank: true })[] },
// { kind: "heading", level, inlines: inline[] } or { kind: "quote", lines: [inline[]] }.
// An inline is { text }, { code }, { bold: inline[] } or { link: inline[], href, asks } (`asks`:
// the person confirms before it opens); a cell is an inline[].

const BULLET = /^\s*([-*]) (.*)$/;
const NUMBERED = /^\s*(\d{1,9})\. (.*)$/;
const DELIMITER_CELL = /^:?-+:?$/;
// Only a half-width space or a tab opens a heading or a quote: `\s` would take a full-width space.
const HEADING = /^\s*(#{1,6})[ \t](.*\S.*)$/;
const QUOTE = /^\s*> (.*)$/;
const QUOTE_BLANK = /^\s*>$/;
const ESCAPABLE = "|*`\\#>[]";

/// A text part's body as blocks.
export function parseText(body) {
  const lines = String(body).split(/\r?\n/);
  // A final newline ends the last line; it is not a blank line of its own.
  if (lines.at(-1) === "") lines.pop();
  const blocks = [];
  let run = [];
  const flush = () => {
    if (run.length > 0) blocks.push({ kind: "lines", lines: run.map(line => parseInline(line)) });
    run = [];
  };
  for (let index = 0; index < lines.length;) {
    const found = readHeading(lines, index) ?? readQuote(lines, index) ?? readTable(lines, index) ?? readList(lines, index);
    if (found) {
      flush();
      blocks.push(found.block);
      index = found.next;
    } else {
      run.push(lines[index]);
      index += 1;
    }
  }
  flush();
  return blocks;
}

/// A short text: only inline code is read, and a backslash is an ordinary character.
export function parseShortText(text) {
  return text === null || text === undefined ? [] : tokens(String(text));
}

/// A text part's body without its format characters, for a quote.
export function plainText(body) {
  return parseText(body).flatMap(block => {
    switch (block.kind) {
      case "table":
        return [block.head, ...block.rows].map(cells => cells.map(plainInlines).join(" "));
      case "list":
        return block.entries.map(entry => (entry.blank ? "" : plainInlines(entry.item)));
      case "heading":
        return [plainInlines(block.inlines)];
      default:
        return block.lines.map(plainInlines);
    }
  }).join("\n");
}

function plainInlines(inlines) {
  return inlines.map(node => ("code" in node ? node.code : "bold" in node ? plainInlines(node.bold) : "link" in node ? plainInlines(node.link) : node.text)).join("");
}

/// A heading or a quote line: it is never a table row and it ends a table or a list.
const opensBlock = (line) => HEADING.test(line) || QUOTE.test(line);

function readHeading(lines, index) {
  const found = HEADING.exec(lines[index]);
  if (!found) return null;
  return { block: { kind: "heading", level: found[1].length, inlines: parseInline(found[2].trim()) }, next: index + 1 };
}

/// Lines starting with `> `, one block; a `>` alone inside it is a blank line.
function readQuote(lines, index) {
  if (!QUOTE.test(lines[index])) return null;
  const quoted = [];
  let next = index;
  for (; next < lines.length; next += 1) {
    const found = QUOTE.exec(lines[next]);
    if (found) quoted.push(found[1]);
    else if (QUOTE_BLANK.test(lines[next])) quoted.push("");
    else break;
  }
  return { block: { kind: "quote", lines: quoted.map(line => parseInline(line)) }, next };
}

function readTable(lines, index) {
  if (index + 1 >= lines.length || !lines[index].includes("|") || !lines[index + 1].includes("|") || opensBlock(lines[index])) return null;
  const head = splitRow(lines[index]);
  const delimiter = splitRow(lines[index + 1]);
  if (head.length !== delimiter.length || !delimiter.every(cell => DELIMITER_CELL.test(cell))) return null;
  const align = delimiter.map(cell => {
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    return left && right ? "center" : right ? "right" : left ? "left" : null;
  });
  const rows = [];
  let next = index + 2;
  while (next < lines.length && lines[next].includes("|") && !opensBlock(lines[next])) {
    rows.push(splitRow(lines[next]).map(cellInlines));
    next += 1;
  }
  return { block: { kind: "table", head: head.map(cellInlines), align, rows }, next };
}

/// A row's cells, split on the pipes that are not escaped, the outer pipes dropped.
function splitRow(line) {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|") && !row.endsWith("\\|")) row = row.slice(0, -1);
  const cells = [];
  let cell = "";
  for (let index = 0; index < row.length; index += 1) {
    if (row[index] === "\\" && row[index + 1] === "|") {
      cell += "\\|";
      index += 1;
    } else if (row[index] === "|") {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += row[index];
    }
  }
  cells.push(cell.trim());
  return cells;
}

// The cells are split first, so `\|` becomes the pipe character in code and out of it alike.
function cellInlines(cell) {
  return parseInline(cell.replaceAll("\\|", "|"));
}

function marker(line) {
  const bullet = BULLET.exec(line);
  if (bullet) return { type: bullet[1], number: null, content: bullet[2] };
  const numbered = NUMBERED.exec(line);
  if (numbered) return { type: "number", number: Number(numbered[1]), content: numbered[2] };
  return null;
}

function readList(lines, index) {
  const first = marker(lines[index]);
  if (!first) return null;
  const entries = [{ item: parseInline(first.content) }];
  let next = index + 1;
  for (;;) {
    let after = next;
    while (after < lines.length && lines[after].trim() === "") after += 1;
    const item = after < lines.length ? marker(lines[after]) : null;
    if (!item || item.type !== first.type) break;
    for (let blank = next; blank < after; blank += 1) entries.push({ blank: true });
    entries.push({ item: parseInline(item.content) });
    next = after + 1;
  }
  const ordered = first.type === "number";
  return { block: { kind: "list", ordered, start: ordered ? first.number : null, entries }, next };
}

/// One line of a text part's body: inline code, bold, links, and backslash escapes outside code.
/// A `**` opens bold only when no space follows it and closes it only when no space precedes it,
/// so the marks in `2 ** 3 ** 4` stay characters.
function parseInline(text, links = true) {
  const parts = tokens(text, { full: true, links });
  const inlines = [];
  const nextClose = new Array(parts.length + 1).fill(-1);
  for (let at = parts.length - 1; at >= 0; at -= 1) nextClose[at] = parts[at].star && parts[at].closes ? at : nextClose[at + 1];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (!part.star) {
      appendInline(inlines, part);
      continue;
    }
    const close = part.opens ? nextClose[index + 1] : -1;
    if (close > index + 1) {
      inlines.push({ bold: parts.slice(index + 1, close).reduce(appendInline, []) });
      index = close;
    } else {
      appendInline(inlines, part);
    }
  }
  return inlines;
}

/// Adds `part` to `inlines`, a `**` that pairs with nothing as its characters, joined to the text before it.
function appendInline(inlines, part) {
  const node = part.star ? { text: "**" } : part;
  const last = inlines.at(-1);
  if ("text" in node && last && "text" in last) inlines[inlines.length - 1] = { text: last.text + node.text };
  else inlines.push(node);
  return inlines;
}

/// Text, inline code and, when `full`, the `**` marks and (with `links`) the links, in order. A
/// backtick run without a closing run of the same length stays characters. A link is decided
/// before bold and escapes, so the characters of its URL are never read as either.
function tokens(text, { full = false, links = false } = {}) {
  const parts = [];
  let buffer = "";
  const push = () => {
    if (buffer !== "") parts.push({ text: buffer });
    buffer = "";
  };
  const scan = links ? bracketScan(text) : null;
  let runs = null;
  for (let index = 0; index < text.length;) {
    const character = text[index];
    const bracket = links && (character === "[" || (character === "!" && text[index + 1] === "[")) ? bracketLink(text, character === "!" ? index + 1 : index, scan) : null;
    const bare = links && !bracket ? bareUrl(text, index) : null;
    if (full && character === "\\" && index + 1 < text.length && ESCAPABLE.includes(text[index + 1])) {
      buffer += text[index + 1];
      index += 2;
    } else if (character === "`") {
      const length = backticks(text, index);
      const close = closingRun(runs ??= backtickRuns(text), index + length, length);
      if (close === -1) {
        buffer += text.slice(index, index + length);
      } else {
        push();
        parts.push({ code: text.slice(index + length, close) });
      }
      index = close === -1 ? index + length : close + length;
    } else if (bracket) {
      // An image, a destination that is not http or https, or a shape that is no link: all of it
      // as written, so nothing inside becomes a link either.
      if (character === "[" && bracket.link) {
        push();
        parts.push({ link: parseInline(bracket.text, false), href: bracket.url, asks: asksBeforeOpening(bracket.url) });
      } else {
        buffer += text.slice(index, bracket.end);
      }
      index = bracket.end;
    } else if (bare) {
      push();
      parts.push({ link: [{ text: bare }], href: bare, asks: asksBeforeOpening(bare) });
      index += bare.length;
    } else if (full && character === "*" && text[index + 1] === "*") {
      push();
      parts.push({ star: true, opens: !spaceOrEdge(text.charAt(index + 2)), closes: !spaceOrEdge(text.charAt(index - 1)) });
      index += 2;
    } else {
      buffer += character;
      index += 1;
    }
  }
  push();
  return parts;
}

const WEB_URL = /^https?:\/\/./i;
const SCHEME = /^https?:\/\//i;

/// The `[text](URL)` starting at `start`: its text, its URL, where it ends, and whether it is a
/// link. Null when the shape is not complete (no `]`, no `(` right after it, or no closing `)`).
function bracketLink(text, start, scan) {
  const { close, nested } = scan.labelEnd(start + 1);
  if (close >= text.length || text[close + 1] !== "(") return null;
  const end = scan.parenEnd(close + 1);
  if (end === undefined) return null;
  const label = text.slice(start + 1, close);
  const url = text.slice(close + 2, end);
  const link = label !== "" && !nested && !/\s/.test(url) && WEB_URL.test(url);
  return { text: label, url, end: end + 1, link };
}

/// Where a link text read from each position ends and the `)` that closes each `(`, worked out
/// once per line: asking afresh for every `[` would read the rest of the line again each time.
function bracketScan(text) {
  let labels = null;
  let parens = null;
  return {
    /// The first `]` not cancelled by `\` from `from` on (the line's length when none), and
    /// whether an uncancelled `[` comes before it.
    labelEnd(from) {
      labels ??= labelEnds(text);
      return from >= text.length ? { close: text.length, nested: false } : { close: labels.close[from], nested: labels.nested[from] };
    },
    /// The `)` that pairs with the `(` at `open`, counting the pairs inside, or undefined.
    parenEnd(open) {
      parens ??= pairedParens(text);
      return parens.get(open);
    },
  };
}

/// Read from the end of the line, so each position reuses the answer of the one after it.
function labelEnds(text) {
  const length = text.length;
  const close = new Array(length + 2).fill(length);
  const nested = new Array(length + 2).fill(false);
  for (let at = length - 1; at >= 0; at -= 1) {
    const character = text[at];
    const next = character === "\\" && ESCAPABLE.includes(text[at + 1] ?? "") ? at + 2 : at + 1;
    close[at] = character === "]" ? at : close[next];
    nested[at] = character === "]" ? false : character === "[" || nested[next];
  }
  return { close, nested };
}

function pairedParens(text) {
  const pairs = new Map();
  const open = [];
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === "(") open.push(at);
    else if (text[at] === ")" && open.length > 0) pairs.set(open.pop(), at);
  }
  return pairs;
}

/// The bare URL starting at `index`, or null. It runs to whitespace, a character outside ASCII,
/// `<`, `>`, `"` or a backtick; then trailing punctuation and unpaired `)` are left out.
function bareUrl(text, index) {
  const scheme = SCHEME.exec(text.slice(index, index + 8));
  if (!scheme || /[A-Za-z0-9]/.test(text.charAt(index - 1))) return null;
  let end = index + scheme[0].length;
  while (end < text.length && /[\x21-\x7e]/.test(text[end]) && !'<>"`'.includes(text[end])) end += 1;
  let opens = count(text.slice(index, end), "(");
  let closes = count(text.slice(index, end), ")");
  for (;;) {
    const last = text[end - 1];
    if (".,:;!?'*]".includes(last)) end -= 1;
    else if (last === ")" && closes > opens) {
      end -= 1;
      closes -= 1;
    } else break;
  }
  return end - index > scheme[0].length ? text.slice(index, end) : null;
}

const count = (text, character) => text.split(character).length - 1;

/// Whether opening `href` asks the person first: every http link, unless the browser's URL
/// parser makes its host an IPv4 address starting with 127 or [::1]. Those never leave this
/// machine, and unlike a name such as localhost, an address cannot be pointed elsewhere by the
/// hosts file or DNS. The parsed host is what counts, so 127.0.0.1.example.com and
/// 127.0.0.1@example.com still ask.
export function asksBeforeOpening(href) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return true;
  }
  if (url.protocol !== "http:") return false;
  return !/^127\.\d+\.\d+\.\d+$/.test(url.hostname) && url.hostname !== "[::1]";
}

const spaceOrEdge = (character) => character === "" || /\s/.test(character);

function backticks(text, index) {
  let end = index;
  while (text[end] === "`") end += 1;
  return end - index;
}

/// Where each run of backticks starts, by the run's length, in the order of the line.
function backtickRuns(text) {
  const runs = new Map();
  for (let index = text.indexOf("`"); index !== -1; index = text.indexOf("`", index)) {
    const length = backticks(text, index);
    if (!runs.has(length)) runs.set(length, []);
    runs.get(length).push(index);
    index += length;
  }
  return runs;
}

/// Where the first run of `length` backticks starting at or after `from` begins, or -1.
function closingRun(runs, from, length) {
  const starts = runs.get(length) ?? [];
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (starts[middle] < from) low = middle + 1;
    else high = middle;
  }
  return low < starts.length ? starts[low] : -1;
}
