//! Zebra printers connected by USB cable.
//!
//! Windows exposes every USB printer (ZDesigner driver or the built-in "USB Printing Support") as a
//! device interface of class GUID_DEVINTERFACE_USBPRINT. The interface path can be opened like a file
//! and gives the same two-way channel as TCP 9100: ZPL and SGD commands go in, replies come back.
//! Only Zebra devices (USB vendor 0A5F) are listed.
use serde_json::{json, Value as V};
use std::io;

/// One Zebra printer found on USB.
#[derive(Debug, Clone, PartialEq)]
pub struct Device {
    pub path: String,
    pub pid: String,
    /// The USB serial number when the printer reports one (Zebra puts the printer serial there).
    pub serial: String,
}

impl Device {
    pub fn to_json(&self) -> V {
        json!({"path":self.path,"pid":self.pid,"serial":self.serial})
    }
}

/// Reads a device interface path such as `\\?\usb#vid_0a5f&pid_0166#XXQLJ123#{28d78fad-...}`.
/// Returns None for anything that is not a Zebra USB printer.
pub fn parse_path(path: &str) -> Option<Device> {
    let lower = path.to_ascii_lowercase();
    if !lower.starts_with(r"\\?\usb#") || lower.len() > 400 {
        return None;
    }
    let parts: Vec<&str> = path.split('#').collect();
    if parts.len() < 4 {
        return None;
    }
    let ids = parts[1].to_ascii_lowercase();
    if !ids.contains("vid_0a5f") {
        return None;
    }
    let pid = ids
        .split('&')
        .find_map(|p| p.strip_prefix("pid_"))
        .filter(|p| p.len() == 4 && p.bytes().all(|b| b.is_ascii_hexdigit()))?
        .to_ascii_uppercase();
    // Without a USB serial Windows makes up an instance id such as "6&2b3c4d&0&1".
    let serial = parts[2];
    let serial = if serial.contains('&')
        || serial.is_empty()
        || serial.len() > 64
        || !serial
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        String::new()
    } else {
        serial.to_owned()
    };
    Some(Device {
        path: path.to_owned(),
        pid,
        serial,
    })
}

/// An open USB channel. Reads never return 0: no data within the time limit is `TimedOut`.
pub struct Port {
    inner: Inner,
}

enum Inner {
    #[cfg(windows)]
    Win(win::Handle),
    /// Test stand-in: a TCP connection that behaves like a USB channel (stays open, no end of stream).
    #[cfg(test)]
    Loop(std::net::TcpStream),
}

#[cfg_attr(not(any(windows, test)), allow(dead_code))]
fn timed_out() -> io::Error {
    io::Error::new(io::ErrorKind::TimedOut, "USB: brak odpowiedzi")
}

impl Port {
    pub fn open(path: &str) -> io::Result<Port> {
        #[cfg(test)]
        if let Some(addr) = path.strip_prefix("loop:") {
            let s = std::net::TcpStream::connect(addr)?;
            return Ok(Port {
                inner: Inner::Loop(s),
            });
        }
        if parse_path(path).is_none() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "To nie jest drukarka Zebra na USB",
            ));
        }
        #[cfg(windows)]
        {
            win::Handle::open(path).map(|h| Port {
                inner: Inner::Win(h),
            })
        }
        #[cfg(not(windows))]
        {
            Err(io::Error::new(
                io::ErrorKind::Unsupported,
                "USB działa tylko w systemie Windows",
            ))
        }
    }

    pub fn write_all(&mut self, data: &[u8], timeout_ms: u32) -> io::Result<()> {
        match &mut self.inner {
            #[cfg(windows)]
            Inner::Win(h) => {
                for chunk in data.chunks(65536) {
                    let mut done = 0;
                    while done < chunk.len() {
                        let n = h.transfer(false, &chunk[done..], timeout_ms)?;
                        if n == 0 {
                            return Err(timed_out());
                        }
                        done += n;
                    }
                }
                Ok(())
            }
            #[cfg(test)]
            Inner::Loop(s) => {
                use std::io::Write;
                s.set_write_timeout(Some(std::time::Duration::from_millis(timeout_ms.into())))?;
                s.write_all(data)
            }
            #[allow(unreachable_patterns)]
            _ => {
                let _ = (data, timeout_ms);
                Err(io::ErrorKind::Unsupported.into())
            }
        }
    }

    /// Waits up to `timeout_ms` for at least one byte.
    pub fn read(&mut self, buf: &mut [u8], timeout_ms: u32) -> io::Result<usize> {
        let stop = std::time::Instant::now() + std::time::Duration::from_millis(timeout_ms.into());
        match &mut self.inner {
            #[cfg(windows)]
            Inner::Win(h) => loop {
                let left = stop.saturating_duration_since(std::time::Instant::now());
                if left.is_zero() {
                    return Err(timed_out());
                }
                // Some drivers finish a read at once with 0 bytes when nothing is waiting: try again shortly.
                match h.transfer_mut(buf, left.as_millis().max(1) as u32)? {
                    0 => std::thread::sleep(std::time::Duration::from_millis(15)),
                    n => return Ok(n),
                }
            },
            #[cfg(test)]
            Inner::Loop(s) => {
                use std::io::Read;
                let left = stop
                    .saturating_duration_since(std::time::Instant::now())
                    .max(std::time::Duration::from_millis(1));
                s.set_read_timeout(Some(left))?;
                match s.read(buf) {
                    Ok(0) => Err(io::ErrorKind::UnexpectedEof.into()),
                    Ok(n) => Ok(n),
                    Err(e)
                        if matches!(
                            e.kind(),
                            io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut
                        ) =>
                    {
                        Err(timed_out())
                    }
                    Err(e) => Err(e),
                }
            }
            #[allow(unreachable_patterns)]
            _ => {
                let _ = (buf, stop);
                Err(io::ErrorKind::Unsupported.into())
            }
        }
    }
}

