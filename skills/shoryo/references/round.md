# The round format

Read this when writing a round for `shoryo round`. A round is one JSON object. Unknown fields are
refused, so a misspelt field name fails loudly instead of being ignored.

## Fields

| Field | Required | Meaning |
|---|---|---|
| `title` | first round | The topic's title, shown at the top of the screen. A later round may change it. |
| `original_request` | first round | The topic in the person's own words. A later round may change it. |
| `subject` | yes | The round's subject, also used for unclassified items on the map. |
| `groups` | changes only | Issue definitions `{ "id", "title", "parent"? }`. Reuse an id across rounds. Replace the definition to rename or reparent it; omit `parent` in a replacement to move it to the top. Omitted definitions stay. |
| `question_groups` | changes only | Object mapping past question ids to new group ids. Only the named questions move, together with all their decisions and rejected options. |
| `review` | no (`false`) | `true` for a review round. |
| `fixes` | no | Review rounds: what you fixed from the records without asking. Each is `{ "text", "decision"? }`; name `decision` when the fix changed that decision, and send its new content in `records.decisions`. |
| `questions` | no | The questions of this round, in the order to show them. A round with none is the result of a converged topic (see "The result round" below). |
| `records` | no | The records, updated with the previous round's answers (below). |
| `review_conclusions` | no | For each decision the person asked to review: `{ "decision", "outcome": "unchanged" \| "changed" }`. |
| `confirmed` | no | Points you checked are still right after a decision they rest on changed: `{ "decision": id }` or `{ "question": id }`. |
| `finished_picture` | no | The finished picture as diagram text (see the diagram reference). Send it initially and when it changes; omission retains the preceding picture. |

### A question

| Field | Meaning |
|---|---|
| `id` | Your identifier, unique in the topic. A question asked again gets a new id. |
| `group` | One issue id, defined earlier or in this round. Supply it for every question; omission is accepted for compatibility. Nest issues using `parent`, and express dependencies with `premises`, never with membership. |
| `text` | The question. |
| `class` | Always `"human"` (人が決める). `"provisional"` (仮決め) is refused: decide a point the person need not decide yourself and record it in `records.delegated` (see SKILL.md, "What to ask, and what to decide yourself"). The person can still make a question provisional on the screen. |
| `why_now` | One line: why this is decided now. |
| `premises` | Ids of the decisions this question rests on, most important first. Each must be in the records, or in this round's `records.decisions`. |
| `background` | Ordered explanation parts with the terms/background needed to read the question; see `explanations.md`. |
| `options` | The options, each `{ "text", "description", "recommended", "consequence" }`. At most one is `"recommended": true`; every `consequence` (この答えだと) is filled in: what you read or tried supports it, or it says it is unverified and what would show it; a number comes with the conditions it was measured under. |
| `recommendation_basis` | What the recommendation rests on: `{ "kind": "observed" \| "inference", "note" }`. Required on a question with a recommended option, and `kind` is always `"observed"`; `"inference"` is refused. It exists in the format so that topics stored by earlier versions, whose provisional questions could rest on inference, still read. `note` is never blank. See "What a recommendation rests on" below. |
| `no_recommendation` | A question with no recommended option: `{ "reason", "verify" }` — why you give none, and what would verify an answer (what to read, prototype or measure). Both are non-blank. Never beside a recommended option. |
| `reasks` | Optional: the id of the deferred question this one asks again. |

Every option's `description` is also an explanation-part array, not a string. Its schema,
representation choices, defaults, finite bounds and rendering repair are in `explanations.md`.

Other (write my answer) is a system-provided answer method, not an entry in `options`.
Do not add it to create a free-text field, recommend it, or write a consequence for it.

### What a recommendation rests on

- `observed`: something observed in this session — a file you read, a command you ran, a
  measurement, current official documentation, or the person's own stated intent or decision
  used as they stated it. The `note` names what was observed. Never write `observed` for
  something you did not actually read, run or measure in this session.
  What you observed must itself show the recommended option is right; a conclusion you drew
  from related facts you read is `inference`, and so is your reading of the person's words,
  however much you read around it.
- `inference`: anything else — your own reasoning, what you remember, a report or handoff note
  not checked at its source, or your interpretation of what the person's words mean. The
  `note` says what it was inferred from.

