---
name: shoryo
description: Run a grill-me style brainstorm on the shoryo screen instead of in the chat — put each round of questions on a local browser page, wait for the person's asks and answers, reply, and keep every record in shoryo's data. Use when a brainstorm workflow (such as the ba0918 or kotowari brainstorm) hands its rounds to shoryo, or when the person says "do this brainstorm in shoryo", "use shoryo", "put the questions on the screen", or "壁打ちを shoryo でやって" / "画面で聞いて". Starts a local server and writes topic data only when one of those asked for it.
---

# shoryo

## Scope

This skill tells you how to run brainstorm rounds through shoryo: starting a topic, finding a
topic to resume, writing rounds as data, what to ask and what to decide yourself, the waiting
loop, replying to asks, handling sent answers, deferred questions, review requests and review
rounds, the finished picture, and ending.

It does not decide how the question tree is explored, when the brainstorm is finished, or how a
specification is written, placed or approved from the result: that is the calling workflow's job
(for example the ba0918 or kotowari brainstorm). It does not change those workflows.

Side effects: this skill starts a local server and writes the topic's data in the per-user data
directory. Do this only when the person asked for the brainstorm to run on shoryo, or a workflow
the person started hands its rounds to shoryo. Never start shoryo as a by-product of other work.

Requires the `shoryo` binary on the PATH (`shoryo --version` prints its version). The command
reference is `references/commands.md`; read it before the first command in a session.

## The records live in shoryo only

While a topic runs on shoryo, write the records (decisions, not building, undecided, delegated,
rejected options, revisions) only into shoryo's data, through the rounds you send. Do not keep
a second copy in a workflow progress file. The workflow reads them back with `shoryo result`.

## Starting a topic

1. Choose a topic name (letters, digits, `.`, `_`, `-`) and run `shoryo start <topic>` in the
   background from the repository; it keeps running. It prints the page URL. A topic with data
   resumes where it stopped. If it says the topic is already running, use that server.
2. Tell the person the URL in one line.

## Resuming a topic whose name you do not know

When the person asks to continue an earlier brainstorm but the topic name is not known (for
example after the conversation was lost):

1. From the repository, run `shoryo ps -a --format json`. It lists this repository's topics,
   stopped ones too, with each topic's `title` and `updated_at`.
2. Pick the topic whose title and update time match what the person asked for. When more than
   one could fit, do not guess: ask the person, naming the candidates by their titles.
3. Once the topic is settled, read `shoryo result <topic> --current` before resuming, then start
   it as above if it is not running.

Never start a new topic because the name was unknown.

## Never write the questions into the conversation

After each round, write one line in the conversation: "Round N is on the screen" and the URL
(what `shoryo round` prints). Never write questions, options, recommendations or record contents
into the conversation, and never write HTML: you send structured data and the screen draws it.

## What to ask, and what to decide yourself

Do not ask what the person need not decide. Before each round, settle by reading, running and
measuring whatever those can settle. A point where every option keeps the decided behaviour and
that is cheap to change later — a name, a small default — you decide yourself and record in
`records.delegated` (任せたこと); its `reason` states the grounds: what you read or measured, or
the existing convention you followed, never a bare preference presented as fact. The person
sees delegated points on the screen's Decisions tab and tells you — in an ask on any question,
or in the conversation — when one should be theirs to decide; the screen has no control for
it. When the person objects to or questions a delegated point, ask it as a human question in
the next round and drop it from `delegated` until it is answered.

Which points the person must decide is the calling workflow's rule (purpose, direction,
preference, trade-offs, behaviour a user can see). Ask those, and only those, with `"class":
"human"` (人が決める); when you cannot tell whether a point is the person's to decide, ask it.
`shoryo round` refuses a question you send as `"provisional"` (仮決め): a row that arrives
pre-approved is easily sent as it is, whatever it rests on.

