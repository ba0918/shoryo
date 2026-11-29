//! What a recommendation rests on, and questions asked without one: the checks a round
//! passes, the answer each question starts with, and what stamping and swapping allow.

use serde_json::{Value, json};
use shoryo_core::{
    Answer, BasisKind, Class, Operation, OperationRefusal, QuestionId, RoundRefusal, Stamp, Topic,
};

use crate::common::{any_time, option, question, round, submit_current};

fn q(id: &str) -> QuestionId {
    QuestionId::new(id)
}

fn without_recommendation(id: &str) -> Value {
    let mut value = question(id, &[]);
    value["options"] = json!([option("A", false), option("B", false)]);
    value
        .as_object_mut()
        .expect("a question is an object")
        .remove("recommendation_basis");
    value["no_recommendation"] = json!({
        "reason": "Nothing was measured yet.",
        "verify": "Time both on the sample data.",
    });
    value
}

fn inference_basis() -> Value {
    json!({ "kind": "inference", "note": "Reasoned from how similar tools work." })
}

/// A question the agent writes as provisional, resting on inference only: refused today.
fn inference(id: &str) -> Value {
    let mut value = provisional(id);
    value["recommendation_basis"] = inference_basis();
    value
}

/// A question the agent writes as provisional: refused today.
fn provisional(id: &str) -> Value {
    let mut value = question(id, &[]);
    value["class"] = json!("provisional");
    value
}

fn swap(topic: &mut Topic, id: &str) {
    topic
        .apply(Operation::SwapClass { question: q(id) }, any_time())
        .expect("the question can change class");
}

fn refusal_of(question: Value) -> RoundRefusal {
    let mut topic = Topic::new("Original", "Keep this");
    let before = topic.clone();
    let refusal = topic
        .apply_round(round(json!({ "subject": "S", "questions": [question] })))
        .expect_err("the round is refused");
    assert_eq!(topic, before, "a refused round leaves the topic as it was");
    refusal
}

/// A topic on one round holding `questions`, sent as the agent sends them.
fn topic_with(questions: Vec<Value>) -> Topic {
    let mut topic = Topic::new("", "");
    topic
        .apply_round(round(json!({ "subject": "S", "questions": questions })))
        .expect("the round is valid");
    topic
}

/// `topic` with its unsent question `id` turned into a provisional question resting on
/// `basis` (none when `None`), as an earlier version stored one the agent sent: its first
/// option recommended, selected and pre-approved. The current commands cannot produce this.
fn stored_provisional(topic: &Topic, id: &str, basis: Option<Value>) -> Topic {
    let mut state: Value = serde_json::from_str(&topic.to_json()).expect("the state is JSON");
    let question = state["rounds"][0]["questions"]
        .as_array_mut()
        .expect("a round lists questions")
        .iter_mut()
        .find(|question| question["id"] == id)
        .expect("the question is in the first round");
    question["class"] = json!("provisional");
    question["answer"]["selected"] = json!(0);
    question["answer"]["stamp"] = json!("pre_approved");
    let object = question.as_object_mut().expect("a question is an object");
    match basis {
        Some(basis) => object.insert("recommendation_basis".into(), basis),
        None => object.remove("recommendation_basis"),
    };
    Topic::from_json(&state.to_string()).expect("the stored state loads")
}

/// A topic whose `id`, among `questions`, is stored provisional resting on inference only and
/// then made human by the person.
fn with_inference_made_human(questions: Vec<Value>, id: &str) -> Topic {
    let mut topic = stored_provisional(&topic_with(questions), id, Some(inference_basis()));
    swap(&mut topic, id);
    topic
}

fn answer<'a>(topic: &'a Topic, id: &str) -> &'a Answer {
    &topic
        .current_round()
        .expect("the topic has a round")
        .questions
        .iter()
        .find(|question| question.id == q(id))
        .expect("the question is in the current round")
        .answer
}

fn press(topic: &mut Topic, id: &str) -> Result<(), OperationRefusal> {
    topic.apply(
        Operation::Stamp {
            question: q(id),
            stamped: true,
        },
        any_time(),
    )
}

#[test]
fn human_question_without_a_recommendation_needs_a_reason_and_a_way_to_verify() {
    let mut missing = without_recommendation("q1");
    missing
        .as_object_mut()
        .expect("a question is an object")
        .remove("no_recommendation");
    let mut blank_reason = without_recommendation("q1");
    blank_reason["no_recommendation"]["reason"] = json!("  ");
    let mut blank_verify = without_recommendation("q1");
    blank_verify["no_recommendation"]["verify"] = json!("\n");

    for refused in [missing, blank_reason, blank_verify] {
        assert_eq!(
            refusal_of(refused),
            RoundRefusal::MissingNoRecommendation { question: q("q1") }
        );
    }
}