/// Zebra printers currently connected by USB. Empty outside Windows.
pub fn list() -> Vec<Device> {
    #[cfg(windows)]
    {
        let mut found: Vec<Device> = win::interface_paths()
            .iter()
            .filter_map(|p| parse_path(p))
            .collect();
        found.sort_by(|a, b| a.path.cmp(&b.path));
        found.dedup_by(|a, b| a.path == b.path);
        found
    }
    #[cfg(not(windows))]
    {
        Vec::new()
    }
}

/// After a restart Windows can give the printer a new interface path. Finds it again by its USB serial.
pub fn find_again(path: &str) -> Option<String> {
    let serial = parse_path(path)?.serial;
    if serial.is_empty() {
        return None;
    }
    list()
        .into_iter()
        .find(|d| d.serial.eq_ignore_ascii_case(&serial))
        .map(|d| d.path)
}

/// Polish message for a failed open.
pub fn open_error(e: &io::Error) -> String {
    match e.raw_os_error() {
        Some(2) | Some(3) => "Drukarka USB jest odłączona lub zmieniła port".into(),
        Some(5) | Some(32) => "Port USB jest zajęty (drukuje inny program?)".into(),
        _ => format!("Nie można otworzyć drukarki USB: {e}"),
    }
}

/// Everything needed to see why a USB printer does not work: what Windows reports about Zebra
/// devices, which USB printer interfaces exist, the Windows print queues, and a live ~HI / ~HS
/// exchange with each Zebra interface. Shown as a report the user can copy.
pub fn diagnose() -> V {
    #[cfg(windows)]
    {
        let interfaces = win::interface_paths();
        let probes: Vec<V> = interfaces
            .iter()
            .filter(|p| parse_path(p).is_some())
            .map(|p| probe(p))
            .collect();
        let devices = win::zebra_devices();
        let queues = win::print_queues();
        // The same question asked through the Windows print queue of each connected model, so the
        // report shows which way (if any) gets an answer out of the printer.
        let models: Vec<String> = devices
            .iter()
            .filter_map(|d| model_token(d["name"].as_str().or(d["description"].as_str())?))
            .collect();
        let spool: Vec<V> = spool_candidates(&queues, Some(&models))
            .into_iter()
            .take(4)
            .map(|(name, port, bidi)| {
                json!({"queue":name,"port":port,"bidi":bidi,
                    "tries":[win::spool_try(&name, true), win::spool_try(&name, false)]})
            })
            .collect();
        let mut report = json!({
            "os": "windows",
            "devices": devices,
            "interfaces": interfaces,
            "queues": queues,
            "probes": probes,
            "spool": spool,
        });
        report["hints"] = json!(hints(&report));
        report
    }
    #[cfg(not(windows))]
    {
        json!({"os":"other","devices":[],"interfaces":[],"queues":[],"probes":[],"spool":[],"hints":[]})
    }
}

/// "ZTC ZT231-203dpi ZPL" and "ZDesigner ZT231-203dpi ZPL (Kopia 1)" both give "zt231".
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
fn model_token(name: &str) -> Option<String> {
    name.split(|c: char| !c.is_ascii_alphanumeric())
        .map(str::to_ascii_lowercase)
        .find(|t| {
            (4..=8).contains(&t.len())
                && t.starts_with(|c: char| c.is_ascii_lowercase())
                && t.bytes().filter(u8::is_ascii_digit).count() >= 3
        })
}

