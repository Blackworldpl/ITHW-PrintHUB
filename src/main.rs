#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod interface;
mod updates;
use printhub::{
    alerts, bridge, hotfolder, label, netcheck, plans, printer,
    storage::{self, R},
    usb,
};
use serde_json::{json, Value as V};
use tauri::Manager;
#[tauri::command]
fn load() -> R<V> {
    let home = storage::home()?;
    let d = storage::dir()?;
    // Data of older versions (their own folders under %LOCALAPPDATA%) is copied once, never changed.
    let local = home.parent().unwrap();
    let legacy = [
        local.join("ZebraStudio").join("desktop.json"),
        local
            .parent()
            .unwrap()
            .join("ZebraHub")
            .join("desktop.json"),
    ];
    let mut r = storage::load(&d, &legacy)?;
    r["revision"] = json!(storage::revision(&d)?);
    r["shared"] = json!(d != home);
    r["path"] = json!(d);
    Ok(r)
}
#[tauri::command]
fn save(data: V, base: u64) -> R<u64> {
    storage::save_checked(&storage::dir()?, &data, base)
}
#[tauri::command]
fn revision() -> R<u64> {
    storage::revision(&storage::dir()?)
}
#[tauri::command]
fn relocate(path: Option<String>) -> R<String> {
    let target = path.map(|p| std::path::PathBuf::from(p.trim()));
    storage::relocate(&storage::home()?, target.as_deref()).map(|p| p.display().to_string())
}
#[tauri::command]
fn folder() -> R<()> {
    std::process::Command::new("explorer.exe")
        .arg(storage::dir()?)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}
