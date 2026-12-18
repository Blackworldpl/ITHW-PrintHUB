//! New-printer setup (the Konfiguracja page): read the current configuration, send a chosen set of
//! settings, read every one back and report which the printer accepted. Also turns pasted ZPL/SGD
//! code into the same settings so the page can show it as tiles.
use super::device::{self, ascii_name, MEDIA_TYPES};
use super::{check, ip_commands, ms, Session};
use crate::storage::R;
use regex::Regex;
use serde_json::{json, Map, Value as V};

/// Settings the tiles can change. Anything else goes through "raw" lines.
pub const KEYS: [&str; 16] = [
    "device.friendly_name",
    "ezpl.media_type",
    "ezpl.print_method",
    "ezpl.print_width",
    "zpl.label_length",
    "print.tone_zpl",
    "media.speed",
    "zpl.left_position",
    "zpl.label_top",
    "ezpl.tear_off",
    "media.printmode",
    "ezpl.power_up_action",
    "ezpl.head_close_action",
    "ezpl.print_orientation",
    "bluetooth.enable",
    "bluetooth.discoverable",
];
const ACTIONS: [&str; 5] = ["calibrate", "feed", "length", "no motion", "short cal"];
/// media.printmode takes one letter; firmware may answer with the word.
const MODES: [(&str, &str); 7] = [
    ("T", "tear off"),
    ("P", "peel off"),
    ("R", "rewind"),
    ("C", "cutter"),
    ("D", "delayed cut"),
    ("A", "applicator"),
    ("K", "kiosk"),
];

/// Checks and normalises one tile value. The result is what goes into setvar (no quotes possible).
pub fn value(key: &str, raw: &str) -> R<String> {
    let text = raw.trim();
    match key {
        "device.friendly_name" => {
            let name = ascii_name(text);
            if name.trim().is_empty() {
                return Err("Podaj nazwę drukarki".into());
            }
            Ok(name.trim().to_owned())
        }
        "ezpl.media_type" => {
            let t = text.to_ascii_lowercase();
            MEDIA_TYPES
                .iter()
                .find(|m| **m == t)
                .map(|m| m.to_string())
                .ok_or_else(|| "Nieznany rodzaj nośnika".into())
        }
        "media.printmode" => {
            let t = text.to_ascii_lowercase();
            MODES
                .iter()
                .find(|(l, w)| t == l.to_ascii_lowercase() || t == *w)
                .map(|(l, _)| l.to_string())
                .ok_or_else(|| "Nieznany tryb pracy".into())
        }
        "ezpl.power_up_action" | "ezpl.head_close_action" => {
            let t = text.to_ascii_lowercase();
            ACTIONS
                .iter()
                .find(|a| **a == t)
                .map(|a| a.to_string())
                .ok_or_else(|| "Nieznana akcja".into())
        }
        "ezpl.print_orientation" => match text.to_ascii_lowercase().as_str() {
            "normal" | "n" => Ok("normal".into()),
            "inverted" | "i" => Ok("inverted".into()),
            _ => Err("Orientacja: normalna albo odwrócona".into()),
        },
        "bluetooth.enable" | "bluetooth.discoverable" => match text.to_ascii_lowercase().as_str() {
            "on" | "yes" | "1" => Ok("on".into()),
            "off" | "no" | "0" => Ok("off".into()),
            _ => Err("Wybierz włączone albo wyłączone".into()),
        },
        k if KEYS.contains(&k) => check(k, &json!(text)),
        _ => Err(format!("Nieobsługiwane ustawienie {key}")),
    }
}

/// Whether what the printer reports matches what was sent.
fn same(key: &str, want: &str, got: &str) -> bool {
    match key {
        "media.printmode" => value(key, got).is_ok_and(|g| g == want),
        "device.friendly_name" => got.trim() == want,
        _ => value(key, got).map_or_else(
            |_| got.trim().eq_ignore_ascii_case(want),
            |g| g.eq_ignore_ascii_case(want),
        ),
    }
}

fn essid(raw: &str) -> R<String> {
    let t = raw.trim();
    if t.is_empty()
        || t.len() > 32
        || !t
            .chars()
            .all(|c| (c.is_ascii_graphic() || c == ' ') && c != '"' && c != '\\')
    {
        return Err("SSID: 1–32 znaki ASCII, bez cudzysłowu".into());
    }
    Ok(t.to_owned())
}

