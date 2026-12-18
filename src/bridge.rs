//! Most USB do sieci: drukarka na USB tego komputera jest widoczna jako zwykła drukarka sieciowa (surowy TCP).
//! Dane z połączenia trafiają prosto do drukarki, a jej odpowiedzi (np. status ~HS) wracają do klienta.
use crate::{storage::R, usb};
use serde_json::{json, Value as V};
use std::{
    io::{self, Read, Write},
    net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, SystemTime},
};

const CAP: usize = 32 * 1024 * 1024;
const IDLE_ROUNDS: u32 = 4; // 4 × 1.5 s without data ends the connection

#[derive(Default, Clone)]
struct Stats {
    jobs: u64,
    bytes: u64,
    last_client: String,
    last_error: String,
    last_at: u64,
}
struct Running {
    stop: Arc<AtomicBool>,
    stats: Arc<Mutex<Stats>>,
    port: u16,
    usb: String,
    lan: bool,
    allow: Vec<String>,
    handle: thread::JoinHandle<()>,
}
static RUN: Mutex<Option<Running>> = Mutex::new(None);

fn cidr(entry: &str) -> Option<(Ipv4Addr, u32)> {
    let (a, b) = entry.split_once('/')?;
    let bits: u32 = b.parse().ok().filter(|b| (8..=32).contains(b))?;
    Some((a.parse().ok()?, bits))
}
/// Entries: `10.20.0.15`, `10.20.0.` (prefix) or `10.20.0.0/24`.
pub fn valid_entry(e: &str) -> bool {
    e.parse::<Ipv4Addr>().is_ok()
        || cidr(e).is_some()
        || (e.ends_with('.')
            && e.trim_end_matches('.').split('.').count() <= 3
            && e.trim_end_matches('.')
                .split('.')
                .all(|p| p.parse::<u8>().is_ok()))
}
pub fn allowed(ip: Ipv4Addr, allow: &[String]) -> bool {
    if ip.is_loopback() {
        return true;
    }
    allow.iter().any(|e| {
        if let Some((net, bits)) = cidr(e) {
            let mask = u32::MAX << (32 - bits);
            u32::from(ip) & mask == u32::from(net) & mask
        } else if e.ends_with('.') {
            ip.to_string().starts_with(e.as_str())
        } else {
            ip.to_string() == *e
        }
    })
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

fn open_port(path: &str) -> io::Result<usb::Port> {
    usb::Port::open(path).or_else(|e| match usb::find_again(path) {
        Some(p) => usb::Port::open(&p),
        None => Err(e),
    })
}

/// Everything the printer has to say within `ms` goes back to the client.
fn relay(port: &mut usb::Port, to: &mut TcpStream, ms: u32) {
    let mut b = [0u8; 4096];
    while let Ok(n) = port.read(&mut b, ms) {
        if to.write_all(&b[..n]).is_err() {
            break;
        }
    }
}

fn handle(mut s: TcpStream, path: &str, stats: &Mutex<Stats>) {
    let peer = s
        .peer_addr()
        .map(|a| a.ip().to_string())
        .unwrap_or_default();
    let mut port: Option<usb::Port> = None;
    let mut buf = vec![0u8; 16384];
    let (mut total, mut idle) = (0usize, 0u32);
    let mut error = String::new();
    let _ = s.set_nodelay(true);
    loop {
        let _ = s.set_read_timeout(Some(Duration::from_millis(1500)));
        match s.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                idle = 0;
                if port.is_none() {
                    match open_port(path) {
                        Ok(p) => port = Some(p),
                        Err(e) => {
                            error = usb::open_error(&e);
                            break;
                        }
                    }
                }
                let p = port.as_mut().unwrap();
                if let Err(e) = p.write_all(&buf[..n], 10_000) {
                    error = format!("Zapis do drukarki: {}", usb::open_error(&e));
                    break;
                }
                total += n;
                relay(p, &mut s, 40);
                if total > CAP {
                    error = "Przekroczono limit 32 MB na połączenie.".into();
                    break;
                }
            }
            Err(e)
                if matches!(
                    e.kind(),
                    io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut
                ) =>
            {
                idle += 1;
                if let Some(p) = port.as_mut() {
                    relay(p, &mut s, 40);
                }
                if idle >= IDLE_ROUNDS {
                    break;
                }
            }
            Err(_) => break,
        }
    }
    if let Some(p) = port.as_mut() {
        relay(p, &mut s, 400);
    }
    let mut st = stats.lock().unwrap();
    if total > 0 || !error.is_empty() {
        st.jobs += u64::from(total > 0);
        st.bytes += total as u64;
        st.last_client = peer;
        st.last_at = now();
    }
    if !error.is_empty() {
        st.last_error = error;
    } else if total > 0 {
        st.last_error.clear();
    }
}

