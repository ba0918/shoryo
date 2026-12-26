//! Every input example in the shoryo skill's references is accepted, and the documented
//! output matches what `wait` prints.

use serde_json::{Value, json};

use crate::harness::{Env, Server, events, first_round, text};

/// The fenced blocks of `info` (for example "json round") in the skill's reference files.
fn skill_examples(info: &str) -> Vec<String> {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("skills/shoryo/references");
    let mut files: Vec<_> = std::fs::read_dir(&dir)
        .expect("the skill's references exist")
        .map(|entry| entry.expect("the entry can be read").path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "md"))
        .collect();
    files.sort();
    let fence = format!("```{info}\n");
    let mut blocks = Vec::new();
    for file in files {
        let text = std::fs::read_to_string(&file).expect("the reference can be read");
        let mut rest = text.as_str();
        while let Some(start) = rest.find(&fence) {
            let body = &rest[start + fence.len()..];
            let end = body.find("```").expect("every fence is closed");
            blocks.push(body[..end].to_string());
            rest = &body[end..];
        }
    }
    blocks
}

fn shapes(events: &[Value]) -> Vec<(String, Vec<String>)> {
    let mut shapes: Vec<(String, Vec<String>)> = events
        .iter()
        .map(|event| {
            let object = event.as_object().expect("an event is an object");
            let mut keys: Vec<String> = object.keys().cloned().collect();
            keys.sort();
            (event["kind"].as_str().unwrap_or_default().to_string(), keys)
        })
        .collect();
    shapes.sort();
    shapes.dedup();
    shapes
}

#[test]
fn group_changes_survive_restart_without_rewriting_previous_rounds() {
    let env = Env::new();
    let server = env.start("groups", &[]);
    let rounds = skill_examples("json round");
    let send = |body: &str| {
        let output = env.run(&["round", "groups"], body);
        assert!(output.status.success(), "{}", text(&output));
        choose_where_nothing_is_chosen(&server);
        server.submit();
    };
    let mut definitions = json!({});
    let mut assignments = json!({});
    let mut check_round = |body: &str, args: &[&str]| {
        let input: Value = serde_json::from_str(body).unwrap();
        for group in input["groups"].as_array().unwrap() {
            definitions[group["id"].as_str().unwrap()] = group.clone();
        }
        for question in input["questions"].as_array().unwrap() {
            if let Some(group) = question.get("group") {
                assignments[question["id"].as_str().unwrap()] = group.clone();
            }
        }
        if let Some(changes) = input["question_groups"].as_object() {
            assignments.as_object_mut().unwrap().extend(changes.clone());
        }
        send(body);
        let result = env.result("groups", args);
        let actual = result["groups"].as_array().unwrap();
        let expected = definitions.as_object().unwrap();
        assert_eq!(actual.len(), expected.len());
        for (id, group) in expected {
            assert_eq!(actual.iter().find(|g| g["id"] == *id), Some(group));
        }
        assert_eq!(result["question_groups"], assignments);
        result
    };
    let first = check_round(&rounds[0], &["--round", "1"]);
    let current = check_round(&rounds[1], &["--current"]);
    let child = definitions
        .as_object()
        .unwrap()
        .values()
        .find(|g| g.get("parent").is_some())
        .unwrap();
    let question = assignments.as_object().unwrap().keys().next().unwrap();
    let file = env.state_file("groups");
    let before = std::fs::read(&file).unwrap();
    for change in [
        json!({"groups":[{"id":child["parent"],"title":"New","parent":child["id"]}]}),
        json!({"question_groups":{(question):"missing"}}),
    ] {
        let mut input = change;
        input["subject"] = json!("Invalid");
        assert!(
            !env.run(&["round", "groups"], &input.to_string())
                .status
                .success()
        );
        assert_eq!(std::fs::read(&file).unwrap(), before);
    }
    drop(server);
    let _restarted = env.start("groups", &[]);
    assert_eq!(env.result("groups", &["--current"]), current);
    assert_eq!(env.result("groups", &["--round", "1"]), first);
}

