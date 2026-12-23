# Historia zmian PrintHUB

Każda zmiana w kodzie to nowa wersja. Nagłówek sekcji ma postać `## v1.08 · data` i musi się zgadzać z wersją w `Cargo.toml` (1.8.0 to v1.08). Treść sekcji trafia do opisu wydania na GitHub.

## v1.16 · 2026-12-23

- Osobne aktualizacje widoków i funkcji interfejsu bez ponownej instalacji PrintHUB.
- Sprawdzanie zgodności pakietu i sumy SHA-256. Zmiany wchodzą po ponownym uruchomieniu.
- Możliwość cofnięcia edycji i powrót do poprzedniego interfejsu po nieudanym pierwszym starcie.

## v1.15 · 2026-12-18

Etykieta drukarki jednym przyciskiem.

- **Nowy przycisk „Etykieta drukarki”** w karcie drukarki i na stronie Etykiety (dla zaznaczonych drukarek). Etykieta ma u góry lokalizację i model (np. ZEBRA ZT231), na środku nazwę drukarki i pod nią duży kod Code 128 z nazwą, niżej adres IP i numer seryjny, a na dole „POWERED BY IT HARDWARE”.
- **Dane z drukarki:** nazwa (`device.friendly_name`, a gdy jej brak, nazwa z ewidencji), model z identyfikacji, numer seryjny (`device.unique_id`) i adres (`ip.addr`, a gdy drukarka go nie poda, adres z ewidencji). Gdy numer seryjny nie zgadza się z ewidencją, program nic nie drukuje.
- **Lokalizacja:** drukarka jej nie zna, więc program pyta o nią tylko wtedy, gdy wpis jej nie ma, i zapisuje ją w ewidencji. Nowe pole „Lokalizacja” jest w edycji wpisu, w karcie drukarki, w wyszukiwaniu i w imporcie CSV (kolumna `lokalizacja` albo `location`). Przy wielu drukarkach „Uzupełnij puste” wpisuje jedną lokalizację wszystkim bez niej.
- **Gdzie drukować:** każda drukarka swoją etykietę (z limitem równoległości i anulowaniem jak inne operacje) albo wszystkie etykiety na jednej wybranej drukarce, do 200 naraz. Drukarka, której nie udało się odczytać, jest pomijana i wymieniona w podsumowaniu.
- **Dopasowanie do formatu:** układ 100 × 50 mm jest skalowany do szerokości i długości etykiety ustawionej w drukarce, która drukuje, więc działa też przy 300 i 600 dpi. Za długie teksty dostają mniejszą czcionkę. Etykieta nie zmienia ustawień drukarki (bez `^PW`, `^LL`, `^LH`). Nazwa ze znakami spoza ASCII (np. polskimi) drukuje się bez kodu kreskowego, bo Code 128 ich nie obsługuje, a wynik o tym mówi.
- Karta drukarki ma teraz duże przyciski w trzech kolumnach.

Nie było sprawdzane na prawdziwej drukarce ani na Windows. Testy obejmują generator etykiety, odczyt i wydruk na atrapie drukarki sieciowej oraz okno w testach interfejsu. Wygląd wydruku (szerokość czcionki A0 jest szacowana) trzeba potwierdzić na pierwszej etykiecie.

## v1.14 · 2026-12-18

Diagnostyka USB pokazuje, dlaczego drukarka milczy, i podpowiada, co zrobić.

- **Raport z prawdziwej ZT231 pokazał, gdzie leży problem:** Windows widzi drukarkę, połączenie się otwiera i polecenia wychodzą, ale odpowiedź nie wraca. Sam odczyt po stronie PrintHUB wygląda poprawnie, więc podejrzenie pada na sterownik ZDesigner z włączoną obsługą dwukierunkową, który odpytuje drukarkę sam i zabiera jej odpowiedzi. Ta wersja ma to rozstrzygnąć na danych, a nie zgadywać.
- **Kolejki Windows w raporcie:** przy każdej kolejce widać teraz, czy ma włączoną obsługę dwukierunkową, czy jest offline, oraz czy wiele kolejek siedzi na jednym porcie.
- **Próba odczytu przez kolejkę Windows** (tylko w diagnostyce): dla kolejek tego samego modelu program wysyła `~HI` jako zadanie RAW i próbuje odczytać odpowiedź na dwa sposoby, w trakcie zadania i po jego zakończeniu. Wynik jest w raporcie. Dzięki temu będzie wiadomo, czy ta droga w ogóle działa, zanim zostanie użyta do konfiguracji. Zadanie `~HI` niczego nie drukuje.
- **Trzecia próba bezpośrednia:** oprócz `~HI` i `~HS` program pyta o numer seryjny poleceniem SGD (`device.unique_id`).
- **Wskazówki prostym językiem** w raporcie: które kolejki mają obsługę dwukierunkową i jak ją wyłączyć (Właściwości drukarki, Porty), że model ma zbędne kopie kolejek, oraz gdy odpowiedź przychodzi przez kolejkę.
- **Nie zmieniono sposobu łączenia z drukarką.** Konfiguracja przez USB i most nadal używają połączenia bezpośredniego. Odczyt przez kolejkę wejdzie do programu dopiero wtedy, gdy raport z prawdziwej drukarki pokaże, że działa. Odczyt przez kolejkę nie był sprawdzany na prawdziwym sprzęcie.

