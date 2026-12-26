use super::*;
use crate::harness::{block_state_writes, events};
fn failure(part: &str, revision: u8) -> Value {
    json!({"round":1,"question":"q1","part":part,"revision":revision,"reason":"edge 2 overlaps"})
}
#[test]
fn both_commands_accept_inferred_and_explicit_trunks_at_the_group_limit() {
    let env = Env::new();
    let server = env.start("store", &[]);
    let mut part = flow();
    part.as_object_mut().unwrap().remove("main_path");
    part["edges"] = json!(vec![part["edges"][0].clone(); 64]);
    part["edge_groups"] = json!((1..=64).map(|n| vec![n]).collect::<Vec<_>>());
    let parts = json!([part, flow()]);
    let mut data: Value = serde_json::from_str(&first_round()).unwrap();
    data["questions"][0]["background"] = parts.clone();
    let receipt = env.run(&["round", "store"], &data.to_string());
    assert!(receipt.status.success(), "{}", text(&receipt));
    assert!(
        String::from_utf8(receipt.stdout)
            .unwrap()
            .starts_with("Round 1 is on the screen: ")
    );
    let id = ask(&server, None);
    let out = env.run(
        &["reply", "store", &id.to_string()],
        &json!({"parts":parts}).to_string(),
    );
    assert!(
        out.status.success() && out.stdout.is_empty(),
        "{}",
        text(&out)
    );
    assert_eq!(
        server.view()["topic"]["rounds"][0]["asks"][0]["state"]["parts"],
        parts
    );
}
#[test]
fn device_dimensions_resolve_the_saved_location_without_advancing_state() {
    let env = Env::new();
    let server = env.start("store", &[]);
    let mut data: Value = serde_json::from_str(&first_round()).unwrap();
    data["questions"][0]["options"][0]["description"] = json!([flow()]);
    assert!(
        env.run(&["round", "store"], &data.to_string())
            .status
            .success()
    );
    let before = server.view()["topic"].clone();
    let mut request = json!({"location":{"round":1,"question":"q1","part":"option[0].description[0]","revision":0},"dimensions":{"nodes":[[400,120],[240,96],[240,80]],"edges":[[64,22],[64,22],null]}});
    let read = |v: &Value| {
        server
            .post("layout", v)
            .body_mut()
            .read_json::<Value>()
            .unwrap()
    };
    let pages = read(&request);
    assert_eq!(pages["pages"].as_array().unwrap().len(), 2);
    assert_eq!(pages["pages"][0][0]["nodes"][0]["size"], json!([400, 120]));
    request["fold_group"] = json!(0);
    let folded = read(&request);
    assert_eq!(folded["pages"][0][0]["nodes"][1]["column"], 1, "{folded}");
    request["dimensions"]["nodes"] = json!([]);
    assert!(read(&request)["reason"].is_string());
    request["location"]["revision"] = json!(1);
    assert_eq!(post(&server, "layout", request), 409);
    assert_eq!(server.view()["topic"], before);
}
#[test]
fn layout_failures_survive_ack_and_only_one_repair_wins() {
    let env = Env::new();
    let server = env.start("store", &[]);
    let mut data: Value = serde_json::from_str(&first_round()).unwrap();
    data["questions"][0]["background"] = json!([flow(), flow()]);
    assert!(
        env.run(&["round", "store"], &data.to_string())
            .status
            .success()
    );
    assert_eq!(server.submit(), 200);
    let notify = |part, rev| post(&server, "layout-failed", failure(part, rev));
    assert_eq!(notify("background[2]", 0), 409);
    assert_eq!(notify("background[0]", 1), 409);
    for _ in 0..2 {
        assert_eq!(notify("background[0]", 0), 200)
    }
    assert_eq!(notify("background[1]", 0), 200);
    let wait = || events(&env.run(&["wait", "store", "--timeout", "0"], ""));
    let batch = wait();
    assert_eq!(batch.len(), 3);
    assert_eq!(batch, wait());
    assert_eq!(batch[1]["kind"], "layout_failed");
    assert_eq!(env.run(&["end", "store"], "").status.code(), Some(1));
    let read = || {
        serde_json::from_slice::<Value>(&env.run(&["result", "store", "--layout", "2"], "").stdout)
            .unwrap()
    };
    let repair = |id: &str, body: &str| env.run(&["relayout", "store", id], body);
    let good = r#"{"edge_groups":[[1,2,3]]}"#;
    for id in ["1", "99"] {
        assert_eq!(repair(id, good).status.code(), Some(1))
    }
    let before = read();
    assert_eq!(before["original"], flow());
    assert_eq!(before["rejected"], false);
    let blocked = block_state_writes(&env.state_file("store"));
    for body in [good, "{}"] {
        assert_eq!(repair("2", body).status.code(), Some(1));
        assert_eq!(read(), before)
    }
    drop(blocked);
    assert_eq!(repair("2", r#"{"other":true}"#).status.code(), Some(1));
    assert_eq!(read()["rejected"], true);
    assert!(
        events(&env.run(&["wait", "store", "--ack", "1,2,3", "--timeout", "0"], "")).is_empty()
    );
    assert_eq!(notify("background[0]", 0), 200);
    assert!(wait().is_empty());
    let results = std::thread::scope(|s| {
        let a = s.spawn(|| repair("2", good));
        let b = repair("2", good);
        [a.join().unwrap(), b]
    });
    assert_eq!(
        results
            .iter()
            .filter(|o| o.status.success() && o.stdout.is_empty())
            .count(),
        1
    );
    assert_eq!(read()["edge_groups"], json!([[1, 2, 3]]));
    assert_eq!(notify("background[0]", 0), 409);
    for _ in 0..2 {
        assert_eq!(notify("background[0]", 1), 200)
    }
    assert_eq!(wait().len(), 1);
    assert_eq!(wait()[0]["revision"], 1);
    assert_eq!(repair("4", good).status.code(), Some(1));
    env.run(&["wait", "store", "--ack", "4", "--timeout", "0"], "");
    assert!(env.run(&["end", "store"], "").status.success());
    assert_eq!(notify("background[1]", 0), 409);
    assert_eq!(repair("3", good).status.code(), Some(1));
    let saved = read();
    assert!(env.run(&["stop", "store"], "").status.success());
    server.finish();
    assert_eq!(read(), saved);
    let again = env.start("store", &[]);
    assert!(
        env.run(&["round", "store"], r#"{"subject":"Next","questions":[]}"#)
            .status
            .success()
    );
    assert!(repair("3", good).status.success());
    assert_eq!(
        again.view()["topic"]["rounds"][0]["questions"][0]["background"][0],
        flow()
    );
}
fn flow() -> Value {
    json!({"type":"flow","layout":"auto","title":"Route","role":"example","main_path":["A","B"],"nodes":[{"id":"A","kind":"decision","label":"条件"},{"id":"B","kind":"end","label":"完了"},{"id":"C","kind":"process","label":"確認"}],"edges":[{"from":"A","to":"B","label":{"text":"条件一"}},{"from":"A","to":"B","label":{"text":"条件二"}},{"from":"C","to":"A"}],"edge_groups":[[1,2],[3]]})
}
#[test]
fn auto_refusals_leave_round_and_reply_retryable() {
    let env = Env::new();
    let server = env.start("store", &[]);
    let mut data: Value = serde_json::from_str(&first_round()).unwrap();
    for reply in [false, true] {
        let id = if reply {
            ask(&server, None).to_string()
        } else {
            String::new()
        };
        let mut send = |part: Value| {
            if reply {
                env.run(
                    &["reply", "store", &id],
                    &json!({"parts":[part]}).to_string(),
                )
            } else {
                data["questions"][0]["background"] = json!([part]);
                env.run(&["round", "store"], &data.to_string())
            }
        };
        let before = server.view()["topic"].clone();
        for (pointer, v) in [
            ("/canvas", json!({"width":640,"height":480})),
            ("/nodes/0/position", json!({"x":0,"y":0})),
            ("/nodes/0/width", json!(400)),
            ("/nodes/1/height", json!(80)),
            ("/edges/1/from_port", json!("east")),
            ("/edges/1/to_port", json!("north")),
            ("/edges/1/via", json!([])),
            ("/edges/1/label/position", json!({"x":0,"y":0})),
            ("/main_path", json!(["X", "B"])),
            ("/main_path", json!(["B", "A"])),
            ("/main_path", json!(["A", "A"])),
            ("/main_path", json!(["A"])),
            ("/main_path", Value::Null),
            ("/edge_groups", json!([[1, 2]])),
            ("/edge_groups", json!([[1, 2], [2, 3]])),
            ("/edge_groups", json!([[1, 2], [4]])),
            ("/edge_groups", json!([[1, 2, 3], []])),
            ("/edge_groups", json!([[1], [2, 3]])),
            ("/nodes/2/label", json!("字".repeat(512))),
        ] {
            let mut part = flow();
            let (parent, key) = pointer.rsplit_once('/').unwrap();
            part.pointer_mut(parent).unwrap()[key] = v;
            let out = send(part);
            assert_eq!(out.status.code(), Some(1), "{pointer}");
            assert!(!out.stderr.is_empty());
            assert_eq!(before, server.view()["topic"]);
        }
        let mut part = flow();
        if reply {
            part.as_object_mut().unwrap().remove("main_path");
        }
        let out = send(part);
        assert!(out.status.success(), "{}", text(&out));
    }
}