/// Windows print queues on a USB port with a Zebra driver, one per port, queues with two-way
/// support first. With `models`, only queues of those printer models. (name, port, bidi)
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
fn spool_candidates(queues: &[V], models: Option<&[String]>) -> Vec<(String, String, bool)> {
    let mut found: Vec<(String, String, bool)> = Vec::new();
    for q in queues {
        let (name, port, driver) = (
            q["name"].as_str().unwrap_or(""),
            q["port"].as_str().unwrap_or(""),
            q["driver"].as_str().unwrap_or(""),
        );
        let usb_port = port.len() > 3
            && port[..3].eq_ignore_ascii_case("usb")
            && port[3..].bytes().all(|b| b.is_ascii_digit());
        let lower = driver.to_ascii_lowercase();
        if !usb_port || !(lower.contains("zdesigner") || lower.contains("zebra")) {
            continue;
        }
        if let Some(m) = models {
            if !model_token(driver).is_some_and(|t| m.contains(&t)) {
                continue;
            }
        }
        found.push((
            name.to_owned(),
            port.to_ascii_uppercase(),
            q["bidi"].as_bool().unwrap_or(false),
        ));
    }
    found.sort_by_key(|f| !f.2);
    let mut seen: Vec<String> = Vec::new();
    found.retain(|f| {
        let new = !seen.contains(&f.1);
        if new {
            seen.push(f.1.clone());
        }
        new
    });
    found
}

/// Plain-language conclusions drawn from the raw report: [{k: ok|warn|info, t: text}].
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
fn hints(r: &V) -> Vec<V> {
    let mut out = Vec::new();
    let list = |k: &str| r[k].as_array().cloned().unwrap_or_default();
    let silent = list("probes").iter().any(|p| {
        p["open"] == true
            && p["steps"]
                .as_array()
                .is_some_and(|s| !s.is_empty() && s.iter().all(|x| x["reply"].is_null()))
    });
    let models: Vec<String> = list("devices")
        .iter()
        .filter_map(|d| model_token(d["name"].as_str().or(d["description"].as_str())?))
        .collect();
    let mine: Vec<V> = list("queues")
        .into_iter()
        .filter(|q| {
            let port = q["port"].as_str().unwrap_or("").to_ascii_lowercase();
            port.starts_with("usb")
                && q["driver"]
                    .as_str()
                    .and_then(model_token)
                    .is_some_and(|t| models.contains(&t))
        })
        .collect();
    let names = |v: &[&V]| {
        v.iter()
            .filter_map(|q| q["name"].as_str())
            .collect::<Vec<_>>()
            .join(", ")
    };
    if silent {
        let bidi: Vec<&V> = mine.iter().filter(|q| q["bidi"] == true).collect();
        if !bidi.is_empty() {
            out.push(json!({"k":"warn","t":format!(
                "Kolejki Windows tej drukarki mają włączoną obsługę dwukierunkową ({}). Sterownik ZDesigner odpytuje wtedy drukarkę sam i może zabierać jej odpowiedzi. Wyłącz to: Ustawienia Windows, Drukarki, wybrana kolejka, Właściwości drukarki, zakładka Porty, odznacz „Włącz obsługę dwukierunkową”. Potem „Sprawdź ponownie”. Zwykle to rozwiązuje brak odpowiedzi po USB.", names(&bidi))}));
        }
        let mut ports: Vec<String> = Vec::new();
        for q in &mine {
            let p = q["port"].as_str().unwrap_or("").to_ascii_uppercase();
            if !ports.contains(&p) {
                ports.push(p);
            }
        }
        if mine.len() > ports.len() || mine.len() > 1 {
            let all: Vec<&V> = mine.iter().collect();
            out.push(json!({"k":"warn","t":format!(
                "Ten model ma w Windows kilka kolejek ({}), a każda może osobno odpytywać drukarkę po USB. Zbędne kopie warto usunąć.", names(&all))}));
        }
    }
    for s in list("spool") {
        for t in s["tries"].as_array().into_iter().flatten() {
            if t["reply"].as_str().is_some_and(|x| !x.is_empty()) {
                out.push(json!({"k":"ok","t":format!(
                    "Odpowiedź drukarki przychodzi przez kolejkę „{}” (odczyt {}). PrintHUB może z niej korzystać, to wejdzie w następnej wersji.",
                    s["queue"].as_str().unwrap_or("?"),
                    if t["mode"] == "w trakcie zadania" { "w trakcie zadania" } else { "po zakończeniu zadania" })}));
            }
        }
    }
    out
}

/// Opens one interface and sends ~HI and ~HS, recording time, bytes and errors.
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
fn probe(path: &str) -> V {
    let started = std::time::Instant::now();
    let mut port = match Port::open(path) {
        Ok(p) => p,
        Err(e) => {
            return json!({"path":path,"open":false,"code":e.raw_os_error(),"error":open_error(&e)});
        }
    };
    let mut steps = vec![];
    for cmd in ["~HI", "~HS", "! U1 getvar \"device.unique_id\""] {
        let t = std::time::Instant::now();
        let step = match exchange(&mut port, cmd) {
            Ok(reply) => {
                json!({"cmd":cmd,"ms":t.elapsed().as_millis() as u64,"reply":printable(&reply),"bytes":reply.len()})
            }
            Err(e) => {
                json!({"cmd":cmd,"ms":t.elapsed().as_millis() as u64,"error":e.to_string(),"code":e.raw_os_error()})
            }
        };
        steps.push(step);
    }
    json!({"path":path,"open":true,"steps":steps,"ms":started.elapsed().as_millis() as u64})
}

