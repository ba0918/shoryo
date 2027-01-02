# Changelog

All notable changes to shoryo are recorded here. The version follows
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.9.0] - 2027-01-02

### Added

- Open the page from a browser on another machine without passing options each time. Set
  `SHORYO_BIND` (the address to listen on), `SHORYO_PUBLIC_HOST` (the host in printed URLs)
  and `SHORYO_PORT_RANGE` (`N-M`, the lowest free port is used), and a plain
  `shoryo start <topic>` prints a URL that opens there. `--bind` and `--port` override the
  variables. An invalid value or a range with no free port stops the start with an error.
  Without the variables, nothing changes.

## [0.8.0] - 2026-12-27

### Added

- Explanation flows can use `layout: "auto"` with an optional main path and edge groups.
  The server checks placement before accepting a round or reply, and the browser measures
  the actual text for a second layout. Existing fixed drawings keep their positions.
- `wait` reports `layout_failed`. Use `result --layout` to inspect the original and
  `relayout` to split it once across all browsers. Acknowledge failures before `end`.

### Changed

- Flowcharts in question cards now open with the whole diagram in view. Pan or zoom to
  inspect details, then select Whole to fit the diagram again.

## [0.7.2] - 2026-12-27

### Fixed

- In sequence diagrams, a long label on a self call (a message to the same participant) no
  longer turns into a narrow column of one or two characters per line. It now starts just
  right of its lifeline and wraps before the next lifeline, even with custom positions.
- Wide self-call arrows now turn back before the next lifeline. The rightmost participant
  keeps the full requested loop width.

## [0.7.1] - 2026-12-14

### Changed

- A new red speech-bubble logo makes shoryo easier to spot in browser tabs.
  The landing page and both READMEs use the same logo.

## [0.7.0] - 2026-12-13

### Changed

- The map now groups decisions by issue across rounds. Expand several branches side by
  side or open one issue and use the breadcrumbs to go back. Existing topics still open:
  questions without an issue appear under their original round.
- Hover over a card or focus it with the keyboard to see its direct premises in blue
  and dependents in orange. Select a card to keep the highlights, or hover over an
  arrow or its count to isolate that connection and its endpoints.
- Trace how a question arose or which decisions a change could affect. The details
  panel separates direct links from indirect ones and lists each result once.

### Upgrade

- Update the `shoryo` binary first and check that `shoryo --version` reports 0.7.0.
  Then reinstall the `shoryo` skill so the agent assigns questions to issues.
  Older binaries reject the new fields. The new binary still accepts rounds from
  older skills, but those skills do not provide issue assignments.
- For integrations, `shoryo round <topic>` accepts optional `groups`, `group` on each
  new question, and `question_groups` for reassigning past questions.
  `shoryo result <topic> --current` and `shoryo result <topic> --round N` include
  the classification at that round.

## [0.6.0] - 2026-12-13

### Added

- Attach up to four screenshots to a chat question by pasting, dragging or choosing files.
  Mark details with numbered pins, rectangles or arrows and add comments. In chat history,
  zoom in and hide the marks to see the original image.
- Reload the page in the same browser at the same address to resume a draft, including
  unfinished annotations. Before sending a round, you can return to unsent questions or
  discard their drafts when the round is sent.
- For questions with attachments, `shoryo wait` and `shoryo result --ask` now include
  local image paths and numbered comments in `images`. Questions without attachments
  keep their existing JSON format.

### Changed

- After stamping the last answer, you can open the round confirmation where you are.
- Large rounds and maps with many rejected options take less time to process.

## [0.5.1] - 2026-12-12

### Fixed

- Ending an IME conversion without changing the autosaved text no longer resends the
  free-text answer and overwrites a newer answer from another tab.

## [0.5.0] - 2026-12-12

### Added

- Expand the chat alongside the answer or open it full screen. Switching views keeps your
  draft and reading position. Diagrams fit the chat panel and can be opened at a larger
  size. Code opens in a separate dialog where you can copy it.

### Changed

- Answer one question at a time with the options and the agent's replies side by side.
  The question list shows which answers are stamped. Move to the next question without
  changing the current answer, or jump back from the confirmation screen to edit it.
  The whole round is still sent together.
