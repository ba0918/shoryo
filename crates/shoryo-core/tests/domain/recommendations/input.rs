use super::*;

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