#[cfg_attr(not(any(windows, test)), allow(dead_code))]
/// Sends a command and collects the reply until the closing ETX, a quiet moment after data, or 3 s.
fn exchange(port: &mut Port, cmd: &str) -> io::Result<Vec<u8>> {
    port.write_all(format!("{cmd}\r\n").as_bytes(), 3000)?;
    let stop = std::time::Instant::now() + std::time::Duration::from_millis(3000);
    let mut out = Vec::new();
    let mut buf = [0u8; 4096];
    loop {
        let left = stop.saturating_duration_since(std::time::Instant::now());
        if left.is_zero() {
            break;
        }
        let wait = if out.is_empty() {
            left.as_millis() as u32
        } else {
            300
        };
        match port.read(&mut buf, wait.max(1)) {
            Ok(n) => {
                out.extend_from_slice(&buf[..n]);
                let etx = out.iter().filter(|&&b| b == 3).count();
                if (cmd == "~HI" && etx >= 1) || (cmd == "~HS" && etx >= 3) || out.len() > 65536 {
                    break;
                }
            }
            Err(e) if e.kind() == io::ErrorKind::TimedOut => break,
            Err(e) => return Err(e),
        }
    }
    if out.is_empty() {
        return Err(timed_out());
    }
    Ok(out)
}

#[cfg_attr(not(any(windows, test)), allow(dead_code))]
/// Shows control bytes as <STX>, <ETX>, \r, \n so the report stays readable.
fn printable(b: &[u8]) -> String {
    let mut s = String::new();
    for &c in b.iter().take(4000) {
        match c {
            2 => s.push_str("<STX>"),
            3 => s.push_str("<ETX>"),
            b'\r' => s.push_str("\\r"),
            b'\n' => s.push_str("\\n"),
            32..=126 => s.push(c as char),
            _ => s.push_str(&format!("<{c:02X}>")),
        }
    }
    s
}

#[cfg(windows)]
mod win {
    use std::io;
    use windows_sys::core::GUID;
    use windows_sys::Win32::Devices::DeviceAndDriverInstallation::{
        SetupDiDestroyDeviceInfoList, SetupDiEnumDeviceInterfaces, SetupDiGetClassDevsW,
        SetupDiGetDeviceInterfaceDetailW, DIGCF_DEVICEINTERFACE, DIGCF_PRESENT,
        SP_DEVICE_INTERFACE_DATA, SP_DEVICE_INTERFACE_DETAIL_DATA_W,
    };
    use windows_sys::Win32::Foundation::{
        CloseHandle, GetLastError, ERROR_IO_PENDING, GENERIC_READ, GENERIC_WRITE, HANDLE,
        INVALID_HANDLE_VALUE, WAIT_OBJECT_0,
    };
    use windows_sys::Win32::Storage::FileSystem::{
        CreateFileW, ReadFile, WriteFile, FILE_FLAG_OVERLAPPED, FILE_SHARE_READ, FILE_SHARE_WRITE,
        OPEN_EXISTING,
    };
    use windows_sys::Win32::System::Threading::{CreateEventW, WaitForSingleObject};
    use windows_sys::Win32::System::IO::{CancelIoEx, GetOverlappedResult, OVERLAPPED};

    /// GUID_DEVINTERFACE_USBPRINT
    const USBPRINT: GUID = GUID::from_u128(0x28d78fad_5a12_11d1_ae5b_0000f803a8c2);

    pub fn interface_paths() -> Vec<String> {
        let mut out = Vec::new();
        // SAFETY: plain SetupAPI calls; every buffer outlives the call that fills it and the list is destroyed at the end.
        unsafe {
            let set = SetupDiGetClassDevsW(
                &USBPRINT,
                std::ptr::null(),
                std::ptr::null_mut(),
                DIGCF_PRESENT | DIGCF_DEVICEINTERFACE,
            );
            if set == -1 {
                return out;
            }
            for index in 0..64 {
                let mut data: SP_DEVICE_INTERFACE_DATA = std::mem::zeroed();
                data.cbSize = std::mem::size_of::<SP_DEVICE_INTERFACE_DATA>() as u32;
                if SetupDiEnumDeviceInterfaces(set, std::ptr::null(), &USBPRINT, index, &mut data)
                    == 0
                {
                    break;
                }
                let mut size = 0u32;
                SetupDiGetDeviceInterfaceDetailW(
                    set,
                    &data,
                    std::ptr::null_mut(),
                    0,
                    &mut size,
                    std::ptr::null_mut(),
                );
                if !(8..=4096).contains(&size) {
                    continue;
                }
                // u32 storage keeps the structure aligned.
                let mut buf = vec![0u32; (size as usize).div_ceil(4)];
                let detail = buf.as_mut_ptr() as *mut SP_DEVICE_INTERFACE_DETAIL_DATA_W;
                (*detail).cbSize = std::mem::size_of::<SP_DEVICE_INTERFACE_DETAIL_DATA_W>() as u32;
                if SetupDiGetDeviceInterfaceDetailW(
                    set,
                    &data,
                    detail,
                    size,
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                ) == 0
                {
                    continue;
                }
                let start = std::ptr::addr_of!((*detail).DevicePath) as *const u16;
                let max = (size as usize - 4) / 2;
                let chars = std::slice::from_raw_parts(start, max);
                let len = chars.iter().position(|&c| c == 0).unwrap_or(max);
                out.push(String::from_utf16_lossy(&chars[..len]));
            }
            SetupDiDestroyDeviceInfoList(set);
        }
        out
    }

