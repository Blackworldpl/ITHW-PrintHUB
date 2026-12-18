#[path = "asset.rs"]
pub mod asset;
#[path = "device.rs"]
pub mod device;
#[path = "files.rs"]
mod files;
#[path = "service.rs"]
mod service;
#[path = "setup.rs"]
pub mod setup;
#[path = "vars.rs"]
pub mod vars;
use crate::storage::{valid, R};
use crate::usb;
use regex::Regex;
use serde_json::{json, Value as V};
use std::io::{self, ErrorKind, Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::time::{Duration, Instant};
fn ms(n: u32) -> Duration {
    Duration::from_millis(n.into())
}
fn frame(mut reader: impl Read, out: &mut [u8]) -> io::Result<usize> {
    let mut start = None;
    let mut n = 0;
    for _ in 0..8192 {
        let mut b = [0];
        if reader.read(&mut b)? == 0 {
            if n > 0 && !matches!(start, Some(b'"' | 2)) {
                return Ok(n);
            }
            break;
        }
        let c = b[0];
        if let Some(first) = start {
            if match first {
                b'"' => c == b'"',
                2 => c == 3,
                _ => matches!(c, b'\r' | b'\n'),
            } {
                return Ok(n);
            }
        } else {
            if matches!(c, b' ' | b'\r' | b'\n') {
                continue;
            }
            start = Some(c);
            if matches!(c, b'"' | 2) {
                continue;
            }
        }
        out[n] = c;
        n += 1;
        if start == Some(b'?') {
            return Ok(n);
        }
        if n == out.len() {
            break;
        }
    }
    Err(ErrorKind::UnexpectedEof.into())
}

fn timed_out(e: &io::Error) -> bool {
    matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut)
}
fn collect(c: &mut Conn, out: &mut [u8], read: u32, flags: &mut i32) -> io::Result<usize> {
    let stop = Instant::now() + ms(30000);
    let mut quiet = Instant::now() + ms(read.max(3500));
    let mut n = 0;
    while n < out.len() && Instant::now() < stop {
        match c.read_some(&mut out[n..], 50) {
            Ok(0) => {
                *flags = 1;
                return Ok(n);
            }
            Ok(k) => {
                n += k;
                quiet = Instant::now() + ms(850);
            }
            Err(e) if timed_out(&e) => {
                if Instant::now() >= quiet {
                    return Ok(n);
                }
            }
            Err(e) => return Err(e),
        }
    }
    *flags = 2;
    Ok(n)
}

#[test]
fn response_formats() {
    for (wire, expected) in [
        (" \r\"abc\"", "abc"),
        ("\x02ok\x03", "ok"),
        ("?\r", "?"),
        ("abc\n", "abc"),
        ("\"\"", ""),
    ] {
        let mut buf = [0; 32];
        let n = frame(wire.as_bytes(), &mut buf).unwrap();
        assert_eq!(&buf[..n], expected.as_bytes());
    }
    assert!(frame(&b"\"partial"[..], &mut [0; 32]).is_err());
    assert!(frame(&b"abcd"[..], &mut [0; 4]).is_err());
}

