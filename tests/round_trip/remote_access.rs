//! Opening the page from another host: the environment variables `start` reads
//! (`docs/spec/remote-access.md`).

use std::net::TcpListener;
use std::process::Output;

use serde_json::json;

use crate::harness::{Env, first_round, text};

const BIND: &str = "SHORYO_BIND";
const PUBLIC_HOST: &str = "SHORYO_PUBLIC_HOST";
const PORT_RANGE: &str = "SHORYO_PORT_RANGE";

/// What `start` printed when it refused to serve.
fn refused(env: &Env, args: &[&str]) -> Output {
    match env.try_start("store", args) {
        Ok(server) => panic!("the server started: {}", server.first_line),
        Err(output) => output,
    }
}

/// Listeners on `count` consecutive ports of `address`; dropping one frees its port. A test
/// that frees a port uses a loopback address of its own, which keeps the tests of this file
/// apart. A server listening on every address could still be given the freed number before the
/// test takes it again, which is possible but very unlikely.
fn consecutive_ports(address: &str, count: u16) -> (u16, Vec<TcpListener>) {
    (0..100)
        .find_map(|_| {
            let first = TcpListener::bind((address, 0)).expect("a free port can be found");
            let port = first.local_addr().expect("the port is known").port();
            let rest = (1..count)
                .map(|offset| TcpListener::bind((address, port.checked_add(offset)?)).ok())
                .collect::<Option<Vec<_>>>()?;
            Some((port, std::iter::once(first).chain(rest).collect()))
        })
        .expect("consecutive free ports can be found")
}

/// Asserts that `start` refuses `value` of the variable `name`, naming both, and that no
/// server and no topic is left.
fn assert_invalid(name: &'static str, value: &str) {
    let env = Env::exporting(&[(name, value)]);

    let output = refused(&env, &[]);

    let err = String::from_utf8_lossy(&output.stderr);
    assert_eq!(output.status.code(), Some(1), "{name}={value}: {err}");
    assert!(output.stdout.is_empty(), "{name}={value}: {output:?}");
    assert!(err.starts_with("shoryo: "), "{err}");
    assert!(err.contains(name) && err.contains(value), "{err}");
    let listed = env.run(&["ps", "--all", "--all-repos", "--format", "json"], "");
    assert_eq!(String::from_utf8_lossy(&listed.stdout).trim(), "[]");
}

#[test]
fn bind_variable_sets_the_listen_address() {
    let env = Env::exporting(&[(BIND, "127.0.0.2")]);

    let server = env.start("store", &[]);

    assert!(
        server.url.starts_with("http://127.0.0.2:"),
        "{}",
        server.url
    );
    assert!(server.view()["topic"].is_object());
}

#[test]
fn bind_flag_wins_over_the_bind_variable_even_when_the_variable_is_invalid() {
    for exported in ["127.0.0.2", "not-an-address"] {
        let env = Env::exporting(&[(BIND, exported)]);

        let server = env.start("store", &["--bind", "127.0.0.1"]);

        assert!(
            server.url.starts_with("http://127.0.0.1:"),
            "{}",
            server.url
        );
    }
}

#[test]
fn listening_elsewhere_by_the_variable_warns_as_the_flag_does() {
    // The wildcard is the only address besides loopback that every machine can listen on.
    let by_variable = Env::exporting(&[(BIND, "0.0.0.0")]);
    let by_flag = Env::new();

    let warnings = [
        (&by_variable, [].as_slice()),
        (&by_flag, ["--bind", "0.0.0.0"].as_slice()),
    ]
    .map(|(env, args)| {
        let server = env.start("store", args);
        assert!(env.run(&["stop", "store"], "").status.success());
        server.finish().1
    });

    assert!(
        warnings[0].starts_with("shoryo: warning: listening on 0.0.0.0: "),
        "{}",
        warnings[0]
    );
    assert_eq!(warnings[0], warnings[1]);
}

#[test]
fn an_invalid_bind_variable_refuses_the_start() {
    for value in ["devbox", "127.0.0.1:80", "127.0.0.1,127.0.0.2"] {
        assert_invalid(BIND, value);
    }
}

#[test]
fn a_port_range_gives_its_lowest_free_port() {
    let address = "127.0.0.3";
    let (first, mut held) = consecutive_ports(address, 3);
    let range = format!("{first}-{}", first + 2);
    let env = Env::exporting(&[(PORT_RANGE, &range)]);

    // The middle port is free, its neighbours are not.
    held.remove(1);
    let skipping = env.start("skipping", &["--bind", address]);
    held.clear();
    let lowest = env.start("lowest", &["--bind", address]);

    let base = |port: u16| format!("http://{address}:{port}/");
    assert!(
        skipping.url.starts_with(&base(first + 1)),
        "{}",
        skipping.url
    );
    assert!(lowest.url.starts_with(&base(first)), "{}", lowest.url);
}