- Provisional questions stay in their original position. Choosing “Make provisional” or
  “Decide myself” keeps the same card and chat open.
- Large topics take less work to display. The server shares a saved snapshot across readers
  and can accept updates while it computes the map.

### Fixed

- Stamping an answer no longer moves the scroll position.
- Sent free-text answers are now marked as the selected answer.

## [0.4.0] - 2026-12-01

### Added

- The screen shows a defined subset of Markdown formatted. In the text parts of backgrounds,
  option descriptions and replies (past rounds included): tables (a header row and a delimiter
  row; `:--`, `--:`, `:-:` align a column; `\|` is a pipe inside a cell), inline code, bold,
  one level of `-`/`*` bullets and numbered lists, `#` headings (bold lines), `> ` quotes, and
  links (`[text](URL)` and bare URLs, `http`/`https` only; a bare URL ends before whitespace or
  a non-ASCII character). Links open in a new tab; an `http` link asks first in the screen's own
  dialog showing the whole address, except one to a `127.x.x.x` or `[::1]` address. In question
  texts, consequences and decision texts, wherever they appear (cards, the send confirmation,
  the decisions tab, results, map details, arrival notices), only inline code is read.
  Everything else, including images, code fences and HTML tags, stays the characters written; a
  single newline is still a line break.
  Tables fit the card width and wrap their cells. Stored text is unchanged, is not validated, and
  topics saved by earlier versions show formatted too. A follow-up's quote of a reply leaves the
  format characters out. The shoryo skill lists these formats for the agent.

### Fixed

- `shoryo result` with a selector (`--current`, `--round`, `--decision`, `--question`,
  `--answer`) prints the same text whether the topic's server runs or not. While it ran, the
  keys came out in alphabetical order instead of the order the stored data keeps.
- A diagram's arrowheads no longer disappear while another diagram sits in a hidden tab. Each
  diagram now draws its arrows with its own arrowhead.

## [0.3.0] - 2026-11-29

### Added

- A human question can be sent without a recommended option. It then carries
  `no_recommendation` with a `reason` (why there is none) and `verify` (what would verify an
  answer: what to read, prototype or measure). The screen shows it as "No recommendation" with
  both texts. Such a question cannot be made provisional.
- A question's recommendation carries `recommendation_basis`: `kind` is `observed` or
  `inference`, and `note` says what was observed or what it was inferred from. Round input
  accepts only `observed`; `inference` is read from stored state. The screen shows "Observed" or
  "Inference only" and the note next to the Recommended mark, on folded cards, opened
  provisional rows and past rounds. `shoryo result --answer` includes either field when the
  question has it.

### Changed

- **BREAKING** `shoryo round` refuses a round with a question whose `class` is
  `"provisional"`. In the records of five real topics, all 80 provisional questions were sent with
  the pre-approval left on, and a row that arrives pre-approved is easily sent as it is;
  a point the person need not decide is now decided by the agent and recorded in
  `records.delegated` with its grounds, and only questions the person must decide are sent. A
  round that gives a `records.delegated` item a blank `reason` is refused too. Topics stored by
  earlier versions keep their provisional questions, which load, show and can be answered and
  sent as before, and the person can still make a question provisional on the screen. The skill
  says what to ask and what to decide and record instead.
- **BREAKING** Round input now requires `recommendation_basis`, with a non-blank `note`, on
  every human question that has a recommended option, and that basis must be `observed`: a
  human question recommended on inference only is refused, with a reason telling the agent to
  verify first or to send the question with `no_recommendation`. A round written for the
  previous skill text is refused with the reason.
- The skill tells the agent never to recommend on inference only on a human question: verify
  first (read, prototype, measure, look up current information), and use `no_recommendation`
  only for what cannot be verified in the session. A term-confirmation question is asked with
  `no_recommendation`, the agent's reading being one of the options.
