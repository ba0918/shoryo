use crate::harness::{Env, events, first_round};
use serde_json::{Value, json};

#[test]
fn an_unrepresentable_wait_timeout_is_refused_without_acknowledging_events() {
    let env = Env::new();
    let server = env.start("timeout", &[]);
    assert!(
        env.run(&["round", "timeout"], &first_round())
            .status
            .success()
    );
    assert_eq!(
        server.operate(json!({"op":"ask", "question":"q1", "text":"Why?"})),
        200
    );
    let before = server.view()["topic"].clone();
    let id = before["events"][0]["id"].clone();
    let mut response = server.post("wait", &json!({"ack":[id], "timeout":u64::MAX}));
    assert_eq!(response.status().as_u16(), 422);
    let refusal: Value = response.body_mut().read_json().unwrap();
    assert!(refusal["error"].as_str().unwrap().contains("timeout"));
    let after = server.view();
    assert_eq!(after["topic"], before);
    assert_eq!(after["agent"]["waiting"], false);
}

#[test]
fn a_zero_wait_timeout_returns_no_events_and_releases_the_waiting_state() {
    let env = Env::new();
    let server = env.start("timeout", &[]);
    let mut response = server.post("wait", &json!({"timeout":0}));
    assert_eq!(response.status().as_u16(), 200);
    assert_eq!(
        response.body_mut().read_json::<Value>().unwrap(),
        json!({"events":[]})
    );
    assert_eq!(server.view()["agent"]["waiting"], false);
}

#[test]
fn events_while_not_waiting_are_received_later() {
    let env = Env::new();
    let server = env.start("store", &[]);
    env.run(&["round", "store"], &first_round());
    server.operate(json!({ "op": "ask", "question": "q1", "text": "Explain more" }));
    server.submit();

    let first = events(&env.run(&["wait", "store", "--timeout", "1"], ""));
    let again = events(&env.run(&["wait", "store", "--timeout", "1"], ""));

    let kinds: Vec<&str> = first.iter().map(|e| e["kind"].as_str().unwrap()).collect();
    assert_eq!(kinds, ["ask", "submitted"]);
    assert_eq!(first, again);
}

#[test]
fn acknowledged_events_are_not_returned_again() {
    let env = Env::new();
    let server = env.start("store", &[]);
    env.run(&["round", "store"], &first_round());
    server.submit();
    let first = events(&env.run(&["wait", "store", "--timeout", "1"], ""));
    let id = first[0]["id"].to_string();

    let after = events(&env.run(&["wait", "store", "--ack", &id, "--timeout", "0"], ""));

    assert!(after.is_empty(), "{after:?}");
}

#[test]
fn status_reports_whether_a_wait_is_in_progress() {
    let env = Env::new();
    let server = env.start("store", &[]);
    env.run(&["round", "store"], &first_round());
    let mut views = server.views();
    assert_eq!(views.next().unwrap()["agent"]["waiting"], false);

    let waiting = env
        .command(&["wait", "store", "--timeout", "20"])
        .stdout(std::process::Stdio::piped())
        .spawn()
        .expect("wait starts");
    assert!(views.any(|view| view["agent"]["waiting"] == true));

    server.submit();
    let output = waiting.wait_with_output().expect("wait finishes");
    assert_eq!(events(&output)[0]["kind"], "submitted");
    assert!(views.any(|view| view["agent"]["waiting"] == false));
}
