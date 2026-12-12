use serde_json::json;
use shoryo_core::{
    DecisionContent, DecisionId, InReview, QuestionId, RoundInput, RoundRefusal, Topic,
};

use crate::common::{decision, option, question, round, submit_current};

fn first_round() -> RoundInput {
    round(json!({
        "title": "Data store",
        "original_request": "Where should the data live?",
        "subject": "Storage",
        "questions": [question("q1", &[])],
    }))
}

#[test]
fn inconsistent_group_updates_leave_the_whole_topic_untouched() {
    let mut topic = topic_with_submitted_round();
    let mut q = question("new", &[]);
    q["group"] = json!("missing");
    let group = |id: &str| shoryo_core::GroupId(id.into());
    for (mut bad, reason) in [
        (
            json!({"groups":[{"id":" ","title":"A"}]}),
            RoundRefusal::BlankGroup,
        ),
        (
            json!({"groups":[{"id":"a","title":" "}]}),
            RoundRefusal::BlankGroup,
        ),
        (
            json!({"groups":[{"id":"a","title":"A"},{"id":"a","title":"B"}]}),
            RoundRefusal::DuplicateGroup(group("a")),
        ),
        (
            json!({"groups":[{"id":"a","title":"A","parent":"a"}]}),
            RoundRefusal::GroupCycle(group("a")),
        ),
        (
            json!({"groups":[{"id":"a","title":"A","parent":"x"}]}),
            RoundRefusal::UnknownGroup(group("x")),
        ),
        (
            json!({"questions":[q]}),
            RoundRefusal::UnknownGroup(group("missing")),
        ),
        (
            json!({"groups":[{"id":"a","title":"A"}],"questions":[question("new",&[])],"question_groups":{"new":"a"}}),
            RoundRefusal::UnknownPastQuestion(QuestionId::new("new")),
        ),
    ] {
        bad["subject"] = json!("Update");
        bad["title"] = json!("Replaced");
        let before = topic.clone();
        let error = topic.apply_round(round(bad)).unwrap_err();
        assert_eq!(error, reason);
        assert!(!error.to_string().trim().is_empty());
        assert_eq!(topic, before);
    }
}

/// A topic whose first round is sent, with decision d1 decided by q1.
fn topic_with_submitted_round() -> Topic {
    let mut topic = Topic::new("", "");
    topic
        .apply_round(first_round())
        .expect("the first round is valid");
    submit_current(&mut topic).expect("the first round can be sent");
    topic
        .apply_round(round(json!({
            "subject": "Format",
            "questions": [question("q2", &["d1"])],
            "records": { "decisions": [decision("d1", "q1", "One file")] },
        })))
        .expect("the second round is valid");
    submit_current(&mut topic).expect("the second round can be sent");
    topic
}

#[test]
fn round_with_two_recommended_options_is_refused() {
    let mut topic = Topic::new("", "");
    let mut q = question("q1", &[]);
    q["options"] = json!([option("A", true), option("B", true)]);

    let refusal = topic
        .apply_round(round(json!({ "subject": "S", "questions": [q] })))
        .unwrap_err();

    assert_eq!(
        refusal,
        RoundRefusal::RecommendedCount {
            question: QuestionId::new("q1"),
            count: 2
        }
    );
    assert!(topic.rounds.is_empty());
}

#[test]
fn round_with_option_lacking_consequence_is_refused() {
    let mut topic = Topic::new("", "");
    let mut q = question("q1", &[]);
    q["options"][1]["consequence"] = json!("");

    let refusal = topic
        .apply_round(round(json!({ "subject": "S", "questions": [q] })))
        .unwrap_err();

    assert_eq!(
        refusal,
        RoundRefusal::MissingConsequence {
            question: QuestionId::new("q1"),
            option: 1
        }
    );
}

#[test]
fn round_naming_unknown_decision_is_refused() {
    let mut topic = topic_with_submitted_round();

    let refusal = topic
        .apply_round(round(json!({
            "subject": "S",
            "questions": [question("q3", &["d1", "d9"])],
        })))
        .unwrap_err();

    assert_eq!(
        refusal,
        RoundRefusal::UnknownPremise {
            question: QuestionId::new("q3"),
            decision: DecisionId::new("d9")
        }
    );
}

#[test]
fn round_may_rest_on_a_decision_it_introduces() {
    let mut topic = topic_with_submitted_round();

    let applied = topic.apply_round(round(json!({
        "subject": "S",
        "questions": [question("q3", &["d2"])],
        "records": { "decisions": [decision("d2", "q2", "Pretty JSON")] },
    })));

    assert!(applied.is_ok());
}

