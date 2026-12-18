use super::*;

fn flags(raw: &str) -> Vec<String> {
    let p: Vec<_> = raw.split(',').map(str::trim).collect();
    if p.len() != 7 {
        return vec![];
    }
    let (Ok(error), Ok(warn)) = (u32::from_str_radix(p[3], 16), u32::from_str_radix(p[6], 16))
    else {
        return vec![];
    };
    let mut list = Vec::new();
    if p[0] == "1" {
        list.push("Pauza".to_owned())
    }
    for (bits, labels) in [
        (
            error,
            &[
                "Brak nośnika",
                "Brak taśmy",
                "Otwarta głowica",
                "Błąd obcinaka",
            ][..],
        ),
        (
            warn,
            &[
                "Zalecana kalibracja",
                "Zalecane czyszczenie głowicy",
                "Zalecana wymiana głowicy",
            ][..],
        ),
    ] {
        for (i, label) in labels.iter().enumerate() {
            if bits & (1 << i) != 0 {
                list.push(label.to_string())
            }
        }
    }
    if error & !15 != 0 || warn & !7 != 0 || p[1] == "1" && error == 0 || p[4] == "1" && warn == 0 {
        list.push(format!("Dodatkowe flagi: {raw}"))
    }
    list
}
fn measurement(s: &mut Session, dpm: u64) -> R<String> {
    let (v, _) = s.settings(&FIELDS[2..])?;
    let (x, y) = (number(&v[FIELDS[2]])?, number(&v[FIELDS[3]])?);
    Ok(format!(
        "{:.2} × {:.2} mm ({x} × {y} pkt)",
        x / dpm as f64,
        y / dpm as f64
    ))
}
fn optional(s: &mut Session, key: &str) -> Option<String> {
    s.get(key)
        .ok()
        .filter(|v| !v.is_empty() && v != "?" && v.len() <= 256)
}
fn host(s: &mut Session) -> R<&'static str> {
    status(&s.send("~HS", 2)?)
}

pub(super) fn diagnose(s: &mut Session, mut out: V, expected: &str, wear_limit_km: f64) -> R<V> {
    let state = host(s).unwrap_or("Brak statusu");
    let mut warnings = Vec::new();
    let mut data = json!({});
    let mut missing = Vec::new();
    let dpm = out["dpm"].as_u64().unwrap();
    let mobile = out["code"].as_str().unwrap_or("").starts_with("ZQ");
    let start = Instant::now();
    let mut keys = vec![
        "device.unique_id",
        "zpl.system_status",
        "odometer.total_label_count",
        "device.uptime",
        "ezpl.print_width",
        "zpl.label_length",
        "ezpl.media_type",
        "ezpl.print_method",
        "media.speed",
        "print.tone_zpl",
        "interface.network.active.mac_addr",
        "wlan.signal_strength",
        "wlan.channel",
        "odometer.headnew",
        "odometer.headclean",
        "odometer.total_print_length",
    ];
    if mobile {
        keys.extend([
            "power.health",
            "power.percent_health",
            "power.cycle_count",
            "power.serial_number_string",
            "power.relative_state_of_charge",
            "power.voltage",
            "power.remaining_capacity",
            "power.chrgr_status",
        ])
    }
    for k in keys {
        if start.elapsed() > ms(25000) {
            missing.push(k);
            continue;
        }
        let mut value = optional(s, k);
        if k == "print.tone_zpl" && value.is_none() {
            value = optional(s, "print.tone")
        }
        if let Some(v) = value {
            data[k] = json!(v)
        } else {
            missing.push(k)
        }
    }
    let serial = data["device.unique_id"].as_str().unwrap_or("");
    if !expected.is_empty() && !expected.eq_ignore_ascii_case(serial) {
        warnings.push("Numer seryjny niezgodny lub niedostępny".to_owned())
    }
    warnings.extend(flags(data["zpl.system_status"].as_str().unwrap_or("")));
    if let (Ok(w), Ok(h)) = (
        number(&data["ezpl.print_width"]),
        number(&data["zpl.label_length"]),
    ) {
        data["format"] = json!(format!("{:.2} × {:.2} mm", w / dpm as f64, h / dpm as f64));
    }
    // Head wear: distance printed since the head was replaced and since it was cleaned, in km.
    let km = |k: &str| {
        data[k]
            .as_str()
            .and_then(centimetres)
            .map(|cm| (cm / 1000.0).round() / 100.0)
    };
    let wear = json!({"total":km("odometer.total_print_length"),"head":km("odometer.headnew"),"clean":km("odometer.headclean")});
    if let Some(head) = wear["head"].as_f64() {
        if wear_limit_km > 0.0 && head >= wear_limit_km {
            warnings.push(format!(
                "Głowica: {head:.1} km od wymiany (limit {wear_limit_km:.0} km)"
            ))
        } else if wear_limit_km > 0.0 && head >= wear_limit_km * 0.9 {
            warnings.push(format!(
                "Głowica blisko limitu: {head:.1} z {wear_limit_km:.0} km"
            ))
        }
    }
    data["wear"] = wear;
    if let Ok(n) = number(&data["power.relative_state_of_charge"]) {
        if n < 20.0 {
            warnings.push("Naładowanie poniżej 20%".to_owned())
        }
    }
    out["serial"] = data["device.unique_id"].clone();
    out["state"] = json!(state);
    out["attention"] = json!(state != "Gotowa" || !warnings.is_empty());
    out["detail"] = json!(format!(
        "{state} · {}{}",
        data["format"].as_str().unwrap_or("Brak formatu"),
        if warnings.is_empty() {
            String::new()
        } else {
            format!(" · {}", warnings.join(" · "))
        }
    ));
    out["service"] = json!({"metrics":data,"warnings":warnings,"missing":missing});
    Ok(out)
}