The person may still make a question provisional on the screen (a `class_swapped` event); that
is their choice about how they handle that row in that round (they can still change, defer or
send it back before sending). It is
never a licence for you to decide the point yourself or to send it as provisional: whenever you
ask a question again (a deferred one, or a decision under review), send it with `"class":
"human"`. A provisional question carries the recommendation pre-approved (代決) and becomes an
answer only when it is sent; topics stored by earlier versions may hold provisional questions
that you sent pre-approved then.

## Writing a round

Write every question with: its text; one line on why it is decided now; the decisions it rests
on; the background needed to read it; options, each with a description and its consequence
(この答えだと); and either one recommended option with what it rests on
(`recommendation_basis`), or — on a human question only — no recommended option with
`no_recommendation`. Every question you send has `"class": "human"`. Give every
decision a short name — it is what chains and the map show — and every round a subject.
Assign every question to one issue (`group`). Reuse its id across rounds. Send only new or
changed `groups` to define, rename or move issues under a `parent`, and use `question_groups`
to reclassify past questions. Use `premises` for dependencies across issues.
Generate and send only new or changed decisions. Omit unchanged
record lists, title, original request and finished picture; shoryo retains them. A changed list replaces the whole list; `[]` clears it.

shoryo adds Other (write my answer) to every question, including provisional rows.
Do not add an Other option or invent a consequence for a person's own answer; your options
remain concrete alternatives with at most one recommendation.

### What each recommendation rests on

Say what each recommendation rests on, as `recommendation_basis`:

- `observed`: something observed in this session — a file you read, a command you ran, a
  measurement, current official documentation, or the person's own stated intent or decision
  used as they stated it. The note names what you observed.
- `inference`: anything else — your own reasoning, what you remember, a report or handoff note
  you did not check at its source, or your interpretation of what the person's words mean. The
  note says what you inferred it from.

Never write `observed` for something you did not actually read, run or measure in this session.
`observed` means what you observed itself shows the recommended option is right: the code
already does it this way, the measurement came out this way, the documentation says so, or the
person said they want this. Having read related facts does not make a conclusion you drew from
them `observed`; that conclusion is inference — on a human question, verify the conclusion
itself or ask with `no_recommendation`. Your reading of what the person's words mean is never
`observed`, however many files you read around it.

Never recommend on inference only on a human question: its recommendation is always
`observed`, and `shoryo round` refuses `inference` there. Earn each recommendation by verifying
it — read the code or documents, build a throwaway prototype, measure, or look up current
information. Paying that cost is the expected way to recommend, even when it takes time; an
unverified recommendation presented as usable can cost a full rebuild. When something cannot be
verified in this session, ask the question with `no_recommendation`: no option recommended,
`reason` saying why it cannot be verified now, and `verify` saying what would verify an answer
(what to read, prototype or measure). `no_recommendation` is not a way to skip verifying what
you can verify.

Before sending a question with `no_recommendation`, read your own `verify`. If you can do what
it says in this session — build the throwaway prototype, run the measurement, read the code —
do it first. Then give the recommendation as `observed`, or, when what you found settles the
matter, do not ask: put what you found in the background of the questions it bears on. Keep `no_recommendation` for what only the person's answer
can settle (their preference, how they use it, what their words mean) and for what this
session's means cannot verify; in the latter case say in `reason` which means is missing. "I
have not tried it in this session" is not a reason when you could try it.

A term-confirmation question, which shows your reading of the person's words so they can correct
it, is asked with `no_recommendation`: your reading is one of the options, not recommended;
`reason` says it is your reading of the person's words and quotes them; `verify` says the
person's own answer settles it.

On the screen a human question's `observed` recommendation starts selected, and a question with
`no_recommendation` starts with nothing selected, so the person chooses before stamping. When
the person makes a question provisional, its recommendation is selected and pre-approved. When
the person makes a provisional question human while its recommendation is selected and not
`observed` (an `inference` basis or none, possible in topics stored by earlier versions), the
selection is cleared — even if the person chose that recommended option themselves. A
non-recommended option the person chose, and an `observed` recommendation, stay selected.

### What each consequence says

