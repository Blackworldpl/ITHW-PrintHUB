//! Files in printer memory: listing (^HW), upload of graphics (~DG) and fonts (~DY), deletion (^ID).
//! Only E: (flash) and R: (RAM); built-in drives Z: and B: are never touched.
use super::*;

pub(super) fn drive(q: &V) -> R<char> {
    match q["drive"].as_str() {
        Some("E") => Ok('E'),
        Some("R") => Ok('R'),
        _ => Err("Dozwolone dyski: E: (flash) i R: (RAM)".into()),
    }
}
/// Printer file names: letters, digits, _ and -, at most 16 characters before the extension.
pub(super) fn name(raw: &str) -> R<String> {
    let n = raw.trim().to_ascii_uppercase();
    if n.is_empty()
        || n.len() > 16
        || !n
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err("Nazwa pliku: 1–16 znaków A–Z, 0–9, _ lub -".into());
    }
    Ok(n)
}
const EXTENSIONS: [&str; 9] = [
    "GRF", "TTF", "OTF", "TTE", "FNT", "ZPL", "PNG", "BMP", "NRD",
];

/// Parses a ^HW directory listing: "* E:LOGO.GRF   1234" lines and "12345 bytes free".
pub(super) fn parse_listing(raw: &str, d: char) -> V {
    let file =
        Regex::new(r"(?m)^\s*\*?\s*([A-Z]):([A-Z0-9_\-$]+)\.([A-Z0-9]{1,3})\s+(\d+)").unwrap();
    let free = Regex::new(r"(?i)(\d+)\s*bytes\s+free").unwrap();
    let files:Vec<V>=file.captures_iter(raw).filter(|c|c[1].starts_with(d)).map(|c|json!({"name":format!("{}.{}",&c[2],&c[3]),"size":c[4].parse::<u64>().unwrap_or(0)})).collect();
    json!({"drive":d.to_string(),"files":files,"free":free.captures(raw).and_then(|c|c[1].parse::<u64>().ok())})
}
fn listing(s: &mut Session, d: char) -> R<V> {
    s.reset();
    let raw = s.send(&format!("^XA^HW{d}:*.*^XZ"), 2)?;
    if raw.is_empty() {
        return Err("Drukarka nie zwróciła listy plików".into());
    }
    Ok(parse_listing(&raw, d))
}
fn has(list: &V, file: &str) -> bool {
    list["files"]
        .as_array()
        .is_some_and(|a| a.iter().any(|f| f["name"] == file))
}