pub fn start(cfg: &V) -> R<V> {
    let port = cfg["port"].as_u64().unwrap_or(0);
    if !(1024..=65535).contains(&port) {
        return Err("Port musi być z zakresu 1024–65535.".into());
    }
    let path = cfg["usb"].as_str().unwrap_or("").trim().to_owned();
    if path.is_empty() {
        return Err("Wybierz drukarkę USB.".into());
    }
    let lan = cfg["lan"].as_bool().unwrap_or(false);
    let allow: Vec<String> = cfg["allow"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|v| v.as_str())
                .map(|s| s.trim().to_owned())
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default();
    if let Some(bad) = allow.iter().find(|e| !valid_entry(e)) {
        return Err(format!(
            "Niepoprawny wpis na liście dozwolonych: {bad}. Użyj adresu (10.20.0.15), początku (10.20.0.) albo zakresu (10.20.0.0/24)."
        ));
    }
    if lan && allow.is_empty() {
        return Err(
            "Przy dostępie z sieci podaj, kto może drukować (adres, początek adresu albo zakres)."
                .into(),
        );
    }
    let mut guard = RUN.lock().unwrap();
    if guard.is_some() {
        return Err("Most już działa. Najpierw go zatrzymaj.".into());
    }
    let ip = if lan {
        Ipv4Addr::UNSPECIFIED
    } else {
        Ipv4Addr::LOCALHOST
    };
    let listener = TcpListener::bind(SocketAddr::from((ip, port as u16)))
        .map_err(|e| format!("Nie można zająć portu {port}: {e}. Może jest już używany."))?;
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let stop = Arc::new(AtomicBool::new(false));
    let stats = Arc::new(Mutex::new(Stats::default()));
    let (t_stop, t_stats, t_allow, t_path) =
        (stop.clone(), stats.clone(), allow.clone(), path.clone());
    let handle = thread::spawn(move || {
        while !t_stop.load(Ordering::Relaxed) {
            match listener.accept() {
                Ok((s, addr)) => {
                    let ok = match addr.ip() {
                        std::net::IpAddr::V4(v4) => allowed(v4, &t_allow),
                        _ => false,
                    };
                    if !ok {
                        t_stats.lock().unwrap().last_error = format!(
                            "Odrzucono połączenie z {}: adres nie jest na liście.",
                            addr.ip()
                        );
                        continue;
                    }
                    let _ = s.set_nonblocking(false);
                    handle(s, &t_path, &t_stats);
                }
                Err(e) if e.kind() == io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(100))
                }
                Err(_) => thread::sleep(Duration::from_millis(300)),
            }
        }
    });
    *guard = Some(Running {
        stop,
        stats,
        port: port as u16,
        usb: path,
        lan,
        allow,
        handle,
    });
    drop(guard);
    Ok(status())
}

pub fn stop() -> V {
    let r = RUN.lock().unwrap().take();
    if let Some(r) = r {
        r.stop.store(true, Ordering::Relaxed);
        let _ = r.handle.join();
    }
    status()
}

