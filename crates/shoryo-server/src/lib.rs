//! The HTTP server of shoryo: the page API, the agent API and the topic's data directory.
#![deny(clippy::print_stdout, clippy::print_stderr)]

mod app;
mod clock;
mod config;
mod files;
mod listen;
pub mod listing;
pub mod location;
pub mod store;
mod url_host;

use std::fmt;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::path::{Path, PathBuf};

use config::ConfigFile;
use location::TopicLocation;
use store::{Endpoint, EndpointFile, Lock};

pub use listen::{Port, PortRange};
pub use shoryo_core::{AskId, DecisionId, QuestionId, ResultSelection};
pub use url_host::{HostName, UrlHost};

#[derive(Debug)]
pub enum ServerError {
    InvalidTopicName(String),
    NoDataDirectory,
    AlreadyRunning {
        topic: String,
        pid: u32,
    },
    /// The lock exists but names no process, so it cannot be told stale.
    UnreadableLock {
        topic: String,
        path: PathBuf,
    },
    CorruptState {
        path: PathBuf,
        reason: String,
    },
    Io {
        path: PathBuf,
        error: std::io::Error,
    },
    Bind {
        address: SocketAddr,
        error: std::io::Error,
    },
    /// No port of the range can be listened on; `error` is the last port's failure.
    NoFreePort {
        range: PortRange,
        bind: IpAddr,
        error: std::io::Error,
    },
    Runtime(std::io::Error),
}

impl ServerError {
    pub(crate) fn io(path: impl AsRef<Path>, error: std::io::Error) -> Self {
        Self::Io {
            path: path.as_ref().to_path_buf(),
            error,
        }
    }
}

impl fmt::Display for ServerError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidTopicName(name) => write!(
                f,
                "{name:?} is not a topic name: use letters, digits, '.', '_' and '-'"
            ),
            Self::NoDataDirectory => write!(f, "the per-user data directory cannot be found"),
            Self::AlreadyRunning { topic, pid } => write!(
                f,
                "topic {topic} is already running (process {pid}); use that server"
            ),
            Self::UnreadableLock { topic, path } => write!(
                f,
                "topic {topic} has a lock that names no process ({}); if no server runs for \
                 it, remove that file",
                path.display()
            ),
            Self::CorruptState { path, reason } => {
                write!(f, "{} cannot be read: {reason}", path.display())
            }
            Self::Io { path, error } => write!(f, "{}: {error}", path.display()),
            Self::Bind { address, error } => write!(f, "cannot listen on {address}: {error}"),
            Self::NoFreePort { range, bind, error } => {
                write!(
                    f,
                    "no free port in {range} on {bind}; `shoryo ps \
                     --all-repos` lists shoryo's servers, and other programs may hold the rest"
                )?;
                // An address this machine lacks, or ports it may not use, would otherwise read
                // as ports in use.
                if error.kind() != std::io::ErrorKind::AddrInUse {
                    write!(f, " (port {}: {error})", range.last())?;
                }
                Ok(())
            }
            Self::Runtime(error) => write!(f, "the server could not run: {error}"),
        }
    }
}

impl std::error::Error for ServerError {}

pub struct ServeOptions {
    pub location: TopicLocation,
    pub bind: IpAddr,
    pub port: Port,
    /// The host in the page's URL; `None` shows the address the commands connect to.
    pub public_host: Option<UrlHost>,
}

/// What the binary prints once the server listens.
pub struct Started {
    pub url: String,
    /// What the person should know: the page reachable from other machines over plain HTTP,
    /// or a config file that cannot be read.
    pub warnings: Vec<String>,
}