## v1.13 · 2026-12-18

Automatyzacja, tryb operatora, wiersz poleceń i plan hali.

- **Folder obserwowany** (strona Automatyzacja): plik `.zpl`, `.prn` albo `.txt` wrzucony do wskazanego folderu jest drukowany na wybranej drukarce. Potem trafia do podfolderu `gotowe`, a przy błędzie do `bledy`. Plik jest brany po 1,5 s od ostatniej zmiany (żeby nie złapać pliku w trakcie kopiowania), maksymalnie 1 MB. Plik, który nie jest poprawnym ZPL, ląduje w `bledy` od razu. Gdy drukarka nie odpowiada, plik zostaje na miejscu i jest ponawiany, a po trzech nieudanych próbach trafia do `bledy`. Działa przy otwartej aplikacji.
- **Most USB do sieci:** drukarka na USB tego komputera jest dostępna w sieci jak zwykła drukarka na surowym TCP. Dane trafiają do drukarki, a jej odpowiedzi (np. status `~HS`) wracają do klienta. Domyślnie most słucha tylko na tym komputerze. Dostęp z sieci wymaga listy dozwolonych adresów (adres, początek adresu albo zakres, np. `10.20.0.0/24`), a bez niej most się nie uruchomi. Port od 1024. Pokazuje liczbę zadań, ostatniego klienta i ostatni błąd.
- **Tryb operatora** (strona Drukowanie): administrator przygotowuje szablony ZPL z polami `{Nazwa}`, a operator wybiera szablon i drukarkę, wpisuje dane, liczbę kopii (1–500) i drukuje. Znaki `^` i `~` w danych są usuwane. Tryb można zablokować na komputerze magazyniera: zostaje tylko ta strona, a wyjście wymaga PIN-u (opcjonalnego, tylko 4–12 cyfr, przechowywanego lokalnie jako skrót). To ochrona przed pomyłką, nie zabezpieczenie systemu.
- **Wiersz poleceń:** obok `PrintHUB.exe` leży `PrintHUB-CLI.exe` (`status`, `list`, `print`, `version`). Używa tej samej ewidencji, wypisuje wynik w konsoli albo jako JSON i zwraca kod wyjścia (0 gotowe, 1 coś wymaga uwagi lub nie odpowiada, 2 błąd użycia), więc nadaje się do PowerShell i harmonogramu zadań.
- **Plan hali:** wgrywasz zdjęcie albo rysunek (PNG, JPEG, WebP, zmniejszany do 1600 px), przeciągasz na niego drukarki, a pinezki pokazują stan z ostatniego sprawdzenia. Kliknięcie pinezki otwiera kartę drukarki. Obraz leży obok danych w osobnym pliku, a nie w `desktop.json`.
- Ustawienia zależne od komputera (folder, port mostu, PIN, wybrany plan) są zapisywane lokalnie, a nie we wspólnym folderze danych.

Nic z tego nie było sprawdzane na prawdziwym Windows ani z prawdziwą drukarką na USB. Most przetestowano na atrapie kanału USB, wiersz poleceń na atrapie drukarki sieciowej, a pozostałe części w testach interfejsu. Przy pierwszym uruchomieniu mostu dla sieci lokalnej Windows zapyta o zgodę zapory.

Czego nie ma: wgrywania firmware do drukarki, edytora etykiet i pełnego podglądu dowolnego ZPL. To osobne, większe etapy, a firmware wymaga testów na zapasowej drukarce.

## v1.12 · 2026-12-18

Kopie konfiguracji, wykrywanie zmian i wymiana drukarki.