pub fn status() -> V {
    match RUN.lock().unwrap().as_ref() {
        None => json!({"running":false}),
        Some(r) => {
            let s = r.stats.lock().unwrap().clone();
            json!({"running":true,"port":r.port,"usb":r.usb,"lan":r.lan,"allow":r.allow,
                "jobs":s.jobs,"bytes":s.bytes,"lastClient":s.last_client,"lastError":s.last_error,"lastAt":s.last_at})
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    static LOCK: Mutex<()> = Mutex::new(());
    fn free_port() -> u16 {
        TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port()
    }
    /// A stand-in printer: collects what it receives and answers once.
    fn fake_printer() -> (String, thread::JoinHandle<Vec<u8>>) {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = format!("loop:{}", l.local_addr().unwrap());
        let h = thread::spawn(move || {
            let (mut s, _) = l.accept().unwrap();
            s.set_read_timeout(Some(Duration::from_millis(1500)))
                .unwrap();
            let mut got = vec![];
            let mut b = [0u8; 1024];
            while let Ok(n) = s.read(&mut b) {
                if n == 0 {
                    break;
                }
                got.extend_from_slice(&b[..n]);
                let _ = s.write_all(b"OK");
            }
            got
        });
        (addr, h)
    }
    #[test]
    fn address_rules() {
        let a = |s: &str| s.parse::<Ipv4Addr>().unwrap();
        let list = vec![
            "10.20.0.15".to_string(),
            "192.0.2.".into(),
            "198.51.100.0/24".into(),
        ];
        assert!(allowed(a("127.0.0.1"), &[]));
        assert!(allowed(a("10.20.0.15"), &list) && !allowed(a("10.20.0.16"), &list));
        assert!(allowed(a("192.0.2.77"), &list) && !allowed(a("192.0.20.1"), &list));
        assert!(allowed(a("198.51.100.200"), &list) && !allowed(a("198.51.101.1"), &list));
        assert!(!allowed(a("203.0.113.5"), &[]));
        for good in [
            "10.0.0.1",
            "10.20.",
            "10.20.0.",
            "10.0.0.0/8",
            "10.0.0.0/32",
        ] {
            assert!(valid_entry(good), "{good}");
        }
        for bad in [
            "",
            "10.20",
            "a.b.c.d",
            "10.0.0.0/7",
            "10.0.0.0/33",
            "1.2.3.4.",
            "300.1.1.1",
            "*",
        ] {
            assert!(!valid_entry(bad), "{bad}");
        }
    }
    #[test]
    fn refuses_unsafe_or_wrong_settings() {
        let _g = LOCK.lock().unwrap();
        let port = free_port();
        assert!(start(&json!({"port":80,"usb":"x"})).is_err());
        assert!(start(&json!({"port":port,"usb":""})).is_err());
        assert!(start(&json!({"port":port,"usb":"x","lan":true}))
            .unwrap_err()
            .contains("kto może"));
        assert!(start(&json!({"port":port,"usb":"x","lan":true,"allow":["nope"]})).is_err());
        assert!(!status()["running"].as_bool().unwrap());
    }
    #[test]
    fn passes_data_and_answers_and_stops() {
        let _g = LOCK.lock().unwrap();
        let (usb_path, printer) = fake_printer();
        let port = free_port();
        let s = start(&json!({"port":port,"usb":usb_path})).unwrap();
        assert!(s["running"].as_bool().unwrap());
        assert!(start(&json!({"port":free_port(),"usb":"x"}))
            .unwrap_err()
            .contains("już działa"));
        let mut c = TcpStream::connect(("127.0.0.1", port)).unwrap();
        c.write_all(b"^XA^FDtest^FS^XZ").unwrap();
        c.shutdown(std::net::Shutdown::Write).unwrap();
        c.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
        let mut reply = vec![];
        let _ = c.read_to_end(&mut reply);
        assert_eq!(reply, b"OK");
        thread::sleep(Duration::from_millis(600));
        let st = status();
        assert_eq!(st["jobs"], 1);
        assert_eq!(st["bytes"], 16);
        assert_eq!(st["lastClient"], "127.0.0.1");
        assert_eq!(st["lastError"], "");
        let stopped = stop();
        assert!(!stopped["running"].as_bool().unwrap());
        assert_eq!(printer.join().unwrap(), b"^XA^FDtest^FS^XZ");
        assert!(TcpStream::connect(("127.0.0.1", port)).is_err());
    }
}
