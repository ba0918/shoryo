//! Changes pushed to open pages without a reload.

use serde_json::json;

use crate::harness::{Env, events, first_round, text};

#[test]
fn reply_reaches_open_page_without_reload() {
    let env = Env::new();
    let server = env.start("store", &[]);
    env.run(&["round", "store"], &first_round());
    server.operate(json!({ "op": "ask", "question": "q1", "text": "Explain more" }));
    let ask = events(&env.run(&["wait", "store", "--timeout", "1"], ""))[0]["ask"].to_string();
    let mut page = server.views();
    let initial = page.next().unwrap();
    assert_eq!(
        initial["topic"]["rounds"][0]["asks"][0]["state"]["status"],
        "waiting"
    );
    let reply = env.run(
        &["reply", "store", &ask],
        &json!({ "parts": [{"type":"text","body":"It is one file on disk."}] }).to_string(),
    );
    assert!(reply.status.success(), "{}", text(&reply));
    assert!(page.any(
        |view| view["topic"]["rounds"][0]["asks"][0]["state"]["parts"][0]["body"]
            == "It is one file on disk."
    ));
}

#[test]
fn two_open_pages_receive_the_same_change() {
    let env = Env::new();
    let server = env.start("store", &[]);
    let mut pages = [server.views(), server.views()];
    for page in &mut pages {
        assert_eq!(page.next().unwrap()["topic"]["rounds"], json!([]));
    }
    assert!(
        env.run(&["round", "store"], &first_round())
            .status
            .success()
    );
    for mut page in pages {
        assert!(
            page.any(|view| view["topic"]["rounds"][0]["questions"][0]["text"]
                == "Which store keeps the topic data?")
        );
    }
}