#[tauri::command]
fn hot_scan(folder: String, limit: usize) -> R<V> {
    hotfolder::scan(&folder, limit)
}
#[tauri::command]
fn hot_finish(folder: String, name: String, ok: bool) -> R<()> {
    hotfolder::finish(&folder, &name, ok)
}
#[tauri::command]
fn bridge_start(config: V) -> R<V> {
    bridge::start(&config)
}
#[tauri::command]
fn bridge_stop() -> V {
    bridge::stop()
}
#[tauri::command]
fn bridge_status() -> V {
    bridge::status()
}
#[tauri::command]
fn plan_image_save(data: String) -> R<String> {
    plans::save(&data)
}
#[tauri::command]
fn plan_image_load(id: String) -> R<String> {
    plans::load(&id)
}
#[tauri::command]
async fn execute(request: V) -> R<V> {
    tauri::async_runtime::spawn_blocking(move || printer::run(request))
        .await
        .map_err(|e| e.to_string())?
}
fn reader(text: &str) -> csv::Reader<&[u8]> {
    let first = text.lines().next().unwrap_or("");
    let sep = [',', ';', '\t']
        .into_iter()
        .max_by_key(|c| first.matches(*c).count())
        .unwrap();
    csv::ReaderBuilder::new()
        .delimiter(sep as u8)
        .trim(csv::Trim::All)
        .flexible(true)
        .from_reader(text.trim_start_matches('\u{feff}').as_bytes())
}
/// Print from CSV: fills {kolumna} placeholders of the ZPL template, one label per row.
#[tauri::command]
fn merge_labels(template: String, text: String) -> R<V> {
    let mut rd = reader(&text);
    let headers: Vec<String> = rd
        .headers()
        .map_err(|e| e.to_string())?
        .iter()
        .map(str::to_owned)
        .collect();
    let mut rows = vec![];
    for (i, row) in rd.records().enumerate() {
        let row = row.map_err(|e| format!("Wiersz {}: {e}", i + 2))?;
        if row.iter().all(|v| v.is_empty()) {
            continue;
        }
        rows.push(row.iter().map(str::to_owned).collect::<Vec<_>>());
        if rows.len() > 10000 {
            return Err("Najwyżej 10 000 wierszy w jednym wydruku".into());
        }
    }
    if rows.is_empty() {
        return Err("Plik nie ma wierszy z danymi".into());
    }
    let used: Vec<String> = regex::Regex::new(r"\{([^{}\r\n]{1,60})\}")
        .unwrap()
        .captures_iter(&template)
        .map(|c| c[1].to_owned())
        .collect();
    if used.is_empty() {
        return Err("Szablon nie ma pól {kolumna}".into());
    }
    let missing: Vec<&String> = used.iter().filter(|u| !headers.contains(u)).collect();
    if !missing.is_empty() {
        return Err(format!(
            "Brak kolumn w CSV: {}",
            missing
                .iter()
                .map(|m| m.as_str())
                .collect::<Vec<_>>()
                .join(", ")
        ));
    }
    let (zpl, replaced) = printer::device::merge(&template, &headers, &rows)?;
    let first = printer::device::merge(&template, &headers, &rows[..1])?.0;
    Ok(json!({"zpl":zpl,"count":rows.len(),"replaced":replaced,"headers":headers,"first":first}))
}
#[tauri::command]
fn inventory(text: String) -> R<V> {
    let mut reader = reader(&text);
    let headers = reader.headers().map_err(|e| e.to_string())?.clone();
    let index = |labels: &[&str]| {
        headers
            .iter()
            .position(|v| labels.contains(&v.to_lowercase().as_str()))
    };
    let ip = index(&["ip", "adres", "adres ip", "host"]).ok_or("Brak kolumny IP")?;
    // A bad row is skipped and reported instead of rejecting the whole file.
    let mut items = vec![];
    let mut skipped = vec![];
    let mut other = 0;
    let mut seen = std::collections::HashSet::new();
    for (i, row) in reader.records().enumerate() {
        let line = i + 2;
        let row = match row {
            Ok(r) => r,
            Err(e) => {
                skipped.push(json!({"row":line,"reason":format!("Nieczytelny wiersz: {e}")}));
                continue;
            }
        };
        if row.iter().all(|v| v.is_empty()) {
            continue;
        }
        let get = |labels: &[&str]| index(labels).and_then(|i| row.get(i)).unwrap_or("");
        let brand = get(&["producent", "manufacturer"]);
        if !brand.is_empty() && !brand.to_ascii_lowercase().contains("zebra") {
            other += 1;
            continue;
        }
        let host = row.get(ip).unwrap_or("").to_ascii_lowercase();
        let reason = if host.is_empty() {
            Some("brak adresu IP".to_owned())
        } else if !storage::valid(&host) {
            Some(format!("niepoprawny adres {host}"))
        } else if !seen.insert(host.clone()) {
            Some(format!("powtórzony adres {host}"))
        } else {
            None
        };
        if let Some(reason) = reason {
            skipped.push(json!({"row":line,"reason":reason}));
            continue;
        }
        items.push(json!({"id":uuid::Uuid::new_v4().to_string(),"ip":host,"name":get(&["nazwa","name"]),"inventoryModel":get(&["model"]),"group":get(&["grupa","group"]),"location":get(&["lokalizacja","location"]),"serial":get(&["numer seryjny","sn","serial"])}));
    }
    Ok(json!({"items":items,"skipped":skipped,"otherBrands":other}))
}
#[tauri::command]
async fn discover(range: String, network: V) -> R<V> {
    tauri::async_runtime::spawn_blocking(move || printer::discover(&range, &network))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
fn label_preview(options: V) -> R<V> {
    let mut o = label::Options::from_json(&options);
    if let Some(at) = options["printedAt"].as_str() {
        o.printed_at = at.chars().take(16).collect()
    }
    Ok(label::create(&o)?.to_json())
}
/// Windows notification for monitoring alerts; the taskbar button also flashes while the window is in the background.
#[tauri::command]
fn notify(app: tauri::AppHandle, title: String, body: String) -> R<()> {
    use tauri_plugin_notification::NotificationExt;
    if let Some(w) = app.get_webview_window("main") {
        if !w.is_focused().unwrap_or(false) {
            let _ = w.request_user_attention(Some(tauri::UserAttentionType::Informational));
        }
    }
    app.notification()
        .builder()
        .title(title.chars().take(120).collect::<String>())
        .body(body.chars().take(400).collect::<String>())
        .show()
        .map_err(|e| e.to_string())
}
#[tauri::command]
async fn webhook(url: String, format: String, title: String, lines: Vec<String>) -> R<()> {
    tauri::async_runtime::spawn_blocking(move || alerts::send(&url, &format, &title, &lines))
        .await
        .map_err(|e| e.to_string())?
}
/// Zebra printers connected by USB cable right now (Windows only; elsewhere an empty list).
#[tauri::command]
async fn usb_list() -> R<V> {
    tauri::async_runtime::spawn_blocking(move || {
        Ok::<V, String>(json!(usb::list()
            .iter()
            .map(usb::Device::to_json)
            .collect::<Vec<_>>()))
    })
    .await
    .map_err(|e| e.to_string())?
}
/// Full USB report for the "Diagnostyka USB" button.
#[tauri::command]
async fn usb_diag() -> R<V> {
    tauri::async_runtime::spawn_blocking(|| Ok::<V, String>(usb::diagnose()))
        .await
        .map_err(|e| e.to_string())?
}
/// Ping, printer ports and this computer's address for one IPv4 (setup wizard, "Test połączenia").
#[tauri::command]
async fn net_check(ip: String) -> R<V> {
    tauri::async_runtime::spawn_blocking(move || netcheck::check(&ip))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
fn parse_config(text: String) -> R<V> {
    printer::setup::parse_config(&text)
}
/// The shared admin password stays in this program: the interface can only ask whether one is saved,
/// replace it or delete it, and never reads it back.
#[tauri::command]
fn admin_password_status() -> bool {
    printhub::secret::exists()
}
#[tauri::command]
fn admin_password_set(password: String) -> R<()> {
    printhub::secret::set(&password)
}
#[tauri::command]
fn admin_password_clear() -> R<()> {
    printhub::secret::clear()
}
#[tauri::command]
fn validate_ip(desired: V) -> R<()> {
    printer::ip_commands("wlan", &desired).map(|_| ())
}
fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let package = interface::boot();
            let config = &app.config().app.windows[0];
            tauri::WebviewWindowBuilder::from_config(app, config)?
                .on_web_resource_request(move |req, response| {
                    let uri = req.uri();
                    if !matches!(uri.host(), Some("tauri.localhost" | "localhost")) {
                        return;
                    }
                    let path = uri.path().trim_start_matches('/');
                    if let Some(data) = package["files"][path].as_str() {
                        response.headers_mut().remove("content-length");
                        response.headers_mut().remove("etag");
                        *response.body_mut() = data.as_bytes().to_vec().into();
                    }
                })
                .build()?;
            Ok(())
        })
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
        }))
        .invoke_handler(tauri::generate_handler![
            hot_scan,
            hot_finish,
            bridge_start,
            bridge_stop,
            bridge_status,
            plan_image_save,
            plan_image_load,
            load,
            save,
            folder,
            execute,
            inventory,
            label_preview,
            discover,
            notify,
            webhook,
            merge_labels,
            revision,
            relocate,
            usb_list,
            usb_diag,
            net_check,
            parse_config,
            validate_ip,
            admin_password_status,
            admin_password_set,
            admin_password_clear,
            interface::interface_update,
            updates::update,
            updates::build_number,
            updates::app_version,
            updates::open_page
        ])
        .run(tauri::generate_context!())
        .expect("PrintHUB");
}
#[test]
fn import() {
    assert_eq!(
        inventory("Nazwa;IP\nA;10.0.0.1".into()).unwrap()["items"][0]["name"],
        "A"
    );
    let r=inventory("Nazwa;IP;Producent\nA;10.0.0.1;Zebra\nB;zly adres!;Zebra\nC;10.0.0.1;\nD;;Zebra\nE;10.0.0.9;HP\nF;10.0.0.2;".into()).unwrap();
    assert_eq!(r["items"].as_array().unwrap().len(), 2);
    assert_eq!(r["otherBrands"], 1);
    let rows: Vec<_> = r["skipped"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["row"].as_u64().unwrap())
        .collect();
    assert_eq!(rows, [3, 4, 5]);
    assert!(inventory("Nazwa\nA".into()).is_err());
    assert_eq!(
        inventory("Nazwa;IP;Lokalizacja\nA;10.0.0.1;Magazyn A".into()).unwrap()["items"][0]
            ["location"],
        "Magazyn A"
    );
    assert_eq!(
        label_preview(json!({"width":100,"height":50,"dpm":8})).unwrap()["width"],
        800
    );
    assert!(label_preview(json!({"width":5,"height":5,"dpm":8})).is_err());
    let m = merge_labels(
        "^XA^FD{Lokalizacja}^FS^XZ".into(),
        "Lokalizacja;Ilość\nA-01;2\nA-02;1\n;\n".into(),
    )
    .unwrap();
    assert_eq!(m["count"], 2);
    assert_eq!(m["first"], "^XA^FDA-01^FS^XZ");
    assert!(
        merge_labels("^XA^FD{Brak}^FS^XZ".into(), "Lokalizacja\nA".into())
            .unwrap_err()
            .contains("Brak")
    );
    assert!(merge_labels("^XA^FDstałe^FS^XZ".into(), "Lokalizacja\nA".into()).is_err());
}