- A human question without a recommendation starts with no option selected. Stamping or sending
  a question with nothing chosen is refused until an option is chosen, the person writes their
  own answer, or it is deferred. When the person makes a provisional question human while its
  recommendation is selected and not observed (an inference basis or none), the selection and
  stamp are cleared, even if the person chose that recommended option themselves; a
  non-recommended option the person chose stays selected. Making an unselected question
  provisional selects and pre-approves the recommendation.
- The skill tells the agent to write a consequence (この答えだと) only from what it read or
  tried, marking an untried one as unverified with what would show it, and to give numbers with
  the conditions they were measured under.
- The skill tells the agent to verify before replying to an ask, not to fill what it cannot
  verify with a guess, and not to change a recommendation inside a reply.
- **BREAKING** The Rust API's `shoryo_core::Answer::selected` is now `Option<usize>`,
  `Answer::initial` takes `Option<usize>`, and `Question` gains the public fields
  `no_recommendation` and `recommendation_basis`, so code that builds either with a struct
  literal no longer compiles. `RoundRefusal` and `OperationRefusal` gain variants for the new
  refusals, so an exhaustive match on either no longer compiles. Stored states written by
  earlier versions, with a numeric `selected` and neither field, load unchanged.

## [0.2.0] - 2026-11-07

### Added

- `shoryo ps` lists the running topics of the current directory's repository with each
  server's PID and page URL, so a person can find a URL the agent did not give, or stop a
  left-over server with `kill <PID>`. `-a` adds stopped topics and `--all-repos` lists every
  repository; the two combine. The default output is a table for people; `--format json`
  prints an array other tools may read. `ps` reads the topics' files only and never contacts a
  server, so a server that does not answer is still listed. A topic whose files cannot be read
  is listed with what could be read and a warning on stderr. In the table, control characters
  and characters that turn the text direction are shown escaped, so a title cannot break a row
  or change what the terminal shows.
- A topic's stored state records `created_at`, the time its state was first written. Topics
  written by earlier versions have none and keep none. The endpoint file a running server
  writes also records `started_at`, `version` and `repository`; endpoint files of servers
  started by earlier versions still work.

### Changed

- **BREAKING** The Rust API's `shoryo_server::store::StoredTopic` gains the public field
  `created_at` and `shoryo_server::store::Endpoint` gains `started_at`, `version` and
  `repository`, so code that builds either with a struct literal no longer compiles.
  `shoryo-server` adds the `listing` module and `location::data_root` and
  `location::repository_dir`. The unfiltered `shoryo result <topic>` output carries
  `created_at` once it is set.

### Fixed

- A topic whose server died without removing its lock could not be started again while
  another process had been given the dead server's PID. Whether a server runs is now decided
  by the file lock the server holds for as long as it runs, not by whether the PID in its lock
  names a live process, so a lock left behind is replaced whatever process its PID now names.
  While a command checks that file lock, a `shoryo start` waits a moment instead of failing.
  A topic that has never been started by 0.1.2 or later, whose servers kept no such file lock,
  is still judged by the PID in its lock. A `shoryo start` of 0.1.2 to 0.1.4 does not wait, so
  it can fail if it meets a check by this version; stop servers of older versions before
  upgrading to avoid mixing them.

## [0.1.4] - 2026-10-20

### Changed

- The page's view of a topic finds the path from every map node with one shared index instead
  of rebuilding it for each node, so changes reach open pages sooner on topics with many
  decisions. The view's content is unchanged.

- **BREAKING** The Rust domain API checks a stored topic through `Topic::validate`.
  `Topic::validate_explanations`, `Topic::validate_answers` and `Topic::allocate_event_id` are no
  longer public, and `Topic::allocate_ask_id`, `QuestionId::as_str` and `DecisionId::as_str` are
  removed; identifiers print through `Display`. `LoadError` displays only its reason, without the
  "the topic's state is not valid" prefix. `Topic::screen_view` returns the views the page
  receives with each change. `shoryo-server` no longer exposes its `config` module or
  `store::load`, `store::save`, `store::Lock` and `store::EndpointFile`. The binary, its commands
  and the stored JSON format are unchanged.

## [0.1.3] - 2026-10-20

### Fixed

