# Explanation parts

Read this before writing question backgrounds, option descriptions or replies.
These fields now contain ordered parts, not strings or a separate reply diagram.
The order is the reading order; no part is extracted from Markdown (code goes in a code part,
not a fence). A few Markdown formats inside text are shown formatted: see "Formats in text" below.

## Choose the smallest useful representation

- Use text for a definition, premise or short reason. A text-only list is normal.
- Use code when literal syntax, indentation or a small interface is what the person needs to see.
  Code is readonly and copyable, never executed; syntax highlighting is not provided.
- Use a sequence for who communicates with whom, in what order, with call/return/self messages,
  alternative conditions or repetition. Do not use it for free-form graph nesting.
- Use a flow for conditioned branches, merges and return paths. Choose automatic placement
  unless the explanation requires a specific position.
- Use the existing grid diagram for a small arrangement of related things. Its grammar is in
  `diagram.md`; finished pictures continue to use that grammar directly.

Avoid a diagram when one sentence answers the question, and avoid code when exact syntax is
unknown or irrelevant. Do not invent APIs, message order, conditions or current-state details
to fill a drawing. State what is unknown in text and ask about it if it affects the decision.

Before sending, compare every label, direction, branch condition and code detail with the
question and existing records. `proposal` is an option under discussion, `example` illustrates
a point, and `confirmed` describes verified current state. An example or proposal is not an
additional agreement. A successful parse or drawing does not verify this meaning.

## Common schema

Background and every option description are arrays of 0–32 parts. A reply is
`{"parts":[...]}` with 1–32 parts; the CLI argument names the ask ID, including late replies.
Optional fields are omitted, not `null`. Unknown fields at any depth are refused.

| `type` | Required fields | Optional fields |
|---|---|---|
| `text` | `body` | none |
| `code` | `body`, `language`, `role` | `title` |
| `diagram` | `source`, `title`, `role` | none |
| `sequence` | `title`, `role`, `participants`, `events` | `layout`, `canvas` |
| `flow` | `title`, `role`, `nodes`, `edges` | `layout:"auto"` with optional `main_path`, `edge_groups`; or manual `canvas` |

`role` is `proposal`, `example` or `confirmed`. Language is shown literally except reserved
`pseudocode`, localized as Pseudocode. Body/source strings are inert text, not HTML, SVG or URLs
to load. Text/code bodies may be empty; titles, language and new labels/conditions must be nonblank.
Follow-up quotes use the first part only: a text excerpt, a diagram title, or code title (otherwise
language plus role). Ask identity is always its ID, never that quote or a shared title.

## Formats in text

The screen reads these eight formats in the `body` of a text part (background, option
description, reply), and shows the stored text unchanged everywhere else:

- Table: a header row, then a delimiter row of `---` cells (`:--`, `--:`, `:-:` align the
  column), then rows. Every row contains `|`; the outer pipes may be left out. A line without
  `|` or a blank line ends the table. Write `\|` for a pipe inside a cell, also inside inline
  code there (`\\|` in the JSON string). Tables are allowed; use one for a comparison rather
  than a dedicated part.
