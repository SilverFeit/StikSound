use std::io;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;

use reqwest::dns::{Addrs, Name, Resolve, Resolving};

/// Returns true if an IP address belongs to loopback, private, link-local, CGNAT,
/// documentation, benchmark, ULA, multicast, unspecified, or IPv4-mapped private ranges.
pub fn is_disallowed_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_disallowed_ipv4(v4),
        IpAddr::V6(v6) => {
            if let Some(mapped) = v6.to_ipv4_mapped() {
                return is_disallowed_ipv4(mapped);
            }
            let seg0 = v6.segments()[0];
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || ((seg0 & 0xfe00) == 0xfc00) // ULA fc00::/7
                || ((seg0 & 0xffc0) == 0xfe80) // link-local fe80::/10
                || ((seg0 & 0xffc0) == 0xfec0) // deprecated site-local fec0::/10
                || (seg0 == 0x2001 && v6.segments()[1] == 0x0db8) // documentation 2001:db8::/32
        }
    }
}

fn is_disallowed_ipv4(v4: Ipv4Addr) -> bool {
    let [a, b, c, _] = v4.octets();
    v4.is_loopback()
        || v4.is_private()
        || v4.is_link_local()
        || v4.is_broadcast()
        || v4.is_unspecified()
        || v4.is_multicast()
        || a == 0 // 0.0.0.0/8
        || (a == 100 && (64..=127).contains(&b)) // CGNAT 100.64.0.0/10
        || (a == 192 && b == 0 && c == 0) // IETF protocol assignments 192.0.0.0/24
        || (a == 192 && b == 0 && c == 2) // TEST-NET-1
        || (a == 198 && (b == 18 || b == 19)) // Benchmarking 198.18.0.0/15
        || (a == 198 && b == 51 && c == 100) // TEST-NET-2
        || (a == 203 && b == 0 && c == 113) // TEST-NET-3
        || a >= 224 // Multicast + reserved
}

/// Custom `reqwest::dns::Resolve` implementation that resolves DNS once per connection
/// and rejects any hostname returning private, loopback, or reserved IP addresses.
/// Pinning the validated `SocketAddr`s directly into hyper eliminates DNS rebinding TOCTOU.
#[derive(Debug, Default, Clone)]
pub struct PublicIpResolver;

impl Resolve for PublicIpResolver {
    fn resolve(&self, name: Name) -> Resolving {
        let host = name.as_str().to_string();
        Box::pin(async move {
            let addrs: Vec<SocketAddr> = tokio::net::lookup_host((host.as_str(), 0))
                .await
                .map_err(|e| io::Error::new(io::ErrorKind::Other, format!("remote-unavailable: DNS failed ({e})")))?
                .collect();

            if addrs.is_empty() {
                return Err(Box::new(io::Error::new(
                    io::ErrorKind::AddrNotAvailable,
                    "remote-unavailable: DNS returned no addresses",
                )) as Box<dyn std::error::Error + Send + Sync>);
            }

            for addr in &addrs {
                if is_disallowed_ip(addr.ip()) {
                    return Err(Box::new(io::Error::new(
                        io::ErrorKind::PermissionDenied,
                        format!("url-rejected: private or reserved IP address ({})", addr.ip()),
                    )) as Box<dyn std::error::Error + Send + Sync>);
                }
            }

            // Prefer IPv4 over IPv6 so dual-stack hosts don't stall on blackholed ISP IPv6 routes
            let mut ordered = addrs;
            sort_addrs_prefer_ipv4(&mut ordered);

            let iter: Addrs = Box::new(ordered.into_iter());
            Ok(iter)
        })
    }
}

fn sort_addrs_prefer_ipv4(addrs: &mut [SocketAddr]) {
    addrs.sort_by_key(|a| a.is_ipv6());
}

/// Builds a `reqwest::Client` pinned to `PublicIpResolver` with manual redirect handling.
pub fn build_dns_pinned_client(
    user_agent: &str,
    timeout: Duration,
) -> Result<reqwest::Client, reqwest::Error> {
    reqwest::Client::builder()
        .dns_resolver(Arc::new(PublicIpResolver))
        .redirect(reqwest::redirect::Policy::none())
        .timeout(timeout)
        .connect_timeout(Duration::from_secs(10))
        .user_agent(user_agent)
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::str::FromStr;

    #[test]
    fn blocks_private_loopback_metadata_and_ipv4_mapped_ipv6() {
        let disallowed = [
            "127.0.0.1",
            "0.0.0.0",
            "10.0.0.1",
            "172.16.5.4",
            "192.168.1.1",
            "169.254.169.254",
            "100.64.0.1",
            "198.18.0.1",
            "224.0.0.1",
            "::1",
            "::",
            "fe80::1",
            "fc00::1",
            "fd12:3456::1",
            "::ffff:127.0.0.1",
            "::ffff:169.254.169.254",
            "::ffff:10.0.0.8",
        ];
        for raw in disallowed {
            let ip = IpAddr::from_str(raw).unwrap();
            assert!(is_disallowed_ip(ip), "expected {raw} to be disallowed");
        }

        let allowed = ["1.1.1.1", "8.8.8.8", "93.184.216.34", "2606:4700:4700::1111"];
        for raw in allowed {
            let ip = IpAddr::from_str(raw).unwrap();
            assert!(!is_disallowed_ip(ip), "expected {raw} to be allowed");
        }
    }

    #[test]
    fn sorts_ipv4_before_ipv6_for_dual_stack_resilience() {
        let v6: SocketAddr = "[2a03:2880:f38e:22:face:b00c:0:4420]:443".parse().unwrap();
        let v4: SocketAddr = "57.144.84.34:443".parse().unwrap();
        let mut addrs = vec![v6, v4];
        sort_addrs_prefer_ipv4(&mut addrs);
        assert_eq!(addrs, vec![v4, v6]);
    }
}
