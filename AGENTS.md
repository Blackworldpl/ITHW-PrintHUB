# Instrukcje dla agentów AI

Wszystkie zasady pracy nad tym repozytorium są w pliku [CLAUDE.md](CLAUDE.md) i obowiązują każde narzędzie AI. Najważniejsze:

1. **Każda zmiana to nowa wersja** (`v1.05`, `v1.06`, ...): podnieś wersję w `Cargo.toml` i `tauri.conf.json`, dopisz sekcję w `CHANGELOG.md`, wypchnij na `main`. CI samo publikuje wydanie.
2. **Żadnych danych osobistych, sekretów, tokenów, kluczy ani informacji o miejscu pracy** w repozytorium. Jedyne dane o tożsamości produktu to: IT HARDWARE i by Bartosz Giszczyńsky.
3. Nazwa produktu: tylko **PrintHUB**.