    fn wide_to_string(p: *const u16) -> String {
        if p.is_null() {
            return String::new();
        }
        // SAFETY: Windows returns NUL-terminated strings inside a buffer that outlives this call.
        unsafe {
            let mut n = 0;
            while *p.add(n) != 0 && n < 4096 {
                n += 1
            }
            String::from_utf16_lossy(std::slice::from_raw_parts(p, n))
        }
    }

    /// Every present device whose hardware id names Zebra (VID_0A5F), whatever its driver.
    pub fn zebra_devices() -> Vec<serde_json::Value> {
        use windows_sys::Win32::Devices::DeviceAndDriverInstallation::{
            CM_Get_DevNode_Status, SetupDiEnumDeviceInfo, SetupDiGetDeviceInstanceIdW,
            SetupDiGetDeviceRegistryPropertyW, CR_SUCCESS, DIGCF_ALLCLASSES, SPDRP_CLASS,
            SPDRP_DEVICEDESC, SPDRP_FRIENDLYNAME, SPDRP_HARDWAREID, SPDRP_SERVICE, SP_DEVINFO_DATA,
        };
        let mut out = Vec::new();
        // SAFETY: SetupAPI calls with buffers that live through each call; the list is destroyed at the end.
        unsafe {
            let set = SetupDiGetClassDevsW(
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null_mut(),
                DIGCF_ALLCLASSES | DIGCF_PRESENT,
            );
            if set == -1 {
                return out;
            }
            let prop = |data: &SP_DEVINFO_DATA, which: u32| -> Vec<String> {
                let mut buf = vec![0u16; 2048];
                let ok = SetupDiGetDeviceRegistryPropertyW(
                    set,
                    data,
                    which,
                    std::ptr::null_mut(),
                    buf.as_mut_ptr() as *mut u8,
                    (buf.len() * 2) as u32,
                    std::ptr::null_mut(),
                );
                if ok == 0 {
                    return vec![];
                }
                buf.split(|&c| c == 0)
                    .filter(|s| !s.is_empty())
                    .map(String::from_utf16_lossy)
                    .collect()
            };
            for index in 0..4096 {
                let mut data: SP_DEVINFO_DATA = std::mem::zeroed();
                data.cbSize = std::mem::size_of::<SP_DEVINFO_DATA>() as u32;
                if SetupDiEnumDeviceInfo(set, index, &mut data) == 0 {
                    break;
                }
                let ids = prop(&data, SPDRP_HARDWAREID);
                if !ids
                    .iter()
                    .any(|i| i.to_ascii_uppercase().contains("VID_0A5F"))
                {
                    continue;
                }
                let mut id = vec![0u16; 512];
                let instance = if SetupDiGetDeviceInstanceIdW(
                    set,
                    &data,
                    id.as_mut_ptr(),
                    id.len() as u32,
                    std::ptr::null_mut(),
                ) != 0
                {
                    wide_to_string(id.as_ptr())
                } else {
                    String::new()
                };
                let (mut status, mut problem) = (0u32, 0u32);
                let cm = CM_Get_DevNode_Status(&mut status, &mut problem, data.DevInst, 0);
                let first = |v: Vec<String>| v.into_iter().next().unwrap_or_default();
                out.push(serde_json::json!({
                    "instance": instance,
                    "name": first(prop(&data, SPDRP_FRIENDLYNAME)),
                    "description": first(prop(&data, SPDRP_DEVICEDESC)),
                    "class": first(prop(&data, SPDRP_CLASS)),
                    "service": first(prop(&data, SPDRP_SERVICE)),
                    "hardware": ids,
                    "problem": if cm == CR_SUCCESS { serde_json::json!(problem) } else { serde_json::Value::Null },
                }));
            }
            SetupDiDestroyDeviceInfoList(set);
        }
        out
    }

