//! The per-machine settings `start` takes from the environment (`docs/spec/remote-access.md`).

use std::ffi::OsString;
use std::net::IpAddr;

use shoryo_server::{PortRange, ServerError, UrlHost};

const BIND: &str = "SHORYO_BIND";
const PUBLIC_HOST: &str = "SHORYO_PUBLIC_HOST";
const PORT_RANGE: &str = "SHORYO_PORT_RANGE";

/// The address to listen on when `--bind` is not given.
pub(super) fn bind() -> Result<Option<IpAddr>, String> {
    read(BIND, "an IP address", |value| value.parse().ok())
}

/// The host the printed URLs name instead of the listen address.
pub(super) fn public_host() -> Result<Option<UrlHost>, String> {
    read(
        PUBLIC_HOST,
        "a host name or an IP address without a scheme, port or path",
        UrlHost::parse,
    )
}

/// The ports to choose from when `--port` is not given.
pub(super) fn port_range() -> Result<Option<PortRange>, String> {
    read(
        PORT_RANGE,
        "a port range N-M (1 to 65535, N not above M)",
        PortRange::parse,
    )
}

/// The server's error for the person, naming the variable a full port range came from.
pub(super) fn describe(error: &ServerError) -> String {
    let message = error.to_string();
    if let ServerError::NoFreePort { range, .. } = error {
        let range = range.to_string();
        message.replacen(&range, &format!("{PORT_RANGE} {range}"), 1)
    } else {
        message
    }
}

fn read<T>(
    name: &str,
    expected: &str,
    parse: impl FnOnce(&str) -> Option<T>,
) -> Result<Option<T>, String> {
    setting(name, std::env::var_os(name), expected, parse)
}

/// An empty value counts as unset.
fn setting<T>(
    name: &str,
    value: Option<OsString>,
    expected: &str,
    parse: impl FnOnce(&str) -> Option<T>,
) -> Result<Option<T>, String> {
    let Some(value) = value.filter(|value| !value.is_empty()) else {
        return Ok(None);
    };
    value
        .to_str()
        .and_then(parse)
        .map(Some)
        .ok_or_else(|| format!("{name} is {value:?}, which is not {expected}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::ErrorKind;
    use std::net::Ipv4Addr;
    use std::os::unix::ffi::OsStringExt;

    #[test]
    fn a_value_that_is_not_unicode_is_refused_rather_than_ignored() {
        let value = OsString::from_vec(vec![b'1', 0xff]);

        let refused = setting("NAME", Some(value), "a value", |value| {
            Some(value.to_string())
        });

        assert!(refused.unwrap_err().contains("NAME"));
    }

    #[test]
    fn a_full_port_range_is_reported_with_the_variable_that_set_it() {
        let in_use = "no free port in SHORYO_PORT_RANGE 20-22 on 127.0.0.1; `shoryo ps \
                      --all-repos` lists shoryo's servers, and other programs may hold the rest";
        for (kind, expected) in [
            (ErrorKind::AddrInUse, in_use.to_string()),
            (
                ErrorKind::PermissionDenied,
                format!("{in_use} (port 22: permission denied)"),
            ),
        ] {
            let error = ServerError::NoFreePort {
                range: PortRange::parse("20-22").unwrap(),
                bind: Ipv4Addr::LOCALHOST.into(),
                error: kind.into(),
            };

            assert_eq!(describe(&error), expected);
        }
    }
}
