use super::ps::PsArgs;
use clap::{Args, Parser, Subcommand};
use shoryo_server::{AskId, DecisionId, QuestionId, ResultSelection};
use std::net::IpAddr;
use std::path::PathBuf;

/// Run brainstorm rounds on a local browser screen instead of the chat.
#[derive(Parser)]
#[command(version, about)]
pub(super) struct Cli {
    #[command(subcommand)]
    pub(super) command: Commands,
}

#[derive(Subcommand)]
pub(super) enum Commands {
    /// Start the topic's server and keep it running; prints the page's URL.
    ///
    /// SHORYO_PUBLIC_HOST, a host name or an IP address, replaces the host in printed URLs.
    Start {
        topic: String,
        /// The address to listen on; anything but 127.0.0.1 serves plain HTTP to others.
        /// Without it SHORYO_BIND decides, or 127.0.0.1 when that is unset.
        #[arg(long)]
        bind: Option<IpAddr>,
        /// A fixed port, or 0 for any free port. Without it the lowest free port of
        /// SHORYO_PORT_RANGE is used, or any free port when that is unset.
        #[arg(long)]
        port: Option<u16>,
    },
    /// Put the next round on the screen; reads the round as JSON from FILE or stdin.
    Round {
        topic: String,
        file: Option<PathBuf>,
    },
    /// Wait for events on the screen and print them as JSON.
    Wait {
        topic: String,
        /// Ids of the events received last time, comma-separated.
        #[arg(long, value_delimiter = ',')]
        ack: Vec<u64>,
        /// Return with no events after this many seconds.
        #[arg(long)]
        timeout: Option<u64>,
    },
    /// Reply to an ask; reads the reply as JSON from FILE or stdin.
    Reply {
        topic: String,
        ask: u64,
        file: Option<PathBuf>,
    },
    /// End the topic.
    End { topic: String },
    /// Repair a failed automatic flow with edge groups from FILE or stdin.
    Relayout {
        topic: String,
        event: u64,
        file: Option<PathBuf>,
    },
    /// Print current records, selected history, or the whole topic as JSON.
    Result(ResultArgs),
    /// Stop the topic's server.
    Stop { topic: String },
    /// List the topics of this repository and their servers' PIDs and page URLs.
    ///
    /// Reads the topics' files only and never asks a server, so it works from any directory.
    /// Prints a table for people by default, unlike wait and result, which print JSON.
    Ps(PsArgs),
}

#[derive(Args)]
#[group(skip)]
#[command(group(clap::ArgGroup::new("selection").args(["current", "round", "decision", "answer", "question", "ask","layout"]).multiple(false)))]
pub(super) struct ResultArgs {
    topic: String,
    /// Print current records without questions, explanations or old decision versions.
    #[arg(long)]
    current: bool,
    /// Print one complete round, including its questions, answers and explanations.
    #[arg(long)]
    round: Option<u32>,
    /// Print one decision with its full content history.
    #[arg(long)]
    decision: Option<String>,
    /// Print only a question's sent answer and links to related asks.
    #[arg(long)]
    answer: Option<String>,
    /// Print one complete question, including its background, options and drafts.
    #[arg(long)]
    question: Option<String>,
    /// Print one ask and its reply, without expanding follow-up chains.
    #[arg(long)]
    ask: Option<u64>,
    /// Read a failed flow and its correction by event ID.
    #[arg(long)]
    layout: Option<u64>,
}

impl ResultArgs {
    pub(super) fn into_request(self) -> (String, Option<ResultSelection>) {
        let selection = if self.current {
            Some(ResultSelection::Current {})
        } else if let Some(number) = self.round {
            Some(ResultSelection::Round { number })
        } else if let Some(id) = self.decision {
            Some(ResultSelection::Decision {
                id: DecisionId::new(id),
            })
        } else if let Some(id) = self.answer {
            Some(ResultSelection::Answer {
                id: QuestionId::new(id),
            })
        } else if let Some(id) = self.question {
            Some(ResultSelection::Question {
                id: QuestionId::new(id),
            })
        } else if let Some(id) = self.layout {
            Some(ResultSelection::Layout { id })
        } else {
            self.ask.map(|id| ResultSelection::Ask { id: AskId(id) })
        };
        (self.topic, selection)
    }
}
