//! Diagnostic test label: printer data, QR and Code 128, font sizes, detail patterns, logos, small codes,
//! a head test strip and rulers, laid out to fit any label size.
use serde_json::{json, Value as V};

pub const BRAND: &str = "IT HARDWARE";
pub const MIN_WIDTH: f64 = 20.0;
pub const MAX_WIDTH: f64 = 220.0;
pub const MIN_HEIGHT: f64 = 15.0;
pub const MAX_HEIGHT: f64 = 500.0;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Orientation {
    Auto,
    Landscape,
    Portrait,
}

#[derive(Clone, Debug)]
pub struct Options {
    pub width: f64,
    pub height: f64,
    pub dpm: i32,
    pub orientation: Orientation,
    /// Large text: only the printer data, codes and the head test.
    pub large: bool,
    pub qr: bool,
    pub barcode: bool,
    /// Six digits; Code 128 subset C needs an even number of digits.
    pub code: String,
    pub printed_at: String,
    pub name: String,
    pub ip: String,
    pub model: String,
    pub firmware: String,
    pub serial: String,
    pub mac: String,
    /// Settings read before printing (label, value), listed in the info block.
    pub facts: Vec<(String, String)>,
}

impl Options {
    pub fn sample(width: f64, height: f64, dpm: i32) -> Self {
        Options {
            width,
            height,
            dpm,
            orientation: Orientation::Auto,
            large: false,
            qr: true,
            barcode: true,
            code: "482913".into(),
            printed_at: "2026-12-15 14:05".into(),
            name: "Zebra".into(),
            ip: "10.0.0.5".into(),
            model: "ZT411".into(),
            firmware: "V92.21.39Z".into(),
            serial: "52J214700123".into(),
            mac: String::new(),
            facts: vec![],
        }
    }
    /// Options from the UI: {width, height (mm), dpm, orientation: "auto"|"landscape"|"portrait", qr, barcode, large}.
    pub fn from_json(v: &V) -> Self {
        let mut o = Options::sample(
            v["width"].as_f64().unwrap_or(0.0),
            v["height"].as_f64().unwrap_or(0.0),
            v["dpm"].as_i64().unwrap_or(8) as i32,
        );
        o.orientation = match v["orientation"].as_str() {
            Some("landscape") => Orientation::Landscape,
            Some("portrait") => Orientation::Portrait,
            _ => Orientation::Auto,
        };
        o.qr = v["qr"].as_bool().unwrap_or(true);
        o.barcode = v["barcode"].as_bool().unwrap_or(true);
        o.large = v["large"].as_bool().unwrap_or(false);
        for (field, key) in [
            (&mut o.name, "name"),
            (&mut o.ip, "ip"),
            (&mut o.model, "model"),
            (&mut o.firmware, "firmware"),
            (&mut o.serial, "serial"),
        ] {
            if let Some(text) = v[key].as_str() {
                *field = text.trim().to_owned()
            }
        }
        o
    }
    pub fn validate(&self) -> Result<(), String> {
        if !(MIN_WIDTH..=MAX_WIDTH).contains(&self.width)
            || !(MIN_HEIGHT..=MAX_HEIGHT).contains(&self.height)
        {
            return Err(format!(
                "Format {} jest poza zakresem etykiety testowej ({}–{} × {}–{} mm).",
                self.dimensions(),
                MIN_WIDTH,
                MAX_WIDTH,
                MIN_HEIGHT,
                MAX_HEIGHT
            ));
        }
        if ![6, 8, 12, 24].contains(&self.dpm) {
            return Err("Nieznana rozdzielczość drukarki".into());
        }
        if self.code.len() != 6 || !self.code.bytes().all(|b| b.is_ascii_digit()) {
            return Err("Kod testu musi mieć 6 cyfr".into());
        }
        Ok(())
    }
    pub fn dimensions(&self) -> String {
        format!("{} × {} mm", num(self.width), num(self.height))
    }
    /// QR payload: test code, address and name, ASCII only, at most 64 characters.
    pub fn payload(&self) -> String {
        limit(
            &ascii(&format!("{} {} {}", self.code, self.ip, self.name)),
            64,
        )
        .trim_end()
        .to_owned()
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    Frame,
    Line,
    Box,
    Text,
    Qr,
    Barcode,
    Circle,
    Diagonal,
    Graphic,
    DataMatrix,
}

#[derive(Clone, Copy, PartialEq)]
enum Align {
    Left,
    Center,
    Right,
}

#[derive(Clone, Debug)]
pub struct Field {
    pub kind: Kind,
    /// Bounding box in dots. Unit: line thickness, glyph width or module size.
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    pub unit: i32,
    /// Text: font height. Barcode: bar height. Both measured before rotation.
    pub size: i32,
    pub value: String,
    pub reverse: bool,
    pub bold: bool,
    pub rotated: bool,
    /// '0' scalable, 'A' the smallest built-in bitmap font.
    pub font: char,
    /// Diagonal: '/' when true, '\' otherwise.
    pub rising: bool,
    /// Graphic: 1 bit per dot, most significant bit first, 1 = black.
    pub bitmap: Vec<u8>,
    pub row_bytes: usize,
}

impl Field {
    fn new(kind: Kind, x: i32, y: i32, w: i32, h: i32, unit: i32) -> Self {
        Field {
            kind,
            x,
            y,
            w,
            h,
            unit,
            size: 0,
            value: String::new(),
            reverse: false,
            bold: false,
            rotated: false,
            font: '0',
            rising: false,
            bitmap: vec![],
            row_bytes: 0,
        }
    }
}

#[derive(Clone, Debug, Default)]
pub struct Layout {
    pub width: i32,
    pub height: i32,
    pub dpm: i32,
    pub dimensions: String,
    /// Ruler lengths in mm along the print width (X) and along the feed (Y).
    pub scale_x: i32,
    pub scale_y: i32,
    pub rotated: bool,
    /// Sections that did not fit and were left out, for the operator.
    pub omitted: Vec<String>,
    pub fields: Vec<Field>,
}

// Sections, dropped in this order when the label is too small.
const STRIP: u32 = 1;
const CHECKER: u32 = 2;
const INFO_MORE: u32 = 4;
const FONTS: u32 = 8;
const DETAILS: u32 = 16;
const LOGOS: u32 = 32;
const LOGO_LARGE: u32 = 64;
const EXTRA: u32 = 128;
const NAMES: [(u32, &str); 8] = [
    (STRIP, "test głowicy"),
    (CHECKER, "szachownica głowicy"),
    (INFO_MORE, "dodatkowe dane drukarki"),
    (FONTS, "czcionki"),
    (DETAILS, "wzorce szczegółowości"),
    (LOGOS, "logo"),
    (LOGO_LARGE, "duże logo"),
    (EXTRA, "małe kody"),
];

fn levels(all: u32, drop: &[u32]) -> Vec<u32> {
    let mut list = vec![all];
    for part in drop {
        let last = *list.last().unwrap();
        list.push(last & !part)
    }
    list
}
fn full_levels() -> Vec<u32> {
    levels(
        STRIP | CHECKER | INFO_MORE | FONTS | DETAILS | LOGOS | LOGO_LARGE | EXTRA,
        &[
            EXTRA, LOGO_LARGE, LOGOS, DETAILS, FONTS, CHECKER, INFO_MORE, STRIP,
        ],
    )
}
fn large_levels() -> Vec<u32> {
    levels(STRIP | CHECKER | INFO_MORE, &[INFO_MORE, CHECKER, STRIP])
}

#[derive(Clone, Copy, PartialEq)]
enum Block {
    Info,
    Qr,
    Barcode,
    Fonts,
    Details,
    Logos,
    Extra,
}

pub fn dots(mm: f64, dpm: i32) -> i32 {
    (mm * dpm as f64).round() as i32
}

pub fn dpi(dpm: i32) -> i32 {
    match dpm {
        6 => 152,
        8 => 203,
        12 => 300,
        24 => 600,
        _ => (dpm as f64 * 25.4).round() as i32,
    }
}

/// Lays the content out in an unrotated space; rotate() turns it onto the label afterwards.
struct Composer<'a> {
    o: &'a Options,
    d: i32,
    width: i32,
    height: i32,
    payload: String,
    qr_modules: i32,
    parts: u32,
    narrow: bool,
    draw: bool,
    fields: Vec<Field>,
    scale_x: i32,
    scale_y: i32,
    rotated: bool,
    level: usize,
    unit: i32,
}

