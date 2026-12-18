//! Wersja konsolowa PrintHUB (PrintHUB-CLI.exe): te same dane i operacje co aplikacja, bez okna.
use std::io::Write;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut out = std::io::stdout().lock();
    let code = printhub::cli::run(&args, &mut out);
    let _ = out.flush();
    std::process::exit(code);
}