/// Runs the topic's server until it is told to stop, a stop command or SIGINT or SIGTERM.
pub fn serve(options: ServeOptions, on_started: impl FnOnce(&Started)) -> Result<(), ServerError> {
    let started_at = clock::now();
    let lock = Lock::take(&options.location)?;
    let (state, loaded) = store::load(&options.location)?;
    // Each topic serializes its state; a CPU-sized pool per topic multiplies idle threads.
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()
        .map_err(ServerError::Runtime)?;
    runtime.block_on(async move {
        let (listener, port) = listen::listen(options.bind, options.port).await?;
        let secret = secret()?;
        let host = page_host(options.bind);
        let url_host = options.public_host.unwrap_or(UrlHost::Address(host));
        let url = format!("http://{url_host}:{port}/s/{secret}/");
        let endpoint = EndpointFile::write(
            &options.location,
            &Endpoint {
                host,
                port,
                secret: secret.clone(),
                url: url.clone(),
                started_at: Some(started_at),
                version: Some(env!("CARGO_PKG_VERSION").to_string()),
                repository: Some(options.location.repository.display().to_string()),
            },
        )?;
        let config = ConfigFile::per_user();
        let config_warning = config.read().err().map(|error| error.to_string());
        let bind_warning = (!options.bind.is_loopback()).then(|| {
            format!(
                "listening on {}: the page is served over plain HTTP, readable by anyone on \
                 the network path; anyone who has the URL can answer for you",
                options.bind
            )
        });

        let warnings = bind_warning.into_iter().chain(config_warning).collect();

        let shared = app::Shared::new(state, loaded, options.location, config, url.clone());
        let mut stopping = shared.shutdown.subscribe();
        let signals = shared.shutdown.clone();
        tokio::spawn(async move {
            stop_on_signal().await;
            signals.send_replace(true);
        });
        on_started(&Started { url, warnings });

        axum::serve(listener, app::router(shared, &secret))
            .with_graceful_shutdown(async move {
                let _ = stopping.wait_for(|stop| *stop).await;
            })
            .await
            .map_err(ServerError::Runtime)?;
        drop(endpoint);
        drop(lock);
        Ok(())
    })
}

async fn stop_on_signal() {
    use tokio::signal::unix::{SignalKind, signal};
    let (Ok(mut interrupt), Ok(mut terminate)) = (
        signal(SignalKind::interrupt()),
        signal(SignalKind::terminate()),
    ) else {
        return std::future::pending().await;
    };
    tokio::select! {
        _ = interrupt.recv() => {}
        _ = terminate.recv() => {}
    }
}

fn page_host(address: IpAddr) -> IpAddr {
    match address {
        IpAddr::V4(ip) if ip.is_unspecified() => IpAddr::V4(Ipv4Addr::LOCALHOST),
        IpAddr::V6(ip) if ip.is_unspecified() => IpAddr::V6(Ipv6Addr::LOCALHOST),
        address => address,
    }
}

/// 16 random bytes as hex, so the page and the API cannot be found without the URL.
fn secret() -> Result<String, ServerError> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|error| {
        ServerError::Runtime(std::io::Error::other(format!(
            "no random source for the URL secret: {error}"
        )))
    })?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wildcard_page_addresses_use_loopback_in_the_listeners_address_family() {
        assert_eq!(
            page_host(IpAddr::V4(Ipv4Addr::UNSPECIFIED)),
            IpAddr::V4(Ipv4Addr::LOCALHOST)
        );
        assert_eq!(
            page_host(IpAddr::V6(Ipv6Addr::UNSPECIFIED)),
            IpAddr::V6(Ipv6Addr::LOCALHOST)
        );
        for address in ["127.0.0.2", "::1", "192.0.2.1", "2001:db8::1"] {
            let address: IpAddr = address.parse().unwrap();
            assert_eq!(page_host(address), address);
        }
    }

    #[test]
    fn an_exhausted_range_gives_the_reason_only_when_the_ports_are_not_in_use() {
        let message = |kind: std::io::ErrorKind| {
            ServerError::NoFreePort {
                range: PortRange::parse("20-22").unwrap(),
                bind: IpAddr::V4(Ipv4Addr::LOCALHOST),
                error: kind.into(),
            }
            .to_string()
        };

        let in_use = message(std::io::ErrorKind::AddrInUse);
        let denied = message(std::io::ErrorKind::PermissionDenied);

        assert!(in_use.starts_with("no free port in 20-22 on 127.0.0.1; "));
        assert!(in_use.ends_with("other programs may hold the rest"));
        assert_eq!(denied, format!("{in_use} (port 22: permission denied)"));
    }

    #[test]
    fn url_secrets_carry_sixteen_random_bytes() {
        let first = secret().unwrap();
        let second = secret().unwrap();
        for value in [&first, &second] {
            assert_eq!(value.len(), 32, "{value}");
            assert!(value.chars().all(|c| c.is_ascii_hexdigit()), "{value}");
        }
        assert_ne!(first, second);
    }
}
