//! Every setting of one printer: the list of names (allcv), values read in small batches, single changes
//! with a read-back, and the shared web-page admin password. Secrets are never returned to the interface.
use super::Session;
use crate::{secret, storage::R};
use regex::Regex;
use serde_json::{json, Map, Value as V};
use std::time::{Duration, Instant};

const HIDDEN: &str = "••••••";
const MAX_GET: usize = 100;
const MAX_SET: usize = 30;
const READ_BUDGET: Duration = Duration::from_secs(25);

fn name_ok(k: &str) -> bool {
    k.len() <= 80
        && Regex::new(r"^[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+$")
            .unwrap()
            .is_match(k)
}

/// Passwords, keys and the like: shown as hidden dots, compared but never revealed.
pub fn secret_key(k: &str) -> bool {
    Regex::new(r"(password|passwd|psk|passphrase|\.pwd|secret|community|private_key|\.key$)")
        .unwrap()
        .is_match(k)
}

/// Settings that would cut this program off from the printer or change what the printer is.
fn blocked(k: &str) -> Option<&'static str> {
    match k {
        "device.languages" => Some("Zmiana języka drukarki odcięłaby PrintHUB od drukarki"),
        k if k.starts_with("device.restore_defaults") || k == "device.reset" => {
            Some("Resety są w „Narzędziach drukarki”, z potwierdzeniem")
        }
        _ => None,
    }
}

/// Network settings: a wrong value can make the printer unreachable, so they need an explicit confirmation.
pub fn network_key(k: &str) -> bool {
    k.starts_with("internal_wired.")
        || k.starts_with("wlan.")
        || (k.starts_with("ip.") && !k.starts_with("ip.http.") && !k.starts_with("ip.https."))
}

