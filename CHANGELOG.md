# Historia zmian PrintHUB

Każda zmiana w kodzie to nowa wersja. Nagłówek sekcji ma postać `## v1.08 · data` i musi się zgadzać z wersją w `Cargo.toml` (1.8.0 to v1.08). Treść sekcji trafia do opisu wydania na GitHub.

## v1.08 · 2026-12-17

Nowe repozytorium, jedna nazwa i aktualizacje bez tokenu.

- Program nazywa się wyłącznie **PrintHUB**: plik `PrintHUB.exe`, instalator `PrintHUB-Setup-x64.exe`, dane w `%LOCALAPPDATA%\ITHW\PrintHUB`.
- Aktualizacje pobierają się z publicznych wydań na GitHub. Nie trzeba już tokenu ani konta, a stopka w menu pokazuje tylko IT HARDWARE i autora.
- Numery wersji mają postać `1.08`, `1.09`, `1.10`. CI samo tworzy wydanie przy każdym wypchnięciu na `main` i pilnuje, żeby wersja w `Cargo.toml`, `tauri.conf.json` i tej liście się zgadzała.
- Instalator sam usuwa poprzednią instalację programu pod dawną nazwą, a przy pierwszym uruchomieniu dane z poprzednich wersji są kopiowane do nowego folderu. Stare pliki zostają nietknięte.
- Zmiana identyfikatora aplikacji resetuje jednorazowo ustawienia zapisywane w przeglądarce (dźwięki, motyw, częstotliwość sprawdzania). Ewidencja i szablony zostają.
- Dodane pliki `CLAUDE.md` i `AGENTS.md` z regułami dla narzędzi AI: wersja przy każdej zmianie, brak danych osobistych i sekretów w repozytorium.
