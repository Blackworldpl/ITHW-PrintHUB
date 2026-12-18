//! Folder obserwowany: pliki ZPL wrzucone do folderu są drukowane, a potem przenoszone do `gotowe` albo `bledy`.
//! Aplikacja co kilka sekund pyta o nowe pliki, drukuje je istniejącą operacją `print` i zgłasza wynik.
use crate::storage::R;
use serde_json::{json, Value as V};
use std::{
    fs,
    path::{Path, PathBuf},
    time::{Duration, SystemTime},
};

const EXT: [&str; 3] = ["zpl", "prn", "txt"];
const MAX_FILE: u64 = 1_000_000;
/// A file still being copied changes all the time: it is taken only after this long without changes.
const SETTLE: Duration = Duration::from_millis(1500);
pub const DONE: &str = "gotowe";
pub const FAILED: &str = "bledy";

pub fn folder(path: &str) -> R<PathBuf> {
    let p = PathBuf::from(path.trim());
    if path.trim().is_empty() || !p.is_dir() {
        return Err("Folder nie istnieje.".into());
    }
    if p.parent().is_none() {
        return Err("Wskaż folder, a nie cały dysk.".into());
    }
    Ok(p)
}

fn plain_name(name: &str) -> R<&str> {
    let ok = !name.is_empty()
        && name.len() <= 200
        && !name.contains(['/', '\\', ':', '\0'])
        && name != "."
        && name != "..";
    if !ok {
        return Err("Niepoprawna nazwa pliku.".into());
    }
    Ok(name)
}

fn wanted(name: &str) -> bool {
    Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| EXT.contains(&e.to_ascii_lowercase().as_str()))
}

fn put_away(root: &Path, name: &str, sub: &str) -> R<()> {
    let dir = root.join(sub);
    fs::create_dir_all(&dir).map_err(|e| format!("Nie można utworzyć folderu {sub}: {e}"))?;
    let mut dest = dir.join(name);
    if dest.exists() {
        let t = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .map_or(0, |d| d.as_secs());
        dest = dir.join(format!("{t}_{name}"));
    }
    let from = root.join(name);
    if fs::rename(&from, &dest).is_err() {
        fs::copy(&from, &dest).map_err(|e| format!("Nie można przenieść pliku: {e}"))?;
        fs::remove_file(&from).map_err(|e| format!("Nie można usunąć pliku: {e}"))?;
    }
    Ok(())
}

/// Files ready to print (oldest first). Too large or empty files go to `bledy` at once, so they don't come back.
pub fn scan(path: &str, limit: usize) -> R<V> {
    let root = folder(path)?;
    let now = SystemTime::now();
    let mut found: Vec<(SystemTime, String, Vec<u8>)> = vec![];
    let mut skipped = vec![];
    let entries = fs::read_dir(&root).map_err(|e| format!("Nie można odczytać folderu: {e}"))?;
    for e in entries.flatten() {
        let Ok(meta) = e.metadata() else { continue };
        let name = e.file_name().to_string_lossy().into_owned();
        if !meta.is_file() || !wanted(&name) || plain_name(&name).is_err() {
            continue;
        }
        let modified = meta.modified().unwrap_or(now);
        if now.duration_since(modified).unwrap_or_default() < SETTLE {
            continue;
        }
        if meta.len() == 0 || meta.len() > MAX_FILE {
            let why = if meta.len() == 0 {
                "plik jest pusty"
            } else {
                "plik jest większy niż 1 MB"
            };
            put_away(&root, &name, FAILED)?;
            skipped.push(json!({"name":name,"reason":why}));
            continue;
        }
        match fs::read(e.path()) {
            Ok(b) => found.push((modified, name, b)),
            Err(_) => continue, // still locked by the program that writes it
        }
    }
    found.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
    let files: Vec<V> = found
        .into_iter()
        .take(limit.clamp(1, 20))
        .map(|(_, name, b)| json!({"name":name,"size":b.len(),"text":String::from_utf8_lossy(&b)}))
        .collect();
    Ok(json!({"files":files,"skipped":skipped}))
}

pub fn finish(path: &str, name: &str, ok: bool) -> R<()> {
    let root = folder(path)?;
    let name = plain_name(name)?;
    if !root.join(name).is_file() {
        return Ok(());
    }
    put_away(&root, name, if ok { DONE } else { FAILED })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn old(p: &Path) {
        let f = fs::File::options().write(true).open(p).unwrap();
        f.set_modified(SystemTime::now() - Duration::from_secs(60))
            .unwrap();
    }
    #[test]
    fn takes_settled_files_and_moves_them() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        fs::write(r.join("a.zpl"), "^XA^FDa^FS^XZ").unwrap();
        fs::write(r.join("b.PRN"), "^XA^FDb^FS^XZ").unwrap();
        fs::write(r.join("c.zpl"), "^XA^FDc^FS^XZ").unwrap(); // just written: not settled
        fs::write(r.join("notes.docx"), "x").unwrap();
        fs::write(r.join("empty.zpl"), "").unwrap();
        for n in ["a.zpl", "b.PRN", "empty.zpl", "notes.docx"] {
            old(&r.join(n));
        }
        let s = scan(r.to_str().unwrap(), 10).unwrap();
        let names: Vec<_> = s["files"]
            .as_array()
            .unwrap()
            .iter()
            .map(|f| f["name"].as_str().unwrap().to_owned())
            .collect();
        assert_eq!(names.len(), 2);
        assert!(names.contains(&"a.zpl".into()) && names.contains(&"b.PRN".into()));
        assert_eq!(s["skipped"][0]["name"], "empty.zpl");
        assert!(r.join(FAILED).join("empty.zpl").is_file());
        assert!(r.join("c.zpl").is_file() && r.join("notes.docx").is_file());
        finish(r.to_str().unwrap(), "a.zpl", true).unwrap();
        finish(r.to_str().unwrap(), "b.PRN", false).unwrap();
        assert!(r.join(DONE).join("a.zpl").is_file() && r.join(FAILED).join("b.PRN").is_file());
        assert!(!r.join("a.zpl").exists());
        // The same name again must not overwrite what is already in `gotowe`.
        fs::write(r.join("a.zpl"), "^XA^XZ").unwrap();
        finish(r.to_str().unwrap(), "a.zpl", true).unwrap();
        assert_eq!(fs::read_dir(r.join(DONE)).unwrap().count(), 2);
    }
    #[test]
    fn refuses_bad_names_and_folders() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().to_str().unwrap();
        for bad in ["../x.zpl", "a/b.zpl", "a\\b.zpl", "C:x.zpl", "", ".."] {
            assert!(finish(p, bad, true).is_err(), "{bad}");
        }
        assert!(scan("", 5).is_err());
        assert!(scan("/definitely/not/here", 5).is_err());
        assert!(scan("/", 5).is_err());
    }
}
