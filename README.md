# ![shoryo](web/assets/shoryo-logo.svg)

[日本語](README-ja.md)

shoryo puts an LLM's requirements interview in a local browser instead of a chat window.
The agent asks questions in rounds. You check and send your answers, then the calling workflow
writes the specification once you agree on the result.

![The current round of a fictional weekend trip planner, with answer choices and approval stamps](docs/assets/current-round-en.png)

Questions about policy and behavior appear as cards. You can ask the LLM about a question
before answering, stamp an answer after checking it, and send the whole round at once.
Points you need not decide are not asked: the agent settles them, decides them and records
them as delegated, with its grounds, on the Decisions tab. If one should be yours to decide,
tell the agent in an ask or in the chat, and it asks you in the next round. You can move a question to a
separate provisional list yourself; its recommendation is then stamped on your behalf, you can
still change it before sending the round, and it becomes a decision only when you send it.

The map shows how questions and decisions connect. The finished picture shows the intended
result. You can read past rounds, replies and decisions, and request a review of a decision
while the latest round is still open. When the discussion converges, you check the result
before the workflow writes the specification.

shoryo has two parts:

- The `shoryo` binary runs a local web server for each topic. The agent uses its commands to
  send rounds, wait for answers and reply to questions. The binary includes the screen's files.
- The [shoryo skill](skills/shoryo/SKILL.md) tells the agent how to write rounds, classify
  questions and handle answers.

The brainstorm workflow that uses shoryo chooses the questions and writes the specification
from shoryo's result data. The browser does not call a model API
itself. The agent exchanges questions, answers and replies through the CLI.

The agent sends changed records and pictures rather than regenerating unchanged content.
For specification writing, `shoryo result <topic> --current` reads exact current records;
selected history is available when needed. See the [command reference](skills/shoryo/references/commands.md).

## Install

### Binary

