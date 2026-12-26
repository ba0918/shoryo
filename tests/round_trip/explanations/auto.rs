use super::*;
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