#[test]
fn an_exhausted_port_range_refuses_the_start() {
    let (port, _held) = consecutive_ports("127.0.0.1", 1);
    let range = format!("{port}-{port}");
    let env = Env::exporting(&[(PORT_RANGE, &range)]);

    let output = refused(&env, &[]);

    assert_eq!(output.status.code(), Some(1));
    assert!(output.stdout.is_empty(), "{output:?}");
    assert_eq!(
        String::from_utf8_lossy(&output.stderr),
        format!(
            "shoryo: no free port in SHORYO_PORT_RANGE {range} on 127.0.0.1; \
             `shoryo ps --all-repos` lists shoryo's servers, and other programs may hold the rest\n"
        )
    );
    let listed = env.run(&["ps", "--all-repos", "--format", "json"], "");
    assert_eq!(String::from_utf8_lossy(&listed.stdout).trim(), "[]");
}

#[test]
fn port_flag_wins_over_the_range_even_when_the_range_is_full_or_invalid() {
    let address = "127.0.0.4";
    let (held_port, mut held) = consecutive_ports(address, 2);
    let fixed = held_port + 1;
    held.pop();
    let full = format!("{held_port}-{held_port}");

    for range in [full.as_str(), "abc"] {
        let env = Env::exporting(&[(PORT_RANGE, range)]);

        let chosen = env.start("fixed", &["--bind", address, "--port", &fixed.to_string()]);
        let free = env.start("free", &["--bind", address, "--port", "0"]);

        assert!(chosen.url.contains(&format!(":{fixed}/")), "{}", chosen.url);
        assert!(!free.url.contains(":0/"), "{}", free.url);
    }
}

#[test]
fn an_invalid_port_range_refuses_the_start() {
    for value in ["abc", "10-5", "0-10", "18700"] {
        assert_invalid(PORT_RANGE, value);
    }
}

#[test]
fn every_printed_url_names_the_public_host_and_the_commands_still_connect() {
    // `.invalid` never resolves (RFC 2606), so a command that used the name would fail.
    let env = Env::exporting(&[(PUBLIC_HOST, "devbox.invalid")]);
    let mut server = env.start("store", &[]);
    let url = server.url.clone();

    let round = env.run(&["round", "store"], &first_round());
    let listed = env.run(&["ps", "--format", "json"], "");
    let table = env.run(&["ps"], "");
    let wait = env.run(&["wait", "store", "--timeout", "0"], "");
    let result = env.run(&["result", "store"], "");

    assert!(url.starts_with("http://devbox.invalid:"), "{url}");
    assert!(text(&round).contains(&url), "{}", text(&round));
    let listed: serde_json::Value = serde_json::from_slice(&listed.stdout).expect("ps prints JSON");
    assert_eq!(listed[0]["server"]["url"], url);
    assert!(text(&table).contains(&url), "{}", text(&table));
    for output in [&round, &wait, &result] {
        assert!(output.status.success(), "{}", text(output));
    }
    // The port and the path are the ones the server listens on.
    server.url = url.replace("devbox.invalid", "127.0.0.1");
    assert!(server.view()["topic"].is_object());
    let stop = env.run(&["stop", "store"], "");
    assert!(stop.status.success(), "{}", text(&stop));
    server.finish();
}

#[test]
fn an_ipv6_public_host_is_bracketed_in_the_url() {
    let env = Env::exporting(&[(PUBLIC_HOST, "2001:db8::1")]);

    let server = env.start("store", &[]);

    assert!(
        server.url.starts_with("http://[2001:db8::1]:"),
        "{}",
        server.url
    );
}

#[test]
fn an_invalid_public_host_refuses_the_start() {
    for value in [
        "devbox:80",
        "http://devbox",
        "devbox/path",
        "two words",
        "0.0.0.0",
    ] {
        assert_invalid(PUBLIC_HOST, value);
    }
}

#[test]
fn empty_variables_count_as_unset() {
    let env = Env::exporting(&[(BIND, ""), (PUBLIC_HOST, ""), (PORT_RANGE, "")]);

    let server = env.start("store", &[]);

    assert!(
        server.url.starts_with("http://127.0.0.1:"),
        "{}",
        server.url
    );
}

#[test]
fn commands_other_than_start_do_not_read_the_variables() {
    let env = Env::new();
    let server = env.start("store", &[]);
    std::fs::write(env.work.join("round.json"), first_round()).expect("the round can be written");
    let reply = json!({ "parts": [{"type":"text","body":"It is one file on disk."}] });
    std::fs::write(env.work.join("reply.json"), reply.to_string())
        .expect("the reply can be written");
    let run = |args: &[&str]| {
        let output = env
            .command(args)
            .env(BIND, "not-an-address")
            .env(PUBLIC_HOST, "http://devbox")
            .env(PORT_RANGE, "abc")
            .output()
            .expect("the command runs");
        assert!(output.status.success(), "{args:?}: {}", text(&output));
    };

    run(&["round", "store", "round.json"]);
    let asked = server.operate(json!({ "op": "ask", "question": "q1", "text": "Explain more" }));
    assert_eq!(asked, 200);
    let ask = server.view()["topic"]["rounds"][0]["asks"][0]["id"].to_string();
    for args in [
        ["reply", "store", &ask, "reply.json"].as_slice(),
        &["result", "store"],
        &["wait", "store", "--timeout", "0"],
        &["ps"],
        &["stop", "store"],
    ] {
        run(args);
    }
}
