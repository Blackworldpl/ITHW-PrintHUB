use printhub::storage::{dir, R};
use reqwest::blocking::{Client, Response};
use serde_json::{json, Value as V};
use sha2::{Digest, Sha256};
use std::cmp::Ordering;
use std::io::{Read, Write};
use std::time::Duration;

// Updates come from the public releases of this repository. No account, token or login is involved.
const API: &str = "https://api.github.com/repos/Blackworldpl/ITHW-PrintHUB";
const RELEASES_PAGE: &str = "https://github.com/Blackworldpl/ITHW-PrintHUB/releases";
const SETUP: &str = "PrintHUB-Setup-x64.exe";
const LIMIT: u64 = 96 * 1024 * 1024;

/// Cargo wants semver (1.8.0); people see and tag it as 1.08.
pub fn display_version(v: &str) -> String {
    let mut p = v.split('.');
    let major = p.next().unwrap_or("0");
    let minor: u32 = p.next().and_then(|m| m.parse().ok()).unwrap_or(0);
    match p.next() {
        Some(patch) if patch != "0" => format!("{major}.{minor:02}.{patch}"),
        _ => format!("{major}.{minor:02}"),
    }
}
#[tauri::command]
pub fn app_version() -> String {
    display_version(env!("CARGO_PKG_VERSION"))
}
#[tauri::command]
pub fn build_number() -> u64 {
    option_env!("GITHUB_RUN_NUMBER")
        .and_then(|s| s.parse().ok())
        .unwrap_or(0)
}

