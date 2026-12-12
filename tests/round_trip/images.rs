use super::harness::{Env, Server, block_state_writes, first_round};
use serde_json::{Value, json};
use std::fs;

fn image(label: &str) -> Value {
    json!({"label":label,"annotations":[], "data":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGQAAABkCAIAAAD/gAIDAAAANElEQVR4nO3BAQ0AAADCoPdPbQ43oAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAfgx1lAABqFDyOQAAAABJRU5ErkJggg=="})
}

#[test]
fn image_references_survive_redelivery_shutdown_and_restart() {
    let env = Env::new();
    let server = env.start("images", &[]);
    assert!(
        env.run(&["round", "images"], &first_round())
            .status
            .success()
    );
    let mut b = image("B");
    b["annotations"] =
        json!([{"kind":"arrow","number":3,"comment":"ここ","x":0.2,"y":0.3,"endX":0.7,"endY":0.8}]);
    assert_eq!(
        server
            .post(
                "ask",
                &json!({"question":"q1","text":"","images":[image("A"),b]})
            )
            .status(),
        200
    );
    let wait = || {
        let output = env.run(&["wait", "images", "--timeout", "1"], "");
        assert!(output.status.success());
        serde_json::from_slice::<Value>(&output.stdout).unwrap()["events"][0].clone()
    };
    let event = wait();
    assert_eq!(event, wait());
    assert_eq!(event["text"], "");
    let images = &event["images"];
    assert_eq!(images[0]["label"], "A");
    assert!(images[0].get("original_path").is_none());
    assert_eq!(
        images[1]["annotations"],
        json!([{"number":3,"kind":"arrow","comment":"ここ"}])
    );
    assert!(!event.to_string().contains("base64"));
    let read = |path: &Value| {
        let path = std::path::Path::new(path.as_str().unwrap());
        assert!(path.is_absolute());
        fs::read(path).unwrap()
    };
    let original = read(&images[0]["path"]);
    assert_eq!(original, read(&images[1]["original_path"]));
    let marked = read(&images[1]["path"]);
    assert_ne!(original, marked);
    for (index, version, expected) in [
        (0, "original", &original),
        (0, "marked", &original),
        (1, "original", &original),
        (1, "marked", &marked),
    ] {
        let mut response = Server::agent()
            .get(format!("{}api/image/1/{index}/{version}", server.url))
            .call()
            .unwrap();
        assert_eq!(response.status(), 200);
        assert_eq!(response.headers()["content-type"], "image/png");
        assert_eq!(&response.body_mut().read_to_vec().unwrap(), expected);
    }
    let verify = || {
        let ask = env.result("images", &["--ask", "1"]);
        assert_eq!(ask["images"], *images);
        assert_eq!(ask, env.result("images", &[])["rounds"][0]["asks"][0]);
        assert_eq!(marked, read(&images[1]["path"]));
    };
    verify();
    assert!(env.run(&["stop", "images"], "").status.success());
    server.finish();
    verify();
    let _restarted = env.start("images", &[]);
    assert_eq!(event, wait());
    verify();
}

#[test]
fn failed_state_write_discards_all_attachments_and_allows_retry() {
    let env = Env::new();
    let server = env.start("images", &[]);
    assert!(
        env.run(&["round", "images"], &first_round())
            .status
            .success()
    );
    let state = env.state_file("images");
    let request = json!({"question":"q1","text":"","images":[image("A"),image("B")]});
    let before = server.view()["topic"].take();
    let blocked = block_state_writes(&state);
    assert_eq!(server.post("ask", &request).status(), 500);
    assert_eq!(server.view()["topic"], before);
    let images = state.parent().unwrap().join("images");
    assert!(!images.exists() || fs::read_dir(images).unwrap().next().is_none());
    drop(blocked);
    assert_eq!(server.post("ask", &request).status(), 200);
    assert_eq!(server.view()["topic"]["events"][0]["ask"], 1);
}

#[test]
fn invalid_attachment_rejects_the_entire_ask() {
    let env = Env::new();
    let server = env.start("images", &[]);
    assert!(
        env.run(&["round", "images"], &first_round())
            .status
            .success()
    );
    for data in [
        "https://example.invalid",
        "data:image/png;base64,AAAA",
        &image("B")["data"].as_str().unwrap().replace("png", "jpeg"),
    ] {
        let mut b = image("B");
        b["data"] = json!(data);
        let mut response = server.post(
            "ask",
            &json!({"question":"q1","text":"why","images":[image("A"),b]}),
        );
        assert_eq!(response.status(), 422);
        assert!(response.body_mut().read_to_string().unwrap().contains("B"));
    }
    assert_eq!(server.view()["topic"]["events"], json!([]));
    assert_eq!(server.view()["topic"]["rounds"][0]["asks"], json!([]));
}