- Flow Start and End nodes grow taller until their label clears the rounded ends. A label that
  filled two or more lines could fail with "Label outside owning shape … containment failure",
  depending on the reader's fonts, including fonts whose lines are taller than the drawing's line
  step. Supplied node heights are unchanged.

## [0.1.2] - 2026-10-14

### Added

- `result --current` reads exact current records and agreement state without the full topic
  history. `--round N` and `--decision ID` retrieve selected history online or offline; the
  unfiltered `result` and persisted format are unchanged.
- `result --answer QID` retrieves a sent answer without unrelated background or drafts;
  `--question QID` retrieves full question context, and `--ask ID` retrieves one ask and reply
  without expanding its conversation chain. These selectors also work offline.

### Changed

- Map traversal and column ordering, bulk event acknowledgment and persisted-answer validation
  avoid repeated full scans or unnecessary copies. Topic servers use two runtime workers rather
  than creating a CPU-sized worker pool for each topic.

- The shoryo skill sends only new or changed decisions, changed record lists and changed
  pictures, and reads current records before requesting selected history for specification writing.
  Unchanged pictures no longer need to be regenerated for every round.

- **BREAKING** The Rust domain API's `Topic::allocate_ask_id` and `Topic::allocate_event_id`
  return `Result<_, IdExhaustion>` instead of an ID directly. Callers must handle exhaustion;
  `OperationRefusal` also adds `IdExhausted`, and `RoundRefusal` adds `RoundNumberExhausted`.
  The maximum `u64` next-counter value denotes exhaustion, with no changes to the stored JSON
  format.

### Fixed

- IPv6 wildcard listeners publish an IPv6 loopback URL, so commands also reach the server
  on hosts where IPv6 listeners do not accept IPv4 connections.

- The CLI reads complete topic histories and pending event batches even when accumulated
  responses exceed the HTTP client's default 10 MiB cap. Per-request input limits are unchanged.

- The CLI reports failed HTTP result requests as errors instead of printing error responses
  as successful topic data. Malformed round receipts no longer print a fictitious round zero
  or an empty page URL.

- Concurrent language and theme switches from different topic servers retain both changes,
  instead of letting the last write restore the other setting to an older value.

- Topic startup remains exclusive while stale PID markers are being recovered. An OS-backed
  guard serializes acquisition even when the visible PID marker is briefly absent.

- Wait requests whose timeout cannot be represented return a validation error without
  acknowledging events or leaving the page in a waiting state, instead of dropping the request.

- Topic state, configuration and endpoint files are published through private temporary files
  with automatic cleanup on failure. Replacing an endpoint no longer inherits overly broad
  permissions, and preexisting temporary-file symlinks cannot redirect state writes.

- Exhausted ask or event counters refuse operations without changing answers, review marks,
  submissions, pending events or either counter, rather than panicking or wrapping IDs.
- Applying a round after the maximum `u32` round number returns an error without reopening
  the topic or changing its metadata, records or rounds. The maximum round itself is usable.

## [0.1.1] - 2026-10-09

### Changed

- **BREAKING** Question `background` and option `description` are ordered explanation-part arrays,
  and replies require `parts` instead of `text`/`diagram`. Update agent inputs using the shoryo
  skill's explanation reference. Starting an old-format stored topic is explicitly refused,
  without changing or deleting its bytes. Retain the previous binary to reopen it, read its JSON
  with offline `shoryo result`, or start a new topic. No automatic migration is provided.

### Added

- Explanation parts support inert text, readonly code, fixed sequence/flow diagrams and existing
  grid diagrams in backgrounds, option details and replies. Code has a separate framed header and
  keyboard-accessible copy icon; copying preserves the original whitespace, with manual selection
  available if copying fails. Code and diagrams identify proposals, examples and confirmed current
  state without turning examples or proposals into separate agreements.
- New diagrams preserve supplied geometry, wrap measured labels without dropping content and
  report layout failures with readable source data per part rather than silently repairing them.
  Inline diagrams start at natural size; intentional drag or keyboard movement reaches content
  outside the frame. A plain wheel scrolls the page; Ctrl/⌘ + wheel zooms the diagram inline or in
  its separate viewer. Inline touch uses one finger to scroll the page (without inertial scrolling),
  two fingers to pan, and pinch to zoom.