#[test]
fn human_question_without_a_recommendation_is_accepted_with_no_recommendation() {
    let topic = topic_with(vec![without_recommendation("q1")]);
    let stored = &topic.current_round().unwrap().questions[0];
    let reason = stored.no_recommendation.as_ref().map(|n| n.reason.as_str());
    assert_eq!(reason, Some("Nothing was measured yet."));
}

#[test]
fn a_basis_without_a_recommendation_is_refused() {
    let mut value = without_recommendation("q1");
    value["recommendation_basis"] = json!({ "kind": "observed", "note": "Read it." });
    assert_eq!(
        refusal_of(value),
        RoundRefusal::BasisWithoutRecommendation { question: q("q1") }
    );
}

#[test]
fn human_question_with_a_recommendation_needs_a_basis_with_a_note() {
    let mut missing = question("q1", &[]);
    missing
        .as_object_mut()
        .expect("a question is an object")
        .remove("recommendation_basis");
    let mut blank = question("q1", &[]);
    blank["recommendation_basis"]["note"] = json!(" ");

    assert_eq!(
        refusal_of(missing),
        RoundRefusal::MissingRecommendationBasis { question: q("q1") }
    );
    assert_eq!(
        refusal_of(blank),
        RoundRefusal::MissingRecommendationBasis { question: q("q1") }
    );
}

#[test]
fn a_recommendation_and_no_recommendation_together_are_refused() {
    let mut value = question("q1", &[]);
    value["no_recommendation"] = json!({ "reason": "Unsure.", "verify": "Measure it." });
    assert_eq!(
        refusal_of(value),
        RoundRefusal::NoRecommendationWithRecommendation { question: q("q1") }
    );
}

#[test]
fn a_basis_kind_other_than_observed_or_inference_is_not_a_valid_round() {
    let mut value = question("q1", &[]);
    value["recommendation_basis"]["kind"] = json!("guess");
    let body = json!({ "subject": "S", "questions": [value] }).to_string();
    assert!(shoryo_core::RoundInput::from_json(&body).is_err());
}

#[test]
fn a_provisional_question_from_the_agent_is_refused_whatever_it_rests_on() {
    let mut none = provisional("q1");
    none["options"] = json!([option("A", false), option("B", false)]);
    for value in [provisional("q1"), inference("q1"), none] {
        assert_eq!(
            refusal_of(value),
            RoundRefusal::ProvisionalQuestion { question: q("q1") }
        );
    }
}

#[test]
fn human_question_with_an_inference_only_recommendation_is_refused() {
    let mut value = question("q1", &[]);
    value["recommendation_basis"] =
        json!({ "kind": "inference", "note": "Reasoned from how similar tools work." });
    assert_eq!(
        refusal_of(value),
        RoundRefusal::InferenceOnHumanQuestion { question: q("q1") }
    );
}

#[test]
fn initial_answer_selects_the_observed_recommendation_and_nothing_without_one() {
    let topic = topic_with(vec![question("q1", &[]), without_recommendation("q3")]);

    let started: Vec<_> = ["q1", "q3"]
        .iter()
        .map(|id| (answer(&topic, id).selected, answer(&topic, id).stamp))
        .collect();
    assert_eq!(started, [(Some(0), None), (None, None)]);
}

#[test]
fn a_question_the_person_makes_provisional_starts_on_its_recommendation_pre_approved() {
    let mut topic = topic_with(vec![question("q1", &[])]);
    swap(&mut topic, "q1");
    assert_eq!(answer(&topic, "q1").selected, Some(0));
    assert_eq!(answer(&topic, "q1").stamp, Some(Stamp::PreApproved));
}

#[test]
fn making_an_inference_only_provisional_question_human_clears_its_selection_and_stamp() {
    let topic = with_inference_made_human(vec![question("q1", &[])], "q1");
    let made_human = &topic.current_round().unwrap().questions[0];
    assert_eq!(made_human.class, Class::Human);
    assert_eq!(made_human.answer.selected, None);
    assert_eq!(made_human.answer.stamp, None);
}

fn choose(topic: &mut Topic, id: &str, option: usize) {
    topic
        .apply(
            Operation::Choose {
                question: q(id),
                option,
            },
            any_time(),
        )
        .expect("the option exists");
}

#[test]
fn making_a_provisional_question_without_a_basis_human_clears_its_recommendation() {
    let mut topic = stored_provisional(&topic_with(vec![question("q1", &[])]), "q1", None);
    swap(&mut topic, "q1");
    assert_eq!(answer(&topic, "q1").selected, None);
    assert_eq!(answer(&topic, "q1").stamp, None);
}

#[test]
fn making_an_inference_question_human_keeps_an_option_the_person_chose() {
    let mut topic = stored_provisional(
        &topic_with(vec![question("q1", &[])]),
        "q1",
        Some(inference_basis()),
    );
    choose(&mut topic, "q1", 1);
    swap(&mut topic, "q1");
    assert_eq!(answer(&topic, "q1").selected, Some(1));
    assert_eq!(answer(&topic, "q1").stamp, None);
}