#[test]
fn failed_flow_examples_recover_the_original_and_apply_the_documented_split() {
    let env = Env::new();
    let server = env.start("layout", &[]);
    let reply = skill_examples("json reply")
        .into_iter()
        .find(|s| s.contains("main_path"))
        .expect("automatic flow example");
    let original = serde_json::from_str::<Value>(&reply).unwrap()["parts"][0].clone();
    let mut round: Value = serde_json::from_str(&first_round()).unwrap();
    round["questions"][0]["background"] = json!([original]);
    assert!(
        env.run(&["round", "layout"], &round.to_string())
            .status
            .success()
    );
    let example: Value = serde_json::from_str(&skill_examples("json layout-event")[0]).unwrap();
    let mut report = example["events"][0].clone();
    report.as_object_mut().unwrap().remove("id");
    report.as_object_mut().unwrap().remove("kind");
    assert_eq!(server.post("layout-failed", &report).status().as_u16(), 200);
    let batch = events(&env.run(&["wait", "layout", "--timeout", "0"], ""));
    assert_eq!(batch, example["events"].as_array().unwrap().clone());
    assert_eq!(
        env.result("layout", &["--layout", "1"])["original"],
        original
    );
    for proposal in skill_examples("json relayout") {
        let out = env.run(&["relayout", "layout", "1"], &proposal);
        assert!(out.status.success(), "{}", text(&out));
        assert!(out.stdout.is_empty());
    }
    assert_eq!(env.result("layout", &["--layout", "1"])["corrected"], true);
    assert_eq!(server.submit(), 200);
    assert_eq!(env.run(&["end", "layout"], "").status.code(), Some(1));
    env.run(&["wait", "layout", "--ack", "1", "--timeout", "0"], "");
    assert!(env.run(&["end", "layout"], "").status.success());
}
#[test]
fn skill_examples_are_accepted() {
    let rounds = skill_examples("json round");
    let replies = skill_examples("json reply");
    let diagrams = skill_examples("text diagram");
    let outputs = skill_examples("json output");
    assert!(
        rounds.len() >= 3 && !replies.is_empty() && !diagrams.is_empty() && !outputs.is_empty()
    );
    let env = Env::new();
    let server = env.start("examples", &[]);

    let mut seen: Vec<Value> = Vec::new();
    for (index, round) in rounds.iter().enumerate() {
        let output = env.run(&["round", "examples"], round);
        assert!(
            output.status.success(),
            "round example {}: {}",
            index + 1,
            text(&output)
        );
        if index == 0 {
            server.operate(json!({ "op": "ask", "question": "q1", "text": "Explain more" }));
            server.operate(json!({ "op": "swap_class", "question": "q2" }));
        }
        if index == 1 {
            server.operate(json!({ "op": "ask", "question": "q3", "text": "Show me" }));
            server.operate(json!({ "op": "request_review", "decision": "d1" }));
            server.operate(json!({ "op": "stop_review", "decision": "d1" }));
            server.operate(json!({ "op": "request_review", "decision": "d2" }));
        }
        choose_where_nothing_is_chosen(&server);
        server.submit();
        // Acknowledge what was received, as the skill tells the agent to.
        let ack: Vec<String> = seen.iter().map(|event| event["id"].to_string()).collect();
        let mut args = vec!["wait", "examples", "--timeout", "1"];
        let joined = ack.join(",");
        if !ack.is_empty() {
            args.extend(["--ack", joined.as_str()]);
        }
        seen.extend(events(&env.run(&args, "")));
    }
    let reply_server = env.start("reply-examples", &[]);
    let output = env.run(&["round", "reply-examples"], &first_round());
    assert!(output.status.success(), "{}", text(&output));
    for reply in &replies {
        let id = fresh_example_ask(&reply_server);
        let output = env.run(&["reply", "reply-examples", &id.to_string()], reply);
        assert!(output.status.success(), "reply example: {}", text(&output));
    }
    for diagram in &diagrams {
        let id = fresh_example_ask(&reply_server);
        let reply = json!({ "parts": [{"type":"diagram","title":"Diagram example","role":"example","source":diagram}] }).to_string();
        let output = env.run(&["reply", "reply-examples", &id.to_string()], &reply);
        assert!(
            output.status.success(),
            "diagram example: {}",
            text(&output)
        );
    }

    let actual = shapes(&seen);
    for output in &outputs {
        let documented: Value = serde_json::from_str(output).expect("the output example is JSON");
        let documented = shapes(documented["events"].as_array().expect("it lists events"));
        assert_eq!(
            documented, actual,
            "the documented events differ from what wait prints"
        );
    }
}

/// Chooses the first option of every question that starts with none chosen, as the person
/// must before stamping it.
fn choose_where_nothing_is_chosen(server: &Server) {
    let view = server.view();
    let round = view["topic"]["rounds"]
        .as_array()
        .and_then(|rounds| rounds.last())
        .expect("a round was sent");
    for question in round["questions"]
        .as_array()
        .expect("a round lists questions")
    {
        if question["answer"]["selected"].is_null() {
            let status = server.operate(json!({
                "op": "choose", "question": question["id"], "option": 0
            }));
            assert_eq!(status, 200);
        }
    }
}

fn fresh_example_ask(server: &Server) -> u64 {
    assert_eq!(
        server.operate(json!({"op":"ask","question":"q1","text":"Explain this example"})),
        200
    );
    server.view()["topic"]["rounds"]
        .as_array()
        .expect("the view contains rounds")
        .iter()
        .flat_map(|round| round["asks"].as_array().expect("each round contains asks"))
        .map(|ask| ask["id"].as_u64().expect("ask IDs are unsigned integers"))
        .max()
        .expect("the fresh example ask exists")
}