impl<'a> Composer<'a> {
    fn new(o: &'a Options, width: i32, height: i32, rotated: bool) -> Self {
        let payload = o.payload();
        let n = payload.len();
        let qr_modules = if n <= 14 {
            29
        } else if n <= 26 {
            33
        } else if n <= 42 {
            37
        } else if n <= 62 {
            41
        } else {
            45
        };
        Composer {
            o,
            d: o.dpm,
            width,
            height,
            payload,
            qr_modules,
            parts: 0,
            narrow: false,
            draw: false,
            fields: vec![],
            scale_x: 0,
            scale_y: 0,
            rotated,
            level: 0,
            unit: 0,
        }
    }
    fn mm(&self, v: f64) -> i32 {
        dots(v, self.d)
    }
    fn has(&self, part: u32) -> bool {
        self.parts & part != 0
    }

    /// Richest set of sections first; within it the largest text that still fits.
    fn fit(&mut self) -> bool {
        let levels = if self.o.large {
            large_levels()
        } else {
            full_levels()
        };
        let max = self.mm(if self.o.large { 8.0 } else { 4.5 });
        let min = 10.max(self.mm(1.4));
        for (level, parts) in levels.iter().enumerate() {
            self.parts = *parts;
            // Equal columns at any text size before narrow side columns: keeps the layout balanced.
            for side in [false, true] {
                self.narrow = side;
                let mut unit = max;
                while unit >= min {
                    self.unit = unit;
                    if self.arrange() {
                        self.level = level;
                        return true;
                    }
                    unit = (unit - 1).min(unit * 92 / 100);
                }
            }
        }
        false
    }

    fn finish(mut self) -> Layout {
        self.draw = true;
        self.fields.clear();
        assert!(self.arrange(), "layout stopped fitting");
        let all = if self.o.large {
            large_levels()[0]
        } else {
            full_levels()[0]
        };
        let omitted = NAMES
            .iter()
            .filter(|(p, _)| all & p != 0 && !self.has(*p))
            .map(|(_, n)| n.to_string())
            .collect();
        Layout {
            width: self.width,
            height: self.height,
            dpm: self.d,
            dimensions: self.o.dimensions(),
            scale_x: self.scale_x,
            scale_y: self.scale_y,
            rotated: self.rotated,
            omitted,
            fields: self.fields,
        }
    }

    /// Measures (draw == false) or draws the whole label. False when something does not fit.
    fn arrange(&mut self) -> bool {
        let edge = self.mm(0.7);
        let thin = 1.max(self.mm(0.25));
        let gap = 2.max(self.mm(0.8));
        let inset = if self.width.min(self.height) < self.mm(30.0) {
            self.mm(1.4)
        } else {
            self.mm(2.0)
        };
        let right = self.width - inset;
        let room = right - inset;
        let footer = self.height - inset - self.mm(4.0);

        let title = 10.max((self.unit * 17 / 10).min(room * 100 / 1277));
        let pad = 2.max(title / 5);
        let band = title + 2 * pad;
        let top = inset + band + gap;

        let bar = if self.has(STRIP) {
            12.max(self.mm(2.0))
        } else {
            0
        };
        let checker = if self.has(STRIP) && self.has(CHECKER) {
            6.max(self.mm(1.2))
        } else {
            0
        };
        let head = bar
            + if checker > 0 {
                1.max(gap / 2) + checker
            } else {
                0
            };
        let head_y = footer - gap - head;
        let bottom = (if bar > 0 { head_y } else { footer }) - gap;
        if bottom - top < self.unit * 2 {
            return false;
        }

        let glyph = 10.max(self.unit * 2 / 3);
        if room < glyph * 12 {
            return false;
        }
        // Equal columns first; on narrow labels a wide main column with the QR code in a side column.
        let mut layouts: Vec<Vec<i32>> = vec![];
        let column_min = self.mm(26.0).max(glyph * 17);
        if !self.narrow {
            let mut count = 1.max(4.min((room + gap) / (column_min + gap)));
            while count >= 1 {
                let each = (room - (count - 1) * gap) / count;
                layouts.push(vec![each; count as usize]);
                count -= 1;
            }
        } else {
            // Short labels: data, QR and Code 128 side by side in three columns.
            let barcode_column = if self.o.barcode {
                88 * (0.16 * self.d as f64).ceil() as i32
            } else {
                0
            };
            let units = if self.o.qr {
                vec![self.mm(1.0).min(self.unit * 2 / 5), 2.max(self.mm(0.25))]
            } else {
                vec![0]
            };
            for unit in units {
                let side = if unit > 0 {
                    2.max(unit) * self.qr_modules
                } else {
                    0
                };
                if side > 0 && room - side - gap >= glyph * 12 {
                    layouts.push(vec![room - side - gap, side])
                }
                if barcode_column > 0 {
                    let main = room - barcode_column - gap - if side > 0 { side + gap } else { 0 };
                    if main >= glyph * 12 {
                        layouts.push(if side > 0 {
                            vec![main, side, barcode_column]
                        } else {
                            vec![main, barcode_column]
                        })
                    }
                }
            }
        }
        let Some(chosen) = layouts
            .into_iter()
            .find(|w| self.place(w, inset, top, bottom, gap, true))
        else {
            return false;
        };
        if !self.draw {
            return true;
        }
        self.place(&chosen, inset, top, bottom, gap, false);
        self.frame(edge, thin);
        self.header(inset, room, title, pad, band);
        if bar > 0 {
            self.head_test(inset, head_y, room, bar, checker, gap)
        }
        self.footer(inset, right, footer, gap, thin);
        true
    }

    /// Places the blocks into columns of the given widths: shortest column first, the barcode under the QR code,
    /// and the first column a block fits in wins. With measure set nothing is drawn.
    fn place(
        &mut self,
        widths: &[i32],
        left: i32,
        top: i32,
        bottom: i32,
        gap: i32,
        measure: bool,
    ) -> bool {
        let columns = widths.len();
        let block_gap = gap.max(self.unit * 2 / 3);
        let mut filled = vec![0; columns];
        let mut offsets = vec![0; columns];
        for i in 1..columns {
            offsets[i] = offsets[i - 1] + widths[i - 1] + gap
        }
        let mut blocks = vec![Block::Info, Block::Qr, Block::Barcode];
        if self.has(FONTS) {
            blocks.push(Block::Fonts)
        }
        if self.has(DETAILS) {
            blocks.push(Block::Details)
        }
        if self.has(LOGOS) {
            blocks.push(Block::Logos)
        }
        if self.has(EXTRA) {
            blocks.push(Block::Extra)
        }
        let drawing = self.draw;
        let mut qr_column: Option<usize> = None;
        let mut ok = true;
        for block in blocks {
            let mut order: Vec<usize> = (0..columns).collect();
            order.sort_by_key(|&i| (filled[i], i));
            if block == Block::Barcode {
                if let Some(q) = qr_column {
                    order.retain(|&i| i != q);
                    order.insert(0, q)
                }
            }
            self.draw = false;
            let (mut chosen, mut used, mut at) = (None, 0, 0);
            for column in order {
                at = top + filled[column] + if filled[column] > 0 { block_gap } else { 0 };
                used = self.block(
                    block,
                    left + offsets[column],
                    at,
                    widths[column],
                    bottom - at,
                );
                if used >= 0 && at + used <= bottom {
                    chosen = Some(column);
                    break;
                }
            }
            let Some(column) = chosen else {
                ok = false;
                break;
            };
            if used == 0 {
                continue;
            }
            if !measure {
                self.draw = drawing;
                self.block(
                    block,
                    left + offsets[column],
                    at,
                    widths[column],
                    bottom - at,
                );
            }
            filled[column] = at + used - top;
            if block == Block::Qr {
                qr_column = Some(column)
            }
        }
        self.draw = drawing;
        ok
    }

