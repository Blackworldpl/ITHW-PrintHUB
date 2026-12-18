//! Obrazy tła planów (rzut hali). Leżą obok danych jako osobne pliki, żeby nie powiększać `desktop.json`,
//! który zapisuje się przy każdej zmianie. Nazwa pliku to skrót SHA-256 treści, więc ścieżką nie da się manipulować.
use crate::storage::{self, R};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
};

pub const MAX: usize = 2_000_000;
const PREFIXES: [&str; 3] = [
    "data:image/png;base64,",
    "data:image/jpeg;base64,",
    "data:image/webp;base64,",
];

fn plans_dir(base: &Path) -> R<PathBuf> {
    let d = base.join("plans");
    fs::create_dir_all(&d).map_err(|e| format!("Nie można utworzyć folderu planów: {e}"))?;
    Ok(d)
}

pub fn valid(data: &str) -> R<()> {
    if data.len() > MAX {
        return Err("Obraz jest za duży (limit 1,5 MB).".into());
    }
    let Some(p) = PREFIXES.iter().find(|p| data.starts_with(**p)) else {
        return Err("Obsługiwane są obrazy PNG, JPEG i WebP.".into());
    };
    let body = &data[p.len()..];
    if body.is_empty()
        || !body
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='))
    {
        return Err("Uszkodzony obraz.".into());
    }
    Ok(())
}

pub fn save_in(base: &Path, data: &str) -> R<String> {
    valid(data)?;
    let id: String = Sha256::digest(data.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    let f = plans_dir(base)?.join(format!("{id}.txt"));
    if !f.exists() {
        fs::write(&f, data).map_err(|e| format!("Nie można zapisać obrazu: {e}"))?;
    }
    Ok(id)
}

pub fn load_in(base: &Path, id: &str) -> R<String> {
    if id.len() != 64 || !id.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
        return Err("Niepoprawny identyfikator obrazu.".into());
    }
    let data = fs::read_to_string(plans_dir(base)?.join(format!("{id}.txt"))).map_err(|_| {
        "Nie znaleziono obrazu planu (może leży w innym folderze danych).".to_string()
    })?;
    valid(&data)?;
    Ok(data)
}

pub fn save(data: &str) -> R<String> {
    save_in(&storage::dir()?, data)
}
pub fn load(id: &str) -> R<String> {
    load_in(&storage::dir()?, id)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stores_by_hash_and_refuses_junk() {
        let d = tempfile::tempdir().unwrap();
        let img = "data:image/png;base64,iVBORw0KGgo=";
        let id = save_in(d.path(), img).unwrap();
        assert_eq!(id.len(), 64);
        assert_eq!(save_in(d.path(), img).unwrap(), id);
        assert_eq!(load_in(d.path(), &id).unwrap(), img);
        assert_eq!(fs::read_dir(d.path().join("plans")).unwrap().count(), 1);
        for bad in [
            "",
            "data:text/html;base64,PGI+",
            "data:image/png;base64,",
            "data:image/png;base64,<script>",
            "http://example.test/a.png",
        ] {
            assert!(save_in(d.path(), bad).is_err(), "{bad}");
        }
        let big = format!("data:image/png;base64,{}", "A".repeat(MAX));
        assert!(save_in(d.path(), &big).is_err());
        for bad in ["../../etc/passwd", "", &"g".repeat(64), &"A".repeat(64)] {
            assert!(load_in(d.path(), bad).is_err(), "{bad}");
        }
        assert!(load_in(d.path(), &"0".repeat(64)).is_err());
    }
}
