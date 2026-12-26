mod auto;
mod limits;

use serde_json::{Value, json};

use super::harness::{Env, Server, first_round, text};

fn parts() -> Value {
    json!([
        {"type":"text","body":"Before"},
        {"type":"code","body":"  code(); \n","language":"unknown","role":"example","title":"Sample"},
        {"type":"sequence","title":"Exchange","role":"proposal","participants":[{"id":"A","label":"Reader"}],"events":[{"type":"message","from":"A","to":"A","label":"Read","kind":"return","gap_after":16}]},
        {"type":"flow","title":"Process","role":"confirmed","nodes":[{"id":"N","kind":"process","label":"Work","position":{"x":200,"y":120}}],"edges":[]},
        {"type":"diagram","title":"Old grid","role":"example","source":"a = Label"},
        {"type":"text","body":"After"}
    ])
}

fn round() -> String {
    let mut value: Value = serde_json::from_str(&first_round()).expect("valid fixture");
    value["questions"][0]["background"] = parts();
    value["questions"][0]["options"][0]["description"] = parts();
    value.to_string()
}

fn ask(server: &Server, follows: Option<u64>) -> u64 {
    assert_eq!(
        server.operate(json!({"op":"ask","question":"q1","text":"Why?","follows":follows})),
        200
    );
    server.view()["topic"]["rounds"][0]["asks"]
        .as_array()
        .expect("asks")
        .last()
        .expect("new ask")["id"]
        .as_u64()
        .expect("ask ID")
}

fn post(server: &Server, route: &str, body: Value) -> u16 {
    server.post(route, &body).status().as_u16()
}

fn full_text_budget(character: char) -> Value {
    let mut parts = vec![json!({"type":"text","body":character.to_string().repeat(16384)}); 32];
    parts[31]["body"] = json!(character.to_string().repeat(16256));
    json!(parts)
}

#[test]
fn escaped_text_budget_is_accepted_through_round_cli_and_http() {
    for cli in [false, true] {
        let env = Env::new();
        let server = env.start("store", &[]);
        let parts = full_text_budget('\u{1}');
        let mut input: Value = serde_json::from_str(&first_round()).unwrap();
        input["questions"][0]["background"] = parts.clone();
        for option in input["questions"][0]["options"].as_array_mut().unwrap() {
            option["description"] = json!([]);
        }
        if cli {
            let output = env.run(&["round", "store"], &input.to_string());
            assert!(output.status.success(), "{}", text(&output));
        } else {
            assert_eq!(post(&server, "round", input), 200);
        }
        assert_eq!(
            server.view()["topic"]["rounds"][0]["questions"][0]["background"],
            parts
        );
    }
}

#[test]
fn escaped_text_budget_is_accepted_through_reply_cli_and_http() {
    for cli in [false, true] {
        let env = Env::new();
        let server = env.start("store", &[]);
        assert!(env.run(&["round", "store"], &round()).status.success());
        let id = ask(&server, None);
        let parts = full_text_budget('\u{1}');
        if cli {
            let output = env.run(
                &["reply", "store", &id.to_string()],
                &json!({"parts":parts}).to_string(),
            );
            assert!(output.status.success(), "{}", text(&output));
        } else {
            assert_eq!(post(&server, "reply", json!({"ask":id,"parts":parts})), 200);
        }
        assert_eq!(
            server.view()["topic"]["rounds"][0]["asks"][0]["state"]["parts"],
            parts
        );
    }
}