    fn block(&mut self, b: Block, x: i32, y: i32, w: i32, available: i32) -> i32 {
        match b {
            Block::Info => self.info(x, y, w),
            Block::Qr => self.qr_block(x, y, w, available),
            Block::Barcode => self.barcode_block(x, y, w, available),
            Block::Fonts => self.fonts(x, y, w),
            Block::Details => self.details(x, y, w),
            Block::Logos => self.logos(x, y, w),
            Block::Extra => self.extra_codes(x, y, w),
        }
    }

    // ------------------------------------------------------------ fixed parts

    fn frame(&mut self, edge: i32, thin: i32) {
        let (width, height) = (self.width, self.height);
        self.add(
            Kind::Frame,
            edge,
            edge,
            width - 2 * edge,
            height - 2 * edge,
            thin,
        );
        // Corner brackets touch the very edge: a clipped bracket means the image is shifted.
        let arm = self.mm(2.5);
        let weight = 1.max(self.mm(0.3));
        for (cx, cy) in [(0, 0), (1, 0), (0, 1), (1, 1)] {
            let x = if cx == 0 { 0 } else { width - arm };
            let y = if cy == 0 { 0 } else { height - weight };
            self.add(Kind::Line, x, y, arm, weight, weight);
            let x = if cx == 0 { 0 } else { width - weight };
            let y = if cy == 0 { 0 } else { height - arm };
            self.add(Kind::Line, x, y, weight, arm, weight);
        }
        // Centre marks on each side to check that the image is centred on the liner.
        let mark = self.mm(1.5);
        self.add(Kind::Line, width / 2, 0, weight, mark, weight);
        self.add(Kind::Line, width / 2, height - mark, weight, mark, weight);
        self.add(Kind::Line, 0, height / 2, mark, weight, weight);
        self.add(Kind::Line, width - mark, height / 2, mark, weight, weight);
    }

    fn header(&mut self, inset: i32, room: i32, title: i32, pad: i32, band: i32) {
        let right = inset + room;
        self.add(Kind::Box, inset, inset, room, band, band);
        let tag = format!("TEST {}", self.o.code);
        let tag_size = 10.max(title * 11 / 20);
        let brand_width = 10.max(title * 2 / 3) * BRAND.len() as i32;
        let tag_width = 10.max(tag_size * 2 / 3) * tag.len() as i32;
        let mut brand_right = right - pad;
        if room - 7 * pad - tag_width >= brand_width {
            if let Some(x) = self.text(
                inset + pad,
                inset + (band - tag_size) / 2,
                tag_size,
                right - 2 * pad,
                &tag,
                Align::Right,
                true,
                false,
            ) {
                brand_right = x - 3 * pad;
            }
        }
        self.text(
            inset + 2 * pad,
            inset + pad,
            title,
            brand_right,
            BRAND,
            Align::Left,
            true,
            true,
        );
    }

    /// Full-width black bar: every heating element fires, so a dead one leaves a white line.
    /// Under it a one-dot checkerboard shows weak elements and over-darkness.
    fn head_test(&mut self, x: i32, y: i32, room: i32, bar: i32, checker: i32, gap: i32) {
        self.add(Kind::Box, x, y, room, bar, bar);
        let caption = bar - 2 * 2.max(bar / 6);
        if caption >= 10 {
            let full = "TEST GLOWICY: BIALA KRESKA = MARTWY PUNKT";
            let words = if room - self.mm(2.0) >= full.len() as i32 * 10.max(caption * 2 / 3) {
                full
            } else {
                "TEST GLOWICY"
            };
            let (l, r) = (x + self.mm(1.0), x + room - self.mm(1.0));
            self.text(
                l,
                y + (bar - caption) / 2,
                caption,
                r,
                words,
                Align::Left,
                true,
                false,
            );
        }
        if checker > 0 {
            self.graphic(x, y + bar + 1.max(gap / 2), room, checker, &|px, py| {
                (px + py) % 2 == 0
            })
        }
    }

    fn footer(&mut self, inset: i32, right: i32, footer: i32, gap: i32, thin: i32) {
        let room = right - inset;
        self.add(Kind::Line, inset, footer - 1.max(gap / 2), room, thin, thin);
        let size = 10.max(self.mm(1.85));
        let glyph = 10.max(size * 2 / 3);
        let (pw, ph) = if self.rotated {
            (self.height, self.width)
        } else {
            (self.width, self.height)
        };
        let format = format!("{} x {} mm", num(self.o.width), num(self.o.height));
        self.text(
            inset,
            footer,
            size,
            right,
            &format,
            Align::Left,
            false,
            false,
        );
        let free = inset + format.len() as i32 * glyph + gap * 2;
        let date = self.o.printed_at.clone();
        let mut date_x = right;
        if right - free >= date.len() as i32 * glyph {
            if let Some(x) = self.text(free, footer, size, right, &date, Align::Right, false, false)
            {
                date_x = x
            }
        }
        let dots_text = format!("{} x {} pkt | {} dpi", pw, ph, dpi(self.d));
        if date_x - gap * 2 - free >= dots_text.len() as i32 * 10 {
            let align = if date_x == right {
                Align::Left
            } else {
                Align::Center
            };
            self.text(
                free,
                footer,
                size,
                date_x - gap * 2,
                &dots_text,
                align,
                false,
                false,
            );
        }

        // Rulers: the horizontal one along the bottom, the vertical one along the right edge.
        let across = if self.rotated { "Y" } else { "X" };
        let label_room = self.mm(1.5) + (across.len() as i32 + 4) * glyph;
        let scale = 10.max(190.min((room - label_room) / self.mm(10.0) * 10));
        let ruler_y = self.height - inset - self.mm(0.75);
        let len = self.mm(scale as f64);
        self.add(Kind::Line, inset, ruler_y, len, thin, thin);
        let mut tick = 0;
        while tick <= scale {
            let length = self.mm(if tick % 10 == 0 { 1.4 } else { 0.8 });
            let x = inset + self.mm(tick as f64);
            self.add(Kind::Line, x, ruler_y - length / 2, thin, length, thin);
            tick += 5;
        }
        let x = inset + self.mm(scale as f64 + 1.5);
        self.text(
            x,
            ruler_y - size / 2,
            size,
            right,
            &format!("{across} {scale} mm"),
            Align::Left,
            false,
            false,
        );
        let vertical_room = footer - gap - inset;
        let mut scale_y = 290.min(vertical_room / self.mm(10.0) * 10);
        if scale_y >= 10 {
            let ruler_x = self.width - self.mm(1.05);
            let len = self.mm(scale_y as f64);
            self.add(Kind::Line, ruler_x, inset, thin, len, thin);
            let mut tick = 0;
            while tick <= scale_y {
                let length = thin.max(self.mm(if tick % 10 == 0 { 0.7 } else { 0.4 }));
                let y = inset + self.mm(tick as f64);
                self.add(Kind::Line, ruler_x - length / 2, y, length, thin, thin);
                tick += 5;
            }
        } else {
            scale_y = 0
        }
        if self.draw {
            self.scale_x = if self.rotated { scale_y } else { scale };
            self.scale_y = if self.rotated { scale } else { scale_y };
        }
    }

