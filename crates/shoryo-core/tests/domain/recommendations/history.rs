use super::*;

#[test]
fn a_stored_answer_stamped_with_no_option_chosen_is_refused_on_load() {
    let mut topic = with_inference_made_human(vec![question("q1", &[])], "q1");
    topic.rounds[0].questions[0].answer.stamp = Some(Stamp::Person);
    let error = Topic::from_json(&topic.to_json()).unwrap_err();
    assert!(matches!(
        error,
        shoryo_core::LoadError::Answer(OperationRefusal::NoChoice { .. })
    ));
}

#[test]
fn stored_human_question_resting_on_inference_only_loads() {
    let mut topic = with_inference_made_human(vec![question("q1", &[])], "q1");
    choose(&mut topic, "q1", 0);
    submit_current(&mut topic).unwrap();

    let loaded = Topic::from_json(&topic.to_json()).expect("the state loads");

    let question = &loaded.rounds[0].questions[0];
    assert_eq!(question.class, Class::Human);
    let kind = question
        .recommendation_basis
        .as_ref()
        .map(|basis| basis.kind);
    assert_eq!(kind, Some(BasisKind::Inference));
}

#[test]
fn state_written_before_bases_existed_loads_with_its_numeric_selection() {
    let mut topic = topic_with(vec![question("q1", &[])]);
    submit_current(&mut topic).unwrap();
    let mut stored: Value = serde_json::from_str(&topic.to_json()).unwrap();
    let question = &mut stored["rounds"][0]["questions"][0];
    let object = question.as_object_mut().unwrap();
    object.remove("recommendation_basis");
    object.remove("no_recommendation");
    question["answer"]["selected"] = json!(1);
    stored["events"][0]["answers"][0]["choice"] = json!(1);

    let loaded = Topic::from_json(&stored.to_string()).expect("the old state loads");

    let question = &loaded.rounds[0].questions[0];
    assert_eq!(question.answer.selected, Some(1));
    assert_eq!(question.recommendation_basis, None);
    assert_eq!(question.no_recommendation, None);
}

#[test]
fn result_of_an_answer_says_what_the_recommendation_rested_on_or_why_there_was_none() {
    let mut topic = stored_provisional(
        &topic_with(vec![question("q1", &[]), without_recommendation("q2")]),
        "q1",
        Some(inference_basis()),
    );
    choose(&mut topic, "q2", 1);
    submit_current(&mut topic).unwrap();
    let read = |id: &str| -> Value {
        let selection = shoryo_core::ResultSelection::Answer { id: q(id) };
        serde_json::from_str(&topic.selected_result(&selection).unwrap()).unwrap()
    };

    let first = read("q1");
    let second = read("q2");

    assert_eq!(first["recommendation_basis"]["kind"], "inference");
    assert!(first.get("no_recommendation").is_none());
    assert_eq!(
        second["no_recommendation"]["verify"],
        "Time both on the sample data."
    );
    assert!(second.get("recommendation_basis").is_none());
    assert_eq!(second["selected_option"]["text"], "B");
}

#[test]
fn a_question_the_person_made_provisional_and_deferred_is_asked_again_as_human_only() {
    let mut topic = topic_with(vec![question("q1", &[])]);
    swap(&mut topic, "q1");
    topic
        .apply(
            Operation::Defer {
                question: q("q1"),
                deferred: true,
            },
            any_time(),
        )
        .unwrap();
    submit_current(&mut topic).unwrap();
    let mut again = question("q2", &[]);
    again["reasks"] = json!("q1");
    let mut as_provisional = again.clone();
    as_provisional["class"] = json!("provisional");

    let refused = topic.clone().apply_round(round(
        json!({ "subject": "Again", "questions": [as_provisional] }),
    ));
    let accepted = topic.apply_round(round(json!({ "subject": "Again", "questions": [again] })));

    assert_eq!(
        refused,
        Err(RoundRefusal::ProvisionalQuestion { question: q("q2") })
    );
    assert_eq!(accepted, Ok(2));
}

#[test]
fn a_provisional_answer_in_a_sent_round_of_a_stored_topic_loads_and_reads_back() {
    let mut topic = topic_with(vec![question("q1", &[])]);
    submit_current(&mut topic).unwrap();
    // As an earlier version stored a provisional question the agent sent, pre-approved and sent.
    let mut state: Value = serde_json::from_str(&topic.to_json()).unwrap();
    let stored = &mut state["rounds"][0]["questions"][0];
    stored["class"] = json!("provisional");
    stored["answer"]["stamp"] = json!("pre_approved");
    stored["answer"]["stamped_at"] = Value::Null;
    stored
        .as_object_mut()
        .unwrap()
        .remove("recommendation_basis");
    let sent = &mut state["events"][0]["answers"][0];
    sent["class"] = json!("provisional");
    sent["stamp"] = json!("pre_approved");

    let loaded = Topic::from_json(&state.to_string()).expect("the stored topic loads");
    let selection = shoryo_core::ResultSelection::Answer { id: q("q1") };
    let receipt: Value =
        serde_json::from_str(&loaded.selected_result(&selection).unwrap()).unwrap();

    assert_eq!(receipt["answer"]["class"], "provisional");
    assert_eq!(receipt["answer"]["stamp"], "pre_approved");
    assert_eq!(receipt["answer"]["choice"], 0);
    assert!(receipt.get("recommendation_basis").is_none());
}