/// Drops what the printer sent after the last framed reply (often a trailing CR LF). Closing a socket with
/// unread data makes Windows send a reset instead of a normal close, and the printer may then lose the
/// command that was just written.
fn drain(s: &TcpStream) {
    if s.set_nonblocking(true).is_err() {
        return;
    }
    let mut buf = [0u8; 512];
    let mut r = s;
    while let Ok(n) = r.read(&mut buf) {
        if n == 0 {
            break;
        }
    }
    let _ = s.set_nonblocking(false);
}
/// Ends a send-only connection cleanly: FIN after the data, then up to 500 ms for the printer to close its side.
fn finish(mut s: TcpStream) {
    let _ = s.flush();
    let _ = s.shutdown(std::net::Shutdown::Write);
    let _ = s.set_read_timeout(Some(ms(500)));
    let start = Instant::now();
    let mut buf = [0u8; 512];
    while start.elapsed() < ms(500) {
        match s.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(_) => {}
        }
    }
}
/// An open channel to the printer: TCP 9100 or a USB cable. Both carry the same ZPL/SGD traffic.
enum Conn {
    Tcp(TcpStream),
    Usb(usb::Port),
}
impl Conn {
    fn write_all(&mut self, data: &[u8], timeout: u32) -> io::Result<()> {
        match self {
            Conn::Tcp(s) => {
                s.set_write_timeout(Some(ms(timeout)))?;
                s.write_all(data)?;
                s.flush()
            }
            Conn::Usb(p) => p.write_all(data, timeout),
        }
    }
    /// Ok(0) only when a TCP peer closed the connection. No data in time is WouldBlock/TimedOut.
    fn read_some(&mut self, buf: &mut [u8], timeout: u32) -> io::Result<usize> {
        match self {
            Conn::Tcp(s) => {
                s.set_read_timeout(Some(ms(timeout.max(1))))?;
                s.read(buf)
            }
            Conn::Usb(p) => p.read(buf, timeout),
        }
    }
    fn drain(&mut self) {
        match self {
            Conn::Tcp(s) => drain(s),
            Conn::Usb(p) => {
                let mut buf = [0u8; 512];
                for _ in 0..64 {
                    if p.read(&mut buf, 30).is_err() {
                        break;
                    }
                }
            }
        }
    }
    /// Ends a send-only exchange. TCP closes cleanly; a USB channel stays open for the next command.
    fn done(self) -> Option<Conn> {
        match self {
            Conn::Tcp(s) => {
                finish(s);
                None
            }
            usb => Some(usb),
        }
    }
}
/// Reads with the session timeout; used through a BufReader so USB is read in whole packets.
struct Timed<'a> {
    conn: &'a mut Conn,
    timeout: u32,
}
impl Read for Timed<'_> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.conn.read_some(buf, self.timeout)
    }
}
enum Target {
    Tcp(std::net::SocketAddr),
    Usb(String),
}
fn number(v: &V) -> R<f64> {
    let s = v.as_str().ok_or("Brak wartości")?.replace(',', ".");
    if !s.bytes().all(|b| b.is_ascii_digit() || b == b'.') {
        return Err("Błędna liczba".into());
    }
    s.parse().map_err(|_| "Błędna liczba".into())
}
const FIELDS: [&str; 4] = [
    "print.tone_zpl",
    "media.speed",
    "ezpl.print_width",
    "zpl.label_length",
];
const EXTRA: [&str; 4] = [
    "zpl.left_position",
    "zpl.label_top",
    "ezpl.tear_off",
    "ezpl.print_method",
];
fn check(key: &str, v: &V) -> R<String> {
    let text = v.as_str().ok_or("Brak wartości")?.trim();
    if key == "ezpl.print_method" {
        return match text.to_ascii_lowercase().as_str() {
            "direct thermal" | "thermal trans" => Ok(text.to_ascii_lowercase()),
            _ => Err("Nieznana metoda druku".into()),
        };
    }
    if matches!(key, "zpl.left_position" | "zpl.label_top" | "ezpl.tear_off") {
        let limit = if key == "zpl.left_position" {
            9999
        } else {
            120
        };
        let n = text
            .parse::<i32>()
            .map_err(|_| format!("Nieprawidłowa pozycja {key}"))?;
        if !(-limit..=limit).contains(&n) {
            return Err(format!("Poza zakresem {key}"));
        }
        return Ok(n.to_string());
    }
    let n = number(v)?;
    let ok = match key {
        "print.tone_zpl" => (0.0..=30.0).contains(&n),
        "media.speed" => (1.0..=18.0).contains(&n),
        "ezpl.print_width" => (2.0..=32000.0).contains(&n) && n.fract() == 0.0,
        "zpl.label_length" => (1.0..=32000.0).contains(&n) && n.fract() == 0.0,
        _ => false,
    };
    if !ok {
        return Err(format!("Niepoprawne ustawienie {key}"));
    }
    Ok(n.to_string())
}
fn model(s: &str) -> String {
    Regex::new(r"(?i)\b(?:R?(?:110|140|170|220)XI[0-9A-Z]*|105SL(?:PLUS)?|S4M|(?:ZT|ZD|ZQ|ZP|ZR|GX|GK|GC|QLN|QL|RW|ZM|ZE|LP|TLP|IMZ|MZ)[A-Z]*[0-9][A-Z0-9]*)(?:\s*\+|\s*PLUS)?").unwrap().find(s).map(|m|m.as_str().to_ascii_uppercase().replace("PLUS","+").replace(' ',"")).unwrap_or_default()
}
fn status(s: &str) -> R<&'static str> {
    let mut lines = s
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| l.split(',').collect::<Vec<_>>());
    let a = lines.next().unwrap_or_default();
    let b = lines.next().unwrap_or_default();
    if a.len() < 12 || b.len() < 11 {
        return Err("Niepełna odpowiedź ~HS".into());
    }
    let count = |v: &str| v.trim().parse::<u32>().map_err(|_| "Błąd ~HS");
    let busy = count(a[4])? > 0 || count(b[8])? > 0 || a[5] == "1" || a[7] == "1" || b[7] == "1";
    Ok(if a[1] == "1" {
        "Brak nośnika"
    } else if b[3] == "1" {
        "Brak taśmy"
    } else if b[2] == "1" {
        "Otwarta głowica"
    } else if a[2] == "1" {
        "Pauza"
    } else if busy {
        "Zajęta"
    } else {
        "Gotowa"
    })
}
struct Session {
    target: Target,
    connect: u32,
    read: u32,
    stream: Option<Conn>,
}
fn timeouts(n: &V) -> (u32, u32) {
    (
        n["connectTimeoutMs"]
            .as_u64()
            .unwrap_or(2000)
            .clamp(300, 30000) as u32,
        n["readTimeoutMs"]
            .as_u64()
            .unwrap_or(3000)
            .clamp(300, 60000) as u32,
    )
}
impl Session {
    /// A printer with a USB path (from the Konfiguracja page) is reached by cable, anything else by its IP.
    fn open(p: &V, n: &V) -> R<Self> {
        match p["usb"].as_str().map(str::trim).filter(|u| !u.is_empty()) {
            Some(path) => Self::usb(path, n),
            None => Self::new(p["ip"].as_str().unwrap_or(""), n),
        }
    }
    fn usb(path: &str, n: &V) -> R<Self> {
        if usb::parse_path(path).is_none() && !(cfg!(test) && path.starts_with("loop:")) {
            return Err("To nie jest drukarka Zebra na USB".into());
        }
        let (connect, read) = timeouts(n);
        Ok(Self {
            target: Target::Usb(path.to_owned()),
            connect,
            read,
            stream: None,
        })
    }
    fn is_usb(&self) -> bool {
        matches!(self.target, Target::Usb(_))
    }
    /// Closes the channel; the next command opens a new one (after a restart, an error or a ~HI fallback).
    fn reset(&mut self) {
        self.stream = None;
    }
    fn connect(&mut self) -> R<Conn> {
        match &mut self.target {
            Target::Tcp(addr) => TcpStream::connect_timeout(addr, ms(self.connect))
                .map(Conn::Tcp)
                .map_err(|e| e.to_string()),
            Target::Usb(path) => match usb::Port::open(path) {
                Ok(p) => Ok(Conn::Usb(p)),
                Err(e) => match usb::find_again(path) {
                    Some(again) if again != *path => {
                        let p = usb::Port::open(&again).map_err(|e| usb::open_error(&e))?;
                        *path = again;
                        Ok(Conn::Usb(p))
                    }
                    _ => Err(usb::open_error(&e)),
                },
            },
        }
    }
    fn new(host: &str, n: &V) -> R<Self> {
        if !valid(host) {
            return Err("Niepoprawny adres".into());
        }
        let port = n["port"].as_u64().unwrap_or(9100);
        if !(1..=65535).contains(&port) {
            return Err("Błędny port".into());
        }
        let (connect, read) = timeouts(n);
        let host = host.to_owned();
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let _ = tx.send(
                (host.as_str(), port as u16)
                    .to_socket_addrs()
                    .ok()
                    .and_then(|mut it| it.find(|a| a.is_ipv4())),
            );
        });
        let addr = rx
            .recv_timeout(ms(connect))
            .ok()
            .flatten()
            .ok_or("Nie znaleziono adresu IPv4")?;
        Ok(Self {
            target: Target::Tcp(addr),
            connect,
            read,
            stream: None,
        })
    }
    fn send(&mut self, cmd: &str, mode: u8) -> R<String> {
        let text = cmd
            .trim_start_matches('\u{feff}')
            .trim_end_matches(['\r', '\n'])
            .replace("\r\n", "\n")
            .replace('\r', "\n")
            .replace('\n', "\r\n")
            + "\r\n";
        if text.trim().is_empty() || text.len() > 1048576 {
            return Err("Puste polecenie lub przekroczono 1 MB".into());
        }
        let mut c = match self.stream.take() {
            Some(mut c) => {
                c.drain();
                c
            }
            None => self.connect()?,
        };
        let err = |e: io::Error| {
            if timed_out(&e) {
                "Brak odpowiedzi drukarki (limit czasu)".to_owned()
            } else {
                e.to_string()
            }
        };
        c.write_all(
            text.as_bytes(),
            self.read.max(6000 + 1000 * (text.len() / 65536) as u32),
        )
        .map_err(err)?;
        if mode == 0 {
            self.stream = c.done();
            return Ok("Wysłano".into());
        }
        let mut buf = vec![
            0;
            if mode == 1 {
                4096
            } else if mode == 3 {
                4194304
            } else {
                131072
            }
        ];
        let len = if mode == 1 {
            let reader = io::BufReader::with_capacity(
                4096,
                Timed {
                    conn: &mut c,
                    timeout: self.read,
                },
            );
            let n = frame(reader, &mut buf).map_err(err)?;
            self.stream = Some(c);
            n
        } else {
            let mut flags = 0;
            let n = collect(&mut c, &mut buf, self.read, &mut flags).map_err(err)?;
            if flags == 2 {
                return Err("Przekroczono limit odpowiedzi (30 s lub limit rozmiaru)".into());
            }
            if self.is_usb() {
                self.stream = Some(c);
            }
            n
        };
        Ok(String::from_utf8_lossy(&buf[..len])
            .replace(['\x02', '\x03'], "")
            .trim()
            .to_owned())
    }
    fn get(&mut self, k: &str) -> R<String> {
        self.send(&format!("! U1 getvar \"{k}\""), 1)
    }
    /// Sends bytes exactly as given (binary downloads such as ~DY ...,B,...), without newline conversion. Up to 8 MB.
    fn send_raw(&mut self, data: &[u8]) -> R<()> {
        if data.is_empty() || data.len() > 8 * 1048576 {
            return Err("Dane puste lub większe niż 8 MB".into());
        }
        // A fresh connection, closed when done, so the binary block is never mixed with a pending reply.
        self.stream = None;
        let mut c = self.connect()?;
        c.write_all(
            data,
            self.read.max(6000) + 1000 * (data.len() / 65536) as u32,
        )
        .map_err(|e| e.to_string())?;
        self.stream = c.done();
        Ok(())
    }
    fn settings(&mut self, keys: &[&str]) -> R<(V, String)> {
        let mut values = json!({});
        let mut tone = FIELDS[0];
        for &k in keys {
            let mut s = self.get(k)?;
            if k == FIELDS[0] && s == "?" {
                tone = "print.tone";
                s = self.get(tone)?
            }
            values[k] = json!(check(k, &json!(s))?);
        }
        Ok((values, tone.into()))
    }
}
fn identity(raw: &str) -> R<V> {
    let parts: Vec<_> = raw.split(',').map(str::trim).collect();
    if parts.len() < 3 || parts[0].is_empty() || parts[1].is_empty() {
        return Err("Brak identyfikacji Zebra".into());
    }
    let dpm = parts[2].parse::<u32>().map_err(|_| "Brak rozdzielczości")?;
    if ![6, 8, 12, 24].contains(&dpm) {
        return Err("Nieznana rozdzielczość".into());
    }
    Ok(json!({"model":parts[0],"firmware":parts[1],"dpm":dpm,"code":model(parts[0])}))
}
pub fn run(q: V) -> R<V> {
    let p = &q["printer"];
    let op = q["op"].as_str().unwrap_or("");
    let mut s = Session::open(p, &q["network"])?;
    if op == "console" {
        let response = s.send(q["text"].as_str().unwrap_or(""), 2)?;
        return Ok(json!({"detail":"Wysłano","response":response}));
    }
    let mut out = s
        .get("device.host_identification")
        .and_then(|a| identity(&a))
        .or_else(|_| {
            s.reset();
            identity(&s.send("~HI", 1)?)
        })?;
    out["detail"] = json!(format!(
        "{} · {} pkt/mm · {}",
        out["model"].as_str().unwrap(),
        out["dpm"],
        out["firmware"].as_str().unwrap()
    ));
    if op == "identify" {
        return Ok(out);
    }
    if op == "status" {
        let state = status(&s.send("~HS", 2)?)?;
        out["state"] = json!(state);
        out["attention"] = json!(state != "Gotowa");
        out["detail"] = json!(state);
        return Ok(out);
    }
    if op == "diagnose" {
        return service::diagnose(
            &mut s,
            out,
            p["serial"].as_str().unwrap_or("").trim(),
            q["wearLimitKm"].as_f64().unwrap_or(0.0).clamp(0.0, 1000.0),
        );
    }
    let serial = s.get("device.unique_id")?;
    let expected = p["serial"].as_str().unwrap_or("").trim();
    if !expected.is_empty() && !expected.eq_ignore_ascii_case(&serial) {
        return Err("Numer seryjny różni się od ewidencji".into());
    }
    out["serial"] = json!(serial);
    if matches!(op, "dump" | "network" | "set_ip" | "verify_ip") {
        if serial.len() < 4
            || !serial
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        {
            return Err("Nie można potwierdzić numeru seryjnego".into());
        }
        if op == "dump" {
            let report = s.send("! U1 getvar \"allcv\"", 3)?;
            if report.len() < 10 {
                return Err("Brak raportu allcv".into());
            }
            out["report"] = json!(report);
            return Ok(out);
        }
        let iface = match q["iface"].as_str() {
            Some("wlan") => "wlan",
            Some("internal_wired") => "internal_wired",
            _ => return Err("Nieznany interfejs".into()),
        };
        let mut current = json!({});
        for k in ["protocol", "addr", "netmask", "gateway"] {
            let val = s.get(&format!("{iface}.ip.{k}"))?;
            if val.is_empty() || val == "?" {
                return Err(format!("Drukarka nie udostępnia {iface}.ip.{k}"));
            }
            current[k] = json!(val)
        }
        out["iface"] = json!(iface);
        out["current"] = current;
        if op == "network" {
            return Ok(out);
        }
        if q["before"]["serial"] != serial
            || q["before"]["iface"] != iface
            || q["before"]["model"] != out["model"]
        {
            return Err("Inna drukarka lub interfejs".into());
        }
        let cmds = ip_commands(iface, &q["desired"])?;
        if op == "verify_ip" {
            for k in ["addr", "netmask", "gateway", "protocol"] {
                if out["current"][k] != q["desired"][k] {
                    return Err(format!("Niezgodne ustawienie {k}"));
                }
            }
            return Ok(out);
        }
        if q["before"] != out {
            return Err("Konfiguracja zmieniła się. Pobierz ją ponownie.".into());
        }
        s.send(&cmds, 0)?;
        return Ok(out);
    }
    match op {
        "read" => {
            let mut values = json!({});
            let mut unavailable = vec![];
            for &k in FIELDS.iter().chain(EXTRA.iter()) {
                match s.settings(&[k]) {
                    Ok((one, _)) => values[k] = one[k].clone(),
                    Err(_) => unavailable.push(k),
                }
            }
            if values.as_object().unwrap().is_empty() {
                return Err("Brak obsługiwanych parametrów".into());
            }
            out["values"] = values;
            out["detail"] = json!(format!(
                "Odczytano {} z 8 parametrów",
                8 - unavailable.len()
            ));
            out["unavailable"] = json!(unavailable);
        }
        "format" | "feed" | "printConfig" | "printNetwork" | "sensor" | "calibrate" => {
            return service::command(&mut s, op, out)
        }
        "files" | "upload" | "erase" => return files::run(&mut s, op, &q, out),
        "varnames" | "varget" | "varset" | "adminpw" => return vars::run(&mut s, op, &q, out),
        "snapshot" => return setup::snapshot(&mut s, out),
        "configure" => return setup::configure(&mut s, &q, &serial, out),
        "asset" => {
            // Dane z drukarki: nazwa (device.friendly_name), model z ~HI, numer seryjny i adres IP.
            // Lokalizacji drukarka nie zna, więc przychodzi z ewidencji PrintHUB.
            let read = |s: &mut Session, k: &str| match s.get(k) {
                Ok(v) if v != "?" => v,
                Ok(_) => String::new(),
                Err(_) => {
                    s.reset();
                    String::new()
                }
            };
            let mut name = read(&mut s, "device.friendly_name");
            if name.is_empty() {
                name = p["name"].as_str().unwrap_or("").to_owned();
            }
            let device_ip = read(&mut s, "ip.addr");
            let ip = if device_ip
                .parse::<std::net::Ipv4Addr>()
                .is_ok_and(|a| !a.is_unspecified())
            {
                device_ip
            } else {
                p["ip"].as_str().unwrap_or("").to_owned()
            };
            let (width, length) = match s.settings(&FIELDS[2..]) {
                Ok((v, _)) => (
                    number(&v[FIELDS[2]]).unwrap_or(0.0),
                    number(&v[FIELDS[3]]).unwrap_or(0.0),
                ),
                Err(_) => {
                    s.reset();
                    (0.0, 0.0)
                }
            };
            let me = asset::Info::from_json(&json!({
                "name": name,
                "model": asset::model_name(
                    out["model"].as_str().unwrap_or(""),
                    out["code"].as_str().unwrap_or("")
                ),
                "ip": ip,
                "serial": serial,
                "location": p["location"].as_str().unwrap_or(""),
            }));
            out["asset"] = me.to_json();
            out["width"] = json!(width);
            out["length"] = json!(length);
            if q["print"] != true {
                out["detail"] = json!(format!("Odczytano: {} · {}", me.name, me.model));
                return Ok(out);
            }
            let labels = match q["labels"].as_array() {
                Some(list) => list.iter().map(asset::Info::from_json).collect(),
                None => vec![me],
            };
            let dpm = out["dpm"].as_u64().unwrap_or(8) as u32;
            let (zpl, omitted) = asset::zpl(&labels, dpm, width, length)?;
            s.send(&zpl, 0)?;
            let mut detail = format!("Wysłano etykiety drukarek: {}", labels.len());
            if !omitted.is_empty() {
                detail += &format!(
                    " · bez kodu kreskowego (znaki spoza ASCII): {}",
                    omitted.join(", ")
                );
            }
            out["detail"] = json!(detail);
            out["printed"] = json!(labels.len());
        }
        "rename" | "clock" | "restart" | "media" | "print" => {
            return device::run(&mut s, op, &q, &serial, out)
        }
        "label" => {
            let d = out["dpm"].as_u64().unwrap() as i32;
            let mut o = crate::label::Options::from_json(&q["label"]);
            o.dpm = d;
            if o.width == 0.0 || o.height == 0.0 {
                let (v, _) = s.settings(&FIELDS[2..])?;
                o.width = number(&v[FIELDS[2]])? / d as f64;
                o.height = number(&v[FIELDS[3]])? / d as f64;
                o.width = (o.width * 10.0).round() / 10.0;
                o.height = (o.height * 10.0).round() / 10.0;
            }
            o.name = p["name"].as_str().unwrap_or("").to_owned();
            o.ip = p["ip"].as_str().unwrap_or("").to_owned();
            o.model = out["model"].as_str().unwrap_or("").to_owned();
            o.firmware = out["firmware"].as_str().unwrap_or("").to_owned();
            o.serial = serial.clone();
            o.code = format!("{:06}", uuid::Uuid::new_v4().as_u128() % 1_000_000);
            o.printed_at = q["printedAt"]
                .as_str()
                .unwrap_or("")
                .chars()
                .take(16)
                .collect();
            o.facts = label_facts(&mut s);
            let layout = crate::label::create(&o)?;
            s.send(&layout.to_zpl(), 0)?;
            let mut detail = format!(
                "Wysłano {} · {} · {} × {} pkt{}",
                o.code,
                o.dimensions(),
                layout.width,
                layout.height,
                if layout.rotated { " · pionowo" } else { "" }
            );
            if !layout.omitted.is_empty() {
                detail += &format!(" · bez: {}", layout.omitted.join(", "))
            }
            out["detail"] = json!(detail);
            out["test"] = json!(o.code);
        }
        "preview" | "apply" => {
            let t = &q["template"];
            if out["code"] == ""
                || model(t["model"].as_str().unwrap_or("")) != out["code"]
                || out["dpm"] != t["dpm"]
            {
                return Err("Niezgodny model lub rozdzielczość".into());
            }
            if serial.len() < 4
                || !serial
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
            {
                return Err("Nie można potwierdzić numeru seryjnego".into());
            }
            if t["backup"] == true && (t["serial"] != serial || t["printerId"] != p["id"]) {
                return Err("Kopia z innego urządzenia".into());
            }
            if let Some(source) = t["sourceSerial"].as_str() {
                if source.eq_ignore_ascii_case(&serial) {
                    return Err("Drukarka jest źródłem tego klonowania".into());
                }
            }
            let values = t["values"].as_object().ok_or("Brak parametrów")?;
            if values.is_empty() {
                return Err("Pusty szablon".into());
            }
            for (k, v) in values {
                check(k, v)?;
            }
            let keys: Vec<_> = values.keys().map(String::as_str).collect();
            let (before, tone) = s.settings(&keys)?;
            let mut diff = vec![];
            let mut commands = String::new();
            for (k, v) in values {
                let value = check(k, v)?;
                if before[k] != value {
                    diff.push(format!("{k}: {} → {value}", before[k].as_str().unwrap()));
                    let key = if k == FIELDS[0] { &tone } else { k };
                    commands += &format!("! U1 setvar \"{key}\" \"{value}\"\r\n");
                }
            }
            out["requested"] = t["values"].clone();
            out["changed"] = json!(diff.len());
            out["values"] = before;
            out["detail"] = json!(if diff.is_empty() {
                "Zgodna".into()
            } else {
                diff.join("\n")
            });
            if op == "apply" {
                if q["before"] != out {
                    return Err("Stan zmienił się od podglądu".into());
                }
                if commands.is_empty() {
                    return Ok(out);
                }
                s.send(&commands, 0)?;
                std::thread::sleep(ms(400));
                if s.get("device.unique_id")
                    .map_err(|e| format!("Wysłano, brak potwierdzenia SN: {e}"))?
                    != serial
                {
                    return Err("Wysłano, zmieniła się tożsamość urządzenia".into());
                }
                let (after, _) = s
                    .settings(&keys)
                    .map_err(|e| format!("Wysłano, brak weryfikacji: {e}"))?;
                for (k, v) in values {
                    if after[k] != check(k, v)? {
                        return Err(format!("Nie potwierdzono zmiany {k}"));
                    }
                }
                out["detail"] = json!("Zapisano i zweryfikowano");
                out["values"] = after;
            }
        }
        _ => return Err("Nieznana operacja".into()),
    }
    Ok(out)
}
/// Settings printed on the test label so the operator can compare paper with configuration. Missing keys are skipped.
fn label_facts(s: &mut Session) -> Vec<(String, String)> {
    let mut facts = vec![];
    let mut get = |k: &str| {
        s.get(k)
            .ok()
            .map(|v| v.trim().to_owned())
            .filter(|v| !v.is_empty() && v != "?")
    };
    let tone = get(FIELDS[0]).or_else(|| get("print.tone"));
    if let Some(v) = tone {
        facts.push(("Zaczernienie".into(), v))
    }
    if let Some(v) = get("media.speed") {
        facts.push(("Predkosc".into(), format!("{v} ips")))
    }
    if let Some(v) = get("ezpl.print_method") {
        facts.push(("Druk".into(), v))
    }
    if let Some(v) = get("ezpl.media_type") {
        facts.push(("Nosnik".into(), v))
    }
    if let Some(v) = get("odometer.total_print_length").and_then(|v| centimetres(&v)) {
        facts.push(("Przebieg".into(), format!("{:.2} km", v / 100_000.0)))
    }
    facts
}
/// "1234 INCHES, 3134 CENTIMETERS" (odometer readings) to centimetres.
pub fn centimetres(raw: &str) -> Option<f64> {
    let up = raw.to_ascii_uppercase();
    for part in up.split(',') {
        let part = part.trim();
        if let Some(n) = part
            .strip_suffix("CENTIMETERS")
            .or_else(|| part.strip_suffix("CM"))
        {
            return n.trim().parse().ok();
        }
    }
    for part in up.split(',') {
        let part = part.trim();
        if let Some(n) = part
            .strip_suffix("INCHES")
            .or_else(|| part.strip_suffix("IN"))
        {
            return n.trim().parse::<f64>().ok().map(|v| v * 2.54);
        }
    }
    None
}
#[test]
fn formats() {
    assert_eq!(model("Zebra ZQ610 Plus"), "ZQ610+");
    assert!(identity("ZT411,V1,8,0").is_ok());
    assert!(check("ip.addr", &json!("1")).is_err());
    assert!(check(FIELDS[0], &json!("31")).is_err());
    assert_eq!(centimetres("1234 INCHES, 3134 CENTIMETERS"), Some(3134.0));
    assert_eq!(centimetres("100 INCHES"), Some(254.0));
    assert_eq!(centimetres("?"), None);
    assert!(status("bad").is_err());
}