Install the static Linux x86_64 binary from GitHub releases with
[mise](https://mise.jdx.dev/):

```sh
mise use -g github:ba0918/shoryo
shoryo --version
```

Or build from source with Rust 1.99 or later:

```sh
cargo install --locked --git https://github.com/ba0918/shoryo
```

### Agent skill

Install the skill with [GitHub CLI](https://cli.github.com/). For Claude Code, install it at
user scope so it is available across projects:

```sh
gh skill install ba0918/shoryo shoryo --agent claude-code --scope user
```

For another agent, change `--agent` to its identifier. Run `gh skill install --help` for the
supported agents and installation options.

## Use

Ask your agent to "do this brainstorm in shoryo". It starts the topic's server and gives you a
URL to open in your browser. The server listens on `127.0.0.1` by default. To open the page
from another machine, see [Open the page from another machine](#open-the-page-from-another-machine).

Use the header to switch between English and Japanese and choose a light, dark or system
theme. These settings apply across topics. On Linux, the default config file is
`~/.config/shoryo/config.toml`.

The header shows "Waiting for your action" only while the agent's `wait` command is active. Otherwise,
it shows no agent status. This does not tell you whether the model is running or has stopped.

After you send a round, a footer shows what you are waiting for. Sending answers or review
requests starts a wait for the next round. Proceeding with a result starts a wait for the topic
to end. The footer stays visible across tabs and survives reloads. After three minutes without
the expected output, it adds a reminder to check the agent. The reminder does not mean the
agent has stopped.

A new round or reply outside the visible area triggers a toast with a View button. The
header's notification icon lists the last ten arrivals and shows an unread count. You can
open the list after a toast disappears. Back returns to the place you left.

If the agent forgot to give you the URL, or its conversation ended and left a server running,
run `shoryo ps` in the repository. It lists the running topics with each server's PID and page
URL, read from shoryo's files without contacting any server. `-a` adds stopped topics, and
`--all-repos` lists every repository's topics. To stop a server that is left over, run
`kill <PID>`. If it does not stop, `kill -9 <PID>` stops it, and the topic still starts again
with `shoryo start`.

Topic data stays outside the repository in your per-user data directory. On Linux, the
default location is `~/.local/share/shoryo/`. shoryo never deletes this data. Remove a topic's
directory yourself when you no longer need it.

### Open the page from another machine

When shoryo runs on one machine and your browser on another, set these environment variables
where your agent runs `shoryo start`. The agent still runs `shoryo start <topic>` without
options, and the URL it gives you opens as it is.

| Variable | What it sets | Value |
|---|---|---|
| `SHORYO_BIND` | The address to listen on | One IP address |
| `SHORYO_PUBLIC_HOST` | The host in the URLs shoryo prints | A host name or an IP address, without a scheme, port or path |
| `SHORYO_PORT_RANGE` | The ports to choose from; the lowest free one is used | `N-M`, both ends included, from 1 to 65535 |

```sh
export SHORYO_BIND=100.64.0.10
export SHORYO_PUBLIC_HOST=devbox
export SHORYO_PORT_RANGE=18700-18709
```

Each variable works on its own, and an unset or empty one keeps the default: `127.0.0.1`, the
listen address in URLs (`127.0.0.1` when listening on every address), and any free port.
`--bind` overrides `SHORYO_BIND`, and `--port` overrides `SHORYO_PORT_RANGE`; `--port 0` takes
any free port. With an invalid value, or when no port in the range is free, `shoryo start`
prints the reason and does not start.

Listening on an address other than `127.0.0.1`, by variable or by `--bind`, exposes the page
over plain HTTP: anyone on the network path can read it, and anyone who has the URL can answer
for you. `shoryo start` prints a warning when it does.

### Explanation-format change (0.1.1)

Question backgrounds and option descriptions now use ordered text, code, sequence, flow or
existing-diagram parts. Replies use `parts`, not the former `text`/`diagram` fields. Update agent
inputs using [the explanation reference](skills/shoryo/references/explanations.md).

This binary refuses to start topics stored in the former explanation format; it does not migrate,
replace or delete their files. Keep the previous binary to reopen those topics, or read their
unchanged JSON with offline `shoryo result <topic>`. Use a new topic name for new-format work.
Do not delete old data as an upgrade step. Any individual conversion needs separate approval.

## Landing page preview

The [landing page](docs/site/index.html) is a self-contained static page, separate from the
browser screen embedded in the binary. Open that file directly, or serve it locally from the
repository root:

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory docs/site
```

Open `http://127.0.0.1:8000/`. There is no build step or external runtime dependency.
The four-stage demo uses fixed replies and does not connect to a model or send input.
English is the initial language; the EN / 日本語 controls preserve the choice in
`ba0918-language` on the same origin. Reloading resets the demo, not the language.

Run its browser checks with `npm ci`, `npx playwright install chromium`, then
`npx playwright test web/tests/site.spec.js`. The existing browser CI includes these checks.
This preview command serves local files; it does not publish the page.

### Publishing with GitHub Pages

The [Landing page workflow](.github/workflows/pages.yml) checks the page and packages only
`docs/site/`, with `index.html` at the artifact root. Pull requests test and package the page;
they do not deploy it. A push to `main`, including a merged pull request, deploys the artifact
after the landing-page checks pass. The publishing job uses the `github-pages` environment.

Before the first publication, a repository maintainer must select **Settings → Pages →
Build and deployment → Source → GitHub Actions**. Restrict the `github-pages` environment's
deployment branches to `main`; add required reviewers there if publication needs another
approval. The workflow reads the existing Pages configuration and does not enable Pages itself.
The successful deployment reports the actual site URL; use that URL when adding public links.

See [GitHub's publishing-source guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## Specification

- [The screen](docs/spec/screen.md)
- [Diagram controls, notifications and keyboard access](docs/spec/interaction.md)
- [Start-up, the agent's commands and the stored data](docs/spec/server.md)
- [Opening the page from another host](docs/spec/remote-access.md)
- [Listing topics and their servers (`shoryo ps`)](docs/spec/ps.md)
- [The shoryo skill](docs/spec/skill.md)
- [Glossary](CONTEXT.md)

The specification is written in Japanese.

## License

[MIT](LICENSE)