- New diagrams open in a keyboard-operated viewer with the whole diagram fitted and centered.
  The Whole control and focused diagram's 0 key fit and center the whole diagram both inline and
  in the viewer, rather than resetting to 100% or restoring a previous position. Compact icon
  controls group zoom, current scale and whole-diagram viewing consistently with the map and
  finished picture; new diagrams also have a keyboard-accessible movement menu.

## [0.1.0] - 2026-10-08

The first release.

### Added

- `shoryo start <topic>` runs a local web server for one brainstorm topic and prints the page's
  URL. It listens on 127.0.0.1 unless `--bind` is given (then it warns that the page is plain
  HTTP); `--port` fixes the port. A second start of a running topic is refused; starting a topic
  that has data resumes it.
- The agent's commands: `round` puts a round on the screen and prints only a one-line notice,
  `wait` returns the person's asks, sent answers, review requests and class swaps (kept until
  acknowledged), `reply` answers an ask, `end` ends the topic, `result` prints the topic's whole
  data (also when no server runs), `stop` stops the server.
- The screen, built into the binary: the current round as folded cards with the recommendation
  preselected, the consequence of the chosen option, prerequisite chains, a list for provisional
  questions pre-approved by the LLM, a defer switch, a stamp on every question before the round
  can be sent, a confirmation of what is sent, asking the LLM (multi-line) with replies and grid
  diagrams, past rounds as answered, the decisions tab with review requests, review rounds with
  their fixes, the result of a converged topic, the map of decisions and questions with path and
  all ranges, zoom, moving and going back, and the finished picture.
- Stamps show their local date, with the year and time on hover or focus (and tap once sent).
  Past result rounds keep the picture and records shown when sent and say whether the person
  proceeded or requested a review. Review requests ask for confirmation, cannot be sent between
  sending and the next round, and can be withdrawn until the LLM gives its conclusion.
- Arrivals from the LLM are announced with toasts, a notification icon and a background-tab
  title count. View opens the arrival itself, including folded replies; Back returns to the
  previous place. Map points show details on focus and move into view when outside the map.
- A plain wheel over diagrams scrolls the page; Ctrl/⌘ + wheel zooms the diagram instead.
  Touch uses one finger to move the map or a dialog picture, and two fingers for in-page pictures.
  Keyboard operation, preserved typing focus and reduced motion are supported.
- The screen's language (English or Japanese) and theme (light, dark or following the OS) are
  switched from its header and kept in the per-user config file (`~/.config/shoryo/config.toml`
  on Linux).
- The header shows "Waiting for your action" while the agent's `wait` command is active,
  without claiming the model is processing. After submission, a persistent footer waits for
  the next round or the topic's end and suggests checking the agent after three minutes.
- A topic's data is one JSON file per topic in the per-user data directory
  (`~/.local/share/shoryo/` on Linux), never in the repository, and is never deleted by shoryo.
  Stamp and send times use the server's UTC clock; each round keeps its picture and records.
- The shoryo skill (`skills/shoryo/`) tells a coding agent how to run a brainstorm through these
  commands; install it with `gh skill install ba0918/shoryo shoryo` and select your agent
  and installation scope.
- Releases carry a static Linux x86_64 binary that mise's github backend can install
  (`mise use -g github:ba0918/shoryo`).

[Unreleased]: https://github.com/ba0918/shoryo/compare/v0.9.0...HEAD
[0.9.0]: https://github.com/ba0918/shoryo/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/ba0918/shoryo/compare/v0.7.2...v0.8.0
[0.7.2]: https://github.com/ba0918/shoryo/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/ba0918/shoryo/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/ba0918/shoryo/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/ba0918/shoryo/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/ba0918/shoryo/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/ba0918/shoryo/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/ba0918/shoryo/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/ba0918/shoryo/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/ba0918/shoryo/compare/v0.1.4...v0.2.0
[0.1.4]: https://github.com/ba0918/shoryo/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/ba0918/shoryo/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/ba0918/shoryo/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/ba0918/shoryo/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/ba0918/shoryo/releases/tag/v0.1.0