fn client() -> R<Client> {
    Client::builder()
        .user_agent("ITHW-PrintHUB")
        .https_only(true)
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|_| "Błąd klienta HTTPS".into())
}
/// `token` is only ever used by CI to test against a private repository; the program itself sends none.
fn send(c: &Client, url: &str, token: Option<&str>, accept: &str) -> R<Response> {
    let mut request = c
        .get(url)
        .header("Accept", accept)
        .header("X-GitHub-Api-Version", "2022-11-28");
    if let Some(t) = token {
        request = request.bearer_auth(t);
    }
    let response = request
        .send()
        .map_err(|_| "Nie można połączyć się z GitHub. Sprawdź internet i serwer proxy.")?;
    match response.status().as_u16() {
        200 => Ok(response),
        403 | 429 => Err("GitHub chwilowo ogranicza zapytania z tej sieci. Spróbuj za godzinę.".into()),
        404 => Err("Nie widzę wydań PrintHUB na GitHub. Sprawdź internet. Jeśli repozytorium jest jeszcze prywatne, aktualizacje zadziałają po zmianie na publiczne.".into()),
        n => Err(format!("GitHub odpowiedział błędem HTTP {n}. Spróbuj za chwilę.")),
    }
}
fn bytes(c: &Client, url: &str, token: Option<&str>) -> R<Vec<u8>> {
    let mut buf = vec![];
    send(c, url, token, "application/octet-stream")?
        .take(LIMIT + 1)
        .read_to_end(&mut buf)
        .map_err(|_| "Przerwano pobieranie. Sprawdź połączenie i spróbuj ponownie.")?;
    if buf.len() as u64 > LIMIT {
        return Err("Plik wydania jest za duży".into());
    }
    Ok(buf)
}
/// The installer must match the SHA-256 GitHub reports and be a Windows program.
fn verify(exe: &[u8], digest: &str) -> R<()> {
    if format!("sha256:{:x}", Sha256::digest(exe)) != digest.to_ascii_lowercase() {
        return Err("Suma SHA-256 nie zgadza się z GitHub. Instalacja zablokowana.".into());
    }
    if !exe.starts_with(b"MZ") {
        return Err("Pobrany plik nie jest instalatorem Windows".into());
    }
    Ok(())
}
/// The SHA-256 line for the installer in the release's SHA256.txt ("HASH  name").
fn digest_from_list(text: &str) -> Option<String> {
    text.lines().find_map(|l| {
        let mut parts = l.split_whitespace();
        let hash = parts.next()?.trim_start_matches('\u{feff}');
        (parts.next()? == SETUP && hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit()))
            .then(|| format!("sha256:{}", hash.to_ascii_lowercase()))
    })
}
fn asset<'a>(release: &'a V, name: &str) -> Option<&'a V> {
    release["assets"]
        .as_array()?
        .iter()
        // "uploaded" is a finished file; an upload still in progress is "open".
        .find(|a| a["name"] == name && (a["state"].is_null() || a["state"] == "uploaded"))
}
fn notes(body: &V) -> String {
    let text = body.as_str().unwrap_or("").trim();
    match text.char_indices().nth(3000) {
        Some((i, _)) => format!("{}…", &text[..i]),
        None => text.to_string(),
    }
}
/// The newest published release with an installer. Pre-releases only for a pre-release build.
fn pick(list: &V, pre: bool) -> Option<&V> {
    list.as_array()?
        .iter()
        .filter(|r| {
            let tag = r["tag_name"].as_str().unwrap_or("");
            r["draft"] != true
                && release_tag(tag)
                && (pre || r["prerelease"] != true)
                && asset(r, SETUP).is_some()
        })
        .max_by(|a, b| {
            compare(
                a["tag_name"].as_str().unwrap_or(""),
                b["tag_name"].as_str().unwrap_or(""),
            )
        })
}
fn run_installer(exe: &[u8], tag: &str) -> R<()> {
    let folder = dir()?.join("updates");
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    // Installers from earlier updates are no longer running; keep the folder small.
    if let Ok(old) = std::fs::read_dir(&folder) {
        for f in old.flatten() {
            if f.file_name().to_string_lossy().ends_with(".exe") {
                let _ = std::fs::remove_file(f.path());
            }
        }
    }
    let safe: String = tag
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-')
        .collect();
    let path = folder.join(format!("PrintHUB-{}-{}.exe", safe, uuid::Uuid::new_v4()));
    {
        let mut f = std::fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&path)
            .map_err(|e| e.to_string())?;
        f.write_all(exe)
            .and_then(|_| f.sync_all())
            .map_err(|e| e.to_string())?;
    }
    // Silent install with a progress window; /RELAUNCH=1 makes setup.iss start PrintHUB again.
    std::process::Command::new(path)
        .args([
            "/SILENT",
            "/SUPPRESSMSGBOXES",
            "/NORESTART",
            "/CLOSEAPPLICATIONS",
            "/RELAUNCH=1",
        ])
        .spawn()
        .map_err(|e| format!("Nie udało się uruchomić instalatora: {e}"))?;
    Ok(())
}
/// Check (`install` empty) or download and start the installer of the release tagged `install`.
/// `test` downloads and verifies the installer without starting it (used by CI).
fn fetch(token: Option<&str>, install: &str, test: bool) -> R<V> {
    let c = client()?;
    let list: V = send(
        &c,
        &format!("{API}/releases?per_page=40"),
        token,
        "application/vnd.github+json",
    )?
    .json()
    .map_err(|_| "Nieprawidłowa odpowiedź GitHub")?;
    let current = app_version();
    let pre = test || current.contains('-');
    let release = pick(&list, pre).ok_or("Na GitHub nie ma jeszcze wydania PrintHUB.")?;
    let tag = release["tag_name"].as_str().unwrap_or("");
    let setup = asset(release, SETUP).ok_or("Wydanie nie ma instalatora")?;
    let info = json!({
        "version": tag,
        "current": current,
        "newer": compare(tag, &current) == Ordering::Greater,
        "date": release["published_at"],
        "notes": notes(&release["body"]),
        "size": setup["size"],
        "url": release["html_url"].as_str().unwrap_or(RELEASES_PAGE),
    });
    if !test && install.is_empty() {
        return Ok(info);
    }
    if !test && info["newer"] != true {
        return Err("Masz już najnowszą wersję".into());
    }
    if !test && install != tag {
        return Err("Wydanie zmieniło się. Sprawdź ponownie.".into());
    }
    let digest = match setup["digest"]
        .as_str()
        .filter(|d| d.starts_with("sha256:"))
    {
        Some(d) => d.to_string(),
        None => {
            let list = asset(release, "SHA256.txt")
                .ok_or("Wydanie nie ma sumy SHA-256. Instalacja zablokowana.")?;
            let text = bytes(&c, list["url"].as_str().unwrap_or(""), token)?;
            digest_from_list(&String::from_utf8_lossy(&text))
                .ok_or("Wydanie nie ma sumy SHA-256 instalatora. Instalacja zablokowana.")?
        }
    };
    // The API asset address answers with a redirect to GitHub's storage and needs no login for public repositories.
    let exe = bytes(&c, setup["url"].as_str().unwrap_or(""), token)?;
    verify(&exe, &digest)?;
    if !test {
        run_installer(&exe, tag)?;
    }
    Ok(info)
}
/// Opens one of the fixed GitHub pages, or a printer's own web page, in the default browser.
#[tauri::command]
pub fn open_page(page: String, ip: Option<String>) -> R<()> {
    let url = match page.as_str() {
        "releases" => RELEASES_PAGE.to_string(),
        "printer" => {
            let ip: std::net::Ipv4Addr = ip
                .unwrap_or_default()
                .trim()
                .parse()
                .map_err(|_| "Niepoprawny adres IP")?;
            format!("http://{ip}/")
        }
        _ => return Err("Nieznana strona".into()),
    };
    #[cfg(windows)]
    let program = "explorer.exe";
    #[cfg(not(windows))]
    let program = "xdg-open";
    std::process::Command::new(program)
        .arg(url)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}