- Inline code: `` `x` ``; use two backticks to hold one inside (``` `` a`b `` ```). Its content is
  shown exactly as written.
- Bold: `**x**`.
- Bullets: lines starting with `- ` or `* `. Numbered: lines starting with `1. `; numbering
  counts from the first number written. One level only: an indented item is shown at the same
  level. Changing the marker starts a new list.
- Heading: a line of 1–6 `#`, a space, then text (`## Trade-offs`). `#` and `##` are shown a
  little larger than the body, the rest at body size; all are bold. `#tag` without a space stays
  text. Not read inside a list item or a table cell.
- Quote: lines starting with `> `, shown as one indented block with a line on its left; a `>`
  alone inside it is a blank line. Inside a quote only inline code, bold and links are read.
- Link: `[text](https://…)` shows the text as a link; a bare `https://…` or `http://…` is a link
  to itself. Only `http://` and `https://` become links; any other destination (`mailto:`, a
  relative path such as `docs/guide.md`) and the image form `![alt](URL)` stay the characters
  written. A bare URL ends before whitespace, a non-ASCII character, `<`, `>`, `"` or a backtick,
  and trailing `.`, `,`, `)` and the like are left out, so a URL followed directly by Japanese
  text ends where the Japanese starts. The person opens links in a new tab; an `http://` link
  other than to `127.x.x.x` or `[::1]` asks first.
- Outside inline code, `\` before `|`, `*`, `` ` ``, `\`, `#`, `>`, `[` or `]` shows that
  character; a line starting with `\# ` or `\> ` is no heading or quote. Every backslash is
  doubled in the JSON string.

Headings, quotes and links also read inline code and bold inside them, and a link inside a table
cell or a list item is read too. A heading or quote line ends a table or a list.

Anything else (images, code fences, strikethrough, HTML tags, the `<https://…>` angle-bracket
form) is shown as the characters written. A single newline stays a line break and blank lines
are kept, so write the line breaks you want to see.

The question `text`, an option's `consequence` and a decision's `text` are short texts: only
inline code is read there; tables, bold, lists, headings, quotes and links show as characters (a
URL there cannot be opened), and a backslash is an ordinary character. Option `text`,
decision `name`, the other record texts and code bodies are never read for formats.

## Sequence

Participants: `{id,label,x?}` in left-to-right order. Default centers are `124+i*participant_gap`;
supplied centers replace only their own defaults and must remain strictly increasing.
Events are:

- `{type:"message",from,to,label,kind,gap_after?}`, `kind` is `call` or `return`.
- `{type:"alt",branches:[{condition,messages:[Message]}],gap_after?}`, with at least two branches.
- `{type:"loop",condition,messages:[Message],gap_after?}`.

Every frame message has the same tagged message shape. Frames cannot nest. Calls are solid,
returns dashed; `to` is the arrow target, including self calls. `layout` has only
`participant_gap`, `event_gap`, `self_loop_width`, defaulting to 220, 72, 48 drawing units.
Headers are 160 wide, labels wrap within 136. The first message starts 48 below the common header
bottom. Message labels wrap losslessly, then arrows start 12 below their text; self calls go
right by `self_loop_width` and down 32. If there is a lifeline to the right, the arrow turns
at least 16 units before it, shortening the loop when needed.
A self call's label starts 8 right of its lifeline and
wraps at the actual distance to the next lifeline on the right minus 24, including when `x`
is set explicitly. For the rightmost participant, use the larger of `participant_gap - 24`
and `self_loop_width - 16`. Both widths are clamped to 1–280 drawing units.
The next row starts after the occupied arrow bottom
plus the supplied/default gap. Frame bands retain every condition, marker and message gap;
content determines the enclosing frame, never participant movement.

## Flow

Start with one `layout:"auto"` flow. Give nodes `{id,kind,label}` and edges `{from,to,label?}`.
Use `label:{text}` for conditions, required on every edge out of a decision. No canvas, node
positions or dimensions, ports, via points or label positions. Optionally give `main_path`:
2–32 distinct node IDs in traversal order, each pair connected in that direction.
The search can fold a long path within one drawing. It rejects shared lines, ambiguous
labels and collisions before comparing routes. A bounded search can miss a valid placement.
Each node has four ports per drawing. Count incoming and outgoing edges together, counting
a self-loop twice. If a node needs more than four ports, split the edges across drawings
with `edge_groups` while keeping the main path intact.

If `round` or `reply` refuses placement, read the location, object and cause. For a complex
graph, group shortcuts or alternate entries in supplementary drawings. Add `edge_groups` to
the same flow and resend the complete request. Number edges from 1 in input order. Each
number occurs exactly once; groups are nonempty. Omit groups with no edges in the graph.
Keep all forward edges between consecutive main-path nodes, including parallel conditions,
in the first group. Isolated nodes stay there too. Each group repeats its endpoints.
Before resending compare the title, role, node IDs, kinds and full labels, edge order,
directions, conditions and main path against your previous input. The server retains no
refused input for comparison. If splitting cannot preserve the explanation, consult the person.

### Fixed positions

Omit `layout`, `main_path` and `edge_groups` only when positions matter, for example when
two boxes must align with two columns in a companion illustration. Existing flows without
`layout` keep the following rules.

Nodes: `{id,kind,label,position?,width?,height?}`, where kind is `start`, `end`, `process` or
`decision`. Position `{x,y}` is the center. Defaults are `(160,100+i*160)`, width 180 (220 for
decisions); heights derive from wrapped text with minimum 64 (96 for decisions), then grow until
the text fits the drawn shape, so a terminal whose label fills several lines is taller. Terminals
are capsules with separate localized Start/End markers above the supplied label; processes
are rectangles and decisions diamonds. Supplied dimensions/centers are not repaired.

Edges: `{from,to,from_port?,to_port?,via?,label?}`. Ports are `north`, `east`, `south`, `west` at
actual shape extrema, default south→north. Every decision-origin edge needs a nonblank label,
including returns. Label: `{text,position?}`, where position is the wrapped label-box center.
`via` is an ordered array of `{x,y}`; explicit diagonal routes are allowed. Omitted routes use
the midpoint of actual port y values; only adjacent duplicate points are removed for drawing.
An empty supplied `via` means a direct segment, not the omitted default.

Without an explicit label position, the longest nonzero port-route segment is used, first on
ties. Vertical segments put the box 8 to the right, centered vertically; other segments put it
8 above, centered horizontally. Labels wrap within 160 drawing units. No obstacle avoidance,
automatic repositioning or special return-edge repair is performed.

## Finite limits

All boundaries are inclusive. String lengths use Unicode scalar values; aggregate size uses
UTF-8 bytes of every explanation string leaf, including repeated tags, roles, IDs and ports.
Numbers below are integers. New IDs start with an ASCII letter, followed by letters/digits/`_`/`-`.

| Field or structure | Limit |
|---|---|
| Text body / code body / legacy source | 0–16,384 / 0–32,768 / 1–32,768 characters |
| Title / language / new IDs and references | 1–120 / 1–64 / 1–64 characters |
| New labels and conditions | 1–512 characters |
| Sequence participants / total messages / frames / top-level events | 1–12 / 1–96 / 0–12 / 1–96 |
| Alt branches / messages per branch or loop | 2–8 / at least 1 (within total message limit) |
| Flow nodes / edges | 1–32 / 0–64 |
| Via points per edge / per flow | 0–12 / 0–768 |
| Supplied canvas width/height | 64–8192 |
| Supplied x/y coordinates | 0–8192 |
| Supplied node width/height | 80–640 / 32–640 |
| Every sequence gap and self-loop width | 16–512 |
| Legacy nodes / edges / rows / columns per row | 1–64 / 0–128 / 0–64 / 0–32 |
| Legacy IDs/references / node and edge labels | 1–64 / 0–512 characters |
| Explanation strings per round or reply | 0–524,288 bytes |

The round budget includes all question backgrounds and option descriptions together, not
question short text, consequences, records or finished picture. Each reply has its own budget.
Legacy IDs are non-whitespace tokens under the existing grammar, not the new ASCII-ID rule.
Repeated grid cells retain first-cell placement; unequal rows, duplicates, dangling references
and unrecognized nonblank lines are refused. Finished-picture limits are unchanged.

## Rendering and repair

New diagram text is measured with actual browser fonts and wraps without ellipsis or a line
ceiling. Supplied `canvas:{width,height}` fixes the drawing area at origin `(0,0)`. If omitted,
the area derives from content plus 24, bounded at 8192 per dimension; negative extents fail.
Fonts/text enlargement may make accepted geometry fail. Nodes, labels, arrows, strokes and
arrowheads must fit; shape/text overlap, text outside its own shape, and routes entering node
interiors fail. Fixed placements never move to fix a failure. Automatic flows are laid out
again with measured text. Only `layout:"auto"` flows require that separate arrows cross
strictly inside straight segments, away from corners and arrowheads. This extra restriction
does not apply to fixed flows or sequence diagrams.

- Structural refusal: the CLI exits 1, explaining the field/rule. The whole request is refused;
  correct the input before resending. Schema failures are HTTP 422; domain refusals are 409.
  When a limit is exceeded, split the explanation into smaller explanations that fit the
  per-part, part-count and whole-request limits. Never silently omit excess text, conditions,
  branches or routes. Splitting a body across parts does not increase the round/reply byte budget.
- Automatic flow failure in the browser: keep the diagram and follow the `layout_failed`
  procedure in `events-and-replies.md`. Never silently replace it with text or code.
- Other browser layout failures: only that part shows its reason and original pretty JSON, with no
  incomplete diagram or enlarge control. Check IDs, labels, positions, sizes, gaps and canvas;
  revise the explanation, not an already sent question. Keep the intended meaning unchanged.
  Depending on the cause, use smaller diagram parts or a simpler text/code explanation instead
  of only adjusting geometry. Preserve the decision-relevant conditions, order, connections and
  role; do not remove content merely to make the layout pass.
- Unseen rendering: report it as unverified. Input acceptance is not visual or semantic proof.

New diagrams scroll at natural text size and can open separately with movement, zoom and reset
controls. Existing grid explanation diagrams remain noninteractive. None executes supplied content.

## Executable invented examples

Text alone is enough for a definition:

```json reply
{"parts":[{"type":"text","body":"A retry means attempting the same request again; it does not create a new agreement."}]}
```

Keep context before and after literal syntax; this pseudocode is only an illustration:

```json reply
{"parts":[{"type":"text","body":"This example shows a possible retry boundary, not a confirmed implementation."},{"type":"code","title":"Retry sketch","language":"pseudocode","role":"example","body":"  if temporary_failure:\n    retry_once()  \n"},{"type":"text","body":"Whether retrying is appropriate still depends on the request's effects."}]}
```

Use a sequence when the question is about communication order:

```json reply
{"parts":[{"type":"sequence","title":"Illustrated read","role":"example","participants":[{"id":"reader","label":"Reader"},{"id":"store","label":"Store"}],"events":[{"type":"message","from":"reader","to":"store","label":"Read record","kind":"call"},{"type":"message","from":"store","to":"reader","label":"Return record","kind":"return"}]}]}
```

Use a flow when the question is about a condition and its next action; the Yes label is the
branch condition, not a new decision made by the drawing:

```json reply
{"parts":[{"type":"flow","title":"Proposed ready path","role":"proposal","layout":"auto","main_path":["ready","work","done"],"nodes":[{"id":"ready","kind":"decision","label":"Ready?"},{"id":"work","kind":"process","label":"Do the work"},{"id":"done","kind":"end","label":"Done"},{"id":"later","kind":"process","label":"Queue for later"}],"edges":[{"from":"ready","to":"work","label":{"text":"Yes"}},{"from":"work","to":"done"},{"from":"ready","to":"later","label":{"text":"No"}},{"from":"later","to":"ready"}]}]}
```