/// WPA2 pre-shared key from a passphrase (PBKDF2-HMAC-SHA1, 4096 rounds, SSID as salt), as 64 hex digits.
/// The printer gets only this key, never the passphrase.
pub fn wpa_psk(passphrase: &str, ssid: &str) -> R<String> {
    if passphrase.len() == 64 && passphrase.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Ok(passphrase.to_ascii_lowercase());
    }
    if !(8..=63).contains(&passphrase.len())
        || !passphrase.bytes().all(|b| (0x20..0x7f).contains(&b))
    {
        return Err("Hasło Wi-Fi: 8–63 znaki ASCII".into());
    }
    let mut key = [0u8; 32];
    pbkdf2::pbkdf2_hmac::<sha1::Sha1>(passphrase.as_bytes(), ssid.as_bytes(), 4096, &mut key);
    Ok(key.iter().map(|b| format!("{b:02x}")).collect())
}

/// One verified item: what was sent and what the printer answered.
struct Item {
    key: String,
    want: String,
    /// false: the printer never reveals it (the Wi-Fi key), shown as "sent, cannot be read back".
    readable: bool,
}

fn setvar(key: &str, v: &str) -> String {
    format!("! U1 setvar \"{key}\" \"{v}\"\r\n")
}

/// Builds the commands for the wired or Wi-Fi network part. DHCP or a fixed address.
fn network(iface: &str, n: &V, items: &mut Vec<Item>) -> R<String> {
    let protocol = n["protocol"].as_str().unwrap_or("");
    let mut item = |key: String, want: &str| {
        items.push(Item {
            key,
            want: want.into(),
            readable: true,
        })
    };
    match protocol {
        "dhcp" => {
            item(format!("{iface}.ip.protocol"), "dhcp");
            Ok(setvar(&format!("{iface}.ip.protocol"), "dhcp"))
        }
        "permanent" => {
            let cmds = ip_commands(iface, n)?;
            for k in ["protocol", "addr", "netmask", "gateway"] {
                item(format!("{iface}.ip.{k}"), n[k].as_str().unwrap_or(""));
            }
            Ok(cmds)
        }
        _ => Err("Wybierz DHCP albo stały adres".into()),
    }
}

/// Reads the printer's current configuration for the tiles. Settings the firmware does not have are left out.
pub(super) fn snapshot(s: &mut Session, mut out: V) -> R<V> {
    let mut values = Map::new();
    for k in KEYS {
        let mut got = s.get(k).unwrap_or_default();
        if k == "print.tone_zpl" && (got == "?" || got.is_empty()) {
            got = s.get("print.tone").unwrap_or_default();
        }
        if got == "?" || got.is_empty() {
            continue;
        }
        if let Ok(v) = value(k, &got) {
            values.insert(k.into(), json!(v));
        }
    }
    let mut net = json!({});
    for iface in ["internal_wired", "wlan"] {
        let mut one = json!({});
        for k in ["protocol", "addr", "netmask", "gateway"] {
            let v = s.get(&format!("{iface}.ip.{k}")).unwrap_or_default();
            if !v.is_empty() && v != "?" {
                one[k] = json!(v);
            }
        }
        if iface == "wlan" {
            for k in ["essid", "security"] {
                let v = s.get(&format!("wlan.{k}")).unwrap_or_default();
                if !v.is_empty() && v != "?" {
                    one[k] = json!(v);
                }
            }
        }
        if one.as_object().is_some_and(|o| !o.is_empty()) {
            net[iface] = one;
        }
    }
    out["detail"] = json!(format!("Odczytano {} ustawień", values.len()));
    out["values"] = V::Object(values);
    out["net"] = net;
    out["usb"] = json!(s.is_usb());
    Ok(out)
}

