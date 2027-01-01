//! Where a server listens and which port it takes (`docs/spec/remote-access.md`).

use std::fmt;
use std::net::{IpAddr, SocketAddr};

use tokio::net::TcpListener;

use crate::ServerError;

/// How the server's port is chosen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Port {
    /// A free port the system picks.
    Free,
    Fixed(u16),
    LowestFreeIn(PortRange),
}

/// Ports from `first` to `last`, both included; never empty and never port 0.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PortRange {
    first: u16,
    last: u16,
}

impl PortRange {
    /// Reads `N-M`; `None` when the text has another form or names no usable range.
    pub fn parse(text: &str) -> Option<Self> {
        let (first, last) = text.split_once('-')?;
        let (first, last) = (port_number(first)?, port_number(last)?);
        (first <= last).then_some(Self { first, last })
    }

    pub(crate) fn last(self) -> u16 {
        self.last
    }
}

impl fmt::Display for PortRange {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}-{}", self.first, self.last)
    }
}

fn port_number(text: &str) -> Option<u16> {
    // `u16::from_str` alone also takes a leading plus sign.
    if !text.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    text.parse().ok().filter(|port| *port != 0)
}

/// Listens on `bind` and returns the port taken.
pub(crate) async fn listen(bind: IpAddr, port: Port) -> Result<(TcpListener, u16), ServerError> {
    match port {
        Port::Free => listen_on(SocketAddr::new(bind, 0)).await,
        Port::Fixed(port) => listen_on(SocketAddr::new(bind, port)).await,
        Port::LowestFreeIn(range) => lowest_free(bind, range).await,
    }
}

async fn listen_on(address: SocketAddr) -> Result<(TcpListener, u16), ServerError> {
    let bind_error = |error| ServerError::Bind { address, error };
    let listener = TcpListener::bind(address).await.map_err(bind_error)?;
    let port = listener.local_addr().map_err(bind_error)?.port();
    Ok((listener, port))
}

async fn lowest_free(bind: IpAddr, range: PortRange) -> Result<(TcpListener, u16), ServerError> {
    let mut port = range.first;
    loop {
        match TcpListener::bind(SocketAddr::new(bind, port)).await {
            Ok(listener) => return Ok((listener, port)),
            Err(_) if port < range.last => port += 1,
            Err(error) => return Err(ServerError::NoFreePort { range, bind, error }),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn port_ranges_include_both_ends_within_the_valid_ports() {
        for (text, first, last) in [("1-65535", 1, 65535), ("20-20", 20, 20), ("20-29", 20, 29)] {
            let range = PortRange::parse(text).unwrap();
            assert_eq!(range, PortRange { first, last });
            assert_eq!(range.to_string(), text);
        }
    }

    #[test]
    fn other_forms_are_not_port_ranges() {
        for text in [
            "", "-", "20", "20-", "-20", "29-20", "0-10", "1-65536", "+1-2", "1-+2", " 1-2",
            "1 - 2", "1-2-3", "1..2", "abc",
        ] {
            assert_eq!(PortRange::parse(text), None, "{text:?}");
        }
    }
}
