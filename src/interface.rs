// The distribution branch is trusted like an executable release. Never accept a URL
// or a resource path from IPC. Only override scripts and styles already bundled.
use printhub::storage::{home, R};
use serde_json::{json, Value as V};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::Mutex;

const ENGINE: &str = env!("CARGO_PKG_VERSION");
const LIMIT: u64 = 3 * 1024 * 1024;
static LOCK: Mutex<()> = Mutex::new(());

fn root() -> R<PathBuf> {
    Ok(home()?.join("interface").join(ENGINE))
}

fn read(name: &str) -> R<Vec<u8>> {
    let mut bytes = Vec::new();
    std::fs::File::open(root()?.join(name))
        .and_then(|f| f.take(LIMIT + 1).read_to_end(&mut bytes))
        .map_err(|e| e.to_string())?;
    Ok(bytes)
}

fn write(name: &str, data: &[u8]) -> R<()> {
    let dir = root()?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut f = tempfile::NamedTempFile::new_in(&dir).map_err(|e| e.to_string())?;
    f.write_all(data).map_err(|e| e.to_string())?;
    f.as_file().sync_all().map_err(|e| e.to_string())?;
    f.persist(dir.join(name)).map_err(|e| e.to_string())?;
    Ok(())
}

fn state() -> V {
    read("state.json")
        .ok()
        .and_then(|b| serde_json::from_slice::<V>(&b).ok())
        .filter(V::is_object)
        .unwrap_or_else(|| json!({}))
}

fn save(s: &V) -> R<()> {
    write("state.json", s.to_string().as_bytes())
}

fn number(v: &V) -> u64 {
    v["revision"].as_u64().unwrap_or(0)
}

fn decode(data: &[u8]) -> R<V> {
    if data.len() as u64 > LIMIT {
        return Err("Paczka przekracza 3 MB".into());
    }
    let v: V = serde_json::from_slice(data).map_err(|_| "Nieprawidłowa paczka")?;
    let files = v["files"].as_object().ok_or("Brak listy plików")?;
    if v["engine"] != ENGINE || v["revision"].as_u64().is_none() {
        return Err("Paczka wymaga innej wersji programu".into());
    }
    for (path, body) in files {
        if path.is_empty()
            || !path
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b"./-".contains(&b))
            || path.contains("..")
            || path == "js/updater.js"
            || path == "boot.js"
            || !(path.ends_with(".js") || path.ends_with(".css"))
            || !include_str!("../ui/index.html").contains(&format!("\"{path}\""))
            || body.as_str().unwrap_or_default().trim().is_empty()
        {
            return Err("Niedozwolony zasób interfejsu".into());
        }
    }
    Ok(v)
}

fn hash(data: &[u8]) -> String {
    format!("{:x}", Sha256::digest(data))
}

fn cached(entry: &V) -> R<V> {
    let id = entry["hash"].as_str().ok_or("Brak paczki")?;
    if id.len() != 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Niepoprawna suma".into());
    }
    let data = read(id)?;
    if hash(&data) != id {
        return Err("Uszkodzona paczka".into());
    }
    decode(&data)
}

fn rollback(s: &mut V) {
    s["current"] = s["previous"].take();
    s["starting"] = json!(false);
    s["pending"] = json!(false);
}

pub fn boot() -> V {
    let mut s = state();
    if s["starting"] == true {
        rollback(&mut s);
        let _ = save(&s);
    }
    if number(&s["current"]) == 0 {
        return V::Null;
    }
    let Ok(v) = cached(&s["current"]) else {
        rollback(&mut s);
        let _ = save(&s);
        return cached(&s["current"]).unwrap_or_default();
    };
    if s["pending"] == true {
        s["starting"] = json!(true);
        if save(&s).is_err() {
            return V::Null;
        }
    }
    v
}

fn download() -> R<Vec<u8>> {
    let url = format!(
        "https://raw.githubusercontent.com/Blackworldpl/ITHW-PrintHUB/ui-{ENGINE}/channel.json"
    );
    let mut bytes = Vec::new();
    reqwest::blocking::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(25))
        .build()
        .and_then(|c| c.get(url).send())
        .and_then(|r| r.error_for_status())
        .map_err(|_| "Nie udało się pobrać interfejsu z GitHub")?
        .take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    Ok(bytes)
}

fn run(action: &str, digest: &str) -> R<V> {
    let _guard = LOCK.lock().map_err(|_| "Aktualizator zajęty")?;
    let mut s = state();
    match action {
        "ready" if s["starting"] == true => {
            s["starting"] = json!(false);
            s["pending"] = json!(false);
            save(&s)?;
        }
        "ready" | "status" => {}
        "rollback" if number(&s["current"]) > 0 => {
            rollback(&mut s);
            save(&s)?;
        }
        "check" | "install" => {
            let bytes = download()?;
            let v = decode(&bytes)?;
            let id = hash(&bytes);
            let revision = number(&v);
            let current = number(&s["current"]);
            let newer = revision > current && revision >= s["max"].as_u64().unwrap_or(0);
            let entry = json!({"revision":revision,"hash":id});
            if action == "install" {
                if !newer || id != digest || s["pending"] == true {
                    return Err("Sprawdź ponownie wersję lub uruchom program ponownie".into());
                }
                write(&id, &bytes)?;
                s["previous"] = s["current"].take();
                s["current"] = entry;
                s["max"] = json!(revision);
                s["pending"] = json!(true);
                save(&s)?;
            }
            return Ok(json!({
                "current":current,"revision":revision,"hash":id,"newer":newer,
                "notes":v["notes"],"size":bytes.len()
            }));
        }
        _ => return Err("Niedostępna operacja interfejsu".into()),
    }
    Ok(json!({"current":number(&s["current"]),"pending":s["pending"]}))
}

#[tauri::command]
pub async fn interface_update(action: String, digest: String) -> R<V> {
    tauri::async_runtime::spawn_blocking(move || run(&action, &digest))
        .await
        .map_err(|e| e.to_string())?
}

#[test]
fn check_interface_paths() {
    let mut v = json!({"engine":ENGINE,"revision":1,"files":{"js/views.js":"ok"}});
    assert!(decode(v.to_string().as_bytes()).is_ok());
    for name in ["../x.js", "js/updater.js", "other.js", "index.html"] {
        v["files"] = json!({(name):"bad"});
        assert!(decode(v.to_string().as_bytes()).is_err());
    }
}
