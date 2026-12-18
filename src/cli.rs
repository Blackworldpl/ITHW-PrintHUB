//! Wiersz poleceń: `PrintHUB-CLI.exe status|list|print|version`. Do skryptów PowerShell i harmonogramu zadań Windows.
//! Kod wyjścia: 0 wszystko gotowe, 1 coś wymaga uwagi albo nie odpowiada, 2 błędne użycie lub dane.
use crate::{printer, storage};
use serde_json::{json, Value as V};
use std::{io::Write, path::PathBuf};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
const USAGE: &str = "PrintHUB · wiersz poleceń (IT HARDWARE)

Użycie:
  PrintHUB-CLI status [--group GRUPA] [--name FRAGMENT] [--ip ADRES] [--json]
  PrintHUB-CLI list   [--group GRUPA] [--name FRAGMENT] [--ip ADRES] [--json]
  PrintHUB-CLI print  --file PLIK.zpl (--name NAZWA | --ip ADRES)
  PrintHUB-CLI version

Dane (ewidencja, ustawienia sieci) są brane z folderu danych PrintHUB. Inny folder: --data FOLDER.
Kod wyjścia: 0 wszystko gotowe, 1 coś wymaga uwagi lub nie odpowiada, 2 błąd użycia lub danych.
";

pub fn is_command(arg: &str) -> bool {
    matches!(
        arg,
        "status" | "list" | "print" | "version" | "help" | "--help" | "-h" | "--version"
    )
}

struct Args {
    cmd: String,
    group: Option<String>,
    name: Option<String>,
    ip: Option<String>,
    file: Option<String>,
    data: Option<String>,
    json: bool,
}

fn parse(args: &[String]) -> Result<Args, String> {
    let mut a = Args {
        cmd: args.first().cloned().unwrap_or_default(),
        group: None,
        name: None,
        ip: None,
        file: None,
        data: None,
        json: false,
    };
    let mut i = 1;
    while i < args.len() {
        let flag = args[i].as_str();
        if flag == "--json" {
            a.json = true;
            i += 1;
            continue;
        }
        let slot = match flag {
            "--group" => &mut a.group,
            "--name" => &mut a.name,
            "--ip" => &mut a.ip,
            "--file" => &mut a.file,
            "--data" => &mut a.data,
            _ => return Err(format!("Nieznana opcja: {flag}")),
        };
        let v = args
            .get(i + 1)
            .filter(|v| !v.starts_with("--"))
            .ok_or_else(|| format!("Opcja {flag} wymaga wartości."))?;
        *slot = Some(v.clone());
        i += 2;
    }
    Ok(a)
}

fn load(a: &Args) -> Result<V, String> {
    let d = match &a.data {
        Some(p) => PathBuf::from(p),
        None => storage::dir()?,
    };
    let mut r = storage::load(&d, &[])?;
    Ok(r["data"].take())
}

fn select(data: &V, a: &Args) -> Vec<V> {
    let low = |s: &str| s.to_lowercase();
    data["printers"]
        .as_array()
        .map(|l| l.as_slice())
        .unwrap_or_default()
        .iter()
        .filter(|p| p["ip"].as_str().is_some_and(|ip| !ip.is_empty()))
        .filter(|p| {
            a.group
                .as_ref()
                .is_none_or(|g| low(p["group"].as_str().unwrap_or("")) == low(g))
        })
        .filter(|p| {
            a.name
                .as_ref()
                .is_none_or(|n| low(p["name"].as_str().unwrap_or("")).contains(&low(n)))
        })
        .filter(|p| a.ip.as_ref().is_none_or(|ip| p["ip"].as_str() == Some(ip)))
        .cloned()
        .collect()
}

pub fn run(args: &[String], out: &mut dyn Write) -> i32 {
    match go(args, out) {
        Ok(code) => code,
        Err(e) => {
            let _ = writeln!(out, "Błąd: {e}");
            2
        }
    }
}

