//! The shoryo command: starts a topic's server and runs the agent's commands against it.

mod cli;
mod client;
mod environment;
mod ps;

use cli::{Cli, Commands};

use std::io::Read;
use std::net::{IpAddr, Ipv4Addr};
use std::path::PathBuf;
use std::process::ExitCode;

use clap::Parser;
use shoryo_server::location::{TopicLocation, TopicName};
use shoryo_server::{Port, ServeOptions, serve};

fn main() -> ExitCode {
    match run(Cli::parse().command) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("shoryo: {message}");
            ExitCode::FAILURE
        }
    }
}

fn run(command: Commands) -> Result<(), String> {
    match command {
        Commands::Start { topic, bind, port } => start(&topic, bind, port),
        Commands::Relayout { topic, event, file } => {
            let proposal: serde_json::Value =
                serde_json::from_str(&read_input(file)?).map_err(|e| e.to_string())?;
            post(
                &topic,
                "relayout",
                serde_json::json!({"event":event,"proposal":proposal}).to_string(),
            )?;
            Ok(())
        }
        Commands::Round { topic, file } => {
            let receipt = post(&topic, "round", read_input(file)?)?;
            println!("{}", round_notice(&receipt)?);
            Ok(())
        }
        Commands::Wait {
            topic,
            ack,
            timeout,
        } => {
            let body = serde_json::json!({ "ack": ack, "timeout": timeout }).to_string();
            let events = post(&topic, "wait", body)?;
            println!("{events}");
            Ok(())
        }
        Commands::Reply { topic, ask, file } => {
            let body = read_reply(ask, file)?;
            post(&topic, "reply", body)?;
            Ok(())
        }
        Commands::End { topic } => {
            post(&topic, "end", String::new())?;
            Ok(())
        }
        Commands::Result(args) => {
            let (topic, selection) = args.into_request();
            let location = locate(&topic)?;
            match selection {
                Some(selection) => println!("{}", client::selected_result(&location, &selection)?),
                None => print!("{}", client::result(&location)?),
            }
            Ok(())
        }
        Commands::Stop { topic } => {
            post(&topic, "stop", String::new())?;
            Ok(())
        }
        Commands::Ps(args) => ps::run(&args),
    }
}

fn start(topic: &str, bind: Option<IpAddr>, port: Option<u16>) -> Result<(), String> {
    // A variable its flag replaces is not read, so a wrong value there refuses nothing.
    let bind = match bind {
        Some(address) => address,
        None => environment::bind()?.unwrap_or(IpAddr::V4(Ipv4Addr::LOCALHOST)),
    };
    let port = match port {
        Some(0) => Port::Free,
        Some(port) => Port::Fixed(port),
        None => environment::port_range()?.map_or(Port::Free, Port::LowestFreeIn),
    };
    let options = ServeOptions {
        location: locate(topic)?,
        bind,
        port,
        public_host: environment::public_host()?,
    };
    serve(options, |started| {
        println!("shoryo is serving topic {topic} at {}", started.url);
        for warning in &started.warnings {
            eprintln!("shoryo: warning: {warning}");
        }
    })
    .map_err(|error| environment::describe(&error))
}

fn post(topic: &str, route: &str, body: String) -> Result<serde_json::Value, String> {
    client::connect(&locate(topic)?)?.post(route, body)
}

fn read_reply(ask: u64, file: Option<PathBuf>) -> Result<String, String> {
    let mut body: serde_json::Map<String, serde_json::Value> =
        serde_json::from_str(&read_input(file)?)
            .map_err(|error| format!("the reply is not a JSON object: {error}"))?;
    body.insert("ask".into(), ask.into());
    Ok(serde_json::Value::Object(body).to_string())
}

fn current_dir() -> Result<PathBuf, String> {
    std::env::current_dir()
        .map_err(|error| format!("the current directory cannot be read: {error}"))
}

fn locate(topic: &str) -> Result<TopicLocation, String> {
    let name = TopicName::parse(topic).map_err(|error| error.to_string())?;
    let start = current_dir()?;
    TopicLocation::find(name, &start).map_err(|error| error.to_string())
}

fn round_notice(receipt: &serde_json::Value) -> Result<String, String> {
    let number = receipt["round"]
        .as_u64()
        .filter(|number| (1..=u64::from(u32::MAX)).contains(number))
        .ok_or_else(|| "the server's answer has no valid round number".to_string())?;
    let url = receipt["url"]
        .as_str()
        .filter(|url| !url.trim().is_empty())
        .ok_or_else(|| "the server's answer has no page URL".to_string())?;
    Ok(format!("Round {number} is on the screen: {url}"))
}

fn read_input(file: Option<PathBuf>) -> Result<String, String> {
    match file {
        Some(path) => {
            std::fs::read_to_string(&path).map_err(|error| format!("{}: {error}", path.display()))
        }
        None => {
            let mut input = String::new();
            std::io::stdin()
                .read_to_string(&mut input)
                .map_err(|error| format!("stdin cannot be read: {error}"))?;
            Ok(input)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn round_notifications_require_a_valid_number_and_a_url() {
        for receipt in [
            json!({}),
            json!({"round":1}),
            json!({"url":"http://example.invalid/"}),
            json!({"round":0,"url":"http://example.invalid/"}),
            json!({"round":u64::MAX,"url":"http://example.invalid/"}),
            json!({"round":"1","url":"http://example.invalid/"}),
            json!({"round":1,"url":" "}),
        ] {
            assert!(
                round_notice(&receipt).is_err(),
                "invalid receipt accepted: {receipt}"
            );
        }
        let url = "http://example.invalid/";
        let notice = round_notice(&json!({"round":u32::MAX,"url":url})).unwrap();
        assert!(notice.contains(&u32::MAX.to_string()));
        assert!(notice.contains(url));
    }
}