#[test]
fn round_reusing_a_question_id_is_refused() {
    let mut topic = topic_with_submitted_round();

    let refusal = topic
        .apply_round(round(json!({
            "subject": "S",
            "questions": [question("q1", &[])],
        })))
        .unwrap_err();

    assert_eq!(
        refusal,
        RoundRefusal::QuestionIdReused {
            question: QuestionId::new("q1")
        }
    );
}

#[test]
fn round_before_previous_is_submitted_is_refused() {
    let mut topic = Topic::new("", "");
    topic.apply_round(first_round()).unwrap();

    let refusal = topic
        .apply_round(round(json!({
            "subject": "S",
            "questions": [question("q2", &[])],
        })))
        .unwrap_err();

    assert_eq!(
        refusal,
        RoundRefusal::PreviousRoundNotSubmitted { round: 1 }
    );
    assert_eq!(topic.rounds.len(), 1);
}

#[test]
fn round_keeps_in_review_marks_set_on_the_screen() {
    let mut topic = topic_with_submitted_round();
    topic.records.in_review.push(InReview {
        decision: DecisionId::new("d1"),
        since_round: 2,
    });

    topic
        .apply_round(round(json!({
            "subject": "S",
            "questions": [question("q3", &[])],
            "records": { "in_review": [] },
        })))
        .unwrap();

    assert_eq!(
        topic.records.in_review,
        vec![InReview {
            decision: DecisionId::new("d1"),
            since_round: 2
        }]
    );
}

#[test]
fn review_conclusion_unchanged_clears_in_review() {
    let mut topic = topic_with_submitted_round();
    topic.records.in_review.push(InReview {
        decision: DecisionId::new("d1"),
        since_round: 2,
    });

    topic
        .apply_round(round(json!({
            "subject": "S",
            "questions": [question("q3", &[])],
            "review_conclusions": [{ "decision": "d1", "outcome": "unchanged" }],
        })))
        .unwrap();

    assert!(topic.records.in_review.is_empty());
}

#[test]
fn review_conclusion_changed_records_revision() {
    let mut topic = topic_with_submitted_round();
    topic.records.in_review.push(InReview {
        decision: DecisionId::new("d1"),
        since_round: 2,
    });

    topic
        .apply_round(round(json!({
            "subject": "S",
            "questions": [question("q3", &[])],
            "records": { "decisions": [decision("d1", "q1", "Two files")] },
            "review_conclusions": [{ "decision": "d1", "outcome": "changed" }],
        })))
        .unwrap();

    let revision = &topic.records.revisions[0];
    assert_eq!(revision.decision, DecisionId::new("d1"));
    assert_eq!(revision.round, 3);
    assert_eq!(
        revision.before,
        DecisionContent {
            name: "One file".into(),
            text: "One file, in full.".into()
        }
    );
    assert_eq!(revision.after.name, "Two files");
    assert!(topic.records.in_review.is_empty());
}

#[test]
fn round_after_end_reopens_topic() {
    let mut topic = topic_with_submitted_round();
    topic.end().unwrap();

    topic
        .apply_round(round(json!({
            "subject": "Review",
            "review": true,
            "questions": [question("q3", &[])],
        })))
        .unwrap();

    assert!(!topic.ended);
    assert_eq!(topic.rounds.len(), 3);
}

#[test]
fn round_replaces_the_records_it_carries() {
    let mut topic = topic_with_submitted_round();
    topic.records.not_building = vec!["A mobile app".into()];

    topic
        .apply_round(round(json!({
            "subject": "S",
            "questions": [question("q3", &[])],
            "records": {
                "not_building": ["A web service"],
                "decisions": [decision("d2", "q2", "Pretty JSON")],
            },
        })))
        .unwrap();

    assert_eq!(
        topic.records.not_building,
        vec!["A web service".to_string()]
    );
    let names: Vec<&str> = topic
        .records
        .decisions
        .iter()
        .map(|d| d.current().name.as_str())
        .collect();
    assert_eq!(names, ["One file", "Pretty JSON"]);
}

#[test]
fn fix_that_changed_a_decision_keeps_its_before_and_after() {
    let mut topic = topic_with_submitted_round();

    topic
        .apply_round(round(json!({
            "subject": "Review",
            "review": true,
            "fixes": [{ "text": "Named the file format", "decision": "d1" }],
            "records": { "decisions": [decision("d1", "q1", "One JSON file")] },
        })))
        .unwrap();

    let change = topic.rounds[2].fixes[0].change.as_ref().unwrap();
    assert_eq!(change.before.as_ref().unwrap().name, "One file");
    assert_eq!(change.after.name, "One JSON file");
}