    // ------------------------------------------------------------ blocks (return height or -1)

    /// Printer name and settings. Each line has shorter variants; a line that would still be cut makes
    /// the layout fail, so the composer tries another arrangement instead of printing half a value.
    fn info(&mut self, x: i32, y: i32, w: i32) -> i32 {
        let (name, line, spacing) = (self.unit * 3 / 2, self.unit, 2.max(self.unit / 4));
        let mut lines = self.info_lines();
        if !self.has(INFO_MORE) {
            lines.truncate(3)
        }
        let title = if self.o.name.trim().is_empty() {
            "Drukarka".to_owned()
        } else {
            self.o.name.clone()
        };
        self.text(x, y, name, x + w, &title, Align::Left, false, true);
        let mut row = y + name + spacing;
        let fits = (w / 10) as usize;
        for variants in lines {
            let Some(text) = variants.into_iter().find(|v| ascii(v).len() <= fits) else {
                return -1;
            };
            self.text(x, row, line, x + w, &text, Align::Left, false, false);
            row += line + spacing;
        }
        row - spacing - y
    }

    fn info_lines(&self) -> Vec<Vec<String>> {
        let o = self.o;
        let model = if o.model.trim().is_empty() {
            "Model ?".to_owned()
        } else {
            o.model.clone()
        };
        let (pw, ph) = if self.rotated {
            (self.height, self.width)
        } else {
            (self.width, self.height)
        };
        let ip = if o.ip.trim().is_empty() {
            "-".to_owned()
        } else {
            o.ip.clone()
        };
        let size = format!("{}x{}mm", num(o.width), num(o.height));
        let mut lines = vec![
            vec![format!("IP {ip}"), ip.clone()],
            if o.firmware.trim().is_empty() {
                vec![model.clone()]
            } else {
                vec![format!("{model} | {}", o.firmware), model.clone()]
            },
            vec![format!("{size} = {pw}x{ph} pkt"), size.clone()],
            vec![
                format!("{} dpi | {} pkt/mm", dpi(self.d), self.d),
                format!("{} dpi", dpi(self.d)),
            ],
        ];
        if !o.serial.trim().is_empty() {
            lines.push(vec![format!("SN {}", o.serial), o.serial.clone()])
        }
        if !o.mac.trim().is_empty() {
            lines.push(vec![format!("MAC {}", o.mac), o.mac.clone()])
        }
        for (k, v) in &o.facts {
            if !v.trim().is_empty() {
                lines.push(vec![format!("{k} {v}"), v.clone()])
            }
        }
        lines.push(if self.rotated {
            vec!["Tresc pionowo (90 st.)".into(), "Pionowo".into()]
        } else {
            vec!["Tresc poziomo".into(), "Poziomo".into()]
        });
        lines
    }

    /// Largest QR module up to 1 mm that fits the column and the height left in it.
    fn qr_block(&mut self, x: i32, y: i32, w: i32, available: i32) -> i32 {
        if !self.o.qr {
            return 0;
        }
        let minimum = 2.max(self.mm(0.25));
        let mut unit = minimum
            .max(self.mm(1.0).min(self.unit * 2 / 5))
            .min(w.min(available) / self.qr_modules);
        if unit < minimum {
            unit = minimum
        }
        let side = unit * self.qr_modules;
        if side > w {
            return -1;
        }
        let payload = self.payload.clone();
        self.qr(x + (w - side) / 2, y, unit, &payload);
        side
    }

    /// Code 128 with bars between 4 and 22 mm tall, shortened to the height left in the column.
    fn barcode_block(&mut self, x: i32, y: i32, w: i32, available: i32) -> i32 {
        if !self.o.barcode {
            return 0;
        }
        let minimum = (0.16 * self.d as f64).ceil() as i32;
        let unit = minimum
            .max(10.min(self.mm(0.5)).min(self.unit / 5))
            .min(w / 88);
        if unit < minimum {
            return -1;
        }
        let digits = 10.max(self.unit.min(self.mm(2.5)));
        let spacing = 2.max(unit);
        let bars = self.mm(4.0).max(
            self.mm(6.0)
                .max(self.mm(22.0).min(self.unit * 3))
                .min(available - spacing - digits),
        );
        self.barcode(x + (w - unit * 88) / 2, y, unit, bars, digits);
        bars + spacing + digits
    }

    fn fonts(&mut self, x: i32, y: i32, w: i32) -> i32 {
        let spacing = 2.max(self.mm(0.6));
        let mut row = y;
        let largest = 3f64.max(self.unit as f64 * 2.5 / self.d as f64);
        for size in [1.5, 2.0, 3.0, 4.0, 6.0, 8.0, 12.0, 16.0] {
            let dots = self.mm(size);
            if dots < 10 || size > largest {
                continue;
            }
            let label = format!("{}mm AaBbCc 0O 1lI 8B Zz", num(size));
            if self.fixed_text(x, row, dots, w, &label) < 0 {
                break;
            }
            row += dots + spacing;
        }
        // Smallest bitmap font built into the printer: shows single-dot detail and firmware fonts.
        let magnify = 1.max(self.d / 8);
        if self.draw {
            let cell = 6 * magnify;
            let sample = limit("FONT A 0123456789 ABCDEFGHIJ", (w / cell).max(0) as usize);
            let mut f = Field::new(
                Kind::Text,
                x,
                row,
                cell * sample.len() as i32,
                9 * magnify,
                5 * magnify,
            );
            f.font = 'A';
            f.size = 9 * magnify;
            f.value = sample;
            self.fields.push(f);
        }
        row += 9 * magnify + spacing;
        // Negative text: white letters on black.
        let negative = 10.max(self.mm(2.0));
        let padding = 2.max(negative / 5);
        self.add(
            Kind::Box,
            x,
            row,
            w,
            negative + 2 * padding,
            negative + 2 * padding,
        );
        self.text(
            x + padding * 2,
            row + padding,
            negative,
            x + w - padding * 2,
            "NEGATYW 2mm 0O 1lI",
            Align::Left,
            true,
            false,
        );
        row += negative + 2 * padding;
        row - y
    }

    fn details(&mut self, x: i32, y: i32, w: i32) -> i32 {
        let mut tile = self.mm(5.0).max(self.mm(14.0).min(self.unit * 3));
        let gap = 2.max(self.mm(0.8));
        let caption = 10.max(self.mm(1.5));
        if w < tile {
            tile = w
        }
        if tile < self.mm(4.0) {
            return -1;
        }
        let names = [
            "H1-4", "V1-4", "1pkt", "2pkt", "Szar", "Kolo", "Skos", "Ostr",
        ];
        let per_row = 1.max((w + gap) / (tile + gap));
        let rows = (names.len() as i32 + per_row - 1) / per_row;
        let cell = tile + 2 + caption;
        if self.draw {
            for (i, name) in names.iter().enumerate() {
                let i = i as i32;
                let tx = x + (i % per_row) * (tile + gap);
                let ty = y + (i / per_row) * (cell + gap);
                self.tile(i, tx, ty, tile);
                self.text(
                    tx,
                    ty + tile + 2,
                    caption,
                    tx + tile,
                    name,
                    Align::Center,
                    false,
                    false,
                );
            }
        }
        rows * cell + (rows - 1) * gap
    }