A recommendation on a human question is always `observed`; `shoryo round` refuses `inference`
there. Earn the recommendation by verifying it: read the code or documents, build a throwaway
prototype, measure, or look up current information. Paying that cost is expected, even when it
takes time. `no_recommendation` is for what cannot be verified in this session, not a way to
skip verifying what can be; its `reason` says why it cannot be verified now and its `verify`
says what would verify an answer.

On a human question the screen pre-selects the `observed` recommendation, and a question with
`no_recommendation` starts with nothing selected: the person has to choose (or write their own
answer, or defer) before stamping it. When the person makes a question provisional, its
recommendation is selected and pre-approved. When the person makes a provisional question human
while its recommendation is selected and not `observed` (an `inference` basis or none, possible
in topics stored by earlier versions), the selection is cleared, even if the person chose that
recommended option themselves; a non-recommended option the person chose, and an `observed`
recommendation, stay selected. An `inference` basis is shown as "Inference only".

A term-confirmation question — one that shows your reading of the person's words so they can
correct it — is asked with `no_recommendation`. Your reading is one of the options, not
recommended; `reason` says it is your reading of the person's words and quotes them; `verify`
says the person's own answer settles it:

```json
"no_recommendation": {
  "reason": "The options are my readings of \"kept somewhere I can read later\" in the original request.",
  "verify": "Your answer settles which reading you meant."
}
```

### Records

| Field | Meaning |
|---|---|
| `decisions` | 決まったこと: `{ "id", "name", "text", "decided_by" }`. `name` is the short name used in chains and on the map. `decided_by` is `{ "question": id }`, or `"fix"` for a decision made by a fix in this review round. Decisions are added or updated by `id` and never removed: send only new or changed ones. Changing a decision's `name` or `text` records the old content as 改めたこと by itself. |
| `not_building` | 作らないもの: a list of strings. |
| `undecided` | 未決: `{ "text", "decider" }`. |
| `delegated` | 任せたこと: `{ "text", "reason" }` — a point the person need not decide, which you settled and decided yourself. `reason` states the grounds (what you read or measured, or the existing convention you followed) and is never blank. |
| `rejected` | 見送った案: `{ "text", "reason", "question" }`, `question` being the id of the question it was rejected in. |
| `in_review` | Ignored: the in-review marks belong to the person. |

Each list other than `decisions` replaces the stored list when present, and leaves it as it was
when absent. Send the whole list whenever one entry changes; use `[]` to clear it. Do not resend
unchanged lists, decisions or topic metadata. Omission is not deletion: decisions cannot be
deleted with this format. Do not send empty text or `null` as a substitute for omission.

## The result round

When the topic has converged, send a round with no `questions` and only the records or picture
that changed. If neither changed, `{"subject":"Result"}` is sufficient. The screen retains
the latest records and picture and shows them as the result — the finished picture, the decisions
(those sent pre-approved marked 代決), not building, rejected options, undecided and delegated —
with a "Proceed with this result" button, and 見直す beside each decision. The person sends
it as an ordinary `submitted` event with no answers.

## Refusals

For `flow` backgrounds and descriptions use `layout:"auto"` unless fixed positions are
essential. `round` checks placement before accepting the round, even with no browser open.
Follow `explanations.md` to split a refused flow without changing its meaning. Use
`relayout` only for a saved flow with a `layout_failed` event.

`shoryo round` refuses the round, prints the reason and exits non-zero, leaving the screen as it
was, when:

- a question has `"class": "provisional"`;
- a question has more than one recommended option;
- a question has no recommended option and no `no_recommendation` with a non-blank `reason`
  and `verify`;
- a question has a recommended option and `no_recommendation`, or `recommendation_basis` and no
  recommended option;
- a question has a recommended option but no `recommendation_basis`, or its basis is
  `inference`, or has a blank `note`;
- a `records.delegated` item has a blank `reason`;
- group ids or titles are blank, a group id occurs twice in one array, the updated hierarchy contains a cycle, a group reference is unknown after all changes, or `question_groups` names anything but a past question;
- an option has no consequence, a premise names an unknown decision, a question id was used
  before, or the previous round has not been sent.

Fix the round and send it again.

## Examples

A first round. The data file's name is a point the person need not decide, so it is not asked:
it is decided and recorded in `delegated` with its grounds.