- **Kopia konfiguracji** (karta drukarki → „Kopia konfiguracji i zmiany”): program zapisuje ustawienia nośnika, jakości, trybu pracy i sieci drukarki. Nie zawiera haseł ani kluczy.
- **Sprawdź zmiany:** porównanie drukarki z jej kopią. Pokazuje tylko prawdziwe różnice (10 i 10.0 to to samo), zmianę firmware i inny numer seryjny, czyli wymienioną drukarkę. „Przywróć wartości z kopii” cofa zmiany po potwierdzeniu i sprawdza je odczytem. Ustawienia sieci przywracasz osobno w „Wszystkie ustawienia”.
- **Wymiana drukarki:** po awarii podłączasz nową drukarkę kablem USB, a kreator „Nowa drukarka” wpisuje ustawienia z kopii (przeliczone na rozdzielczość nowej drukarki), nazwę i ten sam adres IP. Po udanym teście wpis w ewidencji dostaje numer seryjny i model nowej drukarki, a nazwa, grupa, notatki i historia zostają. Dopisuje się notatka o wymianie.
- **Kontrola zmian w flocie** (strona Flota): ręczne „Sprawdź teraz” dla wszystkich drukarek z kopią, „Zapisz kopie wszystkich” oraz automatyczna kontrola co 6, 12 albo 24 godziny przy otwartej aplikacji. Gdy coś się zmieniło, program gra dźwięk i pokazuje powiadomienie Windows.

Nic z tego nie było sprawdzane na prawdziwej drukarce. Kopia obejmuje klucze, które program zna z kreatora (16 ustawień i adresy sieciowe), a nie pełną listę `allcv`. Pełny edytor ustawień służy do zmian ręcznych.

## v1.11 · 2026-12-18

Podgląd i edycja wszystkich ustawień drukarki oraz jedno hasło administratora.

- **Wszystkie ustawienia** (karta drukarki → „Ustawienia drukarki” oraz Nowa drukarka → „Narzędzia drukarki”): program pobiera z drukarki pełną listę ustawień (`allcv`), pogrupowaną po przedrostku (ezpl, media, print, wlan…). Wartości grupy wczytują się po jej otwarciu, a wyszukiwarka filtruje całą listę. Zmieniasz dowolną wartość, program pokazuje tabelę „było, będzie”, zapisuje i odczytuje każde ustawienie z drukarki, oznaczając je ✓ albo ✗.
- **Zabezpieczenia edytora:** zmiany ustawień sieci wymagają zaznaczenia, że rozumiesz ryzyko. Zmiana języka drukarki (`device.languages`) i resety są zablokowane, bo odcięłyby program od drukarki albo mają własne przyciski z potwierdzeniem. Ustawienia z hasłami i kluczami są ukryte i nigdy nie wracają do interfejsu. Maksymalnie 30 zmian naraz, wartości do 255 znaków bez cudzysłowu.
- **Hasło administratora drukarek** (Ustawienia): jedno wspólne hasło do stron WWW drukarek (`ip.http.admin_password`). Zapisane tylko na tym komputerze, zaszyfrowane kontem Windows (DPAPI), poza wspólnym folderem danych. Nie trafia do ewidencji, historii, raportów ani kopii. Interfejs może tylko zapisać je, zastąpić albo usunąć, nigdy go nie odczytuje. W edytorze ustawień „Sprawdź” mówi, czy na drukarce jest to samo hasło, inne albo puste, a „Ustaw zapisane hasło” wpisuje je do drukarki i sprawdza odczytem.
- Naprawiony błąd znaleziony w testach: lista grup mogła w nieskończoność odświeżać się po rozwinięciu grupy.

Do wiedzy: PrintHUB nie potrzebuje hasła administratora, żeby czytać i zmieniać ustawienia, bo port 9100 i USB nie mają logowania. Hasło służy do ustawienia go na drukarkach i do sprawdzenia, gdzie jest inne. Według dokumentacji Zebry drukarka oddaje to hasło w odpowiedzi na zwykłe zapytanie `getvar`, więc nie chroni przed osobami w sieci drukarek. Format odpowiedzi `allcv` różni się między firmware, dlatego program bierze z niego tylko nazwy, a wartości czyta osobno. Nic z tego nie było sprawdzane na prawdziwej drukarce ani na Windows.

## v1.10 · 2026-12-18

Funkcje znane z Zebra Setup Utilities i Zebra Printer Setup, w jednym programie.