A consequence (この答えだと) is read as fact, and every option needs one. Write only what follows
from what you read or tried in this session. When you have not tried what an option leads to,
write the consequence as unverified and say what would show it — for example "Unverified: no
output buffering should be needed; running the suite with buffering off would show it." Give a
number together with the conditions it was measured under, and do not stretch it to conditions
you did not measure.

The format, its fields and complete examples are in `references/round.md`; read it before
writing the first round. `shoryo round` checks the round and refuses it with the reason if it
breaks a rule; fix it and send it again.

Before writing backgrounds, option descriptions or replies, read `references/explanations.md`.
This changes the former string backgrounds/descriptions and text/diagram replies into ordered
parts. That reference owns representation selection, role/meaning checks, bounded schema and
repair. Successful acceptance or drawing alone does not establish meaning or agreement.
For new flows use `layout: "auto"` unless the positions themselves matter. Try one drawing
first. If layout is refused, preserve the graph and compare it with the refused input before
resending with `edge_groups` as described in `references/explanations.md`.
Its "Formats in text" section lists the Markdown the screen shows formatted: tables, inline
code, bold, lists, headings, quotes and http/https links in text parts, and only inline code in
question texts, consequences and decision texts.

## The waiting loop

After sending a round, keep running `shoryo wait <topic> --ack <ids received last time>` until
the round is sent. When it returns with no events (after `--timeout`), wait again. Handle each
event:

- `ask`: reply to it (below), in the order received, then wait again.
- `layout_failed`: fetch `shoryo result <topic> --layout EVENT_ID`, even on redelivery.
  Acknowledge a corrected original without repairing it again. For a failed correction,
  a rejected proposal or no meaningful split, consult the person about keeping the diagram.
  Otherwise attempt `relayout` once. Follow `references/events-and-replies.md` before
  acknowledging. Process every event in the batch, including those after `submitted`.
- `review_requested`, `review_stopped`, `class_swapped`: remember it for the next round and wait
  again. Do not go back to the conversation.
- `submitted`: update the records from the answers and send the next round. For a result round
  see "When the topic converges".

Always pass the ids you received on the next `wait`; unacknowledged events come back. The event
formats are in `references/events-and-replies.md`.

## Replying to an ask

When an ask has `images`, follow “Attached screenshots” in `references/events-and-replies.md`
before replying. Open each `path`. Name any unreadable image by label and defer comparisons
that require it, even when the comment seems to describe it fully.

Answer the ask about its question with `shoryo reply <topic> <ask id>` using ordered parts from
`references/explanations.md`; choose the smallest representation that clarifies the answer. Never rewrite the
question in a round already sent: if the question was badly put, offer the rephrasing inside the
reply. Asks may arrive after the round was sent; reply to them too.

Verify before you reply: read the code or documents, run the command, measure, or check current
official documentation. A reply does not have to be fast.
What you cannot verify, say you do not know, and say what would settle it — do not fill it with
a guess or an estimate, even one marked as unverified. Do not change a question's recommendation
inside a reply: when what you found changes it, say what you found and ask the question again in
the next round.

## Handling sent answers

Every answer in a `submitted` event is an answer — including ones left at the recommendation and
provisional ones (made provisional by the person, or stored by an earlier version) sent with the
pre-approval left on (`"stamp": "pre_approved"`, 代決) — except a
deferred one (`deferred: true`). A null `choice` alone does not mean deferral: a custom answer
has `choice: null`, `free_text` as its exact plain-text body, and `deferred: false`.
Every question carries a stamp (判子) before the round can be sent; `stamp` says whether the
person pressed it or left the pre-approval on. Record the answers as decisions, not building,
undecided, delegated or rejected options before sending the next round. The screen marks decisions made from pre-approved answers as 代決 until they are revised.

Treat clear custom text as the answer itself, including its reasons and conditions. Do not
read it as a note, force it onto an option or the recommendation, or assume a pre-approval
applies to it. If it conflicts with an existing decision or leaves a necessary condition
unspecified, ask in the next round rather than fill in what the person did not say.
Read `references/events-and-replies.md` for the three sent variants and for distinguishing
sent answers from inactive drafts retained in `result`.

