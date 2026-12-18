//! "Is this printer reachable?" for the setup wizard: ping, the usual printer ports and this computer's address.
use crate::storage::R;
use serde_json::{json, Value as V};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpStream, UdpSocket};
use std::process::{Command, Stdio};
use std::thread;
use std::time::Duration;

/// Ports that tell what a printer offers: raw printing, its web page (HTTP, HTTPS) and LPD.
pub const PORTS: [u16; 4] = [9100, 80, 443, 515];

/// Which of `ports` accept a TCP connection, tried in parallel.
pub fn open_ports(ip: Ipv4Addr, ports: &[u16], wait: Duration) -> Vec<(u16, bool)> {
    let jobs: Vec<_> = ports
        .iter()
        .map(|&port| {
            thread::spawn(move || {
                (
                    port,
                    TcpStream::connect_timeout(&SocketAddr::new(IpAddr::V4(ip), port), wait)
                        .is_ok(),
                )
            })
        })
        .collect();
    jobs.into_iter()
        .zip(ports)
        .map(|(j, &p)| j.join().unwrap_or((p, false)))
        .collect()
}
/// The address of this computer that would be used to reach `ip`. Nothing is sent: connecting a UDP
/// socket only makes the system choose the route.
pub fn local_address(ip: Ipv4Addr) -> Option<Ipv4Addr> {
    let s = UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect(SocketAddr::new(IpAddr::V4(ip), 9)).ok()?;
    match s.local_addr().ok()?.ip() {
        IpAddr::V4(a) if !a.is_unspecified() => Some(a),
        _ => None,
    }
}
/// A reply with a TTL means the printer answered the ping (a gateway saying "unreachable" has none).
fn ping(ip: Ipv4Addr) -> bool {
    let mut c = Command::new("ping");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.args(["-n", "1", "-w", "1500"])
            .creation_flags(0x0800_0000);
    }
    #[cfg(not(windows))]
    c.args(["-c", "1", "-W", "2"]);
    c.arg(ip.to_string())
        .stdin(Stdio::null())
        .stderr(Stdio::null());
    match c.output() {
        Ok(o) => String::from_utf8_lossy(&o.stdout)
            .to_ascii_lowercase()
            .contains("ttl="),
        Err(_) => false,
    }
}
pub fn check(ip: &str) -> R<V> {
    let ip: Ipv4Addr = ip.trim().parse().map_err(|_| "Niepoprawny adres IPv4")?;
    if ip.is_unspecified() || ip.is_broadcast() || ip.is_multicast() {
        return Err("Ten adres nie może należeć do drukarki".into());
    }
    let pinger = thread::spawn(move || ping(ip));
    let ports = open_ports(ip, &PORTS, Duration::from_millis(1500));
    let mut open = serde_json::Map::new();
    for (p, ok) in ports {
        open.insert(p.to_string(), json!(ok));
    }
    Ok(json!({
        "ip": ip.to_string(),
        "ping": pinger.join().unwrap_or(false),
        "ports": open,
        "local": local_address(ip).map(|a| a.to_string()),
    }))
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn finds_open_and_closed_ports() {
        let open = TcpListener::bind("127.0.0.1:0").unwrap();
        let busy = open.local_addr().unwrap().port();
        let closed = {
            let l = TcpListener::bind("127.0.0.1:0").unwrap();
            l.local_addr().unwrap().port()
        };
        let r = open_ports(
            Ipv4Addr::LOCALHOST,
            &[busy, closed],
            Duration::from_millis(800),
        );
        assert_eq!(r, vec![(busy, true), (closed, false)]);
    }
    #[test]
    fn picks_the_local_address() {
        assert_eq!(
            local_address(Ipv4Addr::LOCALHOST),
            Some(Ipv4Addr::LOCALHOST)
        );
    }
    #[test]
    fn rejects_bad_addresses() {
        for bad in [
            "",
            "abc",
            "256.1.1.1",
            "0.0.0.0",
            "255.255.255.255",
            "224.0.0.1",
        ] {
            assert!(check(bad).is_err(), "{bad}");
        }
    }
    #[test]
    fn reports_a_reachable_host() {
        let v = check("127.0.0.1").unwrap();
        assert_eq!(v["local"], "127.0.0.1");
        assert!(v["ports"]["9100"].is_boolean());
    }
}