pub(super) fn command(s: &mut Session, op: &str, mut out: V) -> R<V> {
    let d = out["dpm"].as_u64().unwrap();
    if op == "format" {
        out["detail"] = json!(measurement(s, d)?);
        return Ok(out);
    }
    let code = match op {
        "feed" => "~PH",
        "printConfig" => "~WC",
        "printNetwork" => "~WL",
        "sensor" => "~JG",
        "calibrate" => "~JC",
        _ => return Err("Nieznana operacja serwisowa".into()),
    };
    if op == "sensor" && !out["code"].as_str().unwrap_or("").starts_with("ZT") {
        return Err("Profil czujnika udostępniono tylko dla serii ZT".into());
    }
    let ready = host(s)?;
    if ready != "Gotowa" {
        return Err(format!("Nie wysłano {code} · {ready}"));
    }
    if op != "calibrate" && op != "sensor" {
        s.send(code, 0)?;
        out["detail"] = json!(format!("Wysłano {code} · potwierdź wydruk przy urządzeniu"));
        return Ok(out);
    }
    let before = measurement(s, d).unwrap_or_else(|_| "brak odczytu".to_owned());
    s.send(code, 0)?;
    let start = Instant::now();
    let mut previous = None;
    let mut last = "Brak statusu";
    for _ in 0..6 {
        if start.elapsed() > ms(25000) {
            break;
        }
        std::thread::sleep(ms(900));
        last = host(s).unwrap_or("Brak statusu");
        if last != "Gotowa" {
            previous = None;
            continue;
        }
        let Ok(current) = measurement(s, d) else {
            previous = None;
            continue;
        };
        if previous.as_ref() == Some(&current) {
            out["state"] = json!(last);
            out["detail"] = json!(format!(
                "Wysłano {code}. Przed: {before}. Po: {current}. Dwa zgodne odczyty."
            ));
            return Ok(out);
        }
        previous = Some(current);
    }
    out["state"] = json!(last);
    out["attention"] = json!(true);
    out["detail"] = json!(format!(
        "Wysłano {code}. Nie potwierdzono stabilnego formatu. Użyj Sprawdź format. Stan: {last}"
    ));
    Ok(out)
}

#[test]
fn diagnostic_bits() {
    assert_eq!(
        flags("0,1,0,00000009,1,0,00000002"),
        [
            "Brak nośnika",
            "Błąd obcinaka",
            "Zalecane czyszczenie głowicy"
        ]
    );
    assert!(flags("?").is_empty());
}
#[test]
fn simulated_service() {
    use std::io::BufRead;
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = server.local_addr().unwrap().port();
    let t = std::thread::spawn(move || {
        for _ in 0..2 {
            let (mut client, _) = server.accept().unwrap();
            let mut reader = std::io::BufReader::new(client.try_clone().unwrap());
            loop {
                let mut cmd = String::new();
                match reader.read_line(&mut cmd) {
                    Ok(0) => break,
                    Err(e) if e.kind() == ErrorKind::ConnectionReset => break,
                    Err(e) => panic!("mock TCP read: {e}"),
                    Ok(_) => {}
                }
                if cmd.trim() == "~HS" {
                    client
                        .write_all(
                            b"000,1,0,240,000,0,0,0,0,0,0,0\r\n000,0,0,0,0,0,0,0,000,0,0\r\n",
                        )
                        .unwrap();
                    break;
                }
                assert!(cmd.starts_with("! U1 getvar"));
                let val = match cmd.split('"').nth(1).unwrap() {
                    "device.host_identification" => "ZQ610 Plus,V1,8,0",
                    "device.unique_id" => "AB1234",
                    "ezpl.print_width" => "480",
                    "zpl.label_length" => "240",
                    "power.relative_state_of_charge" => "12",
                    "power.cycle_count" => "171",
                    "power.chrgr_status" => "connected",
                    _ => "?",
                };
                write!(client, "\"{val}\"\r\n").unwrap();
            }
        }
    });
    let r =
        run(json!({"printer":{"ip":"127.0.0.1"},"network":{"port":port},"op":"diagnose"})).unwrap();
    assert_eq!(r["state"], "Brak nośnika");
    assert_eq!(r["attention"], true);
    assert_eq!(r["service"]["metrics"]["format"], "60.00 × 30.00 mm");
    assert_eq!(r["service"]["warnings"][0], "Naładowanie poniżej 20%");
    assert_eq!(r["service"]["metrics"]["power.cycle_count"], "171");
    assert_eq!(r["service"]["metrics"]["power.chrgr_status"], "connected");
    drop(r);
    t.join().unwrap()
}