#[test]
fn fake_zebra() {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let t = std::thread::spawn(move || {
        use std::io::BufRead;
        let (mut client, _) = listener.accept().unwrap();
        let mut line = String::new();
        std::io::BufReader::new(&client)
            .read_line(&mut line)
            .unwrap();
        assert_eq!(line, "! U1 getvar \"device.host_identification\"\r\n");
        client.write_all(b"\"ZT411,V1,8,0\"\r\n").unwrap();
    });
    let r =
        run(json!({"op":"identify","printer":{"ip":"127.0.0.1"},"network":{"port":port}})).unwrap();
    assert_eq!(r["code"], "ZT411");
    t.join().unwrap();
}

pub fn ip_commands(iface: &str, v: &V) -> R<String> {
    use std::net::Ipv4Addr;
    let parse = |k: &str| {
        v[k].as_str()
            .unwrap_or("")
            .parse::<Ipv4Addr>()
            .map(u32::from)
            .map_err(|_| format!("Błędny adres: {k}"))
    };
    let ip = parse("addr")?;
    let mask = parse("netmask")?;
    let gw = parse("gateway")?;
    let host =
        |a: u32| !matches!(a >> 24, 0 | 127 | 224..=255) && a & !mask != 0 && a & !mask != !mask;
    if !(1..=30).contains(&mask.leading_ones())
        || mask.leading_ones() != mask.count_ones()
        || !host(ip)
    {
        return Err("Nieprawidłowy adres hosta lub maska /1–/30".into());
    }
    if gw != 0 && (!host(gw) || gw == ip || gw & mask != ip & mask) {
        return Err("Brama musi być innym hostem w tej podsieci lub 0.0.0.0".into());
    }
    if v["protocol"] != "permanent" {
        return Err("Wymagany stały adres".into());
    }
    Ok(["netmask", "gateway", "protocol", "addr"]
        .iter()
        .map(|k| {
            format!(
                "! U1 setvar \"{iface}.ip.{k}\" \"{}\"\r\n",
                v[*k].as_str().unwrap()
            )
        })
        .collect())
}
#[test]
fn static_ip_plan() {
    let mut v = json!({"protocol":"permanent","addr":"192.0.2.42","gateway":"192.0.2.1","netmask":"255.255.255.0"});
    assert!(ip_commands("wlan", &v)
        .unwrap()
        .ends_with("\"wlan.ip.addr\" \"192.0.2.42\"\r\n"));
    for (k, bad) in [
        ("addr", "192.0.2.255"),
        ("addr", "192.0.2.0"),
        ("gateway", "192.0.3.1"),
        ("netmask", "255.0.255.0"),
        ("addr", "bad\n~JR"),
    ] {
        let old = v[k].clone();
        v[k] = json!(bad);
        assert!(ip_commands("internal_wired", &v).is_err());
        v[k] = old;
    }
}

