//! Opening the page from another host: the environment variables `start` reads
//! (`docs/spec/remote-access.md`).

use std::process::Output;

use crate::harness::{Env, text};

const BIND: &str = "SHORYO_BIND";

/// What `start` printed when it refused to serve.
fn refused(env: &Env, args: &[&str]) -> Output {
    match env.try_start("store", args) {
        Ok(server) => panic!("the server started: {}", server.first_line),
        Err(output) => output,
    }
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
fn empty_variables_count_as_unset() {
    let env = Env::exporting(&[(BIND, "")]);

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
    let _server = env.start("store", &[]);

    for args in [
        ["result", "store"].as_slice(),
        &["wait", "store", "--timeout", "0"],
        &["ps"],
        &["stop", "store"],
    ] {
        let output = env
            .command(args)
            .env(BIND, "not-an-address")
            .output()
            .expect("the command runs");
        assert!(output.status.success(), "{args:?}: {}", text(&output));
    }
}