    fn tile(&mut self, kind: i32, x: i32, y: i32, size: i32) {
        const BAYER: [i32; 16] = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
        match kind {
            0 | 1 => {
                // Lines 1, 2, 3 and 4 dots thick, across and along the feed direction.
                let step = size / 4;
                for t in 1..=4 {
                    let offset = (t - 1) * step + (step - t) / 2;
                    if kind == 0 {
                        self.add(Kind::Line, x, y + offset, size, t, t)
                    } else {
                        self.add(Kind::Line, x + offset, y, t, size, t)
                    }
                }
            }
            2 => self.graphic(x, y, size, size, &|px, py| (px + py) % 2 == 0),
            3 => self.graphic(x, y, size, size, &|px, py| (px / 2 + py / 2) % 2 == 0),
            4 => self.graphic(x, y, size, size, &|px, py| {
                BAYER[((py % 4) * 4 + px % 4) as usize] < 4 * (1 + 3 * px / size)
            }),
            5 => {
                // A circle inside a square: if it prints as an oval, X and Y scales differ.
                let thin = 1.max(self.mm(0.25));
                self.add(Kind::Frame, x, y, size, size, thin);
                let weight = 1.max(self.mm(0.3));
                self.add(Kind::Circle, x, y, size, size, weight);
                self.add(Kind::Line, x + size / 2, y, 1, size, 1);
                self.add(Kind::Line, x, y + size / 2, size, 1, 1);
            }
            6 => {
                let mut a = Field::new(Kind::Diagonal, x, y, size, size, 1);
                a.rising = true;
                self.push(a);
                self.push(Field::new(Kind::Diagonal, x, y, size, size, 2));
                let mut c = Field::new(Kind::Diagonal, x, y + size / 2, size, size / 2, 1);
                c.rising = true;
                self.push(c);
            }
            _ => {
                // One-dot lines with growing gaps: fades from black to white and shows sharpness.
                let mut position = x;
                let mut gap = 1;
                while position < x + size {
                    self.add(Kind::Line, position, y, 1, size, 1);
                    position += 1 + gap / 2;
                    gap += 1;
                }
            }
        }
    }

    fn logos(&mut self, x: i32, y: i32, w: i32) -> i32 {
        let gap = 2.max(self.mm(0.8));
        let caption = 10.max(self.mm(1.5));
        let mut sizes = vec![16.max(self.mm(4.0)), 32.max(self.mm(8.0))];
        if self.has(LOGO_LARGE) {
            let large = self
                .mm(40.0)
                .min((w - sizes[0] - sizes[1] - 2 * gap).min(self.mm(12.0).max(self.unit * 6)));
            if large >= sizes[1] * 5 / 4 {
                sizes.push(large)
            }
        }
        while sizes.iter().sum::<i32>() + (sizes.len() as i32 - 1) * gap > w && sizes.len() > 1 {
            sizes.pop();
        }
        if sizes[0] > w {
            return -1;
        }
        let tallest = *sizes.iter().max().unwrap();
        let mut left = x;
        for size in sizes {
            if self.draw {
                let pixel = logo_pixel(size);
                self.graphic(left, y + tallest - size, size, size, &pixel);
                let label = format!("{:.0}mm", size as f64 / self.d as f64);
                self.text(
                    left,
                    y + tallest + 2,
                    caption,
                    (left + size).max(left + 50),
                    &label,
                    Align::Left,
                    false,
                    false,
                );
            }
            left += size + gap;
        }
        tallest + 2 + caption
    }

    fn extra_codes(&mut self, x: i32, y: i32, w: i32) -> i32 {
        let gap = 2.max(self.mm(1.0));
        let caption = 10.max(self.mm(1.5));
        let qr_unit = 2.max(self.mm(0.25));
        let bar_unit = (0.16 * self.d as f64).ceil() as i32;
        let matrix = 2.max(self.mm(0.3));
        let mut items: Vec<[i32; 3]> = vec![];
        if self.o.qr {
            items.push([0, qr_unit * self.qr_modules, qr_unit * self.qr_modules])
        }
        if self.o.barcode {
            items.push([1, bar_unit * 88, self.mm(6.0)])
        }
        items.push([2, matrix * 12, matrix * 12]);
        if items.iter().any(|i| i[1] > w) {
            return -1;
        }
        // Rows of codes, wrapped to the column width; captions line up under the tallest code of each row.
        let mut rows: Vec<Vec<[i32; 3]>> = vec![vec![]];
        let mut used = 0;
        for item in items {
            if !rows.last().unwrap().is_empty() && used + item[1] > w {
                rows.push(vec![]);
                used = 0
            }
            rows.last_mut().unwrap().push(item);
            used += item[1] + gap;
        }
        let mut row = y;
        let code = self.o.code.clone();
        let payload = self.payload.clone();
        for line in rows {
            let tallest = line.iter().map(|i| i[2]).max().unwrap();
            let mut left = x;
            for item in line {
                let top = row + tallest - item[2];
                let name = match item[0] {
                    0 => {
                        self.qr(left, top, qr_unit, &payload);
                        format!("QR {}", self.millimetres(qr_unit))
                    }
                    1 => {
                        let mut f = Field::new(
                            Kind::Barcode,
                            left + 10 * bar_unit,
                            top,
                            68 * bar_unit,
                            item[2],
                            bar_unit,
                        );
                        f.size = item[2];
                        f.value = code.clone();
                        self.push(f);
                        format!("128 {}", self.millimetres(bar_unit))
                    }
                    _ => {
                        let mut f =
                            Field::new(Kind::DataMatrix, left, top, item[1], item[2], matrix);
                        f.value = code.clone();
                        self.push(f);
                        format!("DM {}", self.millimetres(matrix))
                    }
                };
                let right = left + item[1].max((name.len() as i32 * 10).min(w - (left - x)));
                self.text(
                    left,
                    row + tallest + 2,
                    caption,
                    right,
                    &name,
                    Align::Left,
                    false,
                    false,
                );
                left += item[1] + gap;
            }
            row += tallest + 2 + caption + gap;
        }
        row - gap - y
    }

    fn millimetres(&self, d: i32) -> String {
        format!("{:.2}mm", d as f64 / self.d as f64)
    }

    // ------------------------------------------------------------ primitives

    fn qr(&mut self, x: i32, y: i32, unit: i32, value: &str) {
        let side = unit * self.qr_modules;
        let mut f = Field::new(Kind::Qr, x, y, side, side, unit);
        f.value = value.to_owned();
        self.push(f);
    }

    /// Code 128 (subset C, 6 digits: 68 modules plus 10 quiet modules each side) with its digits below.
    fn barcode(&mut self, x: i32, y: i32, unit: i32, bars: i32, digits: i32) {
        let code = self.o.code.clone();
        let mut f = Field::new(Kind::Barcode, x + 10 * unit, y, 68 * unit, bars, unit);
        f.size = bars;
        f.value = code.clone();
        self.push(f);
        self.text(
            x,
            y + bars + 2.max(unit),
            digits,
            x + 88 * unit,
            &code,
            Align::Center,
            false,
            false,
        );
    }

    fn graphic(&mut self, x: i32, y: i32, w: i32, h: i32, black: &dyn Fn(i32, i32) -> bool) {
        if !self.draw || w <= 0 || h <= 0 {
            return;
        }
        let (bits, row_bytes) = pack(w, h, black);
        let mut f = Field::new(Kind::Graphic, x, y, w, h, 0);
        f.bitmap = bits;
        f.row_bytes = row_bytes;
        self.fields.push(f);
    }