/// Names from an allcv report. The values in that report are not trusted (their position differs between
/// firmware versions), so only the names are taken and each value is read with getvar.
pub fn parse_names(report: &str) -> Vec<String> {
    let quoted = Regex::new(r#""([^"]+)""#).unwrap();
    let mut seen = std::collections::HashSet::new();
    let mut out = vec![];
    for line in report.lines() {
        let l = line.trim();
        if l.is_empty() {
            continue;
        }
        let first = quoted
            .captures(l)
            .map(|c| c[1].to_owned())
            .or_else(|| {
                l.split(|c: char| c.is_whitespace() || c == ',' || c == ':')
                    .find(|t| !t.is_empty())
                    .map(str::to_owned)
            })
            .unwrap_or_default()
            .to_ascii_lowercase();
        if name_ok(&first) && seen.insert(first.clone()) {
            out.push(first);
        }
    }
    out
}

fn value_ok(v: &str) -> R<()> {
    if v.chars().count() > 255 || v.chars().any(|c| c.is_control() || c == '"') {
        return Err("Wartość: do 255 znaków, bez cudzysłowu i znaków sterujących".into());
    }
    Ok(())
}

/// Whether what the printer reports is what was sent (numbers compared as numbers).
fn same(want: &str, got: &str) -> bool {
    let (w, g) = (want.trim(), got.trim().trim_matches('"'));
    w.eq_ignore_ascii_case(g)
        || matches!((w.parse::<f64>(), g.parse::<f64>()), (Ok(a), Ok(b)) if a == b)
}

pub(super) fn run(s: &mut Session, op: &str, q: &V, mut out: V) -> R<V> {
    match op {
        "varnames" => {
            let report = s.send("! U1 getvar \"allcv\"", 3)?;
            let names = parse_names(&report);
            if names.is_empty() {
                return Err("Drukarka nie zwróciła listy ustawień (allcv)".into());
            }
            out["secret"] = json!(names.iter().filter(|k| secret_key(k)).collect::<Vec<_>>());
            out["detail"] = json!(format!("Znaleziono {} ustawień", names.len()));
            out["names"] = json!(names);
            Ok(out)
        }
        "varget" => {
            let keys: Vec<&str> = q["keys"]
                .as_array()
                .ok_or("Brak listy ustawień")?
                .iter()
                .filter_map(V::as_str)
                .collect();
            if keys.is_empty() || keys.len() > MAX_GET {
                return Err(format!("Podaj od 1 do {MAX_GET} ustawień"));
            }
            let start = Instant::now();
            let (mut values, mut left) = (Map::new(), vec![]);
            for k in keys {
                if !name_ok(k) {
                    return Err(format!("Nieprawidłowa nazwa ustawienia {k}"));
                }
                if secret_key(k) {
                    values.insert(k.into(), json!(HIDDEN));
                } else if start.elapsed() > READ_BUDGET {
                    left.push(k);
                } else {
                    values.insert(k.into(), json!(s.get(k).unwrap_or_else(|_| "?".into())));
                }
            }
            out["values"] = V::Object(values);
            out["left"] = json!(left);
            Ok(out)
        }
        "varset" => {
            let items: Vec<(&str, &str)> = q["vars"]
                .as_array()
                .ok_or("Brak zmian do zapisania")?
                .iter()
                .filter_map(|v| Some((v["k"].as_str()?, v["v"].as_str()?)))
                .collect();
            if items.is_empty() || items.len() > MAX_SET {
                return Err(format!("Podaj od 1 do {MAX_SET} zmian naraz"));
            }
            for (k, v) in &items {
                if !name_ok(k) {
                    return Err(format!("Nieprawidłowa nazwa ustawienia {k}"));
                }
                if let Some(why) = blocked(k) {
                    return Err(format!("{k}: {why}"));
                }
                if network_key(k) && q["confirmNetwork"] != true {
                    return Err(format!(
                        "{k} zmienia ustawienia sieci. Potwierdź to w oknie zmiany."
                    ));
                }
                value_ok(v)?;
            }
            let mut checks = vec![];
            for (k, v) in &items {
                s.send(&format!("! U1 setvar \"{k}\" \"{v}\""), 0)?;
                let got = s.get(k).unwrap_or_default();
                let hide = secret_key(k);
                // A secret the printer will not read back is "sent", neither accepted nor refused.
                let ok = if hide && (got.is_empty() || got == "?" || got.chars().all(|c| c == '*'))
                {
                    V::Null
                } else {
                    json!(same(v, &got))
                };
                checks.push(json!({"key":k,"want":if hide {HIDDEN} else {v},
                    "got":if hide {HIDDEN.to_owned()} else {got},"ok":ok}));
            }
            let bad = checks.iter().filter(|c| c["ok"] == false).count();
            out["accepted"] = json!(bad == 0);
            out["detail"] = json!(if bad == 0 {
                format!("Drukarka przyjęła {} z {}", checks.len(), checks.len())
            } else {
                format!("Drukarka nie przyjęła {bad} z {}", checks.len())
            });
            out["checks"] = json!(checks);
            Ok(out)
        }
        "adminpw" => {
            let stored =
                secret::get()?.ok_or("Najpierw zapisz hasło administratora w Ustawieniach")?;
            const KEY: &str = "ip.http.admin_password";
            if q["mode"] == "set" {
                s.send(&format!("! U1 setvar \"{KEY}\" \"{stored}\""), 0)?;
                let ok = s.get(KEY).is_ok_and(|g| g == stored);
                out["admin"] = json!(if ok { "match" } else { "different" });
                out["accepted"] = json!(ok);
                out["detail"] = json!(if ok {
                    "Hasło administratora ustawione"
                } else {
                    "Drukarka nie przyjęła hasła administratora"
                });
            } else {
                let got = s.get(KEY).unwrap_or_default();
                let state = match got.as_str() {
                    "?" => "unsupported",
                    "" => "empty",
                    g if g == stored => "match",
                    _ => "different",
                };
                out["admin"] = json!(state);
                out["detail"] = json!(match state {
                    "match" => "Hasło zgodne ze zapisanym",
                    "empty" => "Hasło puste",
                    "unsupported" => "Drukarka nie ma tego ustawienia",
                    _ => "Inne hasło niż zapisane",
                });
            }
            Ok(out)
        }
        _ => Err("Nieznana operacja".into()),
    }
}

#[test]
fn names_and_secrets() {
    let names = parse_names(
        "\"ezpl.print_width\" : \"832\"\nprint.tone_zpl  20  integer  rw\nbogus line\n\"ip.http.admin_password\",\"string\",\"rw\"\n\"ezpl.print_width\"\n",
    );
    assert_eq!(
        names,
        [
            "ezpl.print_width",
            "print.tone_zpl",
            "ip.http.admin_password"
        ]
    );
    assert!(secret_key("ip.http.admin_password") && secret_key("wlan.wpa.psk"));
    assert!(!secret_key("ezpl.print_width") && !secret_key("ip.http.admin_name"));
    assert!(network_key("wlan.essid") && network_key("ip.dhcp.enable"));
    assert!(!network_key("ip.http.admin_name") && !network_key("print.tone_zpl"));
    assert!(blocked("device.languages").is_some() && blocked("media.speed").is_none());
    assert!(same("10", "10.0") && same("peel off", "\"Peel Off\"") && !same("10", "11"));
    assert!(value_ok("a\"b").is_err() && value_ok("ok 1").is_ok());
}

/// A printer on a channel that stays open. getvar answers from the table, setvar keeps the value except for
/// ezpl.print_width, which it silently ignores.
#[cfg(test)]
fn fake_printer(extra: &[(&str, &str)]) -> (String, std::sync::Arc<std::sync::Mutex<String>>) {
    use std::io::{BufRead, Write};
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = server.local_addr().unwrap().port();
    let log = std::sync::Arc::new(std::sync::Mutex::new(String::new()));
    let sent = log.clone();
    let mut vars: std::collections::HashMap<String, String> = [
        ("device.host_identification", "ZT411,V93,8,0"),
        ("device.unique_id", "AB123456"),
        ("ezpl.print_width", "832"),
        ("print.tone_zpl", "20"),
        ("media.speed", "4"),
        ("wlan.essid", "ITHW"),
        ("ip.http.admin_password", "1234"),
    ]
    .into_iter()
    .chain(extra.iter().copied())
    .map(|(a, b)| (a.to_owned(), b.to_owned()))
    .collect();
    std::thread::spawn(move || {
        for client in server.incoming().flatten() {
            let mut client = client;
            let mut reader = std::io::BufReader::new(client.try_clone().unwrap());
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 {
                    break;
                }
                sent.lock().unwrap().push_str(&line);
                let parts: Vec<&str> = line.split('"').collect();
                if line.starts_with("! U1 getvar \"allcv\"") {
                    let mut names: Vec<_> = vars.keys().cloned().collect();
                    names.sort();
                    for n in names {
                        write!(client, "\"{n}\" : \"x\"\r\n").unwrap();
                    }
                } else if line.starts_with("! U1 getvar") {
                    let v = vars.get(parts[1]).cloned().unwrap_or("?".into());
                    write!(client, "\"{v}\"\r\n").unwrap();
                } else if line.starts_with("! U1 setvar") && parts[1] != "ezpl.print_width" {
                    vars.insert(parts[1].to_owned(), parts[3].to_owned());
                }
            }
        }
    });
    (format!("loop:127.0.0.1:{port}"), log)
}

