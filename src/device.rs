//! Per-device upkeep: friendly name, real-time clock, restart with return check, media setup, plain print jobs.
use super::{ms, Session};
use crate::storage::R;
use serde_json::{json, Value as V};

/// Printer names are plain ASCII on most firmware; Polish letters are folded, quotes and control characters dropped.
pub fn ascii_name(s: &str) -> String {
    let fold = |c: char| match c {
        'ą' => 'a',
        'ć' => 'c',
        'ę' => 'e',
        'ł' => 'l',
        'ń' => 'n',
        'ó' => 'o',
        'ś' => 's',
        'ź' | 'ż' => 'z',
        'Ą' => 'A',
        'Ć' => 'C',
        'Ę' => 'E',
        'Ł' => 'L',
        'Ń' => 'N',
        'Ó' => 'O',
        'Ś' => 'S',
        'Ź' | 'Ż' => 'Z',
        c => c,
    };
    s.chars()
        .map(fold)
        .filter(|c| c.is_ascii_graphic() || *c == ' ')
        .filter(|c| !matches!(c, '"' | '\\' | '^' | '~'))
        .collect::<String>()
        .trim()
        .chars()
        .take(40)
        .collect()
}

/// rtc.date is MM-DD-YYYY and rtc.time HH:MM:SS (Zebra SGD reference).
pub fn clock_values(t: &V) -> R<(String, String)> {
    let n = |k: &str, lo: u64, hi: u64| {
        t[k].as_u64()
            .filter(|v| (lo..=hi).contains(v))
            .ok_or(format!("Niepoprawny czas: {k}"))
    };
    let (y, mo, d, h, mi, s) = (
        n("y", 2000, 2099)?,
        n("m", 1, 12)?,
        n("d", 1, 31)?,
        n("H", 0, 23)?,
        n("M", 0, 59)?,
        n("S", 0, 59)?,
    );
    Ok((
        format!("{mo:02}-{d:02}-{y:04}"),
        format!("{h:02}:{mi:02}:{s:02}"),
    ))
}

/// Days since 1970-01-01 to a civil date (H. Hinnant's algorithm).
fn civil(z: i64) -> (i64, u64, u64) {
    let z = z + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u64;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u64;
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}
/// The computer's local time at the moment of sending, from the UTC clock and the offset the app passes in.
fn local_now(offset_min: i64) -> V {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
        + offset_min * 60;
    let (y, m, d) = civil(secs.div_euclid(86400));
    let r = secs.rem_euclid(86400);
    json!({"y":y,"m":m,"d":d,"H":r/3600,"M":r%3600/60,"S":r%60})
}

fn seconds(time: &str) -> Option<i64> {
    let p: Vec<i64> = time
        .trim()
        .split(':')
        .map(|x| x.trim().parse().ok())
        .collect::<Option<_>>()?;
    (p.len() == 3).then(|| p[0] * 3600 + p[1] * 60 + p[2])
}

pub const MEDIA_TYPES: [&str; 3] = ["gap/notch", "mark", "continuous"];

/// Placeholders {kolumna} in a ZPL template filled from CSV rows. ^ and ~ in data would start a ZPL command, so they are replaced.
pub fn merge(template: &str, headers: &[String], rows: &[Vec<String>]) -> R<(String, usize)> {
    if !template.contains("^XA") || !template.contains("^XZ") {
        return Err("Szablon musi zawierać ^XA i ^XZ".into());
    }
    let mut out = String::new();
    let mut replaced = 0;
    for row in rows {
        let mut label = template.to_owned();
        for (i, h) in headers.iter().enumerate() {
            let key = format!("{{{h}}}");
            if label.contains(&key) {
                let v = row.get(i).map(String::as_str).unwrap_or("");
                let clean: String = v
                    .chars()
                    .map(|c| {
                        if matches!(c, '^' | '~') {
                            replaced += 1;
                            ' '
                        } else {
                            c
                        }
                    })
                    .collect();
                label = label.replace(&key, &clean);
            }
        }
        if !out.is_empty() && !out.ends_with('\n') {
            out.push_str("\r\n");
        }
        out.push_str(&label);
    }
    if !template.contains("^CI28") && !out.is_ascii() {
        out = out.replace("^XA", "^XA^CI28");
    }
    Ok((out, replaced))
}

