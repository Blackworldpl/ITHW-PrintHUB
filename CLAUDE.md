# Zasady pracy nad PrintHUB

Dotyczą każdego modelu AI i narzędzia, które zmienia ten kod. Pozostali współpracownicy mogą korzystać z tych samych reguł.

## 1. Każda zmiana to nowa wersja

Zmiana w kodzie, interfejsie, instalatorze albo CI jest wydawana jako **nowa wersja** (`v1.05`, `v1.06`, ... `v1.10`):

1. Podnieś wersję w `Cargo.toml` i `tauri.conf.json` (muszą być identyczne). Numer wydania to druga liczba: `1.9.0` → `v1.09`, `1.10.0` → `v1.10`. Poprawka bez nowej funkcji też podnosi numer.
2. Dopisz na górze `CHANGELOG.md` sekcję `## v1.09 · RRRR-MM-DD` z krótkim opisem po polsku, co się zmieniło. Ten tekst trafia do opisu wydania.
3. Uruchom lokalnie sprawdzenia (punkt 4), zatwierdź zmiany i wypchnij na `main`.
4. CI (`.github/workflows/build.yml`) sam zbuduje program, uruchomi testy i opublikuje wydanie z instalatorem i sumą SHA-256. **Nie twórz wydań ani tagów ręcznie.**
5. Sprawdź, że CI jest zielone i wydanie `vX.YY` pojawiło się w Releases. Jeśli CI jest czerwone, napraw przyczynę w następnej wersji (nie ma rozbijania wydań i nie nadpisuje się istniejących).

Dokumentację (README) i komentarze też zmienia się razem z wersją, jeśli zmieniają zachowanie programu opisane użytkownikowi.

## 2. Prywatność: co wolno trzymać w repozytorium

Repozytorium jest publiczne. Tożsamość produktu to tylko: **IT HARDWARE** i **by Bartosz Giszczyńsky** (pisownia jak w stopce programu). Nigdy nie wpisuj do kodu, dokumentacji, komunikatów commitów, testów, nazw plików ani opisów wydań:

- tokenów, kluczy, haseł, certyfikatów, webhooków, adresów prywatnych usług, zmiennych środowiskowych z wartościami,
- adresów e-mail, numerów telefonu, nazwisk innych osób, nazw firm, klientów i miejsc pracy, nazw hostów i domen wewnętrznych, ścieżek z nazwą konta użytkownika,
- rzeczywistych adresów IP, nazw i numerów seryjnych drukarek spoza danych przykładowych,
- odnośników do rozmów, sesji, zgłoszeń i narzędzi, w których powstawała zmiana.

Dane przykładowe i testowe używają adresów z zakresów dokumentacyjnych (`192.0.2.x`, `198.51.100.x`, `203.0.113.x`) albo wymyślonych `10.20.0.x` i ogólnych nazw (`Magazyn`, `Drukarka 1`). Aktualizator nie używa tokenów: pobiera publiczne wydania bez logowania. Podpisywanie EXE korzysta wyłącznie z sekretów repozytorium GitHub (`SIGN_PFX_BASE64`, `SIGN_PFX_PASSWORD`), które nigdy nie trafiają do plików.

Nie dodawaj w opisie commitu informacji o osobie ani o środowisku pracy. Wystarczy krótki opis zmiany po polsku.

## 3. Nazwa i wygląd

Program, pliki, instalator, skróty, okna i dokumentacja używają wyłącznie nazwy **PrintHUB** i logo z `ui/brand/` (pomarańcz `#FF8F00`, czerń `#0A0A0A`). Nie wprowadzaj innych nazw produktu. Wyjątek to kod migracji danych (`src/storage.rs`, `src/main.rs`) i instalator (`setup.iss`), które znają dawne nazwy folderów i wpisów, żeby poprawnie przenieść dane i usunąć stare instalacje.

## 4. Sprawdzenia przed wypchnięciem

```bash
node tests/ui.cjs
cargo fmt --check
cargo clippy --release --locked --all-targets -- -D clippy::correctness -D clippy::suspicious
cargo test --release --locked
```

Pełny program (Tauri/WebView2) buduje się tylko na Windows. Na innych systemach uruchom to, co się da (testy interfejsu, `cargo fmt`, testy logiki), a resztę zostaw CI i powiedz wprost, czego nie dało się sprawdzić. Nic nie było testowane na prawdziwej drukarce, dopóki ktoś tego nie zrobi: nie opisuj niesprawdzonych rzeczy jako działających.

## 5. Styl

- Komunikaty dla użytkownika po polsku, zwykłym językiem, bez żargonu i bez kodów błędów bez wyjaśnienia.
- Operacje na wielu drukarkach muszą mieć anulowanie, limit równoległości i potwierdzenie groźnych komend.
- Każde ustawienie wysłane do drukarki jest potem odczytywane i potwierdzane (✓/✗) z wartością zapisaną przez drukarkę.
- Zmiany formatu `desktop.json` muszą zachować możliwość wczytania starych danych.