    /// Windows print queues (local and connected) with their port and driver.
    pub fn print_queues() -> Vec<serde_json::Value> {
        use windows_sys::Win32::Graphics::Printing::{
            EnumPrintersW, PRINTER_ENUM_CONNECTIONS, PRINTER_ENUM_LOCAL, PRINTER_INFO_2W,
        };
        let mut out = Vec::new();
        // SAFETY: the first call asks for the size, the second fills a buffer of that size.
        unsafe {
            let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
            let (mut needed, mut count) = (0u32, 0u32);
            EnumPrintersW(
                flags,
                std::ptr::null(),
                2,
                std::ptr::null_mut(),
                0,
                &mut needed,
                &mut count,
            );
            if needed == 0 || needed > 4 << 20 {
                return out;
            }
            let mut buf = vec![0u64; (needed as usize).div_ceil(8)];
            if EnumPrintersW(
                flags,
                std::ptr::null(),
                2,
                buf.as_mut_ptr() as *mut u8,
                needed,
                &mut needed,
                &mut count,
            ) == 0
            {
                return out;
            }
            let list =
                std::slice::from_raw_parts(buf.as_ptr() as *const PRINTER_INFO_2W, count as usize);
            for p in list {
                out.push(serde_json::json!({
                    "name": wide_to_string(p.pPrinterName),
                    "port": wide_to_string(p.pPortName),
                    "driver": wide_to_string(p.pDriverName),
                    "status": p.Status,
                    "jobs": p.cJobs,
                    // PRINTER_ATTRIBUTE_ENABLE_BIDI, _WORK_OFFLINE, _DIRECT
                    "bidi": p.Attributes & 0x800 != 0,
                    "offline": p.Attributes & 0x400 != 0,
                    "direct": p.Attributes & 0x2 != 0,
                }));
            }
        }
        out
    }

    /// Diagnostic only: sends ~HI through a Windows print queue as a RAW job and tries to read the
    /// answer back with ReadPrinter, either while the job is open or after it has ended. The read
    /// runs on a helper thread because ReadPrinter has no time limit; the job is always closed on
    /// another detached thread so a blocked read can never hold up the report or the queue.
    pub fn spool_try(queue: &str, inside: bool) -> serde_json::Value {
        use windows_sys::Win32::Graphics::Printing::{
            ClosePrinter, EndDocPrinter, OpenPrinterW, ReadPrinter, StartDocPrinterW, WritePrinter,
            DOC_INFO_1W, PRINTER_HANDLE,
        };
        let mode = if inside {
            "w trakcie zadania"
        } else {
            "po zakończeniu zadania"
        };
        let started = std::time::Instant::now();
        let fail =
            |what: &str, code: u32| serde_json::json!({"mode":mode,"error":what,"code":code});
        let wide = |s: &str| -> Vec<u16> { s.encode_utf16().chain(Some(0)).collect() };
        // SAFETY: every pointer handed to winspool points into a buffer that outlives the call.
        unsafe {
            let name = wide(queue);
            let mut h = PRINTER_HANDLE {
                Value: std::ptr::null_mut(),
            };
            if OpenPrinterW(name.as_ptr(), &mut h, std::ptr::null()) == 0 {
                return fail("nie można otworzyć kolejki", GetLastError());
            }
            let (doc, kind) = (wide("PrintHUB diagnostyka"), wide("RAW"));
            let info = DOC_INFO_1W {
                pDocName: doc.as_ptr() as *mut u16,
                pOutputFile: std::ptr::null_mut(),
                pDatatype: kind.as_ptr() as *mut u16,
            };
            if StartDocPrinterW(h, 1, &info) == 0 {
                let code = GetLastError();
                ClosePrinter(h);
                return fail("nie można rozpocząć zadania", code);
            }
            let cmd = b"~HI\r\n";
            let mut written = 0u32;
            if WritePrinter(h, cmd.as_ptr().cast(), cmd.len() as u32, &mut written) == 0 {
                let code = GetLastError();
                EndDocPrinter(h);
                ClosePrinter(h);
                return fail("zapis do kolejki nie powiódł się", code);
            }
            if !inside {
                EndDocPrinter(h);
            }
            let hv = h.Value as usize;
            let (tx, rx) = std::sync::mpsc::channel();
            std::thread::spawn(move || {
                let mut buf = vec![0u8; 4096];
                let mut got = 0u32;
                let ok = ReadPrinter(
                    PRINTER_HANDLE {
                        Value: hv as *mut _,
                    },
                    buf.as_mut_ptr().cast(),
                    4096,
                    &mut got,
                );
                let code = if ok == 0 { GetLastError() } else { 0 };
                buf.truncate(got as usize);
                let _ = tx.send((ok != 0, code, buf));
            });
            let answer = rx.recv_timeout(std::time::Duration::from_millis(3000));
            std::thread::spawn(move || {
                let h = PRINTER_HANDLE {
                    Value: hv as *mut _,
                };
                if inside {
                    EndDocPrinter(h);
                }
                ClosePrinter(h);
            });
            let ms = started.elapsed().as_millis() as u64;
            match answer {
                Ok((true, _, data)) if !data.is_empty() => serde_json::json!({
                    "mode":mode,"ms":ms,"bytes":data.len(),"reply":super::printable(&data)}),
                Ok((true, _, _)) => {
                    serde_json::json!({"mode":mode,"ms":ms,"error":"pusta odpowiedź"})
                }
                Ok((false, code, _)) => serde_json::json!({
                    "mode":mode,"ms":ms,"error":"ReadPrinter zwrócił błąd","code":code}),
                Err(_) => serde_json::json!({
                    "mode":mode,"ms":ms,"error":"brak odpowiedzi w 3 s"}),
            }
        }
    }