pub(super) fn run(s: &mut Session, op: &str, q: &V, mut out: V) -> R<V> {
    let d = drive(q)?;
    match op {
        "files" => {
            let list = listing(s, d)?;
            let count = list["files"].as_array().map_or(0, |a| a.len());
            out["detail"] = json!(format!(
                "{d}: {count} plików{}",
                list["free"]
                    .as_u64()
                    .map(|f| format!(" · wolne {} KB", f / 1024))
                    .unwrap_or_default()
            ));
            out["files"] = list;
        }
        "upload" => {
            let n = name(q["name"].as_str().unwrap_or(""))?;
            let hex = q["hex"].as_str().unwrap_or("");
            if hex.is_empty()
                || !hex.len().is_multiple_of(2)
                || !hex.bytes().all(|b| b.is_ascii_hexdigit())
            {
                return Err("Niepoprawne dane pliku".into());
            }
            let bytes = hex.len() / 2;
            let (command, file) = match q["kind"].as_str() {
                Some("graphic") => {
                    let row = q["rowBytes"].as_u64().unwrap_or(0) as usize;
                    if hex.len() > 1_000_000 {
                        return Err("Grafika jest za duża: najwyżej ok. 480 KB".into());
                    }
                    if row == 0 || row > 1000 || !bytes.is_multiple_of(row) {
                        return Err("Niepoprawna szerokość grafiki".into());
                    }
                    (
                        format!("~DG{d}:{n}.GRF,{bytes},{row},{}", hex.to_ascii_uppercase()),
                        format!("{n}.GRF"),
                    )
                }
                Some("font") => {
                    // Zebra stores TrueType outlines (.TTF); CFF-based OpenType ("OTTO") is not supported.
                    let magic = hex[..8.min(hex.len())].to_ascii_uppercase();
                    if !["00010000", "74727565"].contains(&magic.as_str()) {
                        return Err(
                            "To nie jest czcionka TrueType (.ttf lub .otf z konturami TrueType)"
                                .into(),
                        );
                    }
                    if hex.len() > 16 * 1048576 {
                        return Err("Czcionka jest większa niż 8 MB".into());
                    }
                    if hex.len() > 1_000_000 {
                        // Large fonts go as binary (format B): half the size of ASCII hex and no 1 MB command limit.
                        let data: Vec<u8> = (0..hex.len())
                            .step_by(2)
                            .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap())
                            .collect();
                        let mut raw = format!("~DY{d}:{n},B,T,{bytes},,").into_bytes();
                        raw.extend_from_slice(&data);
                        s.send_raw(&raw)?;
                        (String::new(), format!("{n}.TTF"))
                    } else {
                        (
                            format!("~DY{d}:{n},A,T,{bytes},,{}", hex.to_ascii_uppercase()),
                            format!("{n}.TTF"),
                        )
                    }
                }
                _ => return Err("Nieznany typ pliku".into()),
            };
            if !command.is_empty() {
                s.send(&command, 0)?;
            }
            std::thread::sleep(ms(600 + (bytes / 50_000) as u32 * 100));
            let list = listing(s, d).map_err(|e| format!("Wysłano, brak weryfikacji: {e}"))?;
            if !has(&list, &file) {
                return Err(format!(
                    "Wysłano, ale {d}:{file} nie pojawił się na liście plików"
                ));
            }
            out["detail"] = json!(format!("Zapisano {d}:{file} · {} KB", bytes.div_ceil(1024)));
            out["files"] = list;
        }
        "erase" => {
            let full = q["file"].as_str().unwrap_or("").trim().to_ascii_uppercase();
            let (stem, ext) = full
                .rsplit_once('.')
                .ok_or("Podaj nazwę z rozszerzeniem, np. LOGO.GRF")?;
            let n = name(stem)?;
            if !EXTENSIONS.contains(&ext) {
                return Err(format!("Rozszerzenie .{ext} nie jest obsługiwane"));
            }
            let file = format!("{n}.{ext}");
            let before = listing(s, d)?;
            if !has(&before, &file) {
                return Err(format!("Brak pliku {d}:{file}"));
            }
            s.send(&format!("^XA^ID{d}:{file}^FS^XZ"), 0)?;
            std::thread::sleep(ms(400));
            let after = listing(s, d).map_err(|e| format!("Wysłano, brak weryfikacji: {e}"))?;
            if has(&after, &file) {
                return Err(format!("Plik {d}:{file} nadal jest w pamięci"));
            }
            out["detail"] = json!(format!("Usunięto {d}:{file}"));
            out["files"] = after;
        }
        _ => return Err("Nieznana operacja na plikach".into()),
    }
    Ok(out)
}

#[test]
fn listing_and_names() {
    let raw="- DIR E:*.*\r\n* E:LOGO.GRF      1234\r\n* E:ARIAL_PL.TTF   55555\r\n* R:TEMP.ZPL 12\r\n-  1234567 bytes free E:ONBOARD FLASH";
    let l = parse_listing(raw, 'E');
    assert_eq!(l["files"].as_array().unwrap().len(), 2);
    assert_eq!(l["files"][1]["name"], "ARIAL_PL.TTF");
    assert_eq!(l["free"], 1234567);
    assert!(
        name("logo-1").is_ok()
            && name("A*").is_err()
            && name("ABCDEFGHIJKLMNOPQ").is_err()
            && name("../X").is_err()
    );
    assert!(drive(&json!({"drive":"Z"})).is_err());
}