```json round
{
  "title": "Where the topic data lives",
  "original_request": "I want the brainstorm records kept somewhere I can read later.",
  "subject": "Storage",
  "groups": [
    {"id":"storage","title":"Storage"},
    {"id":"retention","title":"Retention"}
  ],
  "questions": [
    {
      "id": "q1",
      "group": "storage",
      "text": "Where should a topic's data be stored?",
      "class": "human",
      "why_now": "Every later question about reading and deleting rests on it.",
      "premises": [],
      "background": [{"type":"text","body":"A topic is one brainstorm. Its data is the rounds, the answers and the records."}],
      "options": [
        {
          "text": "One JSON file per topic",
          "description": [{"type":"text","body":"A plain file in the per-user data directory."}],
          "recommended": true,
          "consequence": "The data can be read and copied with ordinary tools."
        },
        {
          "text": "An embedded database",
          "description": [{"type":"text","body":"A small database file managed by a library."}],
          "recommended": false,
          "consequence": "Reading the data needs that library or its tools."
        }
      ],
      "recommendation_basis": {
        "kind": "observed",
        "note": "Ran jq on a sample state file in this session; it read every field with no other tool."
      }
    },
    {
      "id": "q2",
      "group": "retention",
      "text": "Should a topic's data stay after the topic ends?",
      "class": "human",
      "why_now": "Whether anything is written for later reading depends on it.",
      "premises": [],
      "background": [],
      "options": [
        {
          "text": "Keep it",
          "description": [{"type":"text","body":"The data stays until someone deletes it."}],
          "recommended": true,
          "consequence": "Past topics can be read after they end."
        },
        {
          "text": "Delete it when the topic ends",
          "description": [{"type":"text","body":"Nothing is left once the topic ends."}],
          "recommended": false,
          "consequence": "A topic cannot be read again after it ends."
        }
      ],
      "recommendation_basis": {
        "kind": "observed",
        "note": "The person said in the conversation that a finished topic must stay readable afterwards."
      }
    }
  ],
  "records": {
    "delegated": [
      { "text": "The data file is called state.json", "reason": "The tool's other files are named after what they hold (read in this session); any name keeps the same behaviour and is one rename to change." }
    ]
  },
  "finished_picture": "agent = Agent\nshoryo = shoryo\nstore = ? Where the data lives\n| agent | shoryo | store |\nagent -> shoryo : rounds\nshoryo -> agent : answers\nshoryo -> store : saves"
}
```

The next round, after the person sent the first one: the answers become records, a new
question rests on a decision made from them, and a question only the person's answer can settle
is asked without a recommendation.

```json round
{
  "subject": "Reading and deleting",
  "groups": [
    {"id":"retention","title":"Retention and deletion","parent":"storage"},
    {"id":"format","title":"File format","parent":"storage"}
  ],
  "question_groups": {"q1":"format"},
  "questions": [
    {
      "id": "q3",
      "group": "retention",
      "text": "Who may delete a topic's data?",
      "class": "human",
      "why_now": "Deleting cannot be undone, and the file now exists.",
      "premises": ["d1"],
      "background": [{"type":"text","body":"The data stays after the topic ends unless someone deletes it."}],
      "options": [
        {
          "text": "Only the person, by hand",
          "description": [{"type":"text","body":"shoryo never deletes anything."}],
          "recommended": true,
          "consequence": "Old topics stay until the person removes them."
        },
        {
          "text": "shoryo, after a month",
          "description": [{"type":"text","body":"Old topics are cleaned up automatically."}],
          "recommended": false,
          "consequence": "A topic not opened for a month is gone."
        }
      ],
      "recommendation_basis": {
        "kind": "observed",
        "note": "The person said in the conversation that shoryo must never delete data on its own."
      }
    },
    {
      "id": "q5",
      "group": "storage",
      "text": "Should shoryo warn when a topic's file grows large?",
      "class": "human",
      "why_now": "The file format is settled, so its size is the next thing that affects reading.",
      "premises": ["d1"],
      "background": [{"type":"text","body":"Every round adds its questions, answers and asks to the one file."}],
      "options": [
        {
          "text": "No warning",
          "description": [{"type":"text","body":"The file grows as the topic does."}],
          "recommended": false,
          "consequence": "A long topic is read as it is, however large it gets."
        },
        {
          "text": "Warn above a size",
          "description": [{"type":"text","body":"The screen shows a warning once the file passes a size."}],
          "recommended": false,
          "consequence": "A size limit has to be chosen and kept."
        }
      ],
      "no_recommendation": {
        "reason": "Whether a warning is worth showing depends on how long you keep topics going, which only you know.",
        "verify": "Your answer on how long your topics usually run settles it."
      }
    }
  ],
  "records": {
    "decisions": [
      { "id": "d1", "name": "One JSON file", "text": "Each topic's data is one JSON file in the per-user data directory.", "decided_by": { "question": "q1" } },
      { "id": "d2", "name": "Kept after the end", "text": "A topic's data stays after the topic ends.", "decided_by": { "question": "q2" } }
    ],
    "rejected": [
      { "text": "An embedded database", "reason": "Reading the data would need extra tools.", "question": "q1" }
    ],
    "not_building": ["A web service that stores topics for others"]
  },
  "finished_picture": "agent = Agent\nshoryo = shoryo\nstore = One JSON file\nwho = ? Who deletes\n| agent | shoryo | store |\n| .     | .      | who   |\nagent -> shoryo : rounds\nshoryo -> agent : answers\nshoryo -> store : saves\nwho -> store : deletes"
}
```