    pub struct Handle {
        file: HANDLE,
        event: HANDLE,
    }
    // SAFETY: the handles are owned by this value and used by one thread at a time.
    unsafe impl Send for Handle {}

    impl Handle {
        pub fn open(path: &str) -> io::Result<Handle> {
            let wide: Vec<u16> = path.encode_utf16().chain(Some(0)).collect();
            // SAFETY: `wide` is NUL-terminated and alive during the call.
            unsafe {
                let file = CreateFileW(
                    wide.as_ptr(),
                    GENERIC_READ | GENERIC_WRITE,
                    FILE_SHARE_READ | FILE_SHARE_WRITE,
                    std::ptr::null(),
                    OPEN_EXISTING,
                    FILE_FLAG_OVERLAPPED,
                    std::ptr::null_mut(),
                );
                if file == INVALID_HANDLE_VALUE {
                    return Err(io::Error::last_os_error());
                }
                let event = CreateEventW(std::ptr::null(), 1, 0, std::ptr::null());
                if event.is_null() {
                    let e = io::Error::last_os_error();
                    CloseHandle(file);
                    return Err(e);
                }
                Ok(Handle { file, event })
            }
        }

        pub fn transfer(&mut self, write: bool, data: &[u8], timeout_ms: u32) -> io::Result<usize> {
            self.io(write, data.as_ptr() as *mut u8, data.len(), timeout_ms)
        }
        pub fn transfer_mut(&mut self, buf: &mut [u8], timeout_ms: u32) -> io::Result<usize> {
            self.io(false, buf.as_mut_ptr(), buf.len(), timeout_ms)
        }

        /// One overlapped read or write. On timeout the request is cancelled and waited for, so the
        /// buffer is never touched after this returns.
        fn io(
            &mut self,
            write: bool,
            ptr: *mut u8,
            len: usize,
            timeout_ms: u32,
        ) -> io::Result<usize> {
            let len = len.min(1 << 20) as u32;
            // SAFETY: `ov` and the buffer stay alive until the request has completed or been cancelled and reaped.
            unsafe {
                let mut ov: OVERLAPPED = std::mem::zeroed();
                ov.hEvent = self.event;
                let mut n = 0u32;
                let ok = if write {
                    WriteFile(self.file, ptr, len, &mut n, &mut ov)
                } else {
                    ReadFile(self.file, ptr, len, &mut n, &mut ov)
                };
                if ok == 0 {
                    let e = GetLastError();
                    if e != ERROR_IO_PENDING {
                        return Err(io::Error::from_raw_os_error(e as i32));
                    }
                    if WaitForSingleObject(self.event, timeout_ms) != WAIT_OBJECT_0 {
                        CancelIoEx(self.file, &ov);
                        GetOverlappedResult(self.file, &ov, &mut n, 1);
                        return if n > 0 {
                            Ok(n as usize)
                        } else {
                            Err(super::timed_out())
                        };
                    }
                }
                if GetOverlappedResult(self.file, &ov, &mut n, 0) == 0 {
                    return Err(io::Error::last_os_error());
                }
                Ok(n as usize)
            }
        }
    }

    impl Drop for Handle {
        fn drop(&mut self) {
            // SAFETY: both handles were opened by `open` and are closed once.
            unsafe {
                CancelIoEx(self.file, std::ptr::null());
                CloseHandle(self.file);
                CloseHandle(self.event);
            }
        }
    }
}

#[test]
fn usb_paths() {
    let d = parse_path(
        r"\\?\usb#vid_0a5f&pid_0166#XXQLJ210300123#{28d78fad-5a12-11d1-ae5b-0000f803a8c2}",
    )
    .unwrap();
    assert_eq!(d.pid, "0166");
    assert_eq!(d.serial, "XXQLJ210300123");
    let no_serial = parse_path(
        r"\\?\USB#VID_0A5F&PID_00D1#6&2b3c4d&0&1#{28d78fad-5a12-11d1-ae5b-0000f803a8c2}",
    )
    .unwrap();
    assert_eq!(no_serial.serial, "");
    assert!(
        parse_path(r"\\?\usb#vid_04f9&pid_0042#ABC#{28d78fad-5a12-11d1-ae5b-0000f803a8c2}")
            .is_none()
    );
    assert!(parse_path(r"C:\Windows\notepad.exe").is_none());
    assert!(Port::open(r"C:\Windows\notepad.exe").is_err());
}

