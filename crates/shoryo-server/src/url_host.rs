//! The host part of the page's URL (`docs/spec/remote-access.md`).

use std::fmt;
use std::net::IpAddr;

/// The host a person's browser opens, which may differ from the address listened on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UrlHost {
    Address(IpAddr),
    Name(HostName),
}

/// A host name: letters, digits and hyphens in labels separated by dots (RFC 1123).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HostName(String);

impl UrlHost {
    /// Reads an IP address or a host name, without a scheme, a port or a path. The addresses
    /// that stand for every address are refused.
    pub fn parse(text: &str) -> Option<Self> {
        match text.parse::<IpAddr>() {
            // 0.0.0.0 and :: mean every address when listening; no browser opens them.
            Ok(address) => (!address.is_unspecified()).then_some(Self::Address(address)),
            Err(_) => HostName::parse(text).map(Self::Name),
        }
    }
}

impl HostName {
    fn parse(text: &str) -> Option<Self> {
        // A browser reads a name whose last label is a number as an IPv4 address, so a
        // mistyped address such as 192.0.2.300 is no name either.
        let last_is_number = text.rsplit('.').next().is_some_and(is_number);
        (text.len() <= 253 && text.split('.').all(is_label) && !last_is_number)
            .then(|| Self(text.to_string()))
    }
}

/// A number as browsers read one in a host: decimal, or hexadecimal after `0x`, where a bare
/// `0x` counts as zero (the WHATWG URL Standard's "ends in a number").
fn is_number(label: &str) -> bool {
    match label
        .strip_prefix("0x")
        .or_else(|| label.strip_prefix("0X"))
    {
        Some(digits) => digits.bytes().all(|byte| byte.is_ascii_hexdigit()),
        None => label.bytes().all(|byte| byte.is_ascii_digit()),
    }
}

fn is_label(label: &str) -> bool {
    (1..=63).contains(&label.len())
        && !label.starts_with('-')
        && !label.ends_with('-')
        && label
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
}

impl fmt::Display for UrlHost {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Address(IpAddr::V4(address)) => write!(f, "{address}"),
            Self::Address(IpAddr::V6(address)) => write!(f, "[{address}]"),
            Self::Name(HostName(name)) => f.write_str(name),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_and_addresses_appear_in_urls_as_given_with_ipv6_in_brackets() {
        for (text, in_url) in [
            ("devbox", "devbox"),
            ("Dev-Box.example.net", "Dev-Box.example.net"),
            ("1password.example", "1password.example"),
            ("ox", "ox"),
            ("0xyz.example", "0xyz.example"),
            ("0x10.example", "0x10.example"),
            ("devbox.0xg", "devbox.0xg"),
            ("192.0.2.1", "192.0.2.1"),
            ("2001:db8::1", "[2001:db8::1]"),
        ] {
            assert_eq!(UrlHost::parse(text).unwrap().to_string(), in_url);
        }
    }

    #[test]
    fn anything_beyond_a_bare_host_is_refused() {
        let long_label = "a".repeat(64);
        let long_name = ["a".repeat(63).as_str(); 4].join(".");
        for text in [
            "",
            ".",
            "devbox.",
            "a..b",
            "-devbox",
            "devbox-",
            "devbox:80",
            "192.0.2.1:80",
            "[2001:db8::1]",
            "http://devbox",
            "devbox/path",
            "user@devbox",
            " devbox",
            "dev_box",
            "端末",
            "192.0.2.300",
            "123",
            "0x7f000001",
            "0X1F",
            "0x",
            "devbox.0x10",
            "devbox.0X",
            "0.0.0.0",
            "::",
            &long_label,
            &long_name,
        ] {
            assert_eq!(UrlHost::parse(text), None, "{text:?}");
        }
    }
}