fn go(args: &[String], out: &mut dyn Write) -> Result<i32, String> {
    let w = |e: std::io::Error| e.to_string();
    let a = parse(args)?;
    match a.cmd.as_str() {
        "version" | "--version" => {
            writeln!(out, "PrintHUB {VERSION}").map_err(w)?;
            Ok(0)
        }
        "" | "help" | "--help" | "-h" => {
            write!(out, "{USAGE}").map_err(w)?;
            Ok(0)
        }
        "list" => {
            let data = load(&a)?;
            let list = select(&data, &a);
            if a.json {
                writeln!(out, "{}", V::Array(list)).map_err(w)?;
            } else {
                for p in &list {
                    writeln!(
                        out,
                        "{:<26} {:<16} {}",
                        p["name"].as_str().unwrap_or(""),
                        p["ip"].as_str().unwrap_or(""),
                        p["group"].as_str().unwrap_or("")
                    )
                    .map_err(w)?;
                }
                writeln!(out, "Razem: {}", list.len()).map_err(w)?;
            }
            Ok(0)
        }
        "status" => {
            let data = load(&a)?;
            let list = select(&data, &a);
            if list.is_empty() {
                return Err("Żadna drukarka nie pasuje do filtra.".into());
            }
            let net = data["network"].clone();
            let mut rows: Vec<V> = vec![];
            for chunk in list.chunks(16) {
                let part: Vec<V> = std::thread::scope(|s| {
                    let hs: Vec<_> = chunk
                        .iter()
                        .map(|p| {
                            let q = json!({"op":"status","printer":p,"network":net});
                            s.spawn(move || printer::run(q))
                        })
                        .collect();
                    hs.into_iter()
                        .zip(chunk)
                        .map(|(h, p)| {
                            let r = h.join().unwrap_or_else(|_| Err("Błąd wewnętrzny".into()));
                            let base = json!({"name":p["name"],"ip":p["ip"],"group":p["group"]});
                            match r {
                                Ok(v) => json!({"name":base["name"],"ip":base["ip"],"group":base["group"],
                                    "ok":true,"state":v["state"],"attention":v["attention"],"model":v["model"],"firmware":v["firmware"]}),
                                Err(e) => json!({"name":base["name"],"ip":base["ip"],"group":base["group"],
                                    "ok":false,"state":"Brak odpowiedzi","attention":true,"error":e}),
                            }
                        })
                        .collect()
                });
                rows.extend(part);
            }
            let ready = rows
                .iter()
                .filter(|r| r["ok"] == true && r["attention"] == false)
                .count();
            let silent = rows.iter().filter(|r| r["ok"] == false).count();
            let attention = rows.len() - ready - silent;
            if a.json {
                writeln!(out, "{}", V::Array(rows.clone())).map_err(w)?;
            } else {
                for r in &rows {
                    writeln!(
                        out,
                        "{:<26} {:<16} {}",
                        r["name"].as_str().unwrap_or(""),
                        r["ip"].as_str().unwrap_or(""),
                        r["state"].as_str().unwrap_or("")
                    )
                    .map_err(w)?;
                }
                writeln!(
                    out,
                    "Razem: {} · gotowe {ready} · uwaga {attention} · bez odpowiedzi {silent}",
                    rows.len()
                )
                .map_err(w)?;
            }
            Ok(i32::from(ready != rows.len()))
        }
        "print" => {
            let file = a.file.as_deref().ok_or("Podaj plik: --file PLIK.zpl")?;
            let meta = std::fs::metadata(file).map_err(|e| format!("Plik {file}: {e}"))?;
            if meta.len() == 0 || meta.len() > 1_000_000 {
                return Err("Plik musi mieć od 1 bajta do 1 MB.".into());
            }
            let zpl = String::from_utf8_lossy(&std::fs::read(file).map_err(|e| e.to_string())?)
                .into_owned();
            if a.name.is_none() && a.ip.is_none() {
                return Err("Wskaż drukarkę: --name NAZWA albo --ip ADRES.".into());
            }
            let data = load(&a)?;
            let mut list = select(&data, &a);
            if list.is_empty() {
                if let Some(ip) = &a.ip {
                    list.push(json!({"ip":ip,"name":ip}));
                }
            }
            if list.len() != 1 {
                return Err(if list.is_empty() {
                    "Nie ma takiej drukarki w ewidencji.".into()
                } else {
                    format!(
                        "Pasuje {} drukarek. Zawęź nazwę albo podaj --ip.",
                        list.len()
                    )
                });
            }
            let p = &list[0];
            let r = printer::run(
                json!({"op":"print","printer":p,"network":data["network"],"zpl":zpl}),
            )?;
            writeln!(
                out,
                "{}: {}",
                p["name"].as_str().unwrap_or(""),
                r["detail"].as_str().unwrap_or("Wysłano")
            )
            .map_err(w)?;
            Ok(0)
        }
        other => Err(format!("Nieznane polecenie: {other}. Użyj: help")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::TcpListener,
        sync::{Arc, Mutex},
        thread,
    };

    /// A stand-in Zebra: answers identification, serial and ~HS, records everything it receives.
    fn fake(ip: &str, port: u16, media_out: bool, log: Arc<Mutex<String>>) {
        let l = TcpListener::bind((ip, port)).unwrap();
        thread::spawn(move || {
            for c in l.incoming().flatten() {
                let log = log.clone();
                thread::spawn(move || {
                    let mut c = c;
                    let mut b = [0u8; 4096];
                    while let Ok(n) = c.read(&mut b) {
                        if n == 0 {
                            break;
                        }
                        let t = String::from_utf8_lossy(&b[..n]).into_owned();
                        log.lock().unwrap().push_str(&t);
                        if t.contains("~HS") {
                            let a1 = if media_out { "1" } else { "0" };
                            let _ = c.write_all(
                                format!("030,{a1},0,0,000,0,0,0,000,0,0,0\r\n000,0,0,0,0,0,0,0,00000000,1,000\r\n").as_bytes(),
                            );
                        } else if t.contains("host_identification") {
                            let _ = c.write_all(b"\"ZT411,V1,8,0\"\r\n");
                        } else if t.contains("unique_id") {
                            let _ = c.write_all(b"\"AB123\"\r\n");
                        }
                    }
                });
            }
        });
    }

    fn setup() -> (tempfile::TempDir, Arc<Mutex<String>>, Arc<Mutex<String>>) {
        let port = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let (la, lb) = (
            Arc::new(Mutex::new(String::new())),
            Arc::new(Mutex::new(String::new())),
        );
        fake("127.0.0.1", port, false, la.clone());
        fake("127.0.0.2", port, true, lb.clone());
        let d = tempfile::tempdir().unwrap();
        let data = json!({"printers":[
            {"id":"1","name":"Pakowanie 1","ip":"127.0.0.1","group":"Pakowanie"},
            {"id":"2","name":"Pakowanie 2","ip":"127.0.0.2","group":"Pakowanie"},
            {"id":"3","name":"Biuro","ip":"","group":"Biuro"}],
            "profiles":[],"history":[],"printProofs":[],"selectionSets":{},"network":{"port":port}});
        std::fs::write(d.path().join("desktop.json"), data.to_string()).unwrap();
        (d, la, lb)
    }
    fn cli(d: &tempfile::TempDir, args: &[&str]) -> (i32, String) {
        let mut v: Vec<String> = args.iter().map(|s| s.to_string()).collect();
        v.extend(["--data".into(), d.path().to_str().unwrap().into()]);
        let mut out = vec![];
        let code = run(&v, &mut out);
        (code, String::from_utf8(out).unwrap())
    }

    #[test]
    fn usage_version_and_bad_input() {
        let mut o = vec![];
        assert_eq!(run(&["version".into()], &mut o), 0);
        assert!(String::from_utf8(o).unwrap().starts_with("PrintHUB "));
        let mut o = vec![];
        assert_eq!(run(&[], &mut o), 0);
        assert!(String::from_utf8(o).unwrap().contains("Użycie"));
        let mut o = vec![];
        assert_eq!(run(&["status".into(), "--zly".into()], &mut o), 2);
        assert!(is_command("status") && !is_command("--data"));
    }
    #[test]
    fn lists_and_checks_status_with_exit_codes() {
        let (d, _, _) = setup();
        let (c, o) = cli(&d, &["list"]);
        assert_eq!(c, 0);
        assert!(
            o.contains("Pakowanie 1") && !o.contains("Biuro") && o.contains("Razem: 2"),
            "{o}"
        );
        let (c, o) = cli(&d, &["status", "--ip", "127.0.0.1"]);
        assert_eq!((c, o.contains("Gotowa")), (0, true), "{o}");
        let (c, o) = cli(&d, &["status", "--group", "pakowanie"]);
        assert_eq!(c, 1, "{o}");
        assert!(
            o.contains("Brak nośnika") && o.contains("gotowe 1 · uwaga 1 · bez odpowiedzi 0"),
            "{o}"
        );
        let (c, o) = cli(&d, &["status", "--group", "Pakowanie", "--json"]);
        let v: V = serde_json::from_str(o.trim()).unwrap();
        assert_eq!(
            (c, v.as_array().unwrap().len(), v[1]["state"].as_str()),
            (1, 2, Some("Brak nośnika"))
        );
        let (c, o) = cli(&d, &["status", "--name", "nie ma takiej"]);
        assert_eq!(c, 2);
        assert!(o.contains("Żadna drukarka"));
    }
    #[test]
    fn prints_to_exactly_one_printer() {
        let (d, la, _) = setup();
        let f = d.path().join("e.zpl");
        std::fs::write(&f, "^XA^FDcli^FS^XZ").unwrap();
        let fs = f.to_str().unwrap();
        let (c, o) = cli(&d, &["print", "--file", fs, "--name", "Pakowanie"]);
        assert_eq!(c, 2, "{o}");
        assert!(o.contains("Pasuje 2"));
        let (c, o) = cli(&d, &["print", "--file", fs]);
        assert_eq!(c, 2);
        assert!(o.contains("Wskaż drukarkę"));
        let (c, o) = cli(&d, &["print", "--file", fs, "--ip", "127.0.0.1"]);
        assert_eq!(c, 0, "{o}");
        thread::sleep(std::time::Duration::from_millis(300));
        assert!(la.lock().unwrap().contains("^XA^FDcli^FS^XZ"));
        let (c, _) = cli(
            &d,
            &["print", "--file", "/nie/ma/pliku.zpl", "--ip", "127.0.0.1"],
        );
        assert_eq!(c, 2);
    }
}