#[tauri::command]
pub async fn update(app: tauri::AppHandle, install: String) -> R<V> {
    let tag = install.clone();
    let result = tauri::async_runtime::spawn_blocking(move || fetch(None, &tag, false))
        .await
        .map_err(|e| e.to_string())??;
    if !install.is_empty() {
        app.exit(0)
    }
    Ok(result)
}
/// v1.08, v1.8.0 or v1.08-beta.4: the tags CI turns into releases.
pub fn release_tag(name: &str) -> bool {
    let Some(rest) = name.strip_prefix('v') else {
        return false;
    };
    let (core, pre) = match rest.split_once('-') {
        Some((c, p)) => (c, Some(p)),
        None => (rest, None),
    };
    let parts: Vec<_> = core.split('.').collect();
    (parts.len() == 2 || parts.len() == 3)
        && parts
            .iter()
            .all(|p| !p.is_empty() && p.len() <= 6 && p.bytes().all(|b| b.is_ascii_digit()))
        && pre.is_none_or(|p| {
            !p.is_empty()
                && p.len() <= 32
                && p.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.')
        })
}
/// Orders versions like semver: 1.10 > 1.09, and 1.07 > 1.07-beta.2 > 1.07-beta.1.
/// A leading "v" is ignored, a missing patch number counts as 0; anything unparsable sorts lowest.
pub fn compare(a: &str, b: &str) -> Ordering {
    fn parse(s: &str) -> Option<(Vec<u64>, Vec<&str>)> {
        let s = s.trim().strip_prefix('v').unwrap_or(s.trim());
        let (core, pre) = match s.split_once('-') {
            Some((c, p)) => (c, p.split('.').collect()),
            None => (s, vec![]),
        };
        let mut nums = core
            .split('.')
            .map(|p| p.parse().ok())
            .collect::<Option<Vec<u64>>>()?;
        if nums.len() == 2 {
            nums.push(0)
        }
        (nums.len() == 3).then_some((nums, pre))
    }
    match (parse(a), parse(b)) {
        (None, None) => Ordering::Equal,
        (None, _) => Ordering::Less,
        (_, None) => Ordering::Greater,
        (Some((x, xp)), Some((y, yp))) => {
            x.cmp(&y)
                .then_with(|| match (xp.is_empty(), yp.is_empty()) {
                    (true, true) => Ordering::Equal,
                    (true, false) => Ordering::Greater,
                    (false, true) => Ordering::Less,
                    (false, false) => {
                        for (p, q) in xp.iter().zip(&yp) {
                            let o = match (p.parse::<u64>(), q.parse::<u64>()) {
                                (Ok(m), Ok(n)) => m.cmp(&n),
                                (Ok(_), Err(_)) => Ordering::Less,
                                (Err(_), Ok(_)) => Ordering::Greater,
                                _ => p.cmp(q),
                            };
                            if o != Ordering::Equal {
                                return o;
                            }
                        }
                        xp.len().cmp(&yp.len())
                    }
                })
        }
    }
}
#[test]
fn release_tags() {
    for ok in ["v1.08", "v1.10", "v1.8.0", "v1.08-beta.2", "v10.0.12"] {
        assert!(release_tag(ok), "{ok}")
    }
    for bad in [
        "main",
        "1.08",
        "v1",
        "v1.08-",
        "v1.08-beta/2",
        "vx.1.2",
        "v1.08 ",
        "v1.2.3.4",
    ] {
        assert!(!release_tag(bad), "{bad}")
    }
}
#[test]
fn version_display() {
    assert_eq!(display_version("1.8.0"), "1.08");
    assert_eq!(display_version("1.10.0"), "1.10");
    assert_eq!(display_version("2.0.0"), "2.00");
    assert_eq!(display_version("1.8.3"), "1.08.3");
}
#[test]
fn version_order() {
    use Ordering::*;
    for (a, b, o) in [
        ("v1.09", "1.8.0", Greater),
        ("v1.10", "v1.09", Greater),
        ("v1.08", "1.8.0", Equal),
        ("v1.08", "1.08", Equal),
        ("v1.08", "1.08-beta.2", Greater),
        ("v1.08-beta.10", "v1.08-beta.2", Greater),
        ("v1.08-beta", "v1.08-beta.1", Less),
        ("v1.08-rc.1", "v1.08-beta.9", Greater),
        ("v1.05", "1.8.0", Less),
        ("v2.00", "1.99", Greater),
        ("main", "1.0.0", Less),
    ] {
        assert_eq!(compare(a, b), o, "{a} vs {b}")
    }
}
#[test]
fn picks_newest_release() {
    let list = json!([
        {"tag_name":"v1.05","draft":false,"prerelease":false,"assets":[{"name":SETUP}]},
        {"tag_name":"v1.10","draft":false,"prerelease":false,"assets":[{"name":"SHA256.txt"}]},
        {"tag_name":"v1.08","draft":true,"prerelease":false,"assets":[{"name":SETUP}]},
        {"tag_name":"v1.07","draft":false,"prerelease":false,"assets":[{"name":SETUP}]},
        {"tag_name":"v1.09-beta.1","draft":false,"prerelease":true,"assets":[{"name":SETUP}]}
    ]);
    assert_eq!(pick(&list, false).unwrap()["tag_name"], "v1.07");
    assert_eq!(pick(&list, true).unwrap()["tag_name"], "v1.09-beta.1");
    assert!(pick(&json!([]), false).is_none());
}
#[test]
fn reads_checksum_list() {
    let h = "5105856178703F750D1497162E219A90BA036BA1D811FF4C0C855869700199FC";
    let text = format!("{}  PrintHUB.exe\r\n{h}  {SETUP}\r\n", "A".repeat(64));
    assert_eq!(
        digest_from_list(&text).unwrap(),
        format!("sha256:{}", h.to_lowercase())
    );
    assert!(digest_from_list("abc  PrintHUB.exe").is_none());
    assert!(verify(b"MZ..", "sha256:00")
        .unwrap_err()
        .contains("SHA-256"));
    let ok = format!("sha256:{:x}", Sha256::digest(b"MZok"));
    assert!(verify(b"MZok", &ok).is_ok());
    assert!(verify(b"PKok", &format!("sha256:{:x}", Sha256::digest(b"PKok"))).is_err());
}
/// CI: lists the releases and downloads the newest installer without running it. A repository that is
/// still private (or has no release yet) is reported and skipped; CI may pass its own token for that case.
#[test]
#[ignore]
fn github_package() {
    let token = std::env::var("GH_TOKEN").ok().filter(|t| !t.is_empty());
    match fetch(token.as_deref(), "", true) {
        Ok(v) => eprintln!("ok: {}", v["version"]),
        Err(e) if e.contains("Nie widzę wydań") || e.contains("nie ma jeszcze wydania") => {
            eprintln!("pominięto: {e}")
        }
        Err(e) => panic!("{e}"),
    }
}
