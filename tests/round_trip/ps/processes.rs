use super::{names, ps_json, row};
use crate::harness::{Env, files_under, send_signal};

/// The PID `ps` prints for the running topic `topic` of the work directory.
fn listed_pid(env: &Env, topic: &str) -> u64 {
    row(&ps_json(env, &env.work, &[]), topic)["server"]["pid"]
        .as_u64()
        .expect("a running topic is listed with its PID")
}

#[test]
fn sigterm_to_the_listed_pid_stops_the_server_and_the_topic_starts_again() {
    let env = Env::new();
    let server = env.start("stopped", &[]);

    send_signal(listed_pid(&env, "stopped"), "TERM");
    server.finish();
    let after = ps_json(&env, &env.work, &[]);
    let again = env.try_start("stopped", &[]);

    assert!(names(&after).is_empty(), "{after:?}");
    assert!(again.is_ok(), "the topic starts again");
}

#[test]
fn sigkill_to_the_listed_pid_leaves_a_topic_that_starts_again() {
    let env = Env::new();
    let server = env.start("killed", &[]);

    send_signal(listed_pid(&env, "killed"), "KILL");
    server.finish();
    let after = ps_json(&env, &env.work, &[]);
    let left = files_under(&env.data);
    let again = env.try_start("killed", &[]);

    assert!(names(&after).is_empty(), "{after:?}");
    for file in ["killed/lock", "killed/endpoint.json"] {
        assert!(
            left.iter().any(|path| path.ends_with(file)),
            "{file} remains"
        );
    }
    assert!(again.is_ok(), "the topic starts again");
}

#[test]
fn a_left_lock_whose_pid_another_process_now_has_is_a_stopped_topic_that_starts_again() {
    let env = Env::new();
    let server = env.start("reused", &[]);
    send_signal(listed_pid(&env, "reused"), "KILL");
    server.finish();
    let lock = files_under(&env.data)
        .into_iter()
        .find(|path| path.ends_with("reused/lock"))
        .expect("the killed server left its lock");
    // The test's own process stands for the unrelated process the dead server's PID went to.
    std::fs::write(&lock, std::process::id().to_string()).expect("the lock can be written");

    let after = ps_json(&env, &env.work, &[]);
    let again = env.try_start("reused", &[]);

    assert!(names(&after).is_empty(), "{after:?}");
    assert!(again.is_ok(), "the topic starts again");
}

#[test]
fn a_server_that_does_not_answer_is_still_listed_with_its_pid_and_url() {
    let env = Env::new();
    let server = env.start("frozen", &[]);
    let pid = listed_pid(&env, "frozen");

    send_signal(pid, "STOP");
    // A queued connection detects even a short probe, independent of machine load.
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    listener.set_nonblocking(true).unwrap();
    let endpoint = files_under(&env.data)
        .into_iter()
        .find(|path| path.ends_with("frozen/endpoint.json"))
        .unwrap();
    let mut data: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&endpoint).unwrap()).unwrap();
    let address = listener.local_addr().unwrap();
    let url = format!("http://{address}/");
    data["port"] = address.port().into();
    data["url"] = url.clone().into();
    std::fs::write(endpoint, data.to_string()).unwrap();
    let rows = ps_json(&env, &env.work, &[]);
    send_signal(pid, "KILL");
    server.finish();

    let frozen = row(&rows, "frozen");
    assert_eq!(frozen["server"]["pid"], pid);
    assert_eq!(frozen["server"]["url"], url);
    assert_eq!(
        listener.accept().unwrap_err().kind(),
        std::io::ErrorKind::WouldBlock
    );
}