#[test]
fn invalid_historical_explanations_refuse_restart_without_overwrite() {
    for (reply, aggregate) in [(false, false), (false, true), (true, false), (true, true)] {
        let env = Env::new();
        let server = env.start("store", &[]);
        assert!(env.run(&["round", "store"], &round()).status.success());
        let id = ask(&server, None);
        assert!(
            env.run(
                &["reply", "store", &id.to_string()],
                &json!({"parts":parts()}).to_string()
            )
            .status
            .success()
        );
        assert_eq!(server.submit(), 200);
        assert!(
            env.run(&["round", "store"], r#"{"subject":"Next","questions":[]}"#)
                .status
                .success()
        );
        assert!(env.run(&["stop", "store"], "").status.success());
        server.finish();
        let path = env.state_file("store");
        let mut value: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let invalid = if aggregate {
            json!(vec![json!({"type":"text","body":"x".repeat(16384)}); 32])
        } else {
            json!([{"type":"text","body":"x".repeat(16385)}])
        };
        if reply {
            value["rounds"][0]["asks"][0]["state"]["parts"] = invalid;
        } else {
            value["rounds"][0]["questions"][0]["background"] = invalid;
        }
        let bytes = value.to_string();
        std::fs::write(&path, &bytes).unwrap();
        let Err(output) = env.try_start("store", &[]) else {
            panic!(
                "invalid historical explanation started serving: reply={reply}, aggregate={aggregate}"
            );
        };
        assert_eq!(std::fs::read_to_string(&path).unwrap(), bytes);
        assert_eq!(output.status.code(), Some(1));
        assert!(
            !output.stderr.is_empty(),
            "startup refusal must explain why"
        );
    }
}

#[test]
fn restart_validates_each_round_and_reply_budget_independently() {
    let env = Env::new();
    let server = env.start("store", &[]);
    for index in 0..2 {
        let mut input: Value = serde_json::from_str(&first_round()).unwrap();
        input["questions"][0]["id"] = json!(format!("q{index}"));
        input["questions"][0]["background"] = full_text_budget('x');
        for option in input["questions"][0]["options"].as_array_mut().unwrap() {
            option["description"] = json!([]);
        }
        assert!(
            env.run(&["round", "store"], &input.to_string())
                .status
                .success()
        );
        assert_eq!(
            server.operate(json!({"op":"ask","question":format!("q{index}"),"text":"Why?"})),
            200
        );
        let id = server.view()["topic"]["rounds"][index]["asks"][0]["id"]
            .as_u64()
            .unwrap();
        assert!(
            env.run(
                &["reply", "store", &id.to_string()],
                &json!({"parts":full_text_budget('x')}).to_string()
            )
            .status
            .success()
        );
        assert_eq!(server.submit(), 200);
    }
    let before = server.view()["topic"].clone();
    assert!(env.run(&["stop", "store"], "").status.success());
    server.finish();
    let path = env.state_file("store");
    let bytes = std::fs::read(&path).unwrap();
    let again = env.start("store", &[]);
    assert_eq!(again.view()["topic"], before);
    assert_eq!(std::fs::read(&path).unwrap(), bytes);
}

#[test]
fn parts_survive_restart_and_result() {
    let env = Env::new();
    let server = env.start("store", &[]);
    let output = env.run(&["round", "store"], &round());
    assert!(output.status.success(), "{}", text(&output));
    let id = ask(&server, None);
    let output = env.run(
        &["reply", "store", &id.to_string()],
        &json!({"parts":parts()}).to_string(),
    );
    assert!(output.status.success(), "{}", text(&output));
    let before = server.view()["topic"].clone();
    assert_eq!(before["rounds"][0]["asks"][0]["state"]["parts"], parts());
    assert!(env.run(&["stop", "store"], "").status.success());
    server.finish();
    let offline = env.run(&["result", "store"], "");
    assert!(offline.status.success());
    assert_eq!(
        serde_json::from_slice::<Value>(&offline.stdout).unwrap(),
        before
    );
    let again = env.start("store", &[]);
    assert_eq!(again.view()["topic"], before);
}

#[test]
fn invalid_round_or_reply_keeps_saved_bytes() {
    let env = Env::new();
    let server = env.start("store", &[]);
    assert!(env.run(&["round", "store"], &round()).status.success());
    let id = ask(&server, None);
    assert_eq!(server.submit(), 200);
    let path = env.state_file("store");
    let bytes = std::fs::read(&path).unwrap();
    let before = server.view()["topic"].clone();
    for (part, status) in [
        (json!({"type":"text","body":"x".repeat(16385)}), 409),
        (
            json!({"type":"code","body":"x","language":"rust","role":"invalid"}),
            422,
        ),
        (
            json!({"type":"flow","title":"Bad","role":"example","nodes":[],"edges":[]}),
            409,
        ),
    ] {
        let reply = json!({"ask":id,"parts":[part]});
        assert_eq!(post(&server, "reply", reply), status);
        let mut next: Value = serde_json::from_str(&first_round()).unwrap();
        next["questions"][0]["id"] = json!("q2");
        next["questions"][0]["background"] = json!([part]);
        assert_eq!(post(&server, "round", next), status);
        assert_eq!(std::fs::read(&path).unwrap(), bytes);
        assert_eq!(server.view()["topic"], before);
    }
}

#[test]
fn refused_part_save_keeps_previous_content() {
    let env = Env::new();
    let server = env.start("store", &[]);
    assert!(env.run(&["round", "store"], &round()).status.success());
    let id = ask(&server, None);
    let path = env.state_file("store");
    let bytes = std::fs::read(&path).unwrap();
    let before = server.view()["topic"].clone();
    let blocked = crate::harness::block_state_writes(&path);
    let status = post(&server, "reply", json!({"ask":id,"parts":parts()}));
    let after = server.view()["topic"].clone();
    let saved = blocked.stored_bytes();
    drop(blocked);
    assert_eq!(status, 500);
    assert_eq!(after, before);
    assert_eq!(saved, bytes);
    assert_eq!(
        post(&server, "reply", json!({"ask":id,"parts":parts()})),
        200
    );
}

#[test]
fn late_parts_reply_stays_in_original_round() {
    let env = Env::new();
    let server = env.start("store", &[]);
    assert!(env.run(&["round", "store"], &round()).status.success());
    let id = ask(&server, None);
    assert_eq!(server.submit(), 200);
    assert!(
        env.run(&["round", "store"], r#"{"subject":"Next","questions":[]}"#)
            .status
            .success()
    );
    let output = env.run(
        &["reply", "store", &id.to_string()],
        &json!({"parts":parts()}).to_string(),
    );
    assert!(output.status.success(), "{}", text(&output));
    let view = server.view();
    assert_eq!(
        view["topic"]["rounds"][0]["asks"][0]["state"]["parts"],
        parts()
    );
    assert_eq!(view["topic"]["rounds"][1]["asks"], json!([]));
}

#[test]
fn same_title_follow_up_targets_original_ask() {
    let env = Env::new();
    let server = env.start("store", &[]);
    assert!(env.run(&["round", "store"], &round()).status.success());
    let one = ask(&server, None);
    let two = ask(&server, None);
    for id in [one, two] {
        let output=env.run(&["reply","store",&id.to_string()],&json!({"parts":[{"type":"code","body":id.to_string(),"title":"Same","language":"rust","role":"example"}]}).to_string());
        assert!(output.status.success());
    }
    ask(&server, Some(one));
    let view = server.view();
    assert_eq!(view["topic"]["rounds"][0]["asks"][2]["follows"], one);
}

#[test]
fn old_explanation_state_refuses_start_without_overwrite() {
    for old_reply in [false, true] {
        let env = Env::new();
        let server = env.start("store", &[]);
        assert!(env.run(&["round", "store"], &round()).status.success());
        if old_reply {
            ask(&server, None);
        }
        assert!(env.run(&["stop", "store"], "").status.success());
        server.finish();
        let path = env.state_file("store");
        let mut value: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        if old_reply {
            value["rounds"][0]["asks"][0]["state"] =
                json!({"status":"replied","text":"Old","diagram":null});
        } else {
            value["rounds"][0]["questions"][0]["background"] = json!("Old background");
        }
        let bytes = value.to_string();
        std::fs::write(&path, &bytes).unwrap();
        let Err(output) = env.try_start("store", &[]) else {
            panic!("an old explanation state started serving: old_reply={old_reply}");
        };
        assert_eq!(output.status.code(), Some(1));
        assert_eq!(std::fs::read_to_string(&path).unwrap(), bytes);
        let output = env.run(&["result", "store"], "");
        assert!(output.status.success(), "{}", text(&output));
        assert_eq!(
            serde_json::from_slice::<Value>(&output.stdout).unwrap(),
            value
        );
    }
}

#[test]
fn old_reply_input_is_refused() {
    let env = Env::new();
    let server = env.start("store", &[]);
    assert!(env.run(&["round", "store"], &round()).status.success());
    let id = ask(&server, None);
    let path = env.state_file("store");
    let before = std::fs::read(&path).unwrap();
    let output = env.run(
        &["reply", "store", &id.to_string()],
        r#"{"text":"Old","diagram":"a = Label"}"#,
    );
    assert_eq!(output.status.code(), Some(1));
    assert_eq!(std::fs::read(&path).unwrap(), before);
}

#[test]
fn legacy_labels_outside_the_existing_line_grammar_are_refused_atomically() {
    let env = Env::new();
    let server = env.start("store", &[]);
    assert!(env.run(&["round", "store"], &round()).status.success());
    let id = ask(&server, None);
    assert_eq!(server.submit(), 200);
    let path = env.state_file("store");
    let bytes = std::fs::read(&path).unwrap();
    let before = server.view()["topic"].clone();
    for separator in ['\r', '\u{2028}', '\u{2029}'] {
        for source in [
            format!("a = X{separator}Y"),
            format!("a = ? X{separator}Y"),
            format!("a = A\nb = B\na -> b : X{separator}Y"),
        ] {
            let parts =
                json!([{"type":"diagram","title":"Legacy","role":"example","source":source}]);
            assert_eq!(post(&server, "reply", json!({"ask":id,"parts":parts})), 409);
            assert_eq!(
                env.run(
                    &["reply", "store", &id.to_string()],
                    &json!({"parts":parts}).to_string()
                )
                .status
                .code(),
                Some(1)
            );
            for description in [false, true] {
                let mut next: Value = serde_json::from_str(&first_round()).unwrap();
                next["questions"][0]["id"] = json!("q2");
                if description {
                    next["questions"][0]["options"][0]["description"] = parts.clone();
                } else {
                    next["questions"][0]["background"] = parts.clone();
                }
                assert_eq!(post(&server, "round", next.clone()), 409);
                assert_eq!(
                    env.run(&["round", "store"], &next.to_string())
                        .status
                        .code(),
                    Some(1)
                );
            }
            assert_eq!(std::fs::read(&path).unwrap(), bytes);
            assert_eq!(server.view()["topic"], before);
        }
    }
}

#[test]
fn legacy_punctuation_and_newline_separated_lines_remain_accepted() {
    let env = Env::new();
    let server = env.start("store", &[]);
    let source =
        "a! = First: X -> Y\r\nb? = ? Second = Y\n| a! | b? |\na! -> b? : Next: X = Y -> Z";
    let parts = json!([{"type":"diagram","title":"Legacy","role":"example","source":source}]);
    let mut input: Value = serde_json::from_str(&first_round()).unwrap();
    input["questions"][0]["background"] = parts.clone();
    assert!(
        env.run(&["round", "store"], &input.to_string())
            .status
            .success()
    );
    let id = ask(&server, None);
    assert_eq!(post(&server, "reply", json!({"ask":id,"parts":parts})), 200);
    assert_eq!(
        server.view()["topic"]["rounds"][0]["asks"][0]["state"]["parts"],
        parts
    );
}

#[test]
fn formatted_text_is_stored_as_written_and_survives_restart_and_result() {
    // A broken table and stray marks are accepted as they are: the format is never validated.
    let body = "| a | b |\n|---|\n| `x \\| y` | **z** |\n- one\n2. two\n`open **mark";
    let mut value: Value = serde_json::from_str(&first_round()).expect("valid fixture");
    value["questions"][0]["text"] = json!("Is `cfg` **right**?");
    value["questions"][0]["background"] = json!([{"type":"text","body":body}]);
    let env = Env::new();
    let server = env.start("store", &[]);
    let output = env.run(&["round", "store"], &value.to_string());
    assert!(output.status.success(), "{}", text(&output));
    assert!(env.run(&["stop", "store"], "").status.success());
    server.finish();
    let offline = env.run(&["result", "store"], "");
    assert!(offline.status.success(), "{}", text(&offline));
    let stored = serde_json::from_slice::<Value>(&offline.stdout).expect("result is JSON");
    let question = &stored["rounds"][0]["questions"][0];
    assert_eq!(question["text"], json!("Is `cfg` **right**?"));
    assert_eq!(question["background"][0]["body"], json!(body));
    let again = env.start("store", &[]);
    assert_eq!(again.view()["topic"], stored);
}