- **Nowe kafelki:** orientacja wydruku (normalna albo odwrócona) w kafelku „Nośnik” oraz „Bluetooth” (włączenie i widoczność). Każde wysłane ustawienie jest odczytywane z drukarki i oznaczane ✓ albo ✗, więc model bez Bluetooth po prostu to zgłosi. Polecenie `^PO` we wklejonym kodzie też jest rozpoznawane.
- **Asystent jakości druku** (Narzędzia drukarki): drukuje 3, 5 albo 7 etykiet z rosnącym zaczernieniem (napis, czarne pole, cienkie kreski i kod kreskowy). Wybierasz najlepszą, a wartość trafia do kafelka „Jakość druku”. Zaczernienie sprzed testu jest przywracane i sprawdzane odczytem. Test nie zmienia szerokości ani długości etykiety.
- **Zapis ustawień do pliku** i **wczytanie ich z pliku**: zwykłe linie SGD bez nazwy i sieci, więc plik pasuje do innej drukarki. Wczytanie zaznacza odpowiednie kafelki (ten sam mechanizm co „Wklej kod”).
- **Konsola** dostała „Otwórz plik…” (wysłanie gotowego pliku ZPL lub SGD do 256 KB, po sprawdzeniu treści w edytorze) i „Zapisz odpowiedź…”.
- **Akcje drukarki:** lista plików z E: i R: na etykiecie, wstrzymanie i wznowienie druku, anulowanie zadań, tryb diagnostyczny (włącz i wyłącz) oraz restart z wpisaniem słowa potwierdzenia.
- README: tabela porównania z narzędziami Zebry pokazuje, co jest pokryte, a czego celowo nie ma i dlaczego.

Nie ma tu zmiany języka drukarki, ustawień czujnika i cofania materiału: nie mam potwierdzonych kluczy SGD dla tych ustawień, a zmiana języka odcięłaby PrintHUB od drukarki. Nowe ustawienia nie były sprawdzane na prawdziwej drukarce. Klucze `ezpl.print_orientation`, `bluetooth.enable` i `bluetooth.discoverable` pochodzą z dokumentacji i opisów narzędzi Zebry, a odczyt po zapisie wyłapie model, który ich nie przyjmie.

## v1.09 · 2026-12-18

Kreator nowej drukarki: od kabla USB do działającej drukarki w sieci.

- **Pięć kroków** nad stroną „Nowa drukarka”: Połącz, Poznaj drukarkę, Konfiguracja, Zapis i sprawdzenie, Test połączenia. Aktualny krok jest podświetlony.
- **Gotowe konfiguracje** jednym kliknięciem: wysyłka 100×150, magazyn 100×50, półka 60×30 i czarny znacznik 100×150. Wypełniają kafelki, a nic nie idzie do drukarki, dopóki nie klikniesz „Wyślij konfigurację”. Dalej działają „Wklej kod” i „Kopiuj z drukarki w sieci”.
- **Kontrola adresu przed zapisem:** jeśli nowy adres IP już odpowiada w sieci (ping lub otwarty port), program ostrzega przed wysłaniem.
- **Test połączenia i diagnoza:** ping, porty 9100, 80, 443 i 515, adres komputera i sprawdzenie podsieci, a potem pytanie drukarki o stan. Wynik jest opisany zwykłym językiem z podpowiedzią, co sprawdzić (inna podsieć, firewall, zamknięty port 9100, DHCP, Wi-Fi, konflikt adresów). „Poczekaj na drukarkę” sprawdza co 5 s do 2 minut po restarcie.
- **Podsumowanie:** dodanie do ewidencji, arkusz testowy, kopiowanie karty konfiguracji i „Konfiguruj następną drukarkę”.
- **Narzędzia drukarki** (USB i sieć): wydruk konfiguracji i konfiguracji sieci, wysunięcie etykiety, kalibracja, pełny odczyt ustawień z wyszukiwarką, konsola ZPL/SGD z odpowiedzią drukarki oraz przywracanie ustawień sieci i fabrycznych z wpisaniem słowa potwierdzenia.
- Nowe polecenie `net_check` w programie i testy do niego.

## v1.08 · 2026-12-17

Nowe repozytorium, jedna nazwa i aktualizacje bez tokenu.

- Program nazywa się wyłącznie **PrintHUB**: plik `PrintHUB.exe`, instalator `PrintHUB-Setup-x64.exe`, dane w `%LOCALAPPDATA%\ITHW\PrintHUB`.
- Aktualizacje pobierają się z publicznych wydań na GitHub. Nie trzeba już tokenu ani konta, a stopka w menu pokazuje tylko IT HARDWARE i autora.
- Numery wersji mają postać `1.08`, `1.09`, `1.10`. CI samo tworzy wydanie przy każdym wypchnięciu na `main` i pilnuje, żeby wersja w `Cargo.toml`, `tauri.conf.json` i tej liście się zgadzała.
- Instalator sam usuwa poprzednią instalację programu pod dawną nazwą, a przy pierwszym uruchomieniu dane z poprzednich wersji są kopiowane do nowego folderu. Stare pliki zostają nietknięte.
- Zmiana identyfikatora aplikacji resetuje jednorazowo ustawienia zapisywane w przeglądarce (dźwięki, motyw, częstotliwość sprawdzania). Ewidencja i szablony zostają.
- Dodane pliki `CLAUDE.md` i `AGENTS.md` z regułami dla narzędzi AI: wersja przy każdej zmianie, brak danych osobistych i sekretów w repozytorium.