A review round, after the person sent the second round and asked to review `d2`: one fix
changed a decision, the review changed `d2`, and a point resting on `d1` is confirmed.

```json round
{
  "subject": "Review",
  "review": true,
  "fixes": [
    { "text": "Stated where the per-user data directory is on Linux", "decision": "d1" }
  ],
  "questions": [
    {
      "id": "q4",
      "group": "storage",
      "text": "Is the review complete?",
      "class": "human",
      "why_now": "The specification is written from these records next.",
      "premises": ["d1", "d3"],
      "background": [],
      "options": [
        { "text": "Yes", "description": [{"type":"text","body":"Nothing else to change."}], "recommended": true, "consequence": "The workflow writes the specification." },
        { "text": "No", "description": [{"type":"text","body":"Something is still wrong."}], "recommended": false, "consequence": "Another review round follows." }
      ],
      "recommendation_basis": { "kind": "observed", "note": "Every review request has a conclusion in this round." }
    }
  ],
  "records": {
    "decisions": [
      { "id": "d1", "name": "One JSON file", "text": "Each topic's data is one JSON file under ~/.local/share/shoryo/ on Linux.", "decided_by": { "question": "q1" } },
      { "id": "d2", "name": "Kept and readable", "text": "A topic's data stays after the topic ends and stays readable on the screen.", "decided_by": { "question": "q2" } },
      { "id": "d3", "name": "Person deletes", "text": "Only the person deletes a topic's data.", "decided_by": { "question": "q3" } },
      { "id": "d5", "name": "No size warning", "text": "shoryo shows no warning about a topic file's size.", "decided_by": { "question": "q5" } }
    ],
    "delegated": [
      { "text": "The data file is called state.json", "reason": "The tool's other files are named after what they hold (read in this session); any name keeps the same behaviour and is one rename to change." },
      { "text": "The JSON field names", "reason": "Only shoryo reads the fields (checked in this session: no other reader of the file); any names keep the same behaviour." }
    ],
    "undecided": [
      { "text": "Whether to compress old topics", "decider": "the person" }
    ]
  },
  "review_conclusions": [ { "decision": "d2", "outcome": "changed" } ],
  "confirmed": [ { "decision": "d3" } ],
  "finished_picture": "agent = Agent\nshoryo = shoryo\nstore = One JSON file\nwho = Person deletes\n| agent | shoryo | store |\n| .     | .      | who   |\nagent -> shoryo : rounds\nshoryo -> agent : answers\nshoryo -> store : saves\nwho -> store : deletes"
}
```

The result round, after the review round was sent and nothing is left to ask: no questions,
one new decision, and no resending of the unchanged undecided list or finished picture.

```json round
{
  "subject": "Result",
  "records": {
    "decisions": [
      { "id": "d4", "name": "Review complete", "text": "The review found nothing more to change.", "decided_by": { "question": "q4" } }
    ]
  }
}
```
