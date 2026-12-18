//! Etykieta drukarki: lokalizacja, model, nazwa z kodem Code 128, adres IP i numer seryjny.
//! Układ jest zaprojektowany dla 100 × 50 mm przy 8 pkt/mm (800 × 400 pkt) i skalowany do
//! szerokości i długości etykiety ustawionej w drukarce, więc pasuje też do 300 i 600 dpi.
use crate::storage::R;
use serde_json::{json, Value as V};

const W: f64 = 800.0;
const H: f64 = 400.0;
/// Najwięcej etykiet w jednym zadaniu (druk wszystkich etykiet na jednej drukarce).
pub const MAX_LABELS: usize = 200;
/// Poniżej tej skali napisy są nieczytelne (ok. 45 × 23 mm przy 203 dpi).
const MIN_SCALE: f64 = 0.45;

#[derive(Clone, Debug, PartialEq)]
pub struct Info {
    pub name: String,
    pub model: String,
    pub ip: String,
    pub serial: String,
    pub location: String,
}

impl Info {
    pub fn from_json(v: &V) -> Info {
        let f = |k: &str, n: usize| clean(v[k].as_str().unwrap_or(""), n);
        Info {
            name: f("name", 40),
            model: f("model", 40),
            ip: f("ip", 60),
            serial: f("serial", 40),
            location: f("location", 60),
        }
    }
    pub fn to_json(&self) -> V {
        json!({"name":self.name,"model":self.model,"ip":self.ip,"serial":self.serial,"location":self.location})
    }
}

/// Tekst bezpieczny dla ^FD: bez znaków sterujących ZPL (^ ~ \) i bez znaków kontrolnych.
pub fn clean(v: &str, max: usize) -> String {
    let t: String = v
        .chars()
        .map(|c| {
            if matches!(c, '^' | '~' | '\\') || c.is_control() {
                ' '
            } else {
                c
            }
        })
        .collect();
    t.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(max)
        .collect()
}

/// Nazwa modelu na etykietę: „ZEBRA ZT231” z kodu modelu, a bez niego początek odpowiedzi ~HI.
pub fn model_name(raw: &str, code: &str) -> String {
    let code = clean(code, 30).to_ascii_uppercase();
    if !code.is_empty() {
        return format!("ZEBRA {code}");
    }
    clean(raw.split('-').next().unwrap_or(""), 30).to_ascii_uppercase()
}

/// Skala układu: z wymiarów etykiety w drukarce (w punktach), a gdy ich brak, 100 × 50 mm.
pub fn scale(dpm: u32, width: f64, length: f64) -> R<f64> {
    let s = if width > 0.0 && length > 0.0 {
        (width / W).min(length / H)
    } else {
        dpm.max(1) as f64 / 8.0
    };
    if s < MIN_SCALE {
        let d = dpm.max(1) as f64;
        return Err(format!(
            "Etykieta w drukarce jest za mała ({:.0} × {:.0} mm). Etykieta drukarki potrzebuje co najmniej ok. {:.0} × {:.0} mm.",
            width / d,
            length / d,
            W * MIN_SCALE / 8.0,
            H * MIN_SCALE / 8.0
        ));
    }
    Ok(s.min(3.0))
}

/// Code 128 (zestaw B) przyjmuje tylko drukowalne ASCII. „>” ZPL traktuje jako przełącznik zestawu.
fn barcode_ok(v: &str) -> bool {
    !v.is_empty() && v.bytes().all(|b| (32..=126).contains(&b) && b != b'>')
}

/// Szacunkowa szerokość znaku czcionki A0 względem jej wysokości (wielkie litery i cyfry).
const CHAR: f64 = 0.6;

/// Wysokość czcionki, przy której tekst zmieści się w `avail` punktach, i ewentualnie skrócony tekst.
fn fit(text: &str, h: f64, avail: f64, min_h: f64) -> (String, i64) {
    let n = text.chars().count().max(1) as f64;
    let mut size = h.min(avail / (CHAR * n));
    let mut out = text.to_owned();
    if size < min_h {
        size = min_h;
        let keep = (avail / (CHAR * size)).floor().max(1.0) as usize;
        out = text.chars().take(keep).collect();
        // Ucina na granicy słowa, jeśli nie traci przy tym więcej niż połowy tekstu.
        if let Some(cut) = out.rfind(' ').filter(|&c| c >= out.len() / 2) {
            out.truncate(cut);
        }
    }
    (out, (size.round() as i64).max(10))
}

