# Commands

Read this before running any shoryo command for the first time in a session. Every command but
`ps` names the topic; run all of them from the same directory (the repository, or wherever the topic
was started), because the topic is found from the repository top of the current directory and
the topic name.

A topic name uses letters, digits, `.`, `_` and `-` only.

| Command | What it does | Prints |
|---|---|---|
| `shoryo start <topic> [--port N] [--bind ADDR]` | Starts the topic's server and keeps running until stopped. Resumes the topic when it has data. Refuses when the topic's server is already running. Run it without options; see "Environment variables of `start`". | One line with the page URL. When it listens on an address other than 127.0.0.1, a warning on stderr that the page is plain HTTP. |
| `shoryo round <topic> [FILE]` | Puts the next round on the screen. Reads the round JSON from FILE, or from stdin. | `Round N is on the screen: <URL>` — never the round's content. |
| `shoryo wait <topic> [--ack ID,ID…] [--timeout SECONDS]` | Acknowledges the events with the given ids, then waits until there is at least one unacknowledged event and prints all of them. With `--timeout`, returns `{"events":[]}` when nothing happens in time; without it, waits as long as it takes. | `{"events":[…]}` |
| `shoryo reply <topic> <ASK_ID> [FILE]` | Replies to an ask. Reads the reply JSON from FILE, or from stdin. The reply appears on the open page at once. Accepted for asks of a round already sent. | Nothing. |
| `shoryo result <topic> --layout EVENT_ID` | Read the original flow, reason, failed revision, correction and rejection status even after acknowledgment or server stop. | JSON; see `events-and-replies.md`. |
| `shoryo relayout <topic> EVENT_ID [FILE]` | Submit only `edge_groups` for an original layout failure, from FILE or stdin. One successful correction per original. | Nothing. |
| `shoryo end <topic>` | Ends the topic. Refused while a round is unsent or a layout failure awaits acknowledgment. Handle the event and use `wait --ack IDS --timeout 0` before retrying. | Nothing. |
| `shoryo result <topic>` | The topic's whole data, from the running server or, when none runs, from the stored file. | The data as JSON. |
| `shoryo result <topic> --current` | Current record content and agreement state; use first for specification writing or resuming. No question bodies, old versions or picture. | Compact JSON, without summarizing the record text. |
| `shoryo result <topic> --round N` | One complete round, including questions, answers, asks and the picture snapshot. | That round as JSON. |
| `shoryo result <topic> --decision ID` | One decision, including its original source and all content versions. | That decision as JSON. |
| `shoryo result <topic> --answer QID` | One sent answer with its question text, selected option meaning, send state and related ask IDs. Unsent answers have no body. | Answer receipt JSON, without backgrounds or replies. |
| `shoryo result <topic> --question QID` | One full question, including background, all options and retained drafts. | That stored question as JSON; not proof that its drafts were sent. |
| `shoryo result <topic> --ask ID` | One ask and its reply/state. Follow-up chains are not expanded. | That stored ask as JSON. |
| `shoryo stop <topic>` | Stops the topic's server. | Nothing. |
| `shoryo ps [-a\|--all] [--all-repos] [--format text\|json]` | Lists topics and their servers. Without arguments: the running topics of the current directory's repository. `-a` adds stopped topics; `--all-repos` lists every repository. The two combine. | `text` (the default, unlike `wait` and `result`): a table for people, whose look may change. `json`: an array with one object per topic, `[]` when there is none; keys `repository`, `topic`, `title`, `ended`, `latest_round` (`number`, `submitted`), `created_at`, `updated_at`, `data_dir`, `server` (`pid`, `url`, `started_at`, `version`; `null` for a stopped topic). A value that is unknown or cannot be read is `null`. |
| `shoryo --version` | The installed version. | `shoryo <version>` |

A refused or failed command prints `shoryo: <reason>` on stderr and exits with status 1. `round`,
`wait`, `reply`, `relayout` and `end` need the server: when it is not running they say so and name the
`shoryo start` command to run. After `end`, `wait`, `relayout` and `reply` are refused; `round` is accepted
and reopens the topic.

`ps` reads the topics' files only and never asks a server, so it works from any directory and
still lists a server that does not answer; the current directory only decides which repository
is "this" one. A topic whose files cannot be read is still listed, with a `shoryo: warning:` line
on stderr, and `ps` exits with status 0.

Result selectors are mutually exclusive and work online and offline. Unknown round numbers or
decision/question/ask IDs fail instead of returning the full topic. A missing topic is not created by reading.

## Environment variables of `start`

The person may set these on the machine so that the page opens in a browser on another host.
Only `start` reads them. Run plain `shoryo start <topic>` either way, without `--bind` or
`--port`, and hand over the printed URL as it is.

| Variable | What it sets | Value |
|---|---|---|
| `SHORYO_BIND` | The address to listen on, unless `--bind` is given. | One IP address |
| `SHORYO_PUBLIC_HOST` | The host in every URL shoryo prints (`start`, `round`, `ps`). Commands still connect to the listen address. | A host name or an IP address, without a scheme, port or path |
| `SHORYO_PORT_RANGE` | The ports to choose from, unless `--port` is given; the lowest free one is used. | `N-M`, both ends included, 1 to 65535 |

An unset or empty variable keeps the default: 127.0.0.1, the listen address in URLs
(127.0.0.1 when listening on every address), any free port. An invalid value, or a range with
no free port, stops `start` with `shoryo: <reason>` and status 1. Tell the person that reason;
do not get around it with `--bind` or `--port`, because the resulting URL may not open from
their browser.

## Where the data lives

`<per-user data directory>/shoryo/<repository key>/<topic>/` — on Linux
`~/.local/share/shoryo/…` unless `XDG_DATA_HOME` says otherwise. Nothing is written inside the
repository, and shoryo never deletes a topic's data; deleting it is the person's decision.
