//! Runs the built binary the way an agent does: a server in the background and short
//! commands against it, each with its own data directory and start directory.

use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStderr, ChildStdout, Command, Output, Stdio};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::{Value, json};

/// A data directory, a config directory and a start directory that belong to one test.
pub struct Env {
    _root: tempfile::TempDir,
    pub data: PathBuf,
    pub config: PathBuf,
    pub work: PathBuf,
    exported: Vec<(&'static str, String)>,
}

impl Env {
    pub fn new() -> Self {
        Self::exporting(&[])
    }

    /// An environment whose shell exports `variables`; every command sees them.
    pub fn exporting(variables: &[(&'static str, &str)]) -> Self {
        let root = tempfile::Builder::new()
            .prefix("shoryo-test-")
            .tempdir()
            .expect("the test directory can be created exclusively");
        let data = root.path().join("data");
        let config = root.path().join("config");
        let work = root.path().join("work");
        std::fs::create_dir_all(&data).expect("the temporary data directory can be created");
        std::fs::create_dir_all(&work).expect("the temporary start directory can be created");
        Self {
            _root: root,
            data,
            config,
            work,
            exported: variables
                .iter()
                .map(|(name, value)| (*name, (*value).to_string()))
                .collect(),
        }
    }

    /// A start directory of its own under the work directory. The work directory is not a git
    /// repository, so each one stands for a repository of its own.
    pub fn repository(&self, name: &str) -> PathBuf {
        let dir = self.work.join(name);
        std::fs::create_dir_all(&dir).expect("the simulated repository can be created");
        dir
    }

    pub fn command(&self, args: &[&str]) -> Command {
        self.command_in(&self.work, args)
    }

    /// A command started in `dir` instead of the work directory.
    pub fn command_in(&self, dir: &Path, args: &[&str]) -> Command {
        let mut command = Command::new(env!("CARGO_BIN_EXE_shoryo"));
        command
            .args(args)
            .current_dir(dir)
            .env("XDG_DATA_HOME", &self.data)
            .env("XDG_CONFIG_HOME", &self.config)
            .env_remove("HTTP_PROXY")
            .env_remove("http_proxy")
            .env_remove("SHORYO_BIND")
            .env_remove("SHORYO_PUBLIC_HOST")
            .env_remove("SHORYO_PORT_RANGE")
            .envs(self.exported.iter().map(|(name, value)| (name, value)));
        command
    }

    /// Runs a short command to completion, with `input` on its standard input.
    pub fn run(&self, args: &[&str], input: &str) -> Output {
        self.run_in(&self.work, args, input)
    }

    /// Runs a short command started in `dir` to completion, with `input` on its standard input.
    pub fn run_in(&self, dir: &Path, args: &[&str], input: &str) -> Output {
        let mut child = self
            .command_in(dir, args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .expect("the binary starts");
        child
            .stdin
            .take()
            .expect("stdin is piped")
            .write_all(input.as_bytes())
            .expect("the input can be written");
        child.wait_with_output().expect("the command finishes")
    }

    /// The state file of `topic`, once its server has written one.
    pub fn state_file(&self, topic: &str) -> PathBuf {
        let suffix = Path::new(topic).join("state.json");
        files_under(&self.data)
            .into_iter()
            .find(|path| path.ends_with(&suffix))
            .unwrap_or_else(|| panic!("topic {topic} has a state file"))
    }

    /// What `result <topic> <flags>` prints, read as JSON; the command must succeed.
    pub fn result(&self, topic: &str, flags: &[&str]) -> Value {
        let mut args = vec!["result", topic];
        args.extend_from_slice(flags);
        let output = self.run(&args, "");
        assert!(output.status.success(), "{}", text(&output));
        serde_json::from_slice(&output.stdout).expect("result prints JSON")
    }

    /// Starts the server for `topic` and waits until it prints its URL.
    pub fn start(&self, topic: &str, extra: &[&str]) -> Server {
        self.start_in(&self.work, topic, extra)
    }

    /// Starts the server for `topic` from `dir` and waits until it prints its URL.
    pub fn start_in(&self, dir: &Path, topic: &str, extra: &[&str]) -> Server {
        self.try_start_in(dir, topic, extra)
            .unwrap_or_else(|refused| {
                panic!(
                    "the server did not start: {}",
                    String::from_utf8_lossy(&refused.stderr)
                )
            })
    }

    /// Starts the server for `topic`, or returns what it printed when it exits instead of
    /// serving. Waits for its first line, not for a time, so a slow start is not a refusal.
    pub fn try_start(&self, topic: &str, extra: &[&str]) -> Result<Server, Output> {
        self.try_start_in(&self.work, topic, extra)
    }

    /// Starts the server for `topic` from `dir`, as `try_start` does.
    pub fn try_start_in(&self, dir: &Path, topic: &str, extra: &[&str]) -> Result<Server, Output> {
        let mut args = vec!["start", topic];
        args.extend_from_slice(extra);
        let mut child = self
            .command_in(dir, &args)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .expect("the server starts");
        let mut stdout = BufReader::new(child.stdout.take().expect("stdout is piped"));
        let mut first = String::new();
        stdout
            .read_line(&mut first)
            .expect("the server's output can be read");
        let Some(url) = first
            .split_whitespace()
            .find(|word| word.starts_with("http://"))
            .map(str::to_string)
        else {
            assert!(first.is_empty(), "the first line names no URL: {first:?}");
            return Err(child.wait_with_output().expect("the server exits"));
        };
        let stderr = child.stderr.take().expect("stderr is piped");
        Ok(Server {
            child,
            url,
            first_line: first,
            stdout,
            stderr,
        })
    }
}

pub struct BlockedStateWrite {
    destination: PathBuf,
    backup: PathBuf,
}

pub fn block_state_writes(path: &Path) -> BlockedStateWrite {
    let backup = path.with_extension("json.test-backup");
    std::fs::rename(path, &backup).expect("the test's state can be moved aside");
    std::fs::create_dir(path)
        .expect("a directory blocks atomic publication regardless of user privileges");
    BlockedStateWrite {
        destination: path.to_path_buf(),
        backup,
    }
}

impl BlockedStateWrite {
    pub fn stored_bytes(&self) -> Vec<u8> {
        assert!(
            self.destination.is_dir(),
            "a refused write must not replace the blocking destination"
        );
        std::fs::read(&self.backup).expect("the original state remains readable")
    }
}

impl Drop for BlockedStateWrite {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir(&self.destination);
        let _ = std::fs::rename(&self.backup, &self.destination);
    }
}
pub struct Server {
    child: Child,
    pub url: String,
    pub first_line: String,
    stdout: BufReader<ChildStdout>,
    stderr: ChildStderr,
}

impl Server {
    pub fn agent() -> ureq::Agent {
        ureq::Agent::config_builder()
            .http_status_as_error(false)
            .proxy(None)
            .timeout_global(Some(Duration::from_secs(10)))
            .build()
            .into()
    }

    pub fn pid(&self) -> u32 {
        self.child.id()
    }

    pub fn view(&self) -> Value {
        Self::agent()
            .get(format!("{}api/view", self.url))
            .call()
            .expect("the page API answers")
            .body_mut()
            .read_json()
            .expect("the view is JSON")
    }

    pub fn views(&self) -> impl Iterator<Item = Value> {
        let response = Self::agent()
            .get(format!("{}api/events", self.url))
            .call()
            .expect("the event stream opens");
        assert_eq!(response.status(), 200);
        BufReader::new(response.into_body().into_reader())
            .lines()
            .filter_map(|line| {
                let line = line.expect("the event stream remains readable");
                let data = line.strip_prefix("data:")?;
                Some(serde_json::from_str(data).expect("the view is JSON"))
            })
    }

    /// Posts `body` to the API path `route`, as the page or a command does, and returns the
    /// response unread.
    pub fn post(&self, route: &str, body: &Value) -> ureq::http::Response<ureq::Body> {
        Self::agent()
            .post(format!("{}api/{route}", self.url))
            .send(body.to_string())
            .expect("the API answers")
    }

    /// Performs one of the person's operations through the page API.
    pub fn operate(&self, operation: Value) -> u16 {
        self.post("op", &operation).status().as_u16()
    }

    /// The language and theme as the page reads them when it opens.
    pub fn config(&self) -> Value {
        Self::agent()
            .get(format!("{}api/config", self.url))
            .call()
            .expect("the page API answers")
            .body_mut()
            .read_json()
            .expect("the config is JSON")
    }

    /// Switches the language or the theme from the page; returns the status.
    pub fn set_config(&self, change: Value) -> u16 {
        self.post("config", &change).status().as_u16()
    }

    /// Stamps every unstamped question of the current round, as the person does.
    pub fn stamp_all(&self) {
        for question in self.view()["unstamped"].as_array().into_iter().flatten() {
            self.operate(json!({ "op": "stamp", "question": question, "stamped": true }));
        }
    }

    /// Sends the current round through the page API, as "Send all" does; returns the status.
    pub fn send(&self) -> u16 {
        let round = self.view()["topic"]["rounds"]
            .as_array()
            .and_then(|rounds| rounds.last())
            .map_or(0, |round| round["number"].as_u64().unwrap_or_default());
        self.operate(json!({ "op": "submit", "round": round }))
    }

    /// Stamps every question and sends the round; returns the status of the send.
    pub fn submit(&self) -> u16 {
        self.stamp_all();
        self.send()
    }

    /// Waits for the process to exit and returns everything it printed.
    pub fn finish(mut self) -> (String, String) {
        self.child.wait().expect("the server exits");
        let mut out = self.first_line.clone();
        self.stdout
            .read_to_string(&mut out)
            .expect("stdout can be read");
        let mut err = String::new();
        self.stderr
            .read_to_string(&mut err)
            .expect("stderr can be read");
        (out, err)
    }

    pub fn is_running(&mut self) -> bool {
        self.child
            .try_wait()
            .expect("the process can be polled")
            .is_none()
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// The events `wait` printed.
pub fn events(output: &Output) -> Vec<Value> {
    let mut parsed: Value =
        serde_json::from_slice(&output.stdout).expect("wait prints the events as JSON");
    let Value::Array(events) = parsed["events"].take() else {
        panic!("the events are a list");
    };
    events
}

pub fn text(output: &Output) -> String {
    format!(
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    )
}

pub fn option(text: &str, recommended: bool) -> Value {
    json!({
        "text": text,
        "description": [{"type":"text", "body":format!("What {text} means.")}],
        "recommended": recommended,
        "consequence": format!("Choosing {text} leads here."),
    })
}

/// A first round with one human question, q1, about where the data lives.
pub fn first_round() -> String {
    json!({
        "title": "Data store",
        "original_request": "Where should the data live?",
        "subject": "Storage",
        "questions": [{
            "id": "q1",
            "text": "Which store keeps the topic data?",
            "class": "human",
            "why_now": "Everything else reads it.",
            "premises": [],
            "background": [{"type":"text", "body":"A store is where the state lives."}],
            "options": [option("A single JSON file", true), option("An embedded database", false)],
            "recommendation_basis": {"kind": "observed", "note": "Read in the project's notes."},
        }],
    })
    .to_string()
}

pub fn wait_until(mut condition: impl FnMut() -> bool) {
    for _ in 0..100 {
        if condition() {
            return;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    panic!("the condition did not hold within 10 seconds");
}

pub fn files_under(dir: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(next) = stack.pop() {
        for entry in std::fs::read_dir(&next).expect("the directory can be read") {
            let path = entry.expect("the entry can be read").path();
            if path.is_dir() {
                stack.push(path);
            } else {
                found.push(path);
            }
        }
    }
    found.sort();
    found
}

/// The test's own clock, in milliseconds since the epoch.
pub fn clock_ms() -> i64 {
    let since_epoch = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("the clock is after the epoch");
    i64::try_from(since_epoch.as_millis()).expect("the time fits in i64")
}

/// A stored time read back: the instant in milliseconds since the epoch, and the offset from
/// UTC it was written with, in minutes. Panics when `text` is not an RFC 3339 date-time.
pub fn stored_time(text: &str) -> (i64, i64) {
    let number = |range: std::ops::Range<usize>| -> i64 {
        text.get(range)
            .and_then(|digits| digits.parse().ok())
            .unwrap_or_else(|| panic!("{text:?} is not an RFC 3339 date-time"))
    };
    let (year, month, day) = (number(0..4), number(5..7), number(8..10));
    let (hour, minute, second) = (number(11..13), number(14..16), number(17..19));
    let rest = &text[19..];
    let zone_at = rest.find(['Z', 'z', '+', '-']).unwrap_or(rest.len());
    let fraction = rest[..zone_at].trim_start_matches('.');
    let millis: i64 = format!("{fraction:0<3}")[..3]
        .parse()
        .unwrap_or_else(|_| panic!("{text:?} has an unreadable fraction"));
    let offset = match &rest[zone_at..] {
        "Z" | "z" => 0,
        zone => {
            let sign = if zone.starts_with('-') { -1 } else { 1 };
            let at = 19 + zone_at;
            sign * (number(at + 1..at + 3) * 60 + number(at + 4..at + 6))
        }
    };
    // Days from 1970-01-01 (Howard Hinnant's days_from_civil).
    let shifted_year = if month <= 2 { year - 1 } else { year };
    let era = shifted_year.div_euclid(400);
    let year_of_era = shifted_year - era * 400;
    let day_of_year = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    let days = era * 146_097 + day_of_era - 719_468;
    let local_ms = ((days * 24 + hour) * 60 + minute) * 60_000 + second * 1000 + millis;
    (local_ms - offset * 60_000, offset)
}

/// Sends `signal` (such as `TERM`) to the process `pid` with the platform's `kill` command.
pub fn send_signal(pid: u64, signal: &str) {
    let status = Command::new("kill")
        .args(["-s", signal, &pid.to_string()])
        .status()
        .expect("the kill command runs");
    assert!(status.success(), "kill -s {signal} {pid} failed");
}