#[test]
fn making_an_observed_provisional_question_human_keeps_its_recommendation() {
    let mut topic = topic_with(vec![question("q1", &[])]);
    swap(&mut topic, "q1");
    swap(&mut topic, "q1");
    assert_eq!(answer(&topic, "q1").selected, Some(0));
    assert_eq!(answer(&topic, "q1").stamp, None);
}

#[test]
fn an_option_the_person_chose_survives_swapping_to_provisional_and_back() {
    let mut topic = with_inference_made_human(vec![question("q1", &[])], "q1");
    choose(&mut topic, "q1", 1);
    swap(&mut topic, "q1");
    swap(&mut topic, "q1");
    assert_eq!(answer(&topic, "q1").selected, Some(1));
}

#[test]
fn the_basis_is_kept_with_the_question() {
    let topic = topic_with(vec![question("q1", &[])]);
    let basis = topic.current_round().unwrap().questions[0]
        .recommendation_basis
        .clone()
        .expect("the basis is stored");
    assert_eq!(basis.kind, BasisKind::Observed);
    assert_eq!(basis.note, "Read in the project's README.");
}

#[test]
fn stamping_with_no_option_chosen_is_refused_and_changes_nothing() {
    let mut topic = with_inference_made_human(
        vec![question("q1", &[]), without_recommendation("q2")],
        "q1",
    );
    let before = topic.clone();

    for id in ["q1", "q2"] {
        assert_eq!(
            press(&mut topic, id),
            Err(OperationRefusal::NoChoice {
                questions: vec![q(id)]
            })
        );
    }
    assert_eq!(topic, before);
}

#[test]
fn a_question_with_no_option_chosen_can_be_deferred_answered_in_own_words_or_chosen() {
    let mut topic = with_inference_made_human(
        vec![
            without_recommendation("q1"),
            without_recommendation("q2"),
            question("q3", &[]),
        ],
        "q3",
    );
    topic
        .apply(
            Operation::Defer {
                question: q("q1"),
                deferred: true,
            },
            any_time(),
        )
        .unwrap();
    for operation in [
        Operation::AnswerMethod {
            question: q("q2"),
            method: shoryo_core::AnswerMethod::Custom,
        },
        Operation::FreeText {
            question: q("q2"),
            text: "Neither; measure first.".into(),
        },
        Operation::Choose {
            question: q("q3"),
            option: 0,
        },
    ] {
        topic.apply(operation, any_time()).unwrap();
    }

    for id in ["q1", "q2", "q3"] {
        assert_eq!(press(&mut topic, id), Ok(()));
    }
    assert_eq!(submit_current(&mut topic), Ok(()));
}

#[test]
fn sending_with_no_option_chosen_is_refused_before_missing_stamps() {
    let mut topic = with_inference_made_human(vec![question("q1", &[]), question("q2", &[])], "q2");
    let refusal = topic.apply(
        Operation::Submit {
            round: 1,
            expected_answers: None,
        },
        any_time(),
    );
    assert_eq!(
        refusal,
        Err(OperationRefusal::NoChoice {
            questions: vec![q("q2")]
        })
    );
}

#[test]
fn a_question_without_a_recommendation_cannot_be_made_provisional() {
    let mut topic = topic_with(vec![without_recommendation("q1")]);
    let before = topic.clone();
    assert_eq!(
        topic.apply(Operation::SwapClass { question: q("q1") }, any_time()),
        Err(OperationRefusal::SwapWithoutRecommendation { question: q("q1") })
    );
    assert_eq!(topic, before);
}

#[test]
fn making_an_unselected_inference_question_provisional_again_selects_and_pre_approves_it() {
    let mut topic = with_inference_made_human(vec![question("q1", &[])], "q1");
    swap(&mut topic, "q1");
    let swapped = &topic.current_round().unwrap().questions[0];
    assert_eq!(swapped.class, Class::Provisional);
    assert_eq!(swapped.answer.selected, Some(0));
    assert_eq!(swapped.answer.stamp, Some(Stamp::PreApproved));
}

#[test]
fn making_an_inference_question_provisional_keeps_an_option_the_person_chose() {
    let mut topic = with_inference_made_human(vec![question("q1", &[])], "q1");
    topic
        .apply(
            Operation::Choose {
                question: q("q1"),
                option: 1,
            },
            any_time(),
        )
        .unwrap();
    topic
        .apply(Operation::SwapClass { question: q("q1") }, any_time())
        .unwrap();
    assert_eq!(answer(&topic, "q1").selected, Some(1));
}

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
    topic
        .apply(
            Operation::Choose {
                question: q("q1"),
                option: 0,
            },
            any_time(),
        )
        .unwrap();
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
    topic
        .apply(
            Operation::Choose {
                question: q("q2"),
                option: 1,
            },
            any_time(),
        )
        .unwrap();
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