pub(super) fn run(s: &mut Session, op: &str, q: &V, serial: &str, mut out: V) -> R<V> {
    match op {
        "rename" => {
            let name = ascii_name(
                q["name"]
                    .as_str()
                    .or(q["printer"]["name"].as_str())
                    .unwrap_or(""),
            );
            if name.is_empty() {
                return Err("Pusta nazwa w ewidencji".into());
            }
            let before = s.get("device.friendly_name")?;
            if before == "?" {
                return Err("Drukarka nie udostępnia device.friendly_name".into());
            }
            if before == name {
                out["detail"] = json!(format!("Bez zmian · {name}"));
                return Ok(out);
            }
            s.send(
                &format!("! U1 setvar \"device.friendly_name\" \"{name}\""),
                0,
            )?;
            std::thread::sleep(ms(300));
            let after = s.get("device.friendly_name")?;
            if after != name {
                return Err(format!(
                    "Drukarka zapisała „{after}” zamiast „{name}” (limit długości?)"
                ));
            }
            out["detail"] = json!(format!("{before} → {after}"));
        }
        "clock" => {
            let before_date = s.get("rtc.date")?;
            let before_time = s.get("rtc.time")?;
            let ok = |v: &str| v.len() == 10 && v.as_bytes()[2] == b'-' && v.as_bytes()[5] == b'-';
            if before_date == "?" || before_date.is_empty() || before_time == "?" {
                return Err("Drukarka nie ma zegara (rtc.date)".into());
            }
            if !ok(&before_date) {
                return Err(format!("Nieznany format daty drukarki: {before_date}"));
            }
            let now = if q["now"].is_object() {
                q["now"].clone()
            } else {
                local_now(q["utcOffsetMin"].as_i64().unwrap_or(0).clamp(-840, 840))
            };
            let (date, time) = clock_values(&now)?;
            s.send(
                &format!(
                    "! U1 setvar \"rtc.date\" \"{date}\"\r\n! U1 setvar \"rtc.time\" \"{time}\""
                ),
                0,
            )?;
            std::thread::sleep(ms(400));
            let after_date = s.get("rtc.date")?;
            let after_time = s.get("rtc.time")?;
            let drift = seconds(&after_time)
                .zip(seconds(&time))
                .map(|(a, b)| (a - b).abs());
            if after_date != date || drift.is_none_or(|d| d > 10) {
                return Err(format!(
                    "Nie potwierdzono zegara: {after_date} {after_time}"
                ));
            }
            out["detail"] = json!(format!(
                "{before_date} {before_time} → {after_date} {after_time}"
            ));
        }
        "restart" => {
            let wait = q["waitS"].as_u64().unwrap_or(120).clamp(30, 300);
            s.send("! U1 do \"device.reset\" \"\"", 0)?;
            s.reset();
            let start = std::time::Instant::now();
            std::thread::sleep(ms(8000));
            loop {
                let back = s.get("device.unique_id");
                s.reset();
                match back {
                    Ok(v) if v == serial => break,
                    Ok(v) if !v.is_empty() && v != "?" => {
                        return Err(format!("Po restarcie odpowiada inne urządzenie ({v})"))
                    }
                    _ => {}
                }
                if start.elapsed().as_secs() >= wait {
                    return Err(format!("Wysłano restart, drukarka nie wróciła w {wait} s"));
                }
                std::thread::sleep(ms(3000));
            }
            out["detail"] = json!(format!("Wróciła po {} s", start.elapsed().as_secs()));
        }
        "media" => {
            let m = &q["media"];
            let kind = m["type"]
                .as_str()
                .filter(|t| MEDIA_TYPES.contains(t))
                .ok_or("Wybierz rodzaj nośnika")?;
            let method = m["method"]
                .as_str()
                .filter(|t| matches!(*t, "direct thermal" | "thermal trans"))
                .ok_or("Wybierz metodę druku")?;
            let dpm = out["dpm"].as_u64().unwrap_or(8) as f64;
            let width = m["widthMm"]
                .as_f64()
                .filter(|w| (10.0..=220.0).contains(w))
                .ok_or("Szerokość 10–220 mm")?;
            let length = m["lengthMm"]
                .as_f64()
                .filter(|l| (5.0..=1000.0).contains(l))
                .ok_or("Długość 5–1000 mm")?;
            let (w, l) = ((width * dpm).round() as u32, (length * dpm).round() as u32);
            let mut cmds = format!("! U1 setvar \"ezpl.media_type\" \"{kind}\"\r\n! U1 setvar \"ezpl.print_method\" \"{method}\"\r\n! U1 setvar \"ezpl.print_width\" \"{w}\"\r\n");
            // ^LL is the documented way to set label length; ^JUS keeps it after power off.
            cmds += &format!("^XA^LL{l}^JUS^XZ");
            s.send(&cmds, 0)?;
            std::thread::sleep(ms(800));
            let check = |k: &str, want: &str, s: &mut Session| -> R<()> {
                let v = s.get(k)?;
                if !v.eq_ignore_ascii_case(want) {
                    return Err(format!("Nie potwierdzono {k}: {v} zamiast {want}"));
                }
                Ok(())
            };
            check("ezpl.media_type", kind, s)?;
            check("ezpl.print_method", method, s)?;
            check("ezpl.print_width", &w.to_string(), s)?;
            let mut detail = format!("{kind} · {method} · {width} × {length} mm ({w} × {l} pkt)");
            if m["calibrate"] == true {
                s.send("~JC", 0)?;
                detail += " · kalibracja";
            }
            out["detail"] = json!(detail);
        }
        "print" => {
            let zpl = q["zpl"].as_str().unwrap_or("");
            let count = zpl.matches("^XA").count();
            if count == 0 || count != zpl.matches("^XZ").count() {
                return Err("Niepoprawne zadanie ZPL (^XA/^XZ)".into());
            }
            s.send(zpl, 0)?;
            out["detail"] = json!(format!("Wysłano {count} etykiet"));
            out["printed"] = json!(count);
        }
        _ => return Err("Nieznana operacja".into()),
    }
    Ok(out)
}