    /// Squeezes the text into the room; returns its left edge, or None when nothing fits.
    #[allow(clippy::too_many_arguments)]
    fn text(
        &mut self,
        x: i32,
        y: i32,
        size: i32,
        right: i32,
        value: &str,
        align: Align,
        reverse: bool,
        bold: bool,
    ) -> Option<i32> {
        let room = right - x;
        if room < 10 || value.is_empty() {
            return None;
        }
        let text = limit(&ascii(value), (room / 10) as usize);
        if text.is_empty() {
            return None;
        }
        let glyph = 10.max((size * 2 / 3).min(room / text.len() as i32));
        let occupied = glyph * text.len() as i32;
        let left = match align {
            Align::Center => x + (room - occupied) / 2,
            Align::Right => right - occupied,
            Align::Left => x,
        };
        let mut f = Field::new(Kind::Text, left, y, occupied, size, glyph);
        f.size = size;
        f.value = text;
        f.reverse = reverse;
        f.bold = bold;
        self.push(f);
        Some(left)
    }

    /// Text at its natural width, cut to the room instead of squeezed. -1 when not even one word fits.
    fn fixed_text(&mut self, x: i32, y: i32, size: i32, room: i32, value: &str) -> i32 {
        let glyph = 10.max(size * 2 / 3);
        let fits = room / glyph;
        if fits < 6 {
            return -1;
        }
        if self.draw {
            let text = limit(&ascii(value), fits as usize).trim_end().to_owned();
            let mut f = Field::new(Kind::Text, x, y, glyph * text.len() as i32, size, glyph);
            f.size = size;
            f.value = text;
            self.fields.push(f);
        }
        size
    }

    fn add(&mut self, kind: Kind, x: i32, y: i32, w: i32, h: i32, unit: i32) {
        self.push(Field::new(kind, x, y, w, h, unit))
    }
    fn push(&mut self, f: Field) {
        if self.draw {
            self.fields.push(f)
        }
    }
}

// ------------------------------------------------------------------ logo and bitmaps

/// The IT HARDWARE emblem (the app icon) drawn from its proportions, sharp at any size.
fn logo_pixel(size: i32) -> impl Fn(i32, i32) -> bool {
    const BARS: [[f64; 2]; 7] = [
        [0.25, 0.297],
        [0.328, 0.359],
        [0.391, 0.469],
        [0.5, 0.531],
        [0.570, 0.617],
        [0.656, 0.680],
        [0.711, 0.75],
    ];
    move |px, py| {
        let x = (px as f64 + 0.5) / size as f64;
        let y = (py as f64 + 0.5) / size as f64;
        let cx = 0f64.max((0.1 - x).max(x - 0.9));
        let cy = 0f64.max((0.1 - y).max(y - 0.9));
        if !(0.04..=0.96).contains(&x)
            || !(0.04..=0.96).contains(&y)
            || cx * cx + cy * cy > 0.06 * 0.06
        {
            return false;
        }
        let outer = (0.164..=0.844).contains(&x) && (0.18..=0.828).contains(&y);
        let inner = (0.199..=0.809).contains(&x) && (0.215..=0.793).contains(&y);
        if outer && !inner {
            return false;
        }
        if (0.3125..=0.594).contains(&y) && BARS.iter().any(|b| x >= b[0] && x <= b[1]) {
            return false;
        }
        if (0.664..=0.703).contains(&y) && (0.305..=0.703).contains(&x) {
            return false;
        }
        true
    }
}

fn pack(w: i32, h: i32, black: &dyn Fn(i32, i32) -> bool) -> (Vec<u8>, usize) {
    let row_bytes = ((w + 7) / 8) as usize;
    let mut bits = vec![0u8; row_bytes * h as usize];
    for y in 0..h {
        for x in 0..w {
            if black(x, y) {
                bits[y as usize * row_bytes + (x / 8) as usize] |= 0x80 >> (x % 8)
            }
        }
    }
    (bits, row_bytes)
}

pub fn pixel(f: &Field, x: i32, y: i32) -> bool {
    f.bitmap[y as usize * f.row_bytes + (x / 8) as usize] & (0x80 >> (x % 8)) != 0
}

/// Turns a layout composed in landscape space 90° clockwise onto a label of the given size.
fn rotate(content: Layout, width: i32, height: i32) -> Layout {
    let mut layout = Layout {
        width,
        height,
        dpm: content.dpm,
        dimensions: content.dimensions.clone(),
        scale_x: content.scale_x,
        scale_y: content.scale_y,
        rotated: true,
        omitted: content.omitted.clone(),
        fields: vec![],
    };
    for f in &content.fields {
        let mut r = f.clone();
        r.x = width - f.y - f.h;
        r.y = f.x;
        r.w = f.h;
        r.h = f.w;
        r.rotated = matches!(f.kind, Kind::Text | Kind::Barcode);
        r.rising = !f.rising;
        if f.kind == Kind::Graphic {
            let (bits, row_bytes) = pack(r.w, r.h, &|x, y| pixel(f, y, f.h - 1 - x));
            r.bitmap = bits;
            r.row_bytes = row_bytes;
        }
        layout.fields.push(r);
    }
    layout
}

/// Composes the label: the richest layout that fits, turned 90° when that clearly helps (or when asked).
pub fn create(o: &Options) -> Result<Layout, String> {
    o.validate()?;
    let width = dots(o.width, o.dpm);
    let height = dots(o.height, o.dpm);
    // Auto keeps text along the longer side: only labels taller than wide are tried turned.
    let directions: &[bool] = match o.orientation {
        Orientation::Landscape => &[false],
        Orientation::Portrait => &[true],
        Orientation::Auto => {
            if height > width {
                &[false, true]
            } else {
                &[false]
            }
        }
    };
    let mut best: Option<Composer> = None;
    for &rotated in directions {
        let (w, h) = if rotated {
            (height, width)
        } else {
            (width, height)
        };
        let mut c = Composer::new(o, w, h, rotated);
        if !c.fit() {
            continue;
        }
        // Turning the text needs a clear gain: more sections, or text at least 15% larger.
        let better = match &best {
            None => true,
            Some(b) => c.level < b.level || (c.level == b.level && c.unit * 100 > b.unit * 115),
        };
        if better {
            best = Some(c)
        }
    }
    let best = best.ok_or(
        "Wybrane elementy nie mieszczą się na etykiecie. Zwiększ format lub odznacz jeden z kodów.",
    )?;
    let content = best.finish();
    Ok(if content.rotated {
        rotate(content, width, height)
    } else {
        content
    })
}

