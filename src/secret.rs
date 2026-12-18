//! The shared admin password of the printers' web pages. It lives only on this computer, encrypted for the
//! Windows account (DPAPI), in a file next to location.json. It is never part of the data file (which can be
//! shared), history, logs, exports or a report, and the interface can neither read nor receive it back.
use crate::storage::{home, R};
use std::{fs, path::PathBuf};

/// The same rules the printer has for ip.http.admin_password (at most 25 characters), plus no characters
/// that would break a setvar line.
pub fn valid(password: &str) -> R<()> {
    if password.is_empty() || password.chars().count() > 25 {
        return Err("Hasło: od 1 do 25 znaków".into());
    }
    if password
        .chars()
        .any(|c| !(c.is_ascii_graphic() || c == ' ') || c == '"' || c == '\\')
    {
        return Err("Hasło: tylko znaki ASCII, bez cudzysłowu i ukośnika".into());
    }
    Ok(())
}

fn file() -> R<PathBuf> {
    Ok(home()?.join("admin.dat"))
}

pub fn exists() -> bool {
    #[cfg(test)]
    if test_password().is_some() {
        return true;
    }
    file().is_ok_and(|f| f.is_file())
}

pub fn set(password: &str) -> R<()> {
    valid(password)?;
    let blob = protect(password.as_bytes())?;
    let f = file()?;
    fs::create_dir_all(f.parent().ok_or("Brak folderu danych")?).map_err(|e| e.to_string())?;
    fs::write(f, blob).map_err(|e| e.to_string())
}

pub fn clear() -> R<()> {
    match fs::remove_file(file()?) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

/// For use inside this program only (compare with or send to a printer). Never pass it to the interface.
pub fn get() -> R<Option<String>> {
    #[cfg(test)]
    if let Some(p) = test_password() {
        return Ok(Some(p));
    }
    let f = file()?;
    if !f.is_file() {
        return Ok(None);
    }
    let plain = unprotect(&fs::read(f).map_err(|e| e.to_string())?)?;
    String::from_utf8(plain)
        .map(Some)
        .map_err(|_| "Zapisane hasło jest uszkodzone. Zapisz je ponownie.".into())
}

#[cfg(test)]
static TEST_PASSWORD: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);
#[cfg(test)]
pub fn set_test_password(p: Option<&str>) {
    *TEST_PASSWORD.lock().unwrap() = p.map(str::to_owned);
}
#[cfg(test)]
fn test_password() -> Option<String> {
    TEST_PASSWORD.lock().unwrap().clone()
}

#[cfg(windows)]
const ENTROPY: &[u8] = b"PrintHUB admin password";

#[cfg(windows)]
fn protect(data: &[u8]) -> R<Vec<u8>> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CryptProtectData, CRYPT_INTEGER_BLOB};
    let blob = |d: &[u8]| CRYPT_INTEGER_BLOB {
        cbData: d.len() as u32,
        pbData: d.as_ptr() as *mut u8,
    };
    let (input, entropy) = (blob(data), blob(ENTROPY));
    let mut out = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };
    // SAFETY: both input blobs outlive the call; the output buffer is copied and freed right after.
    unsafe {
        if CryptProtectData(
            &input,
            std::ptr::null(),
            &entropy,
            std::ptr::null(),
            std::ptr::null(),
            0,
            &mut out,
        ) == 0
        {
            return Err("Windows nie zaszyfrował hasła".into());
        }
        let v = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        LocalFree(out.pbData as _);
        Ok(v)
    }
}

#[cfg(windows)]
fn unprotect(data: &[u8]) -> R<Vec<u8>> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CryptUnprotectData, CRYPT_INTEGER_BLOB};
    let blob = |d: &[u8]| CRYPT_INTEGER_BLOB {
        cbData: d.len() as u32,
        pbData: d.as_ptr() as *mut u8,
    };
    let (input, entropy) = (blob(data), blob(ENTROPY));
    let mut out = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };
    // SAFETY: as in protect().
    unsafe {
        if CryptUnprotectData(
            &input,
            std::ptr::null_mut(),
            &entropy,
            std::ptr::null(),
            std::ptr::null(),
            0,
            &mut out,
        ) == 0
        {
            return Err(
                "Nie da się odszyfrować hasła (inne konto Windows?). Zapisz je ponownie.".into(),
            );
        }
        let v = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        LocalFree(out.pbData as _);
        Ok(v)
    }
}

#[cfg(not(windows))]
fn protect(_: &[u8]) -> R<Vec<u8>> {
    Err("Szyfrowanie hasła działa tylko w Windows".into())
}
#[cfg(not(windows))]
fn unprotect(_: &[u8]) -> R<Vec<u8>> {
    Err("Szyfrowanie hasła działa tylko w Windows".into())
}

#[test]
fn password_rules() {
    assert!(valid("Magazyn-2026!").is_ok());
    assert!(valid("").is_err());
    assert!(valid(&"a".repeat(26)).is_err());
    assert!(valid("ma\"cudzyslow").is_err());
    assert!(valid("uko\\snik").is_err());
    assert!(valid("zażółć").is_err());
    assert!(valid("linia\nnowa").is_err());
}