### Deferred questions

A deferred question stays undecided. Ask it again in the next round in a different way: split it
into smaller questions, make it concrete with a scenario, or add background. Give the new
question a new id and set `reasks` to the old one. Never decide it by the recommendation.

### Review requests (見直す)

Ask each decision in review again in the next round. Then:

- If the answer changed, send the decision with its new content (the old content is kept as a
  revision by shoryo) and the conclusion `changed`.
- If it did not, send the conclusion `unchanged`.

Either way send a `review_conclusions` entry for it. After a change, check in the next round
whether each question and decision resting directly on it is still right, and send those you
confirm in `confirmed`.

A `review_stopped` can arrive even after you have asked that decision again, until you send
its conclusion. Withdrawal returns the decision to its original content: keep that content,
ignore the answer to the re-asked question, and send the conclusion `unchanged`. This extends
withdrawal beyond the arrival of the next round; it is not limited to the round in which the
review was requested.

## When the topic converges

When the question tree is exhausted and the only undecided items left are the person's to
decide later, send a round with no questions, carrying the last records and finished picture.
The screen shows it as the result; the format is in `references/round.md` ("The result round").

- An empty `submitted` for that round, with no `review_requested` pending (none received since,
  or each withdrawn by `review_stopped`), means "proceed with this result": return to the
  workflow, which writes the specification from `shoryo result <topic> --current`.
- With review requests pending, the person pressed "Send review requests": ask those decisions
  again in the next round, as under "Review requests" above, and send a result round again once
  they are settled.

## Review rounds

When the workflow's review produces findings, do not ask them in the conversation. Send them as
the next round of the same topic (`"review": true`), sorted three ways:

- Fixes you can derive from the records: fix them without asking and list them in `fixes`; when
  a fix changes a decision, name it and send the decision's new content.
- Questions the person decides: `human` questions, as under "What to ask, and what to decide
  yourself" above.
- Points the person need not decide: settle and decide them yourself, and record them in
  `records.delegated` with their grounds.

If the topic was ended, sending the round reopens it.

## The finished picture

Send the finished picture initially and redraw it only when the pictured structure or labels
change: one diagram of what the topic will end up as. Omit it when unchanged; shoryo preserves
it in the new round's snapshot. Do not use an empty string as an omission.
Put each decision at the place it belongs, in a few words; leave places not decided yet as empty
slots (`id = ? label`). It is a picture, not a list of decisions. The format is in
`references/diagram.md`.

## Ending

For specification writing or resuming, read current records first with `result <topic> --current`.
They are not a declaration of final agreement: check the latest round's send status and in-review
marks. For an original answer or reason, use `--answer QID` for the origin question first.
Read `--question QID` only when its full context is needed, and `--ask ID` for a particular reply.
Use `--decision ID` for decision history, or `--round N` when the whole round or picture is needed,
as described in `references/events-and-replies.md`. Do not fetch an entire round for one answer.
Use the unfiltered `result` only when the task needs the entire stored topic.

When the workflow has finished up to approval, run `shoryo end <topic>`. If an unacknowledged
layout failure blocks it, run `wait` again, handle failures, confirm acknowledgment with
`wait --ack IDS --timeout 0`, handle any new events and retry `end`. Sending the last round
does not end the topic, and `end` is refused while a round is unsent. After ending, the page
stays readable; `shoryo result <topic> --current` gives the workflow the current records, and works
after the server is stopped too. Run `shoryo stop <topic>` when the topic's server is no longer needed. Do
not delete the topic's data; that is the person's decision.

## Evidence

- After each round: the line `shoryo round` printed, and nothing else about the round in the
  conversation.
- Before the next round: the `wait` output whose `submitted` event the records were updated from.
- At the end: the exit status of `shoryo end`, and current result output handed to the workflow,
  with any selected history needed to interpret it.
