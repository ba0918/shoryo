use super::{ps_json, row, stopped_after_a_round};
use crate::harness::{Env, clock_ms, files_under, first_round, stored_time, text};
use serde_json::Value;

/// A round after the first, asking one new question `id`.
fn next_round(id: &str) -> String {
    let mut round: Value = serde_json::from_str(&first_round()).expect("the round is JSON");
    round["questions"][0]["id"] = id.into();
    round.to_string()
}

#[test]
fn created_at_is_recorded_when_the_state_is_first_written() {
    let env = Env::new();
    let server = env.start("store", &[]);
    let created = |env: &Env| row(&ps_json(env, &env.work, &["-a"]), "store")["created_at"].clone();
    let unset = created(&env);

    let before = clock_ms();
    assert!(
        env.run(&["round", "store"], &first_round())
            .status
            .success()
    );
    let after = clock_ms();
    let first = created(&env);
    let stored = env.result("store", &[])["created_at"].clone();
    assert_eq!(server.submit(), 200);
    assert!(env.run(&["stop", "store"], "").status.success());
    server.finish();
    let again = env.start("store", &[]);
    assert!(
        env.run(&["round", "store"], &next_round("q2"))
            .status
            .success()
    );
    let later = created(&env);
    drop(again);

    assert_eq!(unset, Value::Null);
    let (instant, offset) = stored_time(first.as_str().expect("the creation time is set"));
    assert!(
        (before..=after).contains(&instant),
        "{first} is not between {before} and {after}"
    );
    assert_eq!(offset, 0);
    assert_eq!(stored, first);
    assert_eq!(later, first);
}

#[test]
fn topics_written_before_created_at_list_it_as_null_without_warning() {
    let env = Env::new();
    stopped_after_a_round(&env, &env.work, "older");
    let mut state = env.result("older", &[]);
    state
        .as_object_mut()
        .expect("the state is an object")
        .remove("created_at")
        .expect("the current format has a creation time");
    std::fs::write(env.state_file("older"), state.to_string()).expect("the state can be written");

    let listed = env.run(&["ps", "-a", "--format", "json"], "");
    let server = env.start("older", &[]);
    assert_eq!(server.submit(), 200);
    assert!(
        env.run(&["round", "older"], &next_round("q2"))
            .status
            .success()
    );
    let after_a_round = row(&ps_json(&env, &env.work, &["-a"]), "older")["created_at"].clone();

    assert!(listed.status.success(), "{}", text(&listed));
    assert_eq!(String::from_utf8_lossy(&listed.stderr), "");
    let rows: Vec<Value> = serde_json::from_slice(&listed.stdout).expect("ps prints JSON");
    assert_eq!(row(&rows, "older")["created_at"], Value::Null);
    assert_eq!(after_a_round, Value::Null);
}

#[test]
fn a_started_server_lists_its_start_time_version_and_repository() {
    let env = Env::new();
    let repository = env.repository("a");

    let before = clock_ms();
    let _server = env.start_in(&repository, "fresh", &[]);
    let after = clock_ms();
    let rows = ps_json(&env, &repository, &[]);

    let fresh = row(&rows, "fresh");
    let started = fresh["server"]["started_at"]
        .as_str()
        .expect("the start time is set");
    let (instant, offset) = stored_time(started);
    assert!(
        (before..=after).contains(&instant),
        "{started} is not between {before} and {after}"
    );
    assert_eq!(offset, 0);
    assert_eq!(fresh["server"]["version"], env!("CARGO_PKG_VERSION"));
    let canonical = repository.canonicalize().expect("the repository exists");
    assert_eq!(fresh["repository"], canonical.display().to_string());
    for key in ["title", "ended", "latest_round", "created_at", "updated_at"] {
        assert_eq!(fresh[key], Value::Null, "{key}");
    }
}

#[test]
fn commands_still_reach_a_server_whose_endpoint_lacks_the_new_fields() {
    let env = Env::new();
    let server = env.start("older", &[]);
    let endpoint = files_under(&env.data)
        .into_iter()
        .find(|path| path.ends_with("older/endpoint.json"))
        .expect("the running server has an endpoint file");
    let mut written: Value =
        serde_json::from_slice(&std::fs::read(&endpoint).expect("the endpoint can be read"))
            .expect("the endpoint is JSON");
    for key in ["started_at", "version", "repository"] {
        written
            .as_object_mut()
            .expect("the endpoint is an object")
            .remove(key)
            .unwrap_or_else(|| panic!("the endpoint has {key}"));
    }
    std::fs::write(&endpoint, written.to_string()).expect("the endpoint can be written");

    let rows = ps_json(&env, &env.work, &[]);
    let round = env.run(&["round", "older"], &first_round());
    let wait = env.run(&["wait", "older", "--timeout", "1"], "");
    let stop = env.run(&["stop", "older"], "");
    server.finish();

    let older = row(&rows, "older");
    assert_eq!(older["server"]["url"], written["url"]);
    for value in [
        &older["server"]["started_at"],
        &older["server"]["version"],
        &older["repository"],
    ] {
        assert_eq!(*value, Value::Null);
    }
    for output in [&round, &wait, &stop] {
        assert!(output.status.success(), "{}", text(output));
    }
}