/// Sends the chosen configuration, reads every value back and reports item by item.
pub(super) fn configure(s: &mut Session, q: &V, serial: &str, mut out: V) -> R<V> {
    let c = &q["config"];
    let mut items: Vec<Item> = vec![];
    let mut cmds = String::new();
    let mut zpl = String::new();
    let mut tone_key = "print.tone_zpl".to_owned();
    if let Some(settings) = c["settings"].as_object() {
        for (k, v) in settings {
            let want = value(k, v.as_str().ok_or(format!("Brak wartości {k}"))?)?;
            let key = match k.as_str() {
                "zpl.label_length" => {
                    // ^LL is understood by every ZPL printer; zpl.label_length is read back to check it.
                    zpl += &format!("^LL{want}");
                    items.push(Item {
                        key: k.clone(),
                        want,
                        readable: true,
                    });
                    continue;
                }
                "print.tone_zpl" => {
                    let t = s.get("print.tone_zpl").unwrap_or_default();
                    if t == "?" || t.is_empty() {
                        tone_key = "print.tone".into();
                    }
                    tone_key.clone()
                }
                _ => k.clone(),
            };
            cmds += &setvar(&key, &want);
            items.push(Item {
                key,
                want,
                readable: true,
            });
        }
    }
    let mut network_changed = false;
    if c["wired"].is_object() {
        cmds += &network("internal_wired", &c["wired"], &mut items)?;
        network_changed = true;
    }
    if c["wifi"].is_object() {
        let w = &c["wifi"];
        let ssid = essid(w["essid"].as_str().unwrap_or(""))?;
        let psk = wpa_psk(w["passphrase"].as_str().unwrap_or(""), &ssid)?;
        cmds += &setvar("wlan.essid", &ssid);
        cmds += &setvar("wlan.security", "wpa psk");
        cmds += &setvar("wlan.wpa.psk", &psk);
        items.push(Item {
            key: "wlan.essid".into(),
            want: ssid,
            readable: true,
        });
        items.push(Item {
            key: "wlan.security".into(),
            want: "wpa psk".into(),
            readable: true,
        });
        items.push(Item {
            key: "wlan.wpa.psk".into(),
            want: "(klucz WPA2)".into(),
            readable: false,
        });
        cmds += &network("wlan", w, &mut items)?;
        network_changed = true;
    }
    let raw = c["raw"].as_str().unwrap_or("").trim();
    if raw.len() > 65536 {
        return Err("Własny kod jest dłuższy niż 64 KB".into());
    }
    let clock = c["clock"] == true;
    if items.is_empty() && raw.is_empty() && !clock {
        return Err("Nic nie wybrano do wysłania".into());
    }
    if !raw.is_empty() {
        s.send(raw, 0)?;
    }
    if !items.is_empty() {
        if !c["settings"].as_object().is_none_or(|m| m.is_empty()) {
            // Saves ZPL-side settings (^LL, darkness, offsets) so they survive a power cycle.
            cmds += &format!("^XA{zpl}^JUS^XZ\r\n");
        }
        s.send(&cmds, 0)?;
        std::thread::sleep(ms(700));
    }
    let now = s
        .get("device.unique_id")
        .map_err(|e| format!("Wysłano, ale drukarka nie odpowiada: {e}"))?;
    if !serial.is_empty() && now != serial {
        return Err("Wysłano, ale odpowiada inne urządzenie".into());
    }
    let mut checks = vec![];
    let mut accepted = 0;
    for it in &items {
        if !it.readable {
            checks.push(json!({"key":it.key,"want":it.want,"got":"","ok":V::Null}));
            continue;
        }
        let got = s.get(&it.key).unwrap_or_else(|e| format!("błąd: {e}"));
        let ok = same(&it.key, &it.want, &got);
        if ok {
            accepted += 1;
        }
        checks.push(json!({"key":it.key,"want":it.want,"got":got,"ok":ok}));
    }
    let verifiable = items.iter().filter(|i| i.readable).count();
    if clock {
        match device::run(s, "clock", q, serial, json!({})) {
            Ok(r) => checks
                .push(json!({"key":"rtc","want":"zegar z komputera","got":r["detail"],"ok":true})),
            Err(e) => {
                checks.push(json!({"key":"rtc","want":"zegar z komputera","got":e,"ok":false}))
            }
        }
    }
    let clock_ok = !clock || checks.last().is_some_and(|c| c["ok"] == true);
    out["checks"] = json!(checks);
    out["accepted"] = json!(accepted == verifiable && clock_ok);
    out["networkChanged"] = json!(network_changed);
    let mut detail = if verifiable > 0 {
        format!("Przyjęto {accepted} z {verifiable} ustawień")
    } else if !raw.is_empty() {
        "Wysłano własny kod".to_owned()
    } else {
        String::new()
    };
    if !raw.is_empty() && verifiable > 0 {
        detail += " · wysłano własny kod";
    }
    if clock {
        detail += if clock_ok {
            " · zegar ustawiony"
        } else {
            " · zegar nieustawiony"
        };
    }
    if c["calibrate"] == true {
        s.send("~JC", 0)?;
        detail += " · kalibracja";
    }
    if c["restart"] == true {
        if network_changed && !s.is_usb() {
            // The printer comes back on its new address, so there is nothing to wait for on the old one.
            s.send("! U1 do \"device.reset\" \"\"", 0)?;
            detail += " · restart (wraca pod nowym adresem)";
        } else {
            let r = device::run(s, "restart", &json!({"waitS":180}), serial, json!({}))?;
            detail += &format!(" · restart: {}", r["detail"].as_str().unwrap_or(""));
            // After a restart the printer shows the address it really uses (DHCP included).
            for iface in ["internal_wired", "wlan"] {
                let ip = s.get(&format!("{iface}.ip.addr")).unwrap_or_default();
                if ip
                    .parse::<std::net::Ipv4Addr>()
                    .is_ok_and(|a| !a.is_unspecified())
                {
                    out["ip"] = json!(ip);
                    break;
                }
            }
        }
    } else if network_changed {
        detail += " · adres sieciowy zacznie działać po restarcie";
    }
    out["detail"] = json!(detail.trim_start_matches(" · "));
    Ok(out)
}