fn one(i: &Info, s: f64, ox: i64, omitted: &mut Vec<String>) -> String {
    let p = |v: f64| (v * s).round() as i64;
    let x = |v: f64| p(v) + ox;
    let f = |v: f64| p(v).max(10);
    let line = p(2.0).max(1);
    let or_dash = |v: &str| {
        if v.is_empty() {
            "-".to_owned()
        } else {
            v.to_owned()
        }
    };
    let mut z = String::from("^XA^CI28");
    let mut push = |t: String| z.push_str(&t);
    // Ramka i górny pasek: lokalizacja po lewej, model po prawej.
    push(format!(
        "^FO{},{}^GB{},{},{}^FS",
        x(10.0),
        p(10.0),
        p(780.0),
        p(380.0),
        p(3.0).max(2)
    ));
    push(format!(
        "^FO{},{}^GB{},{},{}^FS",
        x(10.0),
        p(10.0),
        p(780.0),
        p(76.0),
        p(76.0)
    ));
    push(format!(
        "^FO{},{}^A0N,{},{}^FR^FDLOCATION^FS",
        x(30.0),
        p(18.0),
        f(16.0),
        f(16.0)
    ));
    let (loc, h) = fit(&or_dash(&i.location), 40.0 * s, 440.0 * s, 20.0 * s);
    push(format!(
        "^FO{},{}^A0N,{h},{h}^FR^FD{loc}^FS",
        x(30.0),
        p(78.0) - h
    ));
    push(format!(
        "^FO{},{}^A0N,{},{}^FB{},1,0,R^FR^FDMODEL^FS",
        x(10.0),
        p(18.0),
        f(16.0),
        f(16.0),
        p(760.0)
    ));
    let (model, h) = fit(&or_dash(&i.model), 32.0 * s, 290.0 * s, 18.0 * s);
    push(format!(
        "^FO{},{}^A0N,{h},{h}^FB{},1,0,R^FR^FD{model}^FS",
        x(10.0),
        p(76.0) - h,
        p(760.0)
    ));
    // Nazwa drukarki i duży kod kreskowy z nazwą.
    push(format!(
        "^FO{},{}^A0N,{},{}^FDPRINTER NAME^FS",
        x(30.0),
        p(94.0),
        f(18.0),
        f(18.0)
    ));
    let (name, h) = fit(&or_dash(&i.name), 40.0 * s, 740.0 * s, 20.0 * s);
    push(format!(
        "^FO{},{}^A0N,{h},{h}^FD{name}^FS",
        x(30.0),
        p(154.0) - h
    ));
    let modules = 11 * i.name.len() as i64 + 35;
    let widest = (3.0 * s).round().max(1.0) as i64;
    let module = (1..=widest).rev().find(|m| modules * m <= p(760.0));
    match module {
        Some(m) if barcode_ok(&i.name) => push(format!(
            "^FO{},{}^BY{m}^BCN,{},N,N,N^FD{}^FS",
            p(W / 2.0) - modules * m / 2 + ox,
            p(164.0),
            p(98.0),
            i.name
        )),
        _ => omitted.push(or_dash(&i.name)),
    }
    // IP i numer seryjny.
    push(format!(
        "^FO{},{}^GB{},{line},{line}^FS",
        x(10.0),
        p(272.0),
        p(780.0)
    ));
    push(format!(
        "^FO{},{}^A0N,{},{}^FDIP ADDRESS^FS",
        x(30.0),
        p(280.0),
        f(16.0),
        f(16.0)
    ));
    let (ip, h) = fit(&or_dash(&i.ip), 34.0 * s, 360.0 * s, 18.0 * s);
    push(format!("^FO{},{}^A0N,{h},{h}^FD{ip}^FS", x(30.0), p(298.0)));
    push(format!(
        "^FO{},{}^GB{line},{},{line}^FS",
        x(400.0),
        p(278.0),
        p(58.0)
    ));
    push(format!(
        "^FO{},{}^A0N,{},{}^FDSERIAL NUMBER^FS",
        x(420.0),
        p(280.0),
        f(16.0),
        f(16.0)
    ));
    let (serial, h) = fit(&or_dash(&i.serial), 34.0 * s, 360.0 * s, 18.0 * s);
    push(format!(
        "^FO{},{}^A0N,{h},{h}^FD{serial}^FS",
        x(420.0),
        p(298.0)
    ));
    // Stopka.
    push(format!(
        "^FO{},{}^GB{},{},{}^FS",
        x(10.0),
        p(340.0),
        p(780.0),
        p(50.0),
        p(50.0)
    ));
    push(format!(
        "^FO{},{}^A0N,{},{}^FB{},1,0,C^FR^FDPOWERED BY IT HARDWARE^FS",
        x(10.0),
        p(352.0),
        f(28.0),
        f(28.0),
        p(780.0)
    ));
    z.push_str("^XZ");
    z
}