#[test]
fn usb_probe_reports_replies() {
    use std::io::{Read, Write};
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = server.local_addr().unwrap();
    std::thread::spawn(move || {
        let (mut c, _) = server.accept().unwrap();
        let mut buf = [0u8; 64];
        let n = c.read(&mut buf).unwrap();
        assert!(buf[..n].starts_with(b"~HI"));
        c.write_all(b"\x02ZD421-300dpi,V84.20.21Z,12,8176KB\x03\r\n")
            .unwrap();
        let _ = c.read(&mut buf);
        c.write_all(b"\x02030,0,0,1245,000,0,0,0,000,0,0,0\x03\r\n\x02000,0,0,0,0,2,4,0,00000000,1,000\x03\r\n\x021234,0\x03\r\n").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(400));
    });
    let r = probe(&format!("loop:{addr}"));
    assert_eq!(r["open"], true);
    assert_eq!(
        r["steps"][0]["reply"],
        "<STX>ZD421-300dpi,V84.20.21Z,12,8176KB<ETX>\\r\\n"
    );
    assert!(r["steps"][1]["bytes"].as_u64().unwrap() > 40);
    let bad = probe(r"\\?\usb#vid_0a5f&pid_0166#X1#{28d78fad-5a12-11d1-ae5b-0000f803a8c2}");
    assert_eq!(bad["open"], false);
    assert!(bad["error"].as_str().unwrap().len() > 5);
}

#[test]
fn model_names_match_between_device_and_driver() {
    assert_eq!(
        model_token("Zebra Technologies  ZTC ZT231-203dpi ZPL").as_deref(),
        Some("zt231")
    );
    assert_eq!(
        model_token("ZDesigner ZT231-203dpi ZPL (Kopia 1)").as_deref(),
        Some("zt231")
    );
    assert_eq!(
        model_token("ZDesigner ZQ610 Plus (CPCL)").as_deref(),
        Some("zq610")
    );
    assert_eq!(model_token("Microsoft Print to PDF"), None);
    assert_eq!(model_token("203dpi ZPL"), None);
}

#[cfg(test)]
fn sample_queues() -> Vec<V> {
    let q = |name: &str, port: &str, driver: &str, bidi: bool| json!({"name":name,"port":port,"driver":driver,"bidi":bidi,"jobs":0});
    vec![
        q(
            "ZT231 (Kopia 1)",
            "USB015",
            "ZDesigner ZT231-203dpi ZPL",
            false,
        ),
        q("ZT231 (1)", "USB014", "ZDesigner ZT231-203dpi ZPL", true),
        q("ZT231", "USB014", "ZDesigner ZT231-203dpi ZPL", true),
        q(
            "ZT411",
            "LAN_192.0.2.11",
            "ZDesigner ZT411-203dpi ZPL",
            true,
        ),
        q("ZD421", "USB011", "ZDesigner ZD421-203dpi ZPL", true),
        q("PDF", "PORTPROMPT:", "Microsoft Print To PDF", false),
    ]
}

#[test]
fn spool_candidates_are_usb_zebra_queues_one_per_port() {
    let all = spool_candidates(&sample_queues(), None);
    let ports: Vec<&str> = all.iter().map(|c| c.1.as_str()).collect();
    assert_eq!(
        ports,
        ["USB014", "USB011", "USB015"],
        "two-way queues first, no LAN, no PDF"
    );
    let only = spool_candidates(&sample_queues(), Some(&["zt231".to_owned()]));
    assert_eq!(only.len(), 2);
    assert!(only.iter().all(|c| c.0.starts_with("ZT231")));
    assert!(spool_candidates(&sample_queues(), Some(&[])).is_empty());
}

#[test]
fn hints_name_the_two_way_queues_when_the_printer_stays_silent() {
    let silent = json!({
        "devices":[{"name":"Zebra Technologies  ZTC ZT231-203dpi ZPL"}],
        "queues": sample_queues(),
        "probes":[{"open":true,"steps":[{"cmd":"~HI","error":"USB: brak odpowiedzi"}]}],
        "spool":[]
    });
    let h = hints(&silent);
    let text: Vec<&str> = h.iter().filter_map(|x| x["t"].as_str()).collect();
    assert!(text
        .iter()
        .any(|t| t.contains("dwukierunkow") && t.contains("ZT231 (1)")));
    assert!(text.iter().any(|t| t.contains("kilka kolejek")));
    assert!(h.iter().all(|x| x["k"] == "warn"));

    let mut answered = silent.clone();
    answered["probes"] = json!([{"open":true,"steps":[{"cmd":"~HI","reply":"<STX>ZT231<ETX>"}]}]);
    assert!(
        hints(&answered).is_empty(),
        "no advice when the direct way works"
    );

    let mut via_queue = silent;
    via_queue["spool"] = json!([{"queue":"ZT231","tries":[
        {"mode":"w trakcie zadania","error":"brak odpowiedzi w 3 s"},
        {"mode":"po zakończeniu zadania","reply":"<STX>ZT231<ETX>"}]}]);
    assert!(hints(&via_queue)
        .iter()
        .any(|x| x["k"] == "ok" && x["t"].as_str().unwrap().contains("po zakończeniu zadania")));
}