#[test]
fn fixes_use_the_final_content_of_each_changed_decision_in_input_order() {
    let mut topic = topic_with_submitted_round();
    topic
        .apply_round(round(json!({
            "subject":"Review", "review":true,
            "records":{"decisions":[
                decision("d2","q2","Draft"),
                decision("d1","q1","One file"),
                decision("d2","q2","Final"),
                decision("d2","q2","Final")
            ]},
            "fixes":[
                {"text":"No change","decision":"d1"},
                {"text":"Settled format","decision":"d2"}
            ]
        })))
        .unwrap();
    assert_eq!(topic.records.decisions.len(), 2);
    assert_eq!(topic.records.revisions.len(), 1);
    assert_eq!(topic.records.revisions[0].before.name, "Draft");
    let fixes = &topic.rounds[2].fixes;
    assert!(fixes[0].change.is_none());
    let change = fixes[1].change.as_ref().unwrap();
    assert!(change.before.is_none());
    assert_eq!(change.after.name, "Final");
}

#[test]
fn unknown_field_in_a_nested_object_is_refused() {
    let mut misspelt_option = question("q1", &[]);
    misspelt_option["options"][0]["recomended"] = json!(true);
    let nested = [
        json!({ "subject": "S", "questions": [misspelt_option] }),
        json!({ "subject": "S", "records": { "undecided": [{ "text": "T", "decider": "me", "by": "x" }] } }),
        json!({ "subject": "S", "records": { "delegated": [{ "text": "T", "reason": "R", "why": "x" }] } }),
        json!({ "subject": "S", "records": { "rejected": [{ "text": "T", "reason": "R", "question": "q1", "round": 1 }] } }),
        json!({ "subject": "S", "review_conclusions": [{ "decision": "d1", "outcome": "unchanged", "note": "x" }] }),
    ];

    for body in nested {
        assert!(
            RoundInput::from_json(&body.to_string()).is_err(),
            "accepted {body}"
        );
    }
}

#[test]
fn round_keeps_the_picture_and_records_it_was_applied_with() {
    let mut topic = topic_with_submitted_round();
    topic
        .apply_round(round(json!({
            "subject": "Result",
            "finished_picture": "a = One file",
            "records": {
                "not_building": ["A web service"],
                "undecided": [{ "text": "Backups", "decider": "The person" }],
                "delegated": [{ "text": "File name", "reason": "Any works" }],
                "rejected": [{ "text": "SQLite", "reason": "Too much", "question": "q1" }],
            },
        })))
        .unwrap();
    submit_current(&mut topic).unwrap();

    topic
        .apply_round(round(json!({
            "subject": "After review",
            "finished_picture": "b = Two files",
            "records": { "undecided": [] },
        })))
        .unwrap();

    let result = &topic.rounds[2];
    assert_eq!(result.finished_picture.as_deref(), Some("a = One file"));
    assert_eq!(result.records.undecided.len(), 1);
    let next = &topic.rounds[3];
    assert_eq!(next.finished_picture.as_deref(), Some("b = Two files"));
    assert!(next.records.undecided.is_empty());
    assert_eq!(next.records.not_building, ["A web service"]);
    assert_eq!(next.records.delegated, result.records.delegated);
    assert_eq!(next.records.rejected, result.records.rejected);
}

#[test]
fn refusing_duplicate_questions_does_not_partially_apply_metadata_or_records() {
    let mut topic = topic_with_submitted_round();
    let before = topic.clone();
    let refused = topic.apply_round(round(json!({
        "title":"Changed", "original_request":"Changed", "finished_picture":"Changed",
        "subject":"Next", "questions":[question("q3", &[]), question("q3", &[])],
        "records":{"decisions":[decision("d1", "q1", "Changed")], "not_building":["Changed"]},
    })));
    assert_eq!(
        refused,
        Err(RoundRefusal::QuestionIdReused {
            question: QuestionId::new("q3")
        })
    );
    assert_eq!(topic, before);
}

#[test]
fn delegated_point_without_grounds_is_refused() {
    let mut topic = topic_with_submitted_round();
    let before = topic.clone();
    let refused = topic.apply_round(round(json!({
        "subject": "Next",
        "records": { "delegated": [
            { "text": "The file name", "reason": "Every name keeps the same behaviour." },
            { "text": "The JSON field order", "reason": " \n" },
        ] },
    })));
    assert_eq!(
        refused,
        Err(RoundRefusal::DelegatedWithoutReason { index: 1 })
    );
    assert_eq!(topic, before);
}
