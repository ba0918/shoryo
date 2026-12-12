use std::path::PathBuf;

use super::*;
use crate::listing::ListedServer;

fn topic(name: &str, running: bool) -> ListedTopic {
    ListedTopic {
        repository_dir: PathBuf::from("/data/shoryo/a-000000000000"),
        repository: Some("/home/person/src/a".into()),
        topic: name.into(),
        title: Some("Data store".into()),
        ended: Some(false),
        latest_round: Some(LatestRound {
            number: 2,
            submitted: true,
        }),
        created_at: None,
        updated_at: Some("2026-11-07T01:02:03.004Z".into()),
        data_dir: format!("/data/shoryo/a-000000000000/{name}"),
        server: running.then(|| ListedServer {
            pid: Some(4321),
            url: Some("http://127.0.0.1:8080/s/0123/".into()),
            started_at: None,
            version: None,
        }),
        unreadable: Vec::new(),
    }
}

fn lines(text: &str) -> Vec<&str> {
    text.lines().collect()
}

fn home() -> Option<&'static Path> {
    Some(Path::new("/home/person"))
}

#[test]
fn every_repository_puts_the_repository_first_with_the_home_directory_shortened() {
    let text = text_with_home(
        &[topic("store", true)],
        &Range::AllRepositories,
        Target::Running,
        home(),
    );

    let lines = lines(&text);
    assert!(lines[1].starts_with("~/src/a "), "{text}");
}

#[test]
fn the_current_repository_alone_has_no_repository_column() {
    let range = Range::Repository(PathBuf::from("/data/shoryo/a-000000000000"));
    let text = text_with_home(&[topic("store", true)], &range, Target::Running, home());

    assert!(!text.contains("~/src/a"), "{text}");
}

#[test]
fn stopped_topics_too_add_the_update_time_and_the_end_and_leave_pid_and_url_empty() {
    let range = Range::Repository(PathBuf::from("/data/shoryo/a-000000000000"));
    let text = text_with_home(&[topic("stopped", false)], &range, Target::All, home());

    let lines = lines(&text);
    assert!(lines[1].contains("2026-11-07T01:02:03.004Z"), "{text}");
    assert!(
        !lines[1].contains("4321") && !lines[1].contains("http://"),
        "{text}"
    );
}

#[test]
fn characters_that_turn_the_text_direction_do_not_reach_the_terminal() {
    let mut turned = topic("store", true);
    turned.title = Some("PID \u{202e}4321 \u{2067}x\u{2069} \u{200f}".into());
    let range = Range::Repository(PathBuf::from("/data/shoryo/a-000000000000"));

    let text = text_with_home(&[turned], &range, Target::Running, home());

    for direction in ['\u{202e}', '\u{2067}', '\u{2069}', '\u{200f}'] {
        assert!(!text.contains(direction), "{text:?}");
    }
}

#[test]
fn long_titles_are_cut_and_urls_are_not() {
    let mut long = topic("store", true);
    long.title = Some("t".repeat(200));
    let url = format!("http://127.0.0.1:8080/s/{}/", "0".repeat(200));
    long.server.as_mut().expect("the topic runs").url = Some(url.clone());
    let range = Range::Repository(PathBuf::from("/data/shoryo/a-000000000000"));

    let text = text_with_home(&[long], &range, Target::Running, home());

    assert!(!text.contains(&"t".repeat(200)), "{text}");
    assert!(text.contains(&url), "{text}");
}