/// Zadanie ZPL z etykietami drukarek dla drukarki o rozdzielczości `dpm` i etykiecie `width` × `length` pkt.
/// Zwraca też nazwy, dla których nie dało się zrobić kodu kreskowego.
pub fn zpl(labels: &[Info], dpm: u32, width: f64, length: f64) -> R<(String, Vec<String>)> {
    if labels.is_empty() {
        return Err("Brak danych do etykiety".into());
    }
    if labels.len() > MAX_LABELS {
        return Err(format!("Najwyżej {MAX_LABELS} etykiet w jednym zadaniu"));
    }
    let s = scale(dpm, width, length)?;
    let ox = if width > 0.0 {
        ((width - W * s) / 2.0).max(0.0).round() as i64
    } else {
        0
    };
    let mut omitted = vec![];
    let out: Vec<String> = labels.iter().map(|i| one(i, s, ox, &mut omitted)).collect();
    Ok((out.join("\r\n"), omitted))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample() -> Info {
        Info {
            name: "DRUKARKA-MAG-01".into(),
            model: model_name("ZT231-203dpi", "ZT231"),
            ip: "192.0.2.10".into(),
            serial: "XXZJ123456".into(),
            location: "Magazyn A".into(),
        }
    }
    #[test]
    fn layout_at_203_dpi() {
        let (z, omitted) = zpl(&[sample()], 8, 800.0, 400.0).unwrap();
        assert!(omitted.is_empty());
        assert_eq!(z.matches("^XA").count(), 1);
        assert_eq!(z.matches("^XZ").count(), 1);
        assert!(z.starts_with("^XA^CI28^FO10,10^GB780,380,3^FS"));
        for t in [
            "^FDMagazyn A^FS",
            "^FDZEBRA ZT231^FS",
            "^FDDRUKARKA-MAG-01^FS",
            "^FD192.0.2.10^FS",
            "^FDXXZJ123456^FS",
            "^FDPOWERED BY IT HARDWARE^FS",
        ] {
            assert!(z.contains(t), "{t}");
        }
        // 15 znaków: 11 × 15 + 35 = 200 modułów po 3 pkt, wyśrodkowane na 800 pkt.
        assert!(z.contains("^FO100,164^BY3^BCN,98,N,N,N^FDDRUKARKA-MAG-01^FS"));
        // Bez poleceń, które zostają w drukarce po wydruku.
        for t in ["^PW", "^LL", "^LH", "^MD", "^JUS"] {
            assert!(!z.contains(t), "{t}");
        }
    }
    #[test]
    fn scales_to_printer() {
        assert_eq!(scale(8, 800.0, 400.0).unwrap(), 1.0);
        assert_eq!(scale(12, 1200.0, 600.0).unwrap(), 1.5);
        assert_eq!(scale(12, 0.0, 0.0).unwrap(), 1.5);
        // 100 × 150 mm: szerokość decyduje, układ zostaje 100 × 50 mm.
        assert_eq!(scale(8, 800.0, 1200.0).unwrap(), 1.0);
        assert!(scale(8, 320.0, 240.0).is_err());
        let (z, _) = zpl(&[sample()], 12, 1248.0, 600.0).unwrap();
        // Skala 1,5 i przesunięcie (1248 − 1200) / 2 = 24 pkt.
        assert!(z.contains("^FO39,15^GB1170,570,5^FS"));
        assert!(z.contains("^BY5^BCN,147,N,N,N"));
    }
    #[test]
    fn unsafe_and_long_values() {
        let mut i = sample();
        i.location = "Hala ^B~1\\x\r\n".into();
        assert_eq!(Info::from_json(&i.to_json()).location, "Hala B 1 x");
        i.name = "Łódź 1".into();
        let (_, omitted) = zpl(&[i.clone()], 8, 800.0, 400.0).unwrap();
        assert_eq!(omitted, vec!["Łódź 1".to_string()]);
        i.name = "A>B".into();
        assert_eq!(zpl(&[i.clone()], 8, 800.0, 400.0).unwrap().1.len(), 1);
        i.location = "Bardzo długa nazwa lokalizacji na hali".into();
        let (z, _) = zpl(&[i], 8, 800.0, 400.0).unwrap();
        assert!(z.contains("^A0N,20,20^FR^FDBardzo długa nazwa lokalizacji na^FS"));
        assert!(zpl(&vec![sample(); MAX_LABELS + 1], 8, 800.0, 400.0).is_err());
        assert!(zpl(&[], 8, 800.0, 400.0).is_err());
        let (z, _) = zpl(&vec![sample(); 3], 8, 800.0, 400.0).unwrap();
        assert_eq!(z.matches("^XA").count(), 3);
    }
    #[test]
    fn model_names() {
        assert_eq!(model_name("ZT231-203dpi", "ZT231"), "ZEBRA ZT231");
        assert_eq!(model_name("ZD421-300dpi ZPL", ""), "ZD421");
    }
}