#[test]
fn validate_clone_settings() {
    for k in EXTRA[..3].iter() {
        assert_eq!(check(k, &json!("-12")).unwrap(), "-12");
        assert!(check(k, &json!("1.2")).is_err());
    }
    assert!(check("ezpl.tear_off", &json!("-121")).is_err());
    assert!(check("zpl.label_top", &json!("121")).is_err());
    assert_eq!(
        check("ezpl.print_method", &json!("DIRECT THERMAL")).unwrap(),
        "direct thermal"
    );
    for invalid in ["thermal trans\n~JR", "?", "unknown"] {
        assert!(check("ezpl.print_method", &json!(invalid)).is_err())
    }
    assert!(check("wlan.ip.addr", &json!("1")).is_err());
}
#[test]
fn clone_recheck_and_verify() {
    use std::io::BufRead;
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = server.local_addr().unwrap().port();
    let handle = std::thread::spawn(move || {
        let mut writes = 0;
        for stage in 0..4 {
            let (mut client, _) = server.accept().unwrap();
            client.set_read_timeout(Some(ms(4000))).unwrap();
            let mut reader = std::io::BufReader::new(client.try_clone().unwrap());
            for _ in 0..[3, 3, 4, 2][stage] {
                let mut cmd = String::new();
                reader.read_line(&mut cmd).unwrap();
                if cmd.starts_with("! U1 setvar") {
                    assert_eq!(stage, 2);
                    assert_eq!(cmd, "! U1 setvar \"zpl.label_top\" \"-5\"\r\n");
                    writes += 1;
                    break;
                }
                let val = match cmd.split('"').nth(1).unwrap() {
                    "device.host_identification" => "ZT411,V1,8,0",
                    "device.unique_id" => "AB1234",
                    "zpl.label_top" => ["0", "1", "0", "-5"][stage],
                    _ => panic!("unexpected command"),
                };
                write!(client, "\"{val}\"\r\n").unwrap()
            }
        }
        writes
    });
    let mut q = json!({"printer":{"ip":"127.0.0.1","serial":"AB1234"},"network":{"port":port},"op":"preview",
        "template":{"model":"ZT411","dpm":8,"values":{"zpl.label_top":"-5"}}});
    let plan = run(q.clone()).unwrap();
    assert_eq!(plan["changed"], 1);
    q["op"] = json!("apply");
    q["before"] = plan;
    assert!(run(q.clone()).unwrap_err().contains("Stan zmienił"));
    assert_eq!(run(q).unwrap()["values"]["zpl.label_top"], "-5");
    assert_eq!(handle.join().unwrap(), 1)
}
#[test]
fn test_label_reads_format_and_settings() {
    use std::io::BufRead;
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = server.local_addr().unwrap().port();
    let handle = std::thread::spawn(move || {
        let (mut client, _) = server.accept().unwrap();
        client.set_read_timeout(Some(ms(4000))).unwrap();
        let mut reader = std::io::BufReader::new(client.try_clone().unwrap());
        let mut zpl = String::new();
        loop {
            let mut line = String::new();
            if reader.read_line(&mut line).unwrap() == 0 {
                break;
            }
            if line.starts_with("! U1 getvar") {
                let val = match line.split('"').nth(1).unwrap() {
                    "device.host_identification" => "ZT231,V92.21.39Z,8,2048KB",
                    "device.unique_id" => "52J214700123",
                    "ezpl.print_width" => "800",
                    "zpl.label_length" => "1216",
                    "print.tone_zpl" => "22",
                    "media.speed" => "4",
                    "ezpl.print_method" => "thermal trans",
                    "ezpl.media_type" => "gap/notch",
                    "odometer.total_print_length" => "49213 INCHES, 125001 CENTIMETERS",
                    _ => "?",
                };
                write!(client, "\"{val}\"\r\n").unwrap();
            } else {
                zpl += &line;
                if zpl.contains("^XZ") {
                    break;
                }
            }
        }
        zpl
    });
    let r=run(json!({"op":"label","printer":{"ip":"127.0.0.1","name":"Magazyn ^XZ"},"network":{"port":port},
        "label":{"width":0,"height":0,"orientation":"auto"},"printedAt":"2026-12-15 10:00"})).unwrap();
    let zpl = handle.join().unwrap();
    assert_eq!(r["test"].as_str().unwrap().len(), 6);
    assert!(
        r["detail"].as_str().unwrap().contains("100 × 152 mm"),
        "{}",
        r["detail"]
    );
    assert!(
        zpl.starts_with("^XA\r\n^BY2,3,10\r\n") && !zpl.contains("^PW") && !zpl.contains("^LL")
    );
    for text in [
        "Zaczernienie 22",
        "Predkosc 4 ips",
        "Przebieg 1.25 km",
        "SN 52J214700123",
        "ZT231 | V92.21.39Z",
        "Magazyn _5EXZ",
    ] {
        assert!(zpl.contains(text), "{text}")
    }
    assert_eq!(zpl.matches("^XZ").count(), 1);
}
#[test]
fn diagnose_reports_head_wear() {
    use std::io::BufRead;
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = server.local_addr().unwrap().port();
    std::thread::spawn(move || {
        // ~HS goes through a fresh connection; every getvar after it shares one.
        for (mut client, _) in server.incoming().flatten().map(|c| (c, ())) {
            client.set_read_timeout(Some(ms(3000))).unwrap();
            let mut reader = std::io::BufReader::new(client.try_clone().unwrap());
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 {
                    break;
                }
                if line.starts_with("~HS") {
                    write!(client,"\x02030,0,0,0800,000,0,0,0,000,0,0,0\x03\r\n\x02000,0,0,0,0,2,4,0,00000000,1,000\x03\r\n\x021234,0\x03\r\n").unwrap();
                    break;
                }
                let val = match line.split('"').nth(1).unwrap_or("") {
                    "device.host_identification" => "ZT411,V1,8,0",
                    "device.unique_id" => "AB1234",
                    "odometer.headnew" => "9449 INCHES, 24000 CENTIMETERS",
                    "odometer.headclean" => "39 INCHES, 100 CENTIMETERS",
                    "odometer.total_print_length" => "39370 INCHES, 100000 CENTIMETERS",
                    _ => "?",
                };
                write!(client, "\"{val}\"\r\n").unwrap();
            }
        }
    });
    let r=run(json!({"op":"diagnose","printer":{"ip":"127.0.0.1"},"network":{"port":port,"readTimeoutMs":800},"wearLimitKm":25})).unwrap();
    let wear = &r["service"]["metrics"]["wear"];
    assert_eq!(
        (
            wear["head"].as_f64(),
            wear["clean"].as_f64(),
            wear["total"].as_f64()
        ),
        (Some(0.24), Some(0.0), Some(1.0))
    );
    let r=run(json!({"op":"diagnose","printer":{"ip":"127.0.0.1"},"network":{"port":port,"readTimeoutMs":800},"wearLimitKm":0.2})).unwrap();
    assert!(
        r["service"]["warnings"].to_string().contains("od wymiany"),
        "{}",
        r["service"]
    );
}

