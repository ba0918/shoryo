use super::current_dir;
use clap::{Args, ValueEnum};
use shoryo_server::{listing, location};

#[derive(Args)]
pub(super) struct PsArgs {
    /// Also list stopped topics.
    #[arg(short = 'a', long)]
    all: bool,
    /// List every repository's topics, not only this repository's.
    #[arg(long)]
    all_repos: bool,
    /// text: a table for people, whose look may change. json: an array other tools may read.
    #[arg(long, value_enum, default_value_t = Format::Text)]
    format: Format,
}

#[derive(Clone, Copy, ValueEnum)]
enum Format {
    Text,
    Json,
}

pub(super) fn run(args: &PsArgs) -> Result<(), String> {
    let start = current_dir()?;
    let current = location::repository_dir(&start).map_err(|error| error.to_string())?;
    let root = location::data_root().map_err(|error| error.to_string())?;
    let range = if args.all_repos {
        listing::Range::AllRepositories
    } else {
        listing::Range::Repository(current)
    };
    let target = if args.all {
        listing::Target::All
    } else {
        listing::Target::Running
    };
    let listed = listing::list(&root, &range, target).map_err(|error| error.to_string())?;
    for warning in &listed.unreadable_repositories {
        eprintln!("shoryo: warning: {warning}");
    }
    let selection = listed.selection;
    for warning in selection
        .topics
        .iter()
        .filter_map(listing::ListedTopic::warning)
    {
        eprintln!("shoryo: warning: {warning}");
    }
    match args.format {
        Format::Text => print!("{}", listing::render_text(&selection, &range, target)),
        Format::Json => println!("{}", listing::render_json(&selection.topics)),
    }
    Ok(())
}
