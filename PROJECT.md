# Project Context

## What this is

shoryo runs grill-me style brainstorm rounds (an LLM interviewing a person until a specification is settled) on a local browser screen instead of in the chat. A person reads each round's questions as cards, asks back about a question before answering, and sends the whole round at once. The screen shows how decisions connect (the map) and what the topic will end up as (the finished picture). shoryo has two parts: a local web server and CLI that a coding agent drives through commands, and the shoryo skill that tells the agent how to write rounds and handle answers. The workflow that calls it (for example the ba0918 or kotowari brainstorm) keeps the question tree and writes the specification from shoryo's result data.

The specification is in `docs/spec/`:

- `screen.md`: what the screen shows and lets the person do
- `question-images.md`: screenshot attachments, annotations, drafts and the agent's image references
- `interaction.md`: how diagrams are moved, how arrivals from the LLM are announced, and which operations the screen promises (keyboard, focus, reduced motion)
- `server.md`: start-up, the commands the agent uses, and the stored data
- `remote-access.md`: the environment variables that let a browser on another host open the page (listen address, port range, the host shown in URLs)
- `ps.md`: `shoryo ps`, the list of topics and their servers that a person (or the agent) uses to find a page URL or a server to stop
- `skill.md`: what the shoryo skill tells the agent to do
- `text-format.md`: which Markdown formatting the screen interprets in text parts and short texts, and where

## Stack and layout

- A Cargo workspace. The root package `shoryo` is the binary (`src/main.rs`, the CLI). The edition, the minimum supported Rust version, the version and the lint configuration are declared once under `[workspace.*]` in `Cargo.toml` and inherited by every member; the toolchain version is in `rust-toolchain.toml`.
- `crates/shoryo-core/`: the domain (the topic state, round validation, events, derived views). It holds no I/O; `scripts/check-domain-purity.sh` enforces this.
- `crates/shoryo-server/`: the HTTP server, the page and agent APIs, the data directory, and the per-user config file (the screen's language and theme).
- `web/strings.js`: the screen's fixed text in English and Japanese.
- `crates/shoryo-webview/`: embeds `web/` into the binary.
- `web/`: the screen (HTML, CSS and plain JavaScript, no build step). `web/tests/`: its browser tests (Playwright; `package.json` at the root exists only for them).
- The screen's files are embedded in the binary; the release is that one binary (`docs/spec/server.md`, "作り方と配り方").
- `docs/site/index.html`: the self-contained landing page, independent of the embedded screen. Preview instructions are in the README; `web/tests/site.spec.js` checks it using the existing browser test setup.
- `docs/spec/`: the specification. `CONTEXT.md`: the glossary.
- `skills/shoryo/`: the shoryo skill (`SKILL.md` and `references/` with the command, round, event, reply and diagram formats). `tests/round_trip/` feeds every input example in the references to the binary.
- `tests/round_trip/`: integration tests that run the built binary through the agent's commands and the page API.

## Commands

| Purpose | Command |
|---|---|
| Install | (none beyond the pinned toolchain; rustup reads `rust-toolchain.toml`). For the browser tests: `npm ci` and `npx playwright install chromium` |
| Build | `cargo build --workspace --locked` |
| Test | `cargo test --workspace --locked` |
| Lint | `cargo clippy --workspace --all-targets --locked -- -D warnings` |
| Domain purity | `scripts/check-domain-purity.sh` |
| All gates (what CI runs) | `scripts/check.sh` |
| Browser tests of the screen | `scripts/test-web.sh` (builds the binary, then runs Playwright on `web/tests/`) |
| Format check | `cargo fmt --all --check` |
| Release | Promote `## [Unreleased]` in `CHANGELOG.md` to `## [X.Y.Z] - <date>` with its comparison link (raise `version` in `Cargo.toml` first when the release carries a user-visible change since the last one; the first release ships the version already there), commit, run the gates, then push the tag `vX.Y.Z`; `.github/workflows/release.yml` checks that the tag, `Cargo.toml` and the changelog agree (`scripts/check-release-version.sh`) and publishes `shoryo-x86_64-unknown-linux-musl.tar.gz` with its SHA-256 |
| Run locally | `cargo run -- start <topic>` (prints the page URL; the agent commands are `round`, `wait`, `reply`, `end`, `result`, `stop`; `ps` lists topics and their servers' PIDs and URLs; see `cargo run -- --help`) |

## Conventions specific to this project

- The canonical version is `version` under `[workspace.package]` in `Cargo.toml`; every crate inherits it. The release tag and the changelog heading follow it, checked by `scripts/check-release-version.sh`.

- Documents written for agents (`AGENTS.md`, `PROJECT.md`, the shoryo skill) are in English. The specification in `docs/spec/` and the glossary `CONTEXT.md` are in Japanese.
- Use the terms in `CONTEXT.md` with the meanings given there, in code names and messages as well as documents. For example, the unit shoryo handles is a 議題 (topic), never a "session": "session" means the conversation with the LLM.
- The fixed text on the screen (buttons, headings, tab names) is in English. Text the LLM writes is shown in the language it was written in.

## Constraints

- The server listens on 127.0.0.1 only, unless `--bind` or the environment variable `SHORYO_BIND` names another address; then it warns that the page is plain HTTP. `SHORYO_PUBLIC_HOST` (the host in printed URLs) and `SHORYO_PORT_RANGE` (the ports to choose from) also shape what `shoryo start` prints (`docs/spec/remote-access.md`). Tests that run the binary remove all three from its environment unless they set them on purpose.
- A topic's data lives in the per-user data directory, outside the repository, and shoryo never deletes it on its own (`docs/spec/server.md`, "記録の置き場所と寿命"). Never write brainstorm records into a repository.
- The agent passes structured data only. It never writes HTML for the screen, and it never writes a question's text into the chat.
- Distribution is a GitHub release installed through mise's github backend, so the binary must run without any file beside it.

## Glossary

`CONTEXT.md` is authoritative.