impl Layout {
    pub fn to_zpl(&self) -> String {
        let mut zpl = String::from("^XA\r\n");
        // ^BY keeps its bar height until the printer restarts, and on Zebra firmware that height also pushes every
        // ^BQ QR code down by the same number of dots (Zebra article 000015142), so the label starts from the
        // factory default. No ^PW/^LL: the printer would keep them and later labels from other programs would shrink.
        zpl.push_str("^BY2,3,10\r\n");
        for f in &self.fields {
            let (mut x, mut y) = (f.x, f.y);
            if f.kind == Kind::Qr {
                x += 4 * f.unit;
                y += 4 * f.unit
            }
            if f.kind == Kind::DataMatrix {
                x += f.unit;
                y += f.unit
            }
            zpl += &format!("^FO{x},{y}");
            let turn = if f.rotated { 'R' } else { 'N' };
            match f.kind {
                Kind::Frame | Kind::Line => zpl += &format!("^GB{},{},{},B", f.w, f.h, f.unit),
                Kind::Box => zpl += &format!("^GB{},{},{},B", f.w, f.h, f.w.min(f.h)),
                Kind::Circle => zpl += &format!("^GC{},{},B", f.w.min(f.h), f.unit),
                Kind::Diagonal => {
                    zpl += &format!(
                        "^GD{},{},{},B,{}",
                        f.w,
                        f.h,
                        f.unit,
                        if f.rising { 'R' } else { 'L' }
                    )
                }
                Kind::Graphic => {
                    zpl += &format!(
                        "^GFA,{0},{0},{1},{2}",
                        f.bitmap.len(),
                        f.row_bytes,
                        compress(&f.bitmap, f.row_bytes)
                    )
                }
                Kind::Text => {
                    if f.reverse {
                        zpl += "^FR"
                    }
                    zpl += &format!(
                        "^A{}{},{},{}^FH_^FD{}",
                        f.font,
                        turn,
                        f.size,
                        f.unit,
                        hex(&f.value)
                    );
                }
                Kind::Qr => zpl += &format!("^BQN,2,{}^FH_^FDMA,{}", f.unit, hex(&f.value)),
                Kind::DataMatrix => zpl += &format!("^BXN,{},200^FD{}", f.unit, f.value),
                Kind::Barcode => {
                    zpl += &format!("^BY{}^BC{},{},N,N,N^FD>;{}", f.unit, turn, f.size, f.value)
                }
            }
            zpl += "^FS\r\n";
        }
        zpl += "^PQ1^XZ\r\n";
        zpl
    }

    /// Fields for the on-screen preview; graphics as hex rows.
    pub fn to_json(&self) -> V {
        let fields: Vec<V> = self.fields.iter().map(|f| {
            let mut v = json!({"t":format!("{:?}",f.kind),"x":f.x,"y":f.y,"w":f.w,"h":f.h,"u":f.unit,"s":f.size});
            if !f.value.is_empty() { v["v"] = json!(f.value) }
            if f.reverse { v["rev"] = json!(true) }
            if f.bold { v["bold"] = json!(true) }
            if f.rotated { v["rot"] = json!(true) }
            if f.font != '0' { v["font"] = json!(f.font.to_string()) }
            if f.kind == Kind::Diagonal { v["rise"] = json!(f.rising) }
            if f.kind == Kind::Qr && f.unit > 0 {
                if let Some(m) = qr_matrix(&f.value, f.w / f.unit - 8) { v["m"] = json!(m) }
            }
            if f.kind == Kind::Graphic {
                v["rb"] = json!(f.row_bytes);
                v["bits"] = json!(f.bitmap.iter().map(|b| format!("{b:02X}")).collect::<String>());
            }
            v
        }).collect();
        json!({"width":self.width,"height":self.height,"dpm":self.dpm,"rotated":self.rotated,"omitted":self.omitted,
            "scaleX":self.scale_x,"scaleY":self.scale_y,"dimensions":self.dimensions,"fields":fields})
    }
}

/// Real QR modules for the preview, so it can be scanned from the screen: byte mode, error correction M,
/// the same version the layout reserved (`^FDMA,`). The printer may pick another mask, so dots can differ
/// while the content is the same.
pub fn qr_matrix(value: &str, size: i32) -> Option<String> {
    if size < 21 || (size - 17) % 4 != 0 {
        return None;
    }
    let mut bits = qrcode::bits::Bits::new(qrcode::Version::Normal(((size - 17) / 4) as i16));
    bits.push_byte_data(value.as_bytes()).ok()?;
    bits.push_terminator(qrcode::EcLevel::M).ok()?;
    let code = qrcode::QrCode::with_bits(bits, qrcode::EcLevel::M).ok()?;
    Some(
        code.to_colors()
            .iter()
            .map(|c| if *c == qrcode::Color::Dark { '1' } else { '0' })
            .collect(),
    )
}

/// ZPL ASCII compression for ^GF: repeat counts (G–Y = 1–19, g–z = 20–400), ',' fills the rest of the row
/// with zeros and ':' repeats the previous row.
pub fn compress(bits: &[u8], row_bytes: usize) -> String {
    let mut result = String::new();
    let mut previous: Option<String> = None;
    for chunk in bits.chunks(row_bytes) {
        let row: String = chunk.iter().map(|b| format!("{b:02X}")).collect();
        if previous.as_deref() == Some(row.as_str()) {
            result.push(':');
            continue;
        }
        let body = row.trim_end_matches('0');
        let chars: Vec<char> = body.chars().collect();
        let mut i = 0;
        while i < chars.len() {
            let mut j = i;
            while j < chars.len() && chars[j] == chars[i] {
                j += 1
            }
            if j - i > 1 {
                result += &repeat_count(j - i)
            }
            result.push(chars[i]);
            i = j;
        }
        if body.len() < row.len() {
            result.push(',')
        }
        previous = Some(row);
    }
    result
}

fn repeat_count(mut count: usize) -> String {
    let mut text = String::new();
    while count > 400 {
        text.push('z');
        count -= 400
    }
    if count >= 20 {
        text.push((b'g' + (count / 20 - 1) as u8) as char);
        count %= 20
    }
    if count > 0 {
        text.push((b'G' + (count - 1) as u8) as char)
    }
    text
}

fn num(v: f64) -> String {
    let s = format!("{v:.2}");
    s.trim_end_matches('0').trim_end_matches('.').to_owned()
}

fn limit(text: &str, length: usize) -> String {
    text.chars().take(length).collect()
}

/// Printable ASCII only; Polish letters lose their diacritics.
pub fn ascii(text: &str) -> String {
    text.chars()
        .filter_map(|c| {
            let c = match c {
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
                'ä' => 'a',
                'ö' => 'o',
                'ü' => 'u',
                'Ä' => 'A',
                'Ö' => 'O',
                'Ü' => 'U',
                'é' => 'e',
                'è' => 'e',
                'á' => 'a',
                'í' => 'i',
                'ú' => 'u',
                other => other,
            };
            (' '..='~').contains(&c).then_some(c)
        })
        .collect()
}

/// ^FH_ escapes for the characters ZPL would treat as commands.
fn hex(text: &str) -> String {
    text.chars()
        .map(|c| {
            if matches!(c, '^' | '~' | '_' | '\\') {
                format!("_{:02X}", c as u32)
            } else {
                c.to_string()
            }
        })
        .collect()
}

// ------------------------------------------------------------------ tests

#[cfg(test)]
mod tests {
    use super::*;

    fn inside(l: &Layout) -> Result<(), String> {
        for f in &l.fields {
            let (mut x, mut y, mut w, mut h) = (f.x, f.y, f.w, f.h);
            if f.kind == Kind::Qr {
                x += 4 * f.unit;
                y += 4 * f.unit;
                w -= 8 * f.unit;
                h -= 8 * f.unit
            }
            if x < 0 || y < 0 || x + w > l.width || y + h > l.height {
                return Err(format!(
                    "{:?} {} poza etykietą {}x{}: {},{} {}x{}",
                    f.kind, f.value, l.width, l.height, x, y, w, h
                ));
            }
        }
        Ok(())
    }