/// Turns pasted ZPL or SGD into tile settings. Lines and commands that have no tile are returned as
/// `unknown` and gathered in `raw`, ready to send unchanged.
pub fn parse_config(text: &str) -> R<V> {
    if text.len() > 262144 {
        return Err("Kod dłuższy niż 256 KB".into());
    }
    let sgd = Regex::new(r#"^!\s*U1\s+setvar\s+"([^"]+)"\s+"([^"]*)"\s*$"#).unwrap();
    let cmd = Regex::new(r"[\^~][A-Za-z@][A-Za-z0-9@]?[^\^~]*").unwrap();
    let mut settings = Map::new();
    let mut wired = Map::new();
    let mut wifi = Map::new();
    let mut unknown: Vec<String> = vec![];
    let mut raw_lines: Vec<String> = vec![];
    let mut raw_zpl: Vec<String> = vec![];
    let mut put = |k: &str, v: &str, unknown: &mut Vec<String>, original: &str| match value(k, v) {
        Ok(v) => {
            settings.insert(k.into(), json!(v));
        }
        Err(_) => unknown.push(original.to_owned()),
    };
    for line in text.lines().map(str::trim).filter(|l| !l.is_empty()) {
        if line.starts_with('!') {
            let Some(c) = sgd.captures(line) else {
                unknown.push(line.into());
                raw_lines.push(line.into());
                continue;
            };
            let (k, v) = (c[1].to_ascii_lowercase(), &c[2]);
            let net_key = |p: &str| k.strip_prefix(p).map(str::to_owned);
            if let Some(f) = net_key("internal_wired.ip.").or(net_key("ip.")) {
                if ["protocol", "addr", "netmask", "gateway"].contains(&f.as_str()) {
                    wired.insert(f, json!(v));
                    continue;
                }
            }
            if let Some(f) = net_key("wlan.ip.") {
                if ["protocol", "addr", "netmask", "gateway"].contains(&f.as_str()) {
                    wifi.insert(f, json!(v));
                    continue;
                }
            }
            if k == "wlan.essid" {
                wifi.insert("essid".into(), json!(v));
                continue;
            }
            let key = if k == "print.tone" {
                "print.tone_zpl"
            } else {
                k.as_str()
            };
            if KEYS.contains(&key) {
                let before = unknown.len();
                put(key, v, &mut unknown, line);
                if unknown.len() > before {
                    raw_lines.push(line.into());
                }
            } else {
                unknown.push(line.into());
                raw_lines.push(line.into());
            }
            continue;
        }
        for m in cmd.find_iter(line) {
            let c = m.as_str().trim();
            let name = c.get(1..3).unwrap_or("").to_ascii_uppercase();
            let arg = c.get(3..).unwrap_or("").trim();
            let first = arg.split(',').next().unwrap_or("").trim();
            let mapped: Option<(&str, String)> = match name.as_str() {
                "XA" | "XZ" | "JU" => continue,
                "MN" => match first.to_ascii_uppercase().as_str() {
                    "Y" | "W" => Some(("ezpl.media_type", "gap/notch".into())),
                    "M" => Some(("ezpl.media_type", "mark".into())),
                    "N" => Some(("ezpl.media_type", "continuous".into())),
                    _ => None,
                },
                "MT" => match first.to_ascii_uppercase().as_str() {
                    "D" => Some(("ezpl.print_method", "direct thermal".into())),
                    "T" => Some(("ezpl.print_method", "thermal trans".into())),
                    _ => None,
                },
                "PW" => Some(("ezpl.print_width", first.into())),
                "LL" => Some(("zpl.label_length", first.into())),
                "SD" if c.starts_with('~') => Some(("print.tone_zpl", first.into())),
                "PO" => match first.to_ascii_uppercase().as_str() {
                    "N" => Some(("ezpl.print_orientation", "normal".into())),
                    "I" => Some(("ezpl.print_orientation", "inverted".into())),
                    _ => None,
                },
                "PR" => {
                    let speed = match first.to_ascii_uppercase().as_str() {
                        "A" => "2".to_owned(),
                        "B" => "3".to_owned(),
                        "C" => "4".to_owned(),
                        "D" => "6".to_owned(),
                        "E" => "8".to_owned(),
                        n => n.to_owned(),
                    };
                    Some(("media.speed", speed))
                }
                "MM" => Some(("media.printmode", first.to_ascii_uppercase())),
                "TA" if c.starts_with('~') => Some(("ezpl.tear_off", first.into())),
                "LS" => Some(("zpl.left_position", first.into())),
                "LT" => Some(("zpl.label_top", first.into())),
                "MF" => {
                    let action = |a: &str| match a.trim().to_ascii_uppercase().as_str() {
                        "F" => Some("feed"),
                        "C" => Some("calibrate"),
                        "L" => Some("length"),
                        "N" => Some("no motion"),
                        "S" => Some("short cal"),
                        _ => None,
                    };
                    let mut parts = arg.split(',');
                    let up = parts.next().and_then(action);
                    let close = parts.next().and_then(action);
                    if up.is_none() && close.is_none() {
                        None
                    } else {
                        if let Some(a) = up {
                            put("ezpl.power_up_action", a, &mut unknown, c);
                        }
                        if let Some(a) = close {
                            put("ezpl.head_close_action", a, &mut unknown, c);
                        }
                        continue;
                    }
                }
                _ => None,
            };
            match mapped {
                Some((k, v)) => {
                    let before = unknown.len();
                    put(k, &v, &mut unknown, c);
                    if unknown.len() > before {
                        raw_zpl.push(c.into());
                    }
                }
                None => {
                    unknown.push(c.into());
                    raw_zpl.push(c.into());
                }
            }
        }
    }
    let mut raw = raw_lines.join("\r\n");
    let (tilde, caret): (Vec<_>, Vec<_>) = raw_zpl.iter().partition(|c| c.starts_with('~'));
    for t in tilde {
        raw += &format!("{}{t}", if raw.is_empty() { "" } else { "\r\n" });
    }
    if !caret.is_empty() {
        let body: String = caret.iter().map(|c| c.as_str()).collect();
        raw += &format!("{}^XA{body}^XZ", if raw.is_empty() { "" } else { "\r\n" });
    }
    let found = settings.len() + wired.len() + wifi.len();
    if found == 0 && unknown.is_empty() {
        return Err("Nie rozpoznano żadnych poleceń ZPL ani SGD".into());
    }
    Ok(json!({
        "settings": settings,
        "wired": if wired.is_empty() { V::Null } else { V::Object(wired) },
        "wifi": if wifi.is_empty() { V::Null } else { V::Object(wifi) },
        "unknown": unknown,
        "raw": raw,
        "found": found,
    }))
}

#[test]
fn psk_and_values() {
    assert_eq!(
        wpa_psk("password", "IEEE").unwrap(),
        "f42c6fc52df0ebef9ebb4b90b38a5f902e83fe1b135a70e23aed762e9710a12e"
    );
    assert!(wpa_psk("short", "x").is_err());
    assert_eq!(value("media.printmode", "peel off").unwrap(), "P");
    assert_eq!(value("media.printmode", "t").unwrap(), "T");
    assert!(same("media.printmode", "T", "tear off"));
    assert!(same("ezpl.print_method", "thermal trans", "THERMAL TRANS"));
    assert_eq!(value("device.friendly_name", " Łódź 1 ").unwrap(), "Lodz 1");
    assert!(value("device.friendly_name", "\"\"").is_err());
    assert!(value("ezpl.power_up_action", "dance").is_err());
    assert!(value("print.tone_zpl", "31").is_err());
    assert!(value("bogus.key", "1").is_err());
    assert!(essid("Magazyn \"A\"").is_err());
}

#[test]
fn parses_pasted_code() {
    let r = parse_config(
        "^XA^MNY^MTT^PW812^LL406~SD22^PRD^MMP^LS-10^LT5^MFF,C^JUS^XZ\n\
         ~TA012\n\
         ! U1 setvar \"device.friendly_name\" \"Rampa 4\"\n\
         ! U1 setvar \"internal_wired.ip.protocol\" \"permanent\"\n\
         ! U1 setvar \"internal_wired.ip.addr\" \"10.20.0.50\"\n\
         ! U1 setvar \"wlan.essid\" \"ITHW\"\n\
         ! U1 setvar \"bluetooth.le.controller_mode\" \"both\"\n\
         ^XA^FO50,50^A0N,40,40^FDTEST^FS^XZ",
    )
    .unwrap();
    let s = &r["settings"];
    assert_eq!(s["ezpl.media_type"], "gap/notch");
    assert_eq!(s["ezpl.print_method"], "thermal trans");
    assert_eq!(s["ezpl.print_width"], "812");
    assert_eq!(s["zpl.label_length"], "406");
    assert_eq!(s["print.tone_zpl"], "22");
    assert_eq!(s["media.speed"], "6");
    assert_eq!(s["media.printmode"], "P");
    assert_eq!(s["zpl.left_position"], "-10");
    assert_eq!(s["zpl.label_top"], "5");
    assert_eq!(s["ezpl.tear_off"], "12");
    assert_eq!(s["ezpl.power_up_action"], "feed");
    assert_eq!(s["ezpl.head_close_action"], "calibrate");
    assert_eq!(s["device.friendly_name"], "Rampa 4");
    assert_eq!(r["wired"]["addr"], "10.20.0.50");
    assert_eq!(r["wifi"]["essid"], "ITHW");
    let unknown = r["unknown"].as_array().unwrap();
    assert!(unknown
        .iter()
        .any(|u| u.as_str().unwrap().contains("bluetooth")));
    assert!(unknown.iter().any(|u| u == "^FDTEST"));
    let raw = r["raw"].as_str().unwrap();
    assert!(raw.starts_with("! U1 setvar \"bluetooth.le.controller_mode\" \"both\""));
    assert!(raw.ends_with("^XA^FO50,50^A0N,40,40^FDTEST^FS^XZ"));
    assert!(parse_config("hello").is_err());
}

/// A printer on a USB-like channel (stays open, never ends the stream) that keeps what it is sent.
/// It ignores ezpl.power_up_action, so that item must come back as not accepted.
#[test]
fn configures_over_usb_and_reports_each_item() {
    use std::collections::HashMap;
    use std::io::{BufRead, Write};
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = server.local_addr().unwrap().port();
    let received = std::sync::Arc::new(std::sync::Mutex::new(String::new()));
    let log = received.clone();
    std::thread::spawn(move || {
        let mut vars: HashMap<String, String> = [
            ("device.host_identification", "ZD421-300dpi,V93,12,0"),
            ("device.unique_id", "D4J221500123"),
            ("device.friendly_name", "ZD421"),
            ("ezpl.media_type", "continuous"),
            ("print.tone_zpl", "15"),
            ("media.printmode", "tear off"),
            ("zpl.label_length", "1200"),
            ("ezpl.power_up_action", "calibrate"),
            ("internal_wired.ip.protocol", "all"),
            ("internal_wired.ip.addr", "0.0.0.0"),
            ("internal_wired.ip.netmask", "255.255.255.0"),
            ("internal_wired.ip.gateway", "0.0.0.0"),
            ("wlan.essid", "125"),
            ("wlan.security", "none"),
        ]
        .into_iter()
        .map(|(a, b)| (a.to_owned(), b.to_owned()))
        .collect();
        for client in server.incoming().flatten() {
            let mut client = client;
            client.set_read_timeout(Some(super::ms(3000))).unwrap();
            let mut reader = std::io::BufReader::new(client.try_clone().unwrap());
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 {
                    break;
                }
                log.lock().unwrap().push_str(&line);
                let parts: Vec<&str> = line.split('"').collect();
                if line.starts_with("! U1 getvar") {
                    let v = vars.get(parts[1]).cloned().unwrap_or("?".into());
                    write!(client, "\"{v}\"\r\n").unwrap();
                } else if line.starts_with("! U1 setvar") && parts[1] != "ezpl.power_up_action" {
                    let v = match (parts[1], parts[3]) {
                        ("media.printmode", "P") => "peel off".to_owned(),
                        (_, v) => v.to_owned(),
                    };
                    vars.insert(parts[1].to_owned(), v);
                } else if let Some(n) = line.split("^LL").nth(1) {
                    let n: String = n.chars().take_while(char::is_ascii_digit).collect();
                    vars.insert("zpl.label_length".into(), n);
                }
            }
        }
    });
    let printer = json!({"usb":format!("loop:127.0.0.1:{port}")});
    let q = json!({"op":"configure","printer":printer,"network":{"readTimeoutMs":500},"config":{
        "settings":{"device.friendly_name":"Rampa 4","ezpl.media_type":"gap/notch","zpl.label_length":"406",
            "media.printmode":"P","print.tone_zpl":"22","ezpl.power_up_action":"feed"},
        "wired":{"protocol":"permanent","addr":"10.20.0.50","netmask":"255.255.255.0","gateway":"10.20.0.1"},
        "wifi":{"essid":"ITHW","passphrase":"tajne-haslo-1","protocol":"dhcp"}}});
    let r = super::run(q).unwrap();
    let checks = r["checks"].as_array().unwrap();
    let find = |k: &str| checks.iter().find(|c| c["key"] == k).unwrap().clone();
    assert_eq!(find("device.friendly_name")["ok"], true);
    assert_eq!(find("media.printmode")["ok"], true);
    assert_eq!(find("zpl.label_length")["got"], "406");
    assert_eq!(find("internal_wired.ip.addr")["ok"], true);
    assert_eq!(find("wlan.ip.protocol")["ok"], true);
    assert_eq!(find("wlan.wpa.psk")["ok"], V::Null);
    assert_eq!(find("ezpl.power_up_action")["ok"], false);
    assert_eq!(r["accepted"], false);
    assert_eq!(r["serial"], "D4J221500123");
    assert!(r["detail"].as_str().unwrap().starts_with(&format!(
        "Przyjęto {} z {}",
        checks.len() - 2,
        checks.len() - 1
    )));
    assert!(r["detail"].as_str().unwrap().contains("po restarcie"));
    let sent = received.lock().unwrap().clone();
    assert!(
        !sent.contains("tajne-haslo-1"),
        "the passphrase must not be sent"
    );
    assert!(sent.contains(&format!(
        "\"wlan.wpa.psk\" \"{}\"",
        wpa_psk("tajne-haslo-1", "ITHW").unwrap()
    )));
    let snap =
        super::run(json!({"op":"snapshot","printer":printer,"network":{"readTimeoutMs":500}}))
            .unwrap();
    assert_eq!(snap["values"]["device.friendly_name"], "Rampa 4");
    assert_eq!(snap["values"]["media.printmode"], "P");
    assert_eq!(snap["net"]["internal_wired"]["addr"], "10.20.0.50");
    assert_eq!(snap["net"]["wlan"]["essid"], "ITHW");
    assert_eq!(snap["usb"], true);
    let nothing = super::run(
        json!({"op":"configure","printer":printer,"network":{"readTimeoutMs":500},"config":{}}),
    );
    assert!(nothing.unwrap_err().contains("Nic nie wybrano"));
}

#[test]
fn orientation_and_bluetooth_settings() {
    assert_eq!(
        value("ezpl.print_orientation", "Inverted").unwrap(),
        "inverted"
    );
    assert_eq!(value("ezpl.print_orientation", "N").unwrap(), "normal");
    assert!(value("ezpl.print_orientation", "sideways").is_err());
    assert_eq!(value("bluetooth.enable", "YES").unwrap(), "on");
    assert_eq!(value("bluetooth.discoverable", "off").unwrap(), "off");
    assert!(value("bluetooth.enable", "maybe").is_err());
    assert!(same("bluetooth.enable", "on", "ON"));
    assert!(same("ezpl.print_orientation", "inverted", "inverted"));
    let r = parse_config("^XA^POI^XZ\n! U1 setvar \"bluetooth.enable\" \"off\"\n").unwrap();
    assert_eq!(r["settings"]["ezpl.print_orientation"], "inverted");
    assert_eq!(r["settings"]["bluetooth.enable"], "off");
}
