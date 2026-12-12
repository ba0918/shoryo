use super::*;

/// A data root with one repository holding one topic directory, `topic`.
fn root_with_topic(topic: &str) -> (tempfile::TempDir, PathBuf) {
    let root = tempfile::tempdir().unwrap();
    let dir = root.path().join("repository-000000000000").join(topic);
    fs::create_dir_all(&dir).unwrap();
    (root, dir)
}

/// Makes the topic in `dir` look as a running server leaves it: its guard locked for as
/// long as the returned file is kept, and its lock naming this process.
fn running_in(dir: &Path) -> fs::File {
    let guard = crate::files::open_lock(&dir.join(GUARD_FILE)).unwrap();
    guard.try_lock().unwrap();
    fs::write(dir.join(LOCK_FILE), std::process::id().to_string()).unwrap();
    guard
}

fn only(root: &Path) -> ListedTopic {
    let mut topics = list(root, &Range::AllRepositories, Target::All)
        .unwrap()
        .selection
        .topics;
    assert_eq!(topics.len(), 1, "{topics:?}");
    topics.remove(0)
}

#[test]
fn an_unreadable_repository_is_skipped_with_a_warning_and_the_others_are_listed() {
    use std::os::unix::fs::PermissionsExt;

    let (root, _) = root_with_topic("kept");
    let locked = root.path().join("locked-000000000000");
    fs::create_dir_all(locked.join("hidden")).unwrap();
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o000)).unwrap();
    // Permissions do not stop a privileged user, for whom there is nothing to test.
    let readable_anyway = fs::read_dir(&locked).is_ok();

    let listed = list(root.path(), &Range::AllRepositories, Target::All);
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).unwrap();
    if readable_anyway {
        return;
    }

    let listed = listed.unwrap();
    let names: Vec<&str> = listed
        .selection
        .topics
        .iter()
        .map(|topic| topic.topic.as_str())
        .collect();
    assert_eq!(names, ["kept"]);
    assert_eq!(listed.unreadable_repositories.len(), 1, "{listed:?}");
    assert!(
        listed.unreadable_repositories[0].contains("locked-000000000000"),
        "{listed:?}"
    );
}

#[test]
fn a_state_value_of_an_unexpected_type_is_null_with_a_warning_and_the_rest_stay() {
    let (root, dir) = root_with_topic("odd");
    let state = r#"{"repository":"/r","name":"odd","title":5,"ended":true,"rounds":[]}"#;
    fs::write(dir.join(STATE_FILE), state).unwrap();

    let topic = only(root.path());

    assert_eq!(topic.title, None);
    assert_eq!(topic.ended, Some(true));
    assert_eq!(topic.repository.as_deref(), Some("/r"));
    assert!(topic.warning().unwrap().contains("title"), "{topic:?}");
}

#[test]
fn an_unreadable_lock_of_a_running_server_leaves_its_pid_unknown_with_a_warning() {
    let (root, dir) = root_with_topic("locked");
    let _guard = running_in(&dir);
    fs::remove_file(dir.join(LOCK_FILE)).unwrap();
    fs::create_dir(dir.join(LOCK_FILE)).unwrap();

    let topic = only(root.path());

    assert_eq!(topic.server.as_ref().unwrap().pid, None);
    assert!(topic.warning().unwrap().contains(LOCK_FILE), "{topic:?}");
}

#[test]
fn a_running_server_of_a_version_without_the_guard_is_listed_as_running() {
    let (root, dir) = root_with_topic("older");
    // Versions before 0.1.2 kept no guard; the test's own process stands for such a server.
    fs::write(dir.join(LOCK_FILE), std::process::id().to_string()).unwrap();

    let topic = only(root.path());

    assert_eq!(
        topic.server.as_ref().map(|server| server.pid),
        Some(Some(std::process::id()))
    );
}

#[test]
fn a_left_lock_naming_a_live_process_is_a_stopped_topic() {
    let (root, dir) = root_with_topic("left");
    // The test's own process stands for an unrelated process that was given the PID of a
    // server that died without removing its lock.
    fs::write(dir.join(LOCK_FILE), std::process::id().to_string()).unwrap();
    fs::write(dir.join(GUARD_FILE), "").unwrap();

    let topic = only(root.path());

    assert!(topic.server.is_none(), "{topic:?}");
    assert_eq!(topic.warning(), None);
}

#[test]
fn an_unreadable_endpoint_keeps_the_pid_with_a_warning() {
    let (root, dir) = root_with_topic("served");
    let _guard = running_in(&dir);
    fs::write(dir.join(ENDPOINT_FILE), "not json").unwrap();

    let topic = only(root.path());

    let server = topic.server.as_ref().unwrap();
    assert_eq!(server.pid, Some(std::process::id()));
    assert_eq!(server.url, None);
    assert!(
        topic.warning().unwrap().contains(ENDPOINT_FILE),
        "{topic:?}"
    );
}

#[test]
fn an_endpoint_value_of_an_unexpected_type_is_null_with_a_warning_and_the_rest_stay() {
    let (root, dir) = root_with_topic("served");
    let _guard = running_in(&dir);
    let endpoint = r#"{"host":"127.0.0.1","port":1234,"secret":"s","url":"http://127.0.0.1:1234/s/s/","started_at":"2026-11-07T01:02:03.004Z","version":42,"repository":"/r"}"#;
    fs::write(dir.join(ENDPOINT_FILE), endpoint).unwrap();

    let topic = only(root.path());

    let server = topic.server.as_ref().unwrap();
    assert_eq!(server.pid, Some(std::process::id()));
    assert_eq!(server.url.as_deref(), Some("http://127.0.0.1:1234/s/s/"));
    assert!(server.started_at.is_some(), "{topic:?}");
    assert_eq!(server.version, None);
    assert_eq!(topic.repository.as_deref(), Some("/r"));
    assert!(topic.warning().is_some(), "{topic:?}");
}

#[test]
fn a_topic_with_nothing_unusual_has_no_warning() {
    let (root, dir) = root_with_topic("plain");
    let state = r#"{"repository":"/r","name":"plain","title":"T","ended":false,"rounds":[]}"#;
    fs::write(dir.join(STATE_FILE), state).unwrap();

    let topic = only(root.path());

    assert_eq!(topic.warning(), None);
    assert_eq!(topic.created_at, None);
    assert!(topic.latest_round.is_none());
}