    #[test]
    fn keeps_every_field_on_the_label() {
        let mut checked = 0;
        for &(w, h) in &[
            (100.0, 50.0),
            (60.0, 30.0),
            (40.0, 25.0),
            (100.0, 150.0),
            (102.0, 76.0),
            (57.0, 32.0),
            (22.0, 60.0),
            (25.0, 76.0),
            (76.0, 51.0),
            (104.0, 210.0),
            (50.0, 25.0),
            (30.0, 15.0),
            (98.88, 152.0),
            (210.0, 297.0),
        ] {
            for dpm in [6, 8, 12, 24] {
                for orientation in [
                    Orientation::Auto,
                    Orientation::Landscape,
                    Orientation::Portrait,
                ] {
                    for (qr, barcode) in
                        [(true, true), (true, false), (false, true), (false, false)]
                    {
                        for large in [false, true] {
                            let mut o = Options::sample(w, h, dpm);
                            o.orientation = orientation;
                            o.qr = qr;
                            o.barcode = barcode;
                            o.large = large;
                            if let Ok(l) = create(&o) {
                                inside(&l).unwrap_or_else(|e| {
                                    panic!("{w}x{h}@{dpm} {orientation:?}: {e}")
                                });
                                assert!(!l.to_zpl().is_empty());
                                checked += 1;
                            }
                        }
                    }
                }
            }
        }
        assert!(checked > 1000, "{checked}");
    }

    #[test]
    fn large_label_has_every_section() {
        let l = create(&Options::sample(100.0, 150.0, 8)).unwrap();
        assert!(l.omitted.is_empty(), "{:?}", l.omitted);
        let kinds: Vec<Kind> = l.fields.iter().map(|f| f.kind).collect();
        for k in [
            Kind::Qr,
            Kind::Barcode,
            Kind::DataMatrix,
            Kind::Circle,
            Kind::Diagonal,
            Kind::Graphic,
        ] {
            assert!(kinds.contains(&k), "{k:?}")
        }
        let zpl = l.to_zpl();
        assert!(
            zpl.contains("TEST GLOWICY")
                && zpl.contains("FONT A")
                && zpl.contains("NEGATYW")
                && zpl.contains("IT HARDWARE")
        );
        assert_eq!(zpl.matches("^BQN").count(), 2);
        assert_eq!(zpl.matches("^BC").count(), 2);
    }

    #[test]
    fn zpl_resets_barcode_height_and_keeps_format() {
        let zpl = create(&Options::sample(98.88, 152.0, 8)).unwrap().to_zpl();
        assert!(zpl.starts_with("^XA\r\n^BY2,3,10\r\n"));
        assert!(zpl.find("^BY2,3,10").unwrap() < zpl.find("^BQN").unwrap());
        assert!(!zpl.contains("^PW") && !zpl.contains("^LL"));
        // Code 128 carries its height in ^BC; no later ^BY sets a height.
        for part in zpl.split("^BY").skip(2) {
            assert!(
                part.split('^').next().unwrap().find(',').is_none(),
                "{part}"
            )
        }
        assert!(zpl.contains("^FD>;482913"));
    }

    #[test]
    fn small_label_keeps_codes_and_drops_extras() {
        let l = create(&Options::sample(40.0, 25.0, 8)).unwrap();
        let kinds: Vec<Kind> = l.fields.iter().map(|f| f.kind).collect();
        assert!(kinds.contains(&Kind::Qr) && kinds.contains(&Kind::Barcode));
        assert!(!l.omitted.is_empty());
        let mut o = Options::sample(25.0, 18.0, 8);
        o.qr = true;
        assert!(create(&o).is_err());
    }

    #[test]
    fn info_lines_are_never_cut() {
        let mut o = Options::sample(60.0, 30.0, 8);
        o.name = "Bardzo długa nazwa drukarki w magazynie wysokiego składowania".into();
        let l = create(&o).unwrap();
        let texts: Vec<&str> = l
            .fields
            .iter()
            .filter(|f| f.kind == Kind::Text)
            .map(|f| f.value.as_str())
            .collect();
        assert!(
            texts
                .iter()
                .any(|t| *t == "IP 10.0.0.5" || *t == "10.0.0.5"),
            "{texts:?}"
        );
        assert!(texts.iter().all(|t| !t.contains('ł')));
    }

    #[test]
    fn portrait_turns_content() {
        let mut o = Options::sample(60.0, 100.0, 8);
        o.orientation = Orientation::Portrait;
        let l = create(&o).unwrap();
        assert!(l.rotated && l.width == 480 && l.height == 800);
        assert!(l
            .fields
            .iter()
            .filter(|f| f.kind == Kind::Text)
            .all(|f| f.rotated));
        assert!(l.to_zpl().contains("^A0R"));
        inside(&l).unwrap();
    }

    #[test]
    fn auto_turns_narrow_tall_labels_only() {
        assert!(!create(&Options::sample(100.0, 50.0, 8)).unwrap().rotated);
        assert!(create(&Options::sample(22.0, 60.0, 8)).unwrap().rotated);
        let mut o = Options::sample(22.0, 60.0, 8);
        o.orientation = Orientation::Landscape;
        assert!(create(&o).is_err());
    }

    #[test]
    fn compress_round_trips() {
        fn expand(data: &str, row_bytes: usize) -> Vec<u8> {
            let mut out = String::new();
            let mut row = String::new();
            let mut last = String::new();
            let mut count = 0usize;
            for c in data.chars() {
                match c {
                    'G'..='Y' => count += c as usize - 'G' as usize + 1,
                    'g'..='z' => count += (c as usize - 'g' as usize + 1) * 20,
                    ',' => {
                        while row.len() < row_bytes * 2 {
                            row.push('0')
                        }
                    }
                    ':' => row = last.clone(),
                    _ => {
                        for _ in 0..count.max(1) {
                            row.push(c)
                        }
                        count = 0
                    }
                }
                if row.len() >= row_bytes * 2 {
                    out += &row;
                    last = row.clone();
                    row.clear()
                }
            }
            (0..out.len())
                .step_by(2)
                .map(|i| u8::from_str_radix(&out[i..i + 2], 16).unwrap())
                .collect()
        }
        let (bits, rb2) = pack(203, 37, &|x, y| (x / 3 + y) % 5 == 0 || y == 4);
        assert_eq!(expand(&compress(&bits, rb2), rb2), bits);
        let (logo, rb3) = pack(64, 64, &logo_pixel(64));
        assert_eq!(expand(&compress(&logo, rb3), rb3), logo);
        assert_eq!(repeat_count(401), "zG");
        assert_eq!(repeat_count(45), "hK");
    }

    #[test]
    fn escapes_and_ascii() {
        let mut o = Options::sample(100.0, 60.0, 8);
        o.name = "A^XZ~JR_B Łódź".into();
        let zpl = create(&o).unwrap().to_zpl();
        assert!(zpl.contains("A_5EXZ_7EJR_5FB Lodz"), "{zpl}");
        assert_eq!(zpl.matches("^XZ").count(), 1);
        assert_eq!(dpi(12), 300);
        assert!(Options {
            code: "12AB".into(),
            ..Options::sample(60.0, 30.0, 8)
        }
        .validate()
        .is_err());
    }
}

#[test]
fn preview_qr_is_real() {
    let m = qr_matrix("482913 10.20.0.41 Magazyn A", 33).unwrap();
    assert_eq!(m.len(), 33 * 33);
    // Finder pattern corners: dark outer ring, light separator.
    let at = |r: usize, c: usize| m.as_bytes()[r * 33 + c] == b'1';
    assert!(at(0, 0) && at(0, 6) && at(6, 0) && !at(1, 1) && at(3, 3) && !at(7, 7));
    assert!(at(0, 32) && at(32, 0));
    assert!(qr_matrix("x", 30).is_none());
    // Too much data for the reserved version.
    assert!(qr_matrix(&"x".repeat(60), 21).is_none());
    let o = Options::sample(100.0, 50.0, 8);
    let json = create(&o).unwrap().to_json();
    let qr = json["fields"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["t"] == "Qr")
        .unwrap();
    let side = (qr["w"].as_i64().unwrap() / qr["u"].as_i64().unwrap() - 8) as usize;
    assert_eq!(qr["m"].as_str().unwrap().len(), side * side);
}