/// Addresses to scan: "10.0.0.0/24", "10.0.0.10-10.0.0.60", "10.0.0.10-60" or one address. At most 1024 hosts.
pub fn scan_hosts(range: &str) -> R<Vec<std::net::Ipv4Addr>> {
    use std::net::Ipv4Addr;
    let range = range.trim();
    let ip = |s: &str| {
        s.trim()
            .parse::<Ipv4Addr>()
            .map(u32::from)
            .map_err(|_| format!("Niepoprawny adres: {}", s.trim()))
    };
    let (first, last) = if let Some((base, bits)) = range.split_once('/') {
        let bits: u32 = bits.trim().parse().map_err(|_| "Niepoprawna maska")?;
        if !(22..=32).contains(&bits) {
            return Err("Skanuj najwyżej /22 (1024 adresy)".into());
        }
        let mask = if bits == 0 {
            0
        } else {
            u32::MAX << (32 - bits)
        };
        let net = ip(base)? & mask;
        if bits >= 31 {
            (net, net | !mask)
        } else {
            (net + 1, (net | !mask) - 1)
        }
    } else if let Some((a, b)) = range.split_once('-') {
        let a = ip(a)?;
        let b = if b.contains('.') {
            ip(b)?
        } else {
            let n: u32 = b.trim().parse().map_err(|_| "Niepoprawny koniec zakresu")?;
            if n > 255 {
                return Err("Niepoprawny koniec zakresu".into());
            }
            (a & !255) | n
        };
        (a, b)
    } else {
        let a = ip(range)?;
        (a, a)
    };
    if last < first {
        return Err("Koniec zakresu jest przed początkiem".into());
    }
    if last - first >= 1024 {
        return Err("Zakres jest większy niż 1024 adresy".into());
    }
    let list: Vec<Ipv4Addr> = (first..=last)
        .map(Ipv4Addr::from)
        .filter(|a| {
            !a.is_unspecified() && !a.is_broadcast() && !a.is_multicast() && !a.is_loopback()
                || range.starts_with("127.")
        })
        .collect();
    if list.is_empty() {
        return Err("Pusty zakres".into());
    }
    Ok(list)
}
/// Finds Zebra printers: a short TCP connect to every address, then identification of the ones that answer.
pub fn discover(range: &str, network: &V) -> R<V> {
    use std::sync::{
        atomic::{AtomicUsize, Ordering},
        Mutex,
    };
    let hosts = scan_hosts(range)?;
    let port = network["port"]
        .as_u64()
        .filter(|p| (1..=65535).contains(p))
        .unwrap_or(9100) as u16;
    let wait = ms(network["connectTimeoutMs"]
        .as_u64()
        .unwrap_or(2000)
        .clamp(200, 800) as u32);
    let next = AtomicUsize::new(0);
    let found = Mutex::new(vec![]);
    let other = Mutex::new(vec![]);
    std::thread::scope(|scope| {
        for _ in 0..hosts.len().min(64) {
            scope.spawn(|| loop {
                let i = next.fetch_add(1, Ordering::Relaxed);
                let Some(ip) = hosts.get(i) else { break };
                let addr = std::net::SocketAddr::from((*ip, port));
                if TcpStream::connect_timeout(&addr, wait).is_err() {
                    continue;
                }
                match probe(&ip.to_string(), network) {
                    Ok(v) => found.lock().unwrap().push(v),
                    Err(_) => other.lock().unwrap().push(ip.to_string()),
                }
            });
        }
    });
    let mut found = found.into_inner().unwrap();
    found.sort_by_key(|v| {
        v["ip"]
            .as_str()
            .unwrap_or("")
            .parse::<std::net::Ipv4Addr>()
            .map(u32::from)
            .unwrap_or(0)
    });
    let mut other = other.into_inner().unwrap();
    other.sort();
    Ok(json!({"scanned":hosts.len(),"printers":found,"other":other}))
}
fn probe(ip: &str, network: &V) -> R<V> {
    let mut s = Session::new(ip, network)?;
    let mut out = s
        .get("device.host_identification")
        .and_then(|a| identity(&a))
        .or_else(|_| {
            s.reset();
            identity(&s.send("~HI", 1)?)
        })?;
    out["ip"] = json!(ip);
    for (key, name) in [
        ("device.unique_id", "serial"),
        ("device.friendly_name", "name"),
    ] {
        let v = s.get(key).unwrap_or_default();
        out[name] = json!(if v == "?" || v.len() > 64 {
            String::new()
        } else {
            v.chars().filter(|c| !c.is_control()).collect()
        });
    }
    Ok(out)
}
#[test]
fn scan_ranges() {
    assert_eq!(scan_hosts("192.0.2.0/24").unwrap().len(), 254);
    assert_eq!(scan_hosts("192.0.2.10-20").unwrap().len(), 11);
    assert_eq!(scan_hosts("192.0.2.250-192.0.3.5").unwrap().len(), 12);
    assert_eq!(scan_hosts("192.0.2.7").unwrap().len(), 1);
    assert_eq!(scan_hosts("10.1.0.0/22").unwrap().len(), 1022);
    for bad in [
        "10.0.0.0/16",
        "10.0.0.9-3",
        "10.0.0.0-10.0.8.0",
        "abc",
        "10.0.0.1-300",
    ] {
        assert!(scan_hosts(bad).is_err(), "{bad}")
    }
}
#[test]
fn discovers_fake_zebra() {
    use std::io::BufRead;
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = server.local_addr().unwrap().port();
    std::thread::spawn(move || {
        for client in server.incoming().flatten() {
            let mut client = client;
            client.set_read_timeout(Some(ms(2000))).unwrap();
            let mut reader = std::io::BufReader::new(client.try_clone().unwrap());
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 {
                    break;
                }
                let val = match line.split('"').nth(1).unwrap_or("") {
                    "device.host_identification" => "ZD421-300dpi,V84.20.18Z,12,8176KB",
                    "device.unique_id" => "D4J222100555",
                    "device.friendly_name" => "Pakowanie 3",
                    _ => "?",
                };
                write!(client, "\"{val}\"\r\n").unwrap();
            }
        }
    });
    let r = discover("127.0.0.1", &json!({"port":port,"readTimeoutMs":800})).unwrap();
    assert_eq!(r["scanned"], 1);
    let p = &r["printers"][0];
    assert_eq!(
        (
            p["ip"].as_str(),
            p["serial"].as_str(),
            p["name"].as_str(),
            p["dpm"].as_u64()
        ),
        (
            Some("127.0.0.1"),
            Some("D4J222100555"),
            Some("Pakowanie 3"),
            Some(12)
        )
    );
}
#[test]
fn uploads_and_deletes_files() {
    use std::io::BufRead;
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = server.local_addr().unwrap().port();
    let handle = std::thread::spawn(move || {
        let mut stored: Vec<String> = vec!["OLD.GRF".into()];
        let mut seen = vec![];
        for client in server.incoming().flatten() {
            let mut client = client;
            client.set_read_timeout(Some(ms(1500))).unwrap();
            let mut reader = std::io::BufReader::new(client.try_clone().unwrap());
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 {
                    break;
                }
                if line.starts_with("! U1 getvar") {
                    let val = match line.split('"').nth(1).unwrap() {
                        "device.host_identification" => "ZT411,V1,8,0",
                        "device.unique_id" => "AB1234",
                        _ => "?",
                    };
                    write!(client, "\"{val}\"\r\n").unwrap();
                    continue;
                }
                seen.push(line.chars().take(30).collect::<String>());
                if line.starts_with("^XA^HWE") {
                    let body: String = stored
                        .iter()
                        .map(|f| format!("* E:{f}   100\r\n"))
                        .collect();
                    write!(client, "- DIR E:*.*\r\n{body}- 5000 bytes free\r\n").unwrap();
                    break;
                }
                if line.starts_with("~DGE:LOGO.GRF,4,2,") {
                    stored.push("LOGO.GRF".into())
                }
                if line.starts_with("^XA^IDE:OLD.GRF") {
                    stored.retain(|f| f != "OLD.GRF")
                }
                if line.contains("STOP") {
                    return seen;
                }
            }
        }
        seen
    });
    let base = json!({"printer":{"ip":"127.0.0.1"},"network":{"port":port,"readTimeoutMs":400},"drive":"E"});
    let mut q = base.clone();
    q["op"] = json!("files");
    assert_eq!(run(q).unwrap()["files"]["files"][0]["name"], "OLD.GRF");
    let mut q = base.clone();
    q["op"] = json!("upload");
    q["kind"] = json!("graphic");
    q["name"] = json!("logo");
    q["hex"] = json!("ff00ff00");
    q["rowBytes"] = json!(2);
    assert!(run(q).unwrap()["detail"]
        .as_str()
        .unwrap()
        .contains("E:LOGO.GRF"));
    let mut q = base.clone();
    q["op"] = json!("erase");
    q["file"] = json!("old.grf");
    assert!(run(q.clone()).unwrap()["detail"]
        .as_str()
        .unwrap()
        .contains("Usunięto"));
    assert!(run(q).unwrap_err().contains("Brak pliku"));
    let mut q = base.clone();
    q["op"] = json!("erase");
    q["file"] = json!("*.GRF");
    assert!(run(q).is_err());
    let mut q = base;
    q["op"] = json!("upload");
    q["kind"] = json!("font");
    q["name"] = json!("X");
    q["hex"] = json!("89504E47");
    assert!(run(q).unwrap_err().contains("TrueType"));
    let _ = std::net::TcpStream::connect(("127.0.0.1", port)).map(|mut c| c.write_all(b"STOP\r\n"));
    drop(handle);
}
#[test]
fn large_font_goes_binary() {
    use std::io::{BufRead, Read};
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = server.local_addr().unwrap().port();
    let size = 600_000usize;
    let handle = std::thread::spawn(move || {
        let mut stored = false;
        let mut got = 0usize;
        for client in server.incoming().flatten() {
            let mut client = client;
            client.set_read_timeout(Some(ms(1500))).unwrap();
            let mut reader = std::io::BufReader::new(client.try_clone().unwrap());
            let mut head = vec![];
            // Read up to the first newline or the ",," that ends a ~DY header.
            loop {
                let mut b = [0u8];
                if reader.read(&mut b).unwrap_or(0) == 0 {
                    break;
                }
                head.push(b[0]);
                if head.ends_with(b"\n") || head.starts_with(b"~DY") && head.ends_with(b",,") {
                    break;
                }
            }
            let line = String::from_utf8_lossy(&head).to_string();
            if line.starts_with("~DYE:BIG,B,T,600000,,") {
                let mut rest = vec![];
                let _ = reader.read_to_end(&mut rest);
                got = rest.len();
                stored = true;
                continue;
            }
            let mut line = line;
            loop {
                if line.starts_with("! U1 getvar") {
                    let val = match line.split('"').nth(1).unwrap() {
                        "device.host_identification" => "ZT411,V1,8,0",
                        "device.unique_id" => "AB1234",
                        _ => "?",
                    };
                    write!(client, "\"{val}\"\r\n").unwrap();
                } else if line.starts_with("^XA^HWE") {
                    write!(
                        client,
                        "{}- 5000 bytes free\r\n",
                        if stored { "* E:BIG.TTF 600000\r\n" } else { "" }
                    )
                    .unwrap();
                    break;
                } else if line.contains("STOP") {
                    return got;
                }
                line.clear();
                if reader.read_line(&mut line).unwrap_or(0) == 0 {
                    break;
                }
            }
        }
        got
    });
    let mut hex = String::from("00010000");
    hex.push_str(&"AB".repeat(size - 4));
    let q = json!({"op":"upload","printer":{"ip":"127.0.0.1"},"network":{"port":port,"readTimeoutMs":400},"drive":"E","kind":"font","name":"big","hex":hex});
    assert!(run(q).unwrap()["detail"]
        .as_str()
        .unwrap()
        .contains("E:BIG.TTF"));
    let _ = std::net::TcpStream::connect(("127.0.0.1", port)).map(|mut c| c.write_all(b"STOP\r\n"));
    assert_eq!(handle.join().unwrap(), size);
}
#[test]
fn renames_sets_clock_media_and_restarts() {
    use std::collections::HashMap;
    use std::io::BufRead;
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = server.local_addr().unwrap().port();
    std::thread::spawn(move || {
        let mut vars: HashMap<String, String> = [
            ("device.host_identification", "ZT411,V1,8,0"),
            ("device.unique_id", "AB1234"),
            ("device.friendly_name", "OLD"),
            ("rtc.date", "01-01-2020"),
            ("rtc.time", "00:00:00"),
            ("ezpl.media_type", "continuous"),
            ("ezpl.print_method", "thermal trans"),
            ("ezpl.print_width", "832"),
        ]
        .into_iter()
        .map(|(a, b)| (a.to_owned(), b.to_owned()))
        .collect();
        for client in server.incoming().flatten() {
            let mut client = client;
            client.set_read_timeout(Some(ms(1500))).unwrap();
            let mut reader = std::io::BufReader::new(client.try_clone().unwrap());
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 {
                    break;
                }
                let parts: Vec<&str> = line.split('"').collect();
                if line.starts_with("! U1 getvar") {
                    let v = vars.get(parts[1]).cloned().unwrap_or("?".into());
                    write!(client, "\"{v}\"\r\n").unwrap();
                    continue;
                }
                if line.starts_with("! U1 setvar") {
                    // This firmware keeps 17 characters of the name.
                    let v = if parts[1] == "device.friendly_name" {
                        parts[3].chars().take(17).collect()
                    } else {
                        parts[3].to_owned()
                    };
                    vars.insert(parts[1].to_owned(), v);
                }
            }
        }
    });
    let base = json!({"printer":{"ip":"127.0.0.1","serial":"AB1234"},"network":{"port":port,"readTimeoutMs":400}});
    let mut q = base.clone();
    q["op"] = json!("rename");
    q["name"] = json!("Przyjęcie 3");
    assert_eq!(run(q).unwrap()["detail"], "OLD → Przyjecie 3");
    let mut q = base.clone();
    q["op"] = json!("rename");
    q["name"] = json!("Bardzo długa nazwa drukarki");
    assert!(run(q).unwrap_err().contains("limit długości"));
    let mut q = base.clone();
    q["op"] = json!("clock");
    q["now"] = json!({"y":2026,"m":12,"d":15,"H":0,"M":0,"S":0});
    assert_eq!(
        run(q).unwrap()["detail"],
        "01-01-2020 00:00:00 → 12-15-2026 00:00:00"
    );
    let mut q = base.clone();
    q["op"] = json!("media");
    q["media"] =
        json!({"type":"gap/notch","method":"direct thermal","widthMm":100.0,"lengthMm":50.0});
    assert_eq!(
        run(q).unwrap()["detail"],
        "gap/notch · direct thermal · 100 × 50 mm (800 × 400 pkt)"
    );
    let mut q = base.clone();
    q["op"] = json!("media");
    q["media"] = json!({"type":"label","method":"direct thermal","widthMm":100.0,"lengthMm":50.0});
    assert!(run(q).is_err());
    let mut q = base.clone();
    q["op"] = json!("print");
    q["zpl"] = json!("^XA^FDa^FS^XZ\r\n^XA^FDb^FS^XZ");
    assert_eq!(run(q).unwrap()["printed"], 2);
    let mut q = base.clone();
    q["op"] = json!("print");
    q["zpl"] = json!("^XA^FDa^FS");
    assert!(run(q).is_err());
    let mut q = base;
    q["op"] = json!("restart");
    q["waitS"] = json!(30);
    assert!(run(q).unwrap()["detail"]
        .as_str()
        .unwrap()
        .starts_with("Wróciła po"));
}
#[test]
fn asset_label_reads_printer_and_prints() {
    use std::io::BufRead;
    use std::sync::{Arc, Mutex};
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = server.local_addr().unwrap().port();
    let printed = Arc::new(Mutex::new(String::new()));
    let sink = printed.clone();
    std::thread::spawn(move || {
        let vars = |k: &str| match k {
            "device.host_identification" => "ZT231-203dpi,V1,8,0",
            "device.unique_id" => "AB1234",
            "device.friendly_name" => "MAG-01",
            "ip.addr" => "192.0.2.44",
            "ezpl.print_width" => "832",
            "zpl.label_length" => "400",
            _ => "?",
        };
        for client in server.incoming().flatten() {
            let mut client = client;
            client.set_read_timeout(Some(ms(1500))).unwrap();
            let mut reader = std::io::BufReader::new(client.try_clone().unwrap());
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 {
                    break;
                }
                if line.starts_with("! U1 getvar") {
                    let v = vars(line.split('"').nth(1).unwrap_or(""));
                    write!(client, "\"{v}\"\r\n").unwrap();
                } else {
                    sink.lock().unwrap().push_str(&line);
                }
            }
        }
    });
    let base = json!({"op":"asset","printer":{"ip":"127.0.0.1","serial":"AB1234","name":"Wpis","location":"Magazyn A"},"network":{"port":port,"readTimeoutMs":400}});
    let r = run(base.clone()).unwrap();
    assert_eq!(
        r["asset"],
        json!({"name":"MAG-01","model":"ZEBRA ZT231","ip":"192.0.2.44","serial":"AB1234","location":"Magazyn A"})
    );
    assert_eq!(r["width"], 832.0);
    let wait = |n: usize| {
        for _ in 0..40 {
            if printed.lock().unwrap().matches("^XZ").count() >= n {
                break;
            }
            std::thread::sleep(ms(50));
        }
        printed.lock().unwrap().clone()
    };
    assert_eq!(wait(1), "", "bez print: true nic nie jest drukowane");
    let mut q = base.clone();
    q["print"] = json!(true);
    assert_eq!(run(q).unwrap()["printed"], 1);
    let z = wait(1);
    // Etykieta 800 pkt wyśrodkowana na 832 pkt.
    assert!(z.contains("^FO26,10^GB780,380,3^FS"));
    assert!(z.contains("^FDMAG-01^FS") && z.contains("^FDMagazyn A^FS"));
    let mut q = base.clone();
    q["print"] = json!(true);
    q["labels"] = json!([{"name":"A1","location":"Hala"},{"name":"A2","location":"Hala"}]);
    assert_eq!(run(q).unwrap()["printed"], 2);
    assert_eq!(wait(3).matches("^XZ").count(), 3);
    let mut q = base;
    q["printer"]["serial"] = json!("ZZ9999");
    assert!(run(q).unwrap_err().contains("Numer seryjny"));
}