#[test]
fn helpers() {
    assert_eq!(ascii_name("  Magazyn Łódź \"A\" ^1 "), "Magazyn Lodz A 1");
    assert_eq!(ascii_name(&"x".repeat(60)).len(), 40);
    let (d, t) = clock_values(&json!({"y":2026,"m":3,"d":7,"H":6,"M":5,"S":9})).unwrap();
    assert_eq!((d.as_str(), t.as_str()), ("03-07-2026", "06:05:09"));
    assert!(clock_values(&json!({"y":2026,"m":13,"d":7,"H":6,"M":5,"S":9})).is_err());
    assert_eq!(seconds("01:02:03"), Some(3723));
    assert_eq!(civil(0), (1970, 1, 1));
    assert_eq!(civil(19723), (2024, 1, 1));
    assert_eq!(civil(19782), (2024, 2, 29));
    assert!(clock_values(&local_now(60)).is_ok());
    let h = vec!["lok".to_string(), "kod".to_string()];
    let rows = vec![
        vec!["A-01".into(), "123".into()],
        vec!["Ł^2".into(), "4~5".into()],
    ];
    let (z, n) = merge(
        "^XA^FO10,10^FD{lok}^FS^FO10,50^BCN^FD{kod}^FS^XZ",
        &h,
        &rows,
    )
    .unwrap();
    assert_eq!(n, 2);
    assert_eq!(z.matches("^XA^CI28").count(), 2);
    assert!(z.contains("^FDA-01^FS") && z.contains("^FDŁ 2^FS") && z.contains("^FD4 5^FS"));
    assert!(merge("{lok}", &h, &rows).is_err());
}