#[test]
fn reads_and_changes_settings() {
    let (usb, log) = fake_printer(&[]);
    let p = json!({"usb":usb});
    let net = json!({"readTimeoutMs":500});
    let go = |q: V| super::run(q);
    let r = go(json!({"op":"varnames","printer":p,"network":net})).unwrap();
    let names = r["names"].as_array().unwrap();
    assert!(names.iter().any(|n| n == "ezpl.print_width"));
    assert_eq!(r["secret"][0], "ip.http.admin_password");
    let r = go(json!({"op":"varget","printer":p,"network":net,
        "keys":["ezpl.print_width","ip.http.admin_password","no.such_key"]}))
    .unwrap();
    assert_eq!(r["values"]["ezpl.print_width"], "832");
    assert_eq!(r["values"]["ip.http.admin_password"], HIDDEN);
    assert_eq!(r["values"]["no.such_key"], "?");
    assert!(!log
        .lock()
        .unwrap()
        .contains("getvar \"ip.http.admin_password\""));
    let r = go(json!({"op":"varset","printer":p,"network":net,"vars":[
        {"k":"print.tone_zpl","v":"22"},{"k":"ezpl.print_width","v":"800"}]}))
    .unwrap();
    assert_eq!(r["accepted"], false);
    assert_eq!(r["checks"][0]["ok"], true);
    assert_eq!(r["checks"][1]["ok"], false);
    assert_eq!(r["checks"][1]["got"], "832");
    for (k, v, why) in [
        ("wlan.essid", "X", "sieci"),
        ("device.languages", "epl", "odcięłaby"),
        ("a.b", "ma\"cudzyslow", "Wartość"),
        ("Bad Key", "1", "Nieprawidłowa"),
    ] {
        let e = go(json!({"op":"varset","printer":p,"network":net,"vars":[{"k":k,"v":v}]}))
            .unwrap_err();
        assert!(e.contains(why), "{k}: {e}");
    }
    let r = go(
        json!({"op":"varset","printer":p,"network":net,"confirmNetwork":true,
        "vars":[{"k":"wlan.essid","v":"Magazyn"}]}),
    )
    .unwrap();
    assert_eq!(r["checks"][0]["ok"], true);
    // A secret is set but never shown back.
    let r = go(json!({"op":"varset","printer":p,"network":net,
        "vars":[{"k":"ip.http.admin_password","v":"Nowe-Haslo-1"}]}))
    .unwrap();
    assert_eq!(r["checks"][0]["want"], HIDDEN);
    assert_eq!(r["checks"][0]["got"], HIDDEN);
    assert_eq!(r["checks"][0]["ok"], true);
    assert!(!r.to_string().contains("Nowe-Haslo-1"));
}

#[test]
fn shared_admin_password() {
    let (usb, _) = fake_printer(&[]);
    let p = json!({"usb":usb});
    let net = json!({"readTimeoutMs":500});
    secret::set_test_password(Some("Magazyn-2026"));
    let r = super::run(json!({"op":"adminpw","printer":p,"network":net})).unwrap();
    assert_eq!(r["admin"], "different");
    let r = super::run(json!({"op":"adminpw","mode":"set","printer":p,"network":net})).unwrap();
    assert_eq!(r["admin"], "match");
    let r = super::run(json!({"op":"adminpw","printer":p,"network":net})).unwrap();
    assert_eq!(r["admin"], "match");
    assert!(!r.to_string().contains("Magazyn-2026"));
    secret::set_test_password(None);
}
