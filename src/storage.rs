use serde_json::{json, Value as V};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
pub type R<T> = Result<T, String>;
/// Local folder of this computer. It also holds location.json when the data lives in a shared folder.
pub fn home() -> R<PathBuf> {
    Ok(
        PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("Brak LOCALAPPDATA")?)
            .join("ITHW")
            .join("PrintHUB"),
    )
}
pub fn dir() -> R<PathBuf> {
    dir_in(&home()?)
}
pub fn dir_in(home: &Path) -> R<PathBuf> {
    let shared = fs::read(home.join("location.json"))
        .ok()
        .and_then(|b| serde_json::from_slice::<V>(&b).ok())
        .and_then(|v| v["path"].as_str().map(PathBuf::from));
    Ok(match shared {
        Some(p) if !p.as_os_str().is_empty() => p,
        _ => home.to_owned(),
    })
}
/// Points this computer at a shared folder (None: back to local data). An empty folder gets a copy of the current data.
pub fn relocate(home: &Path, target: Option<&Path>) -> R<PathBuf> {
    fs::create_dir_all(home).map_err(|e| e.to_string())?;
    let Some(t) = target else {
        let _ = fs::remove_file(home.join("location.json"));
        return Ok(home.to_owned());
    };
    if !t.is_absolute() || !t.is_dir() {
        return Err(
            "Wybierz istniejący folder (pełna ścieżka, np. \\\\serwer\\udział\\PrintHUB)".into(),
        );
    }
    let probe = t.join(format!(".printhub-{}", uuid::Uuid::new_v4()));
    fs::write(&probe, b"test").map_err(|e| format!("Brak prawa zapisu w folderze: {e}"))?;
    let _ = fs::remove_file(&probe);
    let file = t.join("desktop.json");
    if file.exists() {
        parse(&fs::read(&file).map_err(|e| e.to_string())?)
            .map_err(|e| format!("W folderze jest uszkodzony desktop.json: {e}"))?;
    } else {
        let current = dir_in(home)?.join("desktop.json");
        if current.exists() {
            let v = parse(&fs::read(&current).map_err(|e| e.to_string())?)?;
            write(t, &v)?;
        }
    }
    let pointer = serde_json::to_vec(&json!({"path":t})).map_err(|e| e.to_string())?;
    atomic(&home.join("location.json"), &pointer).map_err(|e| e.to_string())?;
    Ok(t.to_owned())
}
pub fn revision(d: &Path) -> R<u64> {
    match fs::read(d.join("desktop.json")) {
        Ok(b) => Ok(
            serde_json::from_slice::<V>(b.strip_prefix(&[239, 187, 191]).unwrap_or(&b))
                .ok()
                .and_then(|v| v["revision"].as_u64())
                .unwrap_or(0),
        ),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(0),
        Err(e) => Err(e.to_string()),
    }
}
/// Optimistic lock for a shared folder: the write only goes through if nobody saved since `base`.
/// A short-lived lock file keeps two computers from passing the check at the same moment.
pub fn save_checked(d: &Path, value: &V, base: u64) -> R<u64> {
    let lock = d.join("desktop.lock");
    let start = std::time::Instant::now();
    loop {
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&lock)
        {
            Ok(_) => break,
            Err(_) if start.elapsed().as_secs() < 3 => {
                std::thread::sleep(std::time::Duration::from_millis(100))
            }
            Err(_) => {
                // A lock older than 30 s was left by a crashed writer.
                let stale = fs::metadata(&lock)
                    .and_then(|m| m.modified())
                    .map(|t| t.elapsed().map(|e| e.as_secs() > 30).unwrap_or(false))
                    .unwrap_or(true);
                if !stale {
                    return Err("Dane zapisuje teraz inny komputer. Spróbuj ponownie.".into());
                }
                let _ = fs::remove_file(&lock);
            }
        }
    }
    let result = (|| {
        let current = revision(d)?;
        if current != base {
            return Err(format!("CONFLICT:{current}"));
        }
        let mut v = value.clone();
        v["revision"] = json!(base + 1);
        write(d, &v)?;
        Ok(base + 1)
    })();
    let _ = fs::remove_file(&lock);
    result
}
pub fn parse(bytes: &[u8]) -> R<V> {
    let mut value: V =
        serde_json::from_slice(bytes.strip_prefix(&[239, 187, 191]).unwrap_or(bytes))
            .map_err(|e| e.to_string())?;
    if !value["printers"].is_array() {
        return Err("Brak listy drukarek".into());
    }
    for key in ["profiles", "history", "printProofs"] {
        if value[key].is_null() {
            value[key] = json!([])
        }
        if !value[key].is_array() {
            return Err(format!("Niepoprawne pole {key}"));
        }
    }
    if value["selectionSets"].is_null() {
        value["selectionSets"] = json!({})
    }
    if !value["selectionSets"].is_object() {
        return Err("Niepoprawne zestawy".into());
    }
    let mut seen = std::collections::HashSet::new();
    for p in value["printers"].as_array_mut().unwrap() {
        // Older versions kept inventory rows without an address; they stay, and operations on them simply fail.
        if p["ip"].is_null() {
            p["ip"] = json!("")
        }
        let id = p["id"].as_str().unwrap_or("").to_owned();
        let ip = p["ip"]
            .as_str()
            .ok_or("Sprawdź adresy i identyfikatory drukarek")?;
        if id.is_empty() || !seen.insert(id) || !ip.is_empty() && !valid(ip) {
            return Err("Sprawdź adresy i identyfikatory drukarek".into());
        }
    }
    Ok(value)
}
pub fn valid(s: &str) -> bool {
    if s.bytes().all(|c| c.is_ascii_digit() || c == b'.') {
        return s.parse::<std::net::Ipv4Addr>().is_ok();
    }
    s.len() <= 253
        && s.split('.').all(|t| {
            !t.is_empty()
                && t.len() <= 63
                && !t.starts_with('-')
                && !t.ends_with('-')
                && t.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
        })
}
fn atomic(p: &Path, b: &[u8]) -> std::io::Result<()> {
    let mut t = tempfile::NamedTempFile::new_in(p.parent().unwrap())?;
    t.write_all(b)?;
    t.as_file().sync_all()?;
    t.persist(p)?;
    Ok(())
}
pub fn write(d: &Path, value: &V) -> R<()> {
    let p = d.join("desktop.json");
    let bytes = serde_json::to_vec(value).map_err(|e| e.to_string())?;
    parse(&bytes)?;
    if p.exists() {
        let old = fs::read(&p).map_err(|e| e.to_string())?;
        if parse(&old).is_ok() {
            atomic(&d.join("desktop.json.bak"), &old).map_err(|e| e.to_string())?
        }
    }
    atomic(&p, &bytes).map_err(|e| e.to_string())
}
/// `legacy` lists data files of older versions; they are only used when there is no data of this version yet.
pub fn load(d: &Path, legacy: &[PathBuf]) -> R<V> {
    fs::create_dir_all(d).map_err(|e| e.to_string())?;
    let p = d.join("desktop.json");
    let mut errors = vec![];
    let mut files = vec![p.clone(), d.join("desktop.json.bak")];
    for l in legacy {
        files.push(l.clone());
        files.push(l.with_extension("json.bak"));
    }
    for file in files {
        if !file.try_exists().map_err(|e| e.to_string())? {
            continue;
        }
        if legacy.contains(&file) && !errors.is_empty() {
            break;
        }
        match fs::read(&file)
            .map_err(|e| e.to_string())
            .and_then(|b| parse(&b))
        {
            Ok(data) => {
                if file != p {
                    if p.exists() {
                        fs::copy(&p, d.join(format!("corrupt-{}.json", uuid::Uuid::new_v4())))
                            .map_err(|e| e.to_string())?;
                    }
                    write(d, &data)?;
                }
                return Ok(json!({"data":data,"source":file,"migrated":file!=p}));
            }
            Err(e) => errors.push(format!("{}: {e}", file.display())),
        }
    }
    if !errors.is_empty() {
        return Err(errors.join("\n"));
    }
    let data =
        json!({"printers":[],"profiles":[],"history":[],"printProofs":[],"selectionSets":{}});
    write(d, &data)?;
    Ok(json!({"data":data,"migrated":false}))
}
#[test]
fn migration_preserves_original() {
    let t = tempfile::tempdir().unwrap();
    let d = t.path().join("new");
    let p = t.path().join("old.json");
    let b = br#"{"printers":[],"extra":42}"#;
    fs::write(&p, b).unwrap();
    let mut v = load(&d, std::slice::from_ref(&p)).unwrap()["data"].clone();
    assert_eq!(v["extra"], 42);
    v["extra"] = json!(7);
    write(&d, &v).unwrap();
    assert_eq!(fs::read(&p).unwrap(), b);
    fs::write(d.join("desktop.json"), "bad").unwrap();
    assert_eq!(
        load(&d, std::slice::from_ref(&p)).unwrap()["data"]["extra"],
        42
    );
}
#[test]
fn migrates_printers_without_address() {
    let t = tempfile::tempdir().unwrap();
    let d = t.path().join("new");
    let p = t.path().join("old.json");
    fs::write(&p,br#"{"printers":[{"id":"a","ip":"","name":"Magazyn bez IP"},{"id":"b","ip":null,"name":"B"},{"id":"c","ip":"10.0.0.5","name":"C"}],"history":[]}"#).unwrap();
    let v = load(&d, std::slice::from_ref(&p)).unwrap();
    assert_eq!(v["data"]["printers"].as_array().unwrap().len(), 3);
    assert_eq!(v["data"]["printers"][1]["ip"], "");
    assert!(parse(br#"{"printers":[{"id":"a","ip":"x y"}]}"#).is_err());
    assert!(parse(br#"{"printers":[{"id":"a","ip":""},{"id":"a","ip":""}]}"#).is_err());
}
#[test]
fn validate_addresses() {
    assert!(valid("zt-411.local"));
    assert!(!valid("999.2.3.4"));
    assert!(!valid("x:42"));
}
#[test]
fn shared_folder_and_conflicts() {
    let t = tempfile::tempdir().unwrap();
    let home = t.path().join("local");
    let shared = t.path().join("shared");
    fs::create_dir_all(&shared).unwrap();
    let data = json!({"printers":[{"id":"a","ip":"10.0.0.1"}]});
    fs::create_dir_all(&home).unwrap();
    write(&home, &data).unwrap();
    assert!(relocate(&home, Some(Path::new("relative"))).is_err());
    assert_eq!(relocate(&home, Some(&shared)).unwrap(), shared);
    assert_eq!(dir_in(&home).unwrap(), shared);
    assert_eq!(
        parse(&fs::read(shared.join("desktop.json")).unwrap()).unwrap()["printers"][0]["id"],
        "a"
    );
    let r = revision(&shared).unwrap();
    let mine = save_checked(&shared, &data, r).unwrap();
    assert_eq!(mine, r + 1);
    // Another computer still holds the old revision.
    assert_eq!(
        save_checked(&shared, &data, r).unwrap_err(),
        format!("CONFLICT:{}", r + 1)
    );
    assert!(!shared.join("desktop.lock").exists());
    relocate(&home, None).unwrap();
    assert_eq!(dir_in(&home).unwrap(), home);
}
