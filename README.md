# PrintHUB

Program do zarządzania drukarkami Zebra, od jednej drukarki na biurku po kilkaset w sieci. Windows x64, działa przez sieć (TCP 9100) i przez USB, bez sterownika ZDesigner.

**IT HARDWARE** · by Bartosz Giszczyńsky

**Pobierz:** [najnowsze wydanie](https://github.com/Blackworldpl/ITHW-PrintHUB/releases/latest), plik `PrintHUB-Setup-x64.exe`.


## Codzienna obsługa

- **Lista drukarek sama sprawdza stan.** Po uruchomieniu i potem co 5 minut program odczytuje stan każdej drukarki (`~HS`, nic nie drukuje). Kolumna „Stan drukarki” i liczniki u góry pokazują od razu, które działają. Częstotliwość zmienisz albo wyłączysz w Ustawieniach → Automatyczne sprawdzanie. Alarm idzie tylko wtedy, gdy stan się zmieni.
- **Kliknięcie w drukarkę otwiera jej kartę:** stan (z podpowiedzią, co sprawdzić, gdy nie odpowiada), adres, model, SN, firmware, głowica i duże przyciski Sprawdź, Drukuj test, Wysuń etykietę, Kalibruj, Diagnostyka i Etykieta drukarki. Ustawienia, adres IP, pliki, restart i pełny raport są niżej w zwijanych sekcjach.
- **Etykieta drukarki** (karta drukarki albo strona Etykiety dla zaznaczonych): etykieta do przyklejenia na drukarkę z lokalizacją, modelem, nazwą z dużym kodem Code 128, adresem IP, numerem seryjnym i stopką „POWERED BY IT HARDWARE”. Nazwę (`device.friendly_name`), model, numer seryjny i adres (`ip.addr`) program odczytuje z drukarki. Lokalizację wpisujesz raz i zostaje w ewidencji (pole „Lokalizacja” we wpisie drukarki i kolumna `lokalizacja` w imporcie CSV). Każda drukarka może wydrukować swoją etykietę albo wszystkie idą na jedną wybraną. Układ 100 × 50 mm jest skalowany do formatu ustawionego w drukarce, która drukuje.
- **Wiele drukarek naraz:** zaznacz je checkboxami, a na dole pojawią się przyciski dla zaznaczonych.
- **Menu:** na górze strony do codziennej pracy, a Serwis, Szablony, Flota, Konsola ZPL i Historia są w zwijanej sekcji „Zaawansowane”.
- **Szybkie przejście** (Ctrl+E albo „Szukaj…” w menu): wpisz fragment nazwy, IP, numeru seryjnego, modelu, grupy albo notatki i Enter otwiera kartę drukarki. Znajduje też strony i częste akcje.
- **Notatki i historia w karcie drukarki:** krótkie notatki serwisowe z datą (np. „wymieniona głowica”) i ostatnie operacje na tej drukarce. Notatki są przeszukiwane razem z listą. Przy adresie IP są „Panel WWW drukarki” i „Kopiuj IP”.
- **Diagnostyka USB** (Nowa drukarka → Diagnostyka USB): pokazuje zwykłymi zdaniami, co Windows widzi na USB (urządzenia Zebra, sterownik, kod problemu z Menedżera urządzeń, kolejki ZDesigner), czy połączenie się otwiera i co drukarka odpowiada na `~HI` i `~HS`. Sprawdza też, czy kolejki Windows mają włączoną obsługę dwukierunkową (częsta przyczyna braku odpowiedzi po USB), i próbuje odczytu przez kolejkę. Raport można skopiować albo zapisać do pliku.

## Wygląd i dźwięki

- Ciemny motyw jest domyślny, jasny włączasz w Ustawieniach. Kolory: pomarańcz `#FF8F00` na przyciski i aktywne elementy, zielony i czerwony tylko dla stanu drukarki.
- Ekran startowy: logo wysuwa się ze szczeliny, a pasek pokazuje wczytywanie ewidencji. Esc albo „Pomiń” zamyka go od razu. Wyłączysz go w Ustawieniach, a przy systemowym ograniczeniu animacji nie pokazuje się wcale.
- Dźwięki (Ustawienia → Dźwięki, osobno na każdym komputerze): start, sukces, błąd, wydruk, koniec skanu, USB podłączone i odłączone, alarm, ostrzeżenie, powrót drukarki do pracy oraz kliknięcia (domyślnie wyłączone). Do tego głośność i cisza nocna. Wynik operacji na wielu drukarkach to jeden dźwięk, a alarm z monitoringu gra raz na rundę odczytu, a nie raz na drukarkę.
- Czcionki Inter i JetBrains Mono są dołączone do programu (licencja SIL OFL 1.1, `ui/fonts/OFL.txt`). Dźwięki są wygenerowane od zera na potrzeby programu.

## Konfiguracja nowej drukarki (USB i sieć)

Strona **Nowa drukarka** prowadzi przez cały proces. Na górze widać pięć kroków: Połącz, Poznaj drukarkę, Konfiguracja, Zapis i sprawdzenie, Test połączenia.

1. **Połącz.** Podłącz drukarkę Zebra kablem USB i włącz ją. Lista USB odświeża się co 3 s, a pojedyncza drukarka jest wybierana sama. Działa ze sterownikiem ZDesigner i z wbudowanym w Windows „USB Printing Support”. Możesz też wybrać drukarkę z ewidencji (sieć). Gdy USB nie działa, „Diagnostyka USB” pokazuje, na którym kroku to się sypie.
2. **Poznaj drukarkę.** Program odczytuje model, SN, firmware, rozdzielczość i obecne ustawienia i wpisuje je w kafelki.
3. **Konfiguracja.** Masz cztery drogi, które można łączyć:
   - **Gotowe konfiguracje** (wysyłka 100×150, magazyn 100×50, półka 60×30, czarny znacznik 100×150),
   - **kafelki** z przełącznikami i polami: Nazwa, Sieć przewodowa (DHCP albo stały adres), Wi-Fi (WPA2-PSK), Nośnik, Jakość druku, Tryb pracy i akcje po włączeniu oraz zamknięciu głowicy, Zegar, Po zapisie (kalibracja, restart, arkusz testowy, dodanie do ewidencji),
   - **Wklej kod** rozpoznaje ZPL (`^MN`, `^MT`, `^PW`, `^LL`, `~SD`, `^PR`, `^MM`, `~TA`, `^LS`, `^LT`, `^MF`) i SGD (`! U1 setvar`) i zaznacza kafelki. Polecenia bez kafelka są pokazane osobno i możesz je wysłać bez zmian,
   - **Kopiuj z drukarki w sieci** bierze ustawienia z drukarki z ewidencji. Nazwa i sieć nie są kopiowane, a szerokość i długość są przeliczane w milimetrach, więc 203 dpi pasuje do 300 dpi.
4. **Zapis i sprawdzenie.** Jeśli nowy adres IP już odpowiada w sieci, program ostrzega przed wysłaniem. Po wysłaniu każde ustawienie jest odczytane z drukarki i oznaczone ✓ albo ✗ z wartością, którą drukarka naprawdę zapisała.
5. **Test połączenia.** Program sprawdza ping, porty 9100, 80, 443 i 515 oraz to, czy komputer i drukarka są w tej samej podsieci, a potem pyta drukarkę o stan. Wynik jest opisany zwykłym językiem z podpowiedzią, co sprawdzić. „Poczekaj na drukarkę” ponawia sprawdzanie co 5 s przez 2 minuty (po restarcie lub zmianie adresu). Na końcu: dodanie do ewidencji, arkusz testowy, kopiowanie karty konfiguracji i „Konfiguruj następną drukarkę”.

**Narzędzia drukarki** (pod spodem, przez USB i sieć): wydruk konfiguracji i konfiguracji sieci, wysunięcie etykiety, kalibracja, pełny odczyt wszystkich ustawień z wyszukiwarką, konsola ZPL/SGD z odpowiedzią drukarki oraz przywracanie ustawień sieci i fabrycznych (trzeba wpisać słowo potwierdzenia).

Hasło Wi-Fi nie jest nigdzie zapisywane: program wylicza z niego klucz WPA2 (PBKDF2) i tylko klucz trafia do drukarki. Klucza nie da się odczytać z powrotem, więc ta pozycja jest oznaczona jako „nie do odczytu”. Nowy adres IP działa po restarcie drukarki. Drukarka trafia do ewidencji z nowym adresem. Przy DHCP adres jest znany dopiero po restarcie, a program nie doda drugiej drukarki z adresem, który już jest w ewidencji.

## Wszystkie ustawienia drukarki i hasło administratora

W karcie drukarki, w sekcji „Ustawienia drukarki”, jest przycisk **Wszystkie ustawienia (podgląd i edycja)**. Pokazuje pełną listę ustawień drukarki pogrupowaną po przedrostku, z wyszukiwarką. Zmieniasz wartość, program pokazuje „było, będzie”, zapisuje i sprawdza odczytem. Zmiany sieci wymagają potwierdzenia, a resety i zmiana języka drukarki są zablokowane.

W Ustawieniach możesz zapisać **jedno hasło administratora drukarek** (strony WWW). Zostaje tylko na tym komputerze, zaszyfrowane kontem Windows, i nigdy nie jest pokazywane. W edytorze ustawień możesz sprawdzić, czy drukarka ma to samo hasło, i wpisać je do drukarki. Do samego czytania i zmiany ustawień hasło nie jest potrzebne, bo port 9100 i USB nie mają logowania.

## Automatyzacja, tryb operatora, plan hali i wiersz poleceń

- **Automatyzacja → Folder obserwowany:** pliki ZPL wrzucone do folderu są drukowane na wybranej drukarce i przenoszone do `gotowe` albo `bledy`.
- **Automatyzacja → Most USB do sieci:** drukarka na USB tego komputera jest widoczna w sieci pod jego adresem i wybranym portem (surowy TCP). Dostęp z sieci tylko dla wskazanych adresów.
- **Drukowanie:** szablony ZPL z polami `{Nazwa}` i prosty formularz dla magazyniera. Tryb operatora zostawia tylko tę stronę.
- **Plan hali:** drukarki rozmieszczone na zdjęciu hali, z kolorem stanu.
- **PrintHUB-CLI.exe** (obok PrintHUB.exe): `status`, `list`, `print`, `version`, kod wyjścia 0/1/2. Przykłady są na stronie Automatyzacja.

## Kopie konfiguracji, zmiany i wymiana drukarki

W karcie drukarki zapisujesz **kopię konfiguracji**. Potem możesz sprawdzić, czy ktoś coś zmienił, i przywrócić wartości z kopii. Strona **Flota** ma kontrolę zmian dla wszystkich drukarek, także automatyczną co kilka godzin.

Gdy drukarka się zepsuje, wybierz „Wymień drukarkę”, podłącz nową kablem USB i przejdź kreatorem. Dostaje ustawienia, nazwę i adres IP starej drukarki, a w ewidencji zostaje ten sam wpis z notatkami i historią.

## Czym jest względem narzędzi Zebry

Zebra Setup Utilities (Windows), Nucleus Connector (aplikacja mobilna) i Zebra Nucleus (chmura) robią różne rzeczy. PrintHUB zastępuje dużą część pierwszych dwóch, bez sterownika i bez konta.

| Funkcja | PrintHUB |
| --- | --- |
| Kreator konfiguracji (nośnik, szybkość, zaczernienie, tryb, orientacja) | tak, kafelki i gotowe konfiguracje |
| Asystent jakości druku (seria etykiet z różnym zaczernieniem) | tak, z przywróceniem poprzedniego ustawienia |
| Zapis ustawień do pliku i wysłanie pliku do drukarki | tak, plik ustawień (zwykłe linie SGD) i wczytanie go na kafelki |
| Akcje drukarki: lista plików, wstrzymanie i wznowienie, anulowanie zadań, tryb diagnostyczny, restart | tak, w „Narzędziach drukarki” |
| Sieć: DHCP, adres stały, Wi-Fi WPA2 | tak, z odczytem i sprawdzeniem |
| Kalibracja nośnika, pomiar długości | tak |
| Konsola poleceń (Open Communication with Printer) | tak, ZPL i SGD, USB i sieć, z otwieraniem pliku i zapisem odpowiedzi |
| Wydruk konfiguracji i konfiguracji sieci | tak |
| Kopia i przywracanie ustawień, szablony | tak, z historią i eksportem |
| Diagnostyka połączenia i USB | tak |
| Pliki w pamięci drukarki (grafiki, czcionki) | tak |
| Zarządzanie setkami drukarek naraz | tak (Flota, Na żywo, Serwis) |
| Aktualizacja firmware drukarki | nie, tylko kontrola wersji we flocie |
| Bluetooth: włączenie i widoczność | tak, kafelek (tylko modele z Bluetooth, inne zgłaszają to w wyniku) |
| Parowanie Bluetooth, BLE, RFID | nie |
| Zmiana języka drukarki (ZPL, EPL, APL) | nie, PrintHUB wymaga ZPL, więc przełączenie zepsułoby samo połączenie |
| Ustawienia czujnika, cofanie materiału, blokada panelu | nie (brak pewnych kluczy SGD, nie zgadujemy) |
| Zarządzanie profilami, certyfikatami i użytkownikami na serwerze (Printer Profile Manager Enterprise) | nie, PrintHUB działa bez serwera. Szablony i flota pokrywają kopiowanie ustawień |
| Rejestracja w chmurze Zebra Nucleus | nie (wymaga konta Zebra) |
| Instalacja sterownika Windows | nie jest potrzebna, PrintHUB drukuje bezpośrednio |

## Klonowanie i przywracanie

1. Wybierz drukarki docelowe w karcie. W Szablonach kliknij Wybierz źródło, wskaż urządzenie spoza grupy i odczytaj parametry.
2. Zaznacz pola do przeniesienia. Standardowe to zaczernienie, prędkość, szerokość i długość. Dodatkowe to przesunięcia X i Y, pozycja odrywania i metoda druku. Pola niedostępne są wyłączone. Zmiana metody druku wymaga odpowiedniego nośnika i wyposażenia.
3. Zapisz szablon albo porównaj z kartą docelową. Błędne odczyty blokują wdrożenie. Sprawdź model, rozdzielczość, SN i różnice. Plan można zapisać do CSV. Zatwierdź liczbę zmienianych drukarek. Urządzenia zgodne są pomijane.
4. Przed zapisem aplikacja zachowuje lokalne kopie wybranych parametrów. Przywracanie: wybierz kopię i Porównaj z oryginałem. Osobna karta obejmie tylko oryginalną drukarkę. Każde przywrócenie wymaga osobnego potwierdzenia. Po przerwaniu połączenia odczytaj ponownie ustawienia przed kolejną próbą.
5. Import i eksport JSON dotyczą szablonów drukowania. Raport allcv pozostaje raportem. Klonowanie nie obejmuje danych sieciowych, kluczy, certyfikatów ani tożsamości.

## Plan adresów IP

Szablony → Plan adresów IP. Podaj interfejs, maskę, bramę i przydzielone adresy. Numeracja automatyczna zwiększa ostatni oktet. Sprawdzenie obejmuje składnię, podsieć, ewidencję, oczekujące zmiany oraz odczyty z wybranych drukarek. Nie wykrywa konfliktów poza tą listą. Użyj zatwierdzonej puli IP.

Po potwierdzeniu program wysyła ustawienia po kolei i zatrzymuje się przy błędzie. Nie cofa wcześniej wysłanych ustawień. Po aktywacji zmian użyj Zweryfikuj IP w tej samej grupie. Ewidencja zmieni się dopiero po odczytaniu zgodnego numeru seryjnego i parametrów. Zmiana może wymagać ręcznego restartu.


## Monitoring

Wybierz odbiorców w karcie. Na stronie Na żywo kliknij Odśwież lub Włącz monitoring. Każda karta działa niezależnie. Odstępy od 30 sekund do 10 minut liczą się od zakończenia poprzedniej rundy. Aplikacja musi pozostać uruchomiona. Zmiana odbiorców zatrzymuje automatyczne odczyty. Zamknięcie karty usuwa jej sesję monitoringu.

Odczyt ~HS nie wysyła etykiet. Brak odczytu może oznaczać problem z komunikacją albo niepełną odpowiedź. Podczas operacji, w otwartym oknie dialogowym lub przy zajętych połączeniach część odczytów może zostać pominięta. Sprawdź datę pomiaru. Zmiany stanu są widoczne w aplikacji, ostatnich 250 zdarzeń na kartę można wyeksportować do CSV. Odczyty cykliczne nie zaśmiecają historii.

### Alarmy

Ustawienia → Alarmy z monitoringu. Gdy drukarka przejdzie w stan „wymaga uwagi” albo przestanie odpowiadać, aplikacja wysyła jedną zbiorczą wiadomość na rundę odczytu (przy 300 drukarkach to jedna wiadomość, a nie 300):

- **Powiadomienie Windows** i miganie przycisku na pasku zadań. Działa w wersji zainstalowanej instalatorem (skrót w menu Start rejestruje identyfikator aplikacji). Wersja przenośna może nie pokazywać powiadomień.
- **Dźwięk** przy nowym problemie.
- **Webhook**: Microsoft Teams przez Power Automate („When a Teams webhook request is received”, wiadomość jako Adaptive Card), Slack (Incoming Webhook) albo własny JSON `{source,title,lines}`. Tylko adresy https://.
- Ten sam stan tej samej drukarki nie wraca częściej niż co ustawioną liczbę minut. Opcjonalnie wiadomość o powrocie do pracy.

Przycisk „Wyślij próbny alarm” sprawdza ustawienia bez czekania na awarię. Nazwa drukarki w tabeli monitoringu otwiera jej okno (diagnostyka, pliki, sieć). E-mail nie jest obsługiwany, bo wymaga serwera SMTP; najprościej przekierować alarmy przez przepływ Power Automate.

Wyniki ręcznych operacji otwierasz przyciskiem Wyniki na dolnym pasku. Surowe odpowiedzi konsoli są dostępne do następnej operacji w karcie.


## Serwis

Wybierz kartę i odbiorców, potem Serwis → Uruchom diagnostykę. W ustawieniach pojedynczej drukarki przycisk Diagnostyka w nowej karcie otwiera odrębną sesję. Odczyt nie wykonuje wydruku. Tabela pokazuje ostatnie raporty z datą, także po restarcie programu. Zwróć uwagę na datę po zmianie urządzenia pod tym samym IP.

- Model, firmware, rozdzielczość, SN i stan ~HS. Stan drukarki i powodzenie komunikacji to oddzielne informacje.
- Licznik etykiet, czas pracy, rozmiar, metoda druku, nośnik, prędkość, zaczernienie, MAC, siła i kanał Wi-Fi. Obsługa parametrów zależy od modelu i firmware. Puste pole nie oznacza zera.
- Seria ZQ także stan i kondycja akumulatora, numer, cykle, naładowanie, napięcie, pojemność i ładowarka. Próg 20% jest regułą aplikacji.
- Historia → Raport serwisowy pokazuje zmiany wybranych parametrów względem poprzedniego pomiaru dla tego samego wpisu i SN. Eksport TXT obejmuje pojedynczy pomiar, CSV ostatni dostępny pomiar każdego wybranego urządzenia z raportem.
- Wysuw pojedynczej etykiety, wydruk konfiguracji i raportu sieci, profil czujnika ZT oraz kalibracja wymagają potwierdzenia. Profil i kalibracja mogą zużyć kilka etykiet. Dwa identyczne odczyty rozmiaru potwierdzają stabilność raportowanego formatu, a nie fizyczny rozmiar rolki ani jakość wydruku. Sprawdź format ponawia sam odczyt.

## Pełna lista funkcji

| Moduł | Dostępne operacje |
|---|---|
| Karty | Dodawanie bez nazwy, automatyczna lub ręczna nazwa, kopiowanie wyboru, zamykanie, niezależne wyniki, status pracy, sterowanie klawiaturą i kółkiem |
| Drukarki | Dodawanie, edycja, usuwanie, skan sieci (CIDR do /22 lub zakres, port 9100, identyfikacja Zebr), import CSV z raportem pominiętych wierszy, eksport CSV, ulubione, sortowanie, ostatni wynik, filtry, wyszukiwanie i pokazanie odbiorców poza filtrem |
| Odbiorcy | Ctrl+K, wybór zakresu Shift, filtr grup, modeli, zestawów i ulubionych, wklejanie nazw, adresów i SN, cofanie/ponawianie, 100 urządzeń i sześć równoległych operacji, anulowanie oczekujących |
| Konsola ZPL | ZPL/SGD, otwieranie i zapis skryptu, gotowe polecenia, Ctrl+Enter, wysłanie fragmentu lub całości, potwierdzenie liczby odbiorców i odpowiedzi |
| Etykiety | Etykieta drukarki (lokalizacja, model, nazwa z Code 128, IP, SN) na każdej drukarce albo wszystkie na jednej. Arkusz diagnostyczny dopasowany do formatu (auto z drukarki, gotowe formaty lub własny 20–220 × 15–500 mm): dane i ustawienia drukarki, QR, Code 128, DataMatrix, czcionki 1,5–16 mm i bitmapowa A, negatyw, linie 1–4 pkt, szachownice, szarości, koło, skosy, logo w 3 rozmiarach, test głowicy, narożniki, znaczniki środka, linijki X/Y. Orientacja auto/pozioma/pionowa, podgląd na żywo, kontrola wydruków |
| Szablony | Ręczne tworzenie, odczyt, powielanie, porównanie wybranych pól, zmiany po potwierdzeniu tożsamości, kopia przed zapisem, ponowny odczyt i przywracanie z kopii |
| Nowa drukarka | Konfiguracja przez USB lub sieć: wykrywanie USB, odczyt ustawień, kafelki (nazwa, LAN DHCP/stały, Wi-Fi WPA2, nośnik, jakość, tryb pracy, akcje, zegar, kalibracja, restart, arkusz testowy, ewidencja), wklejanie kodu ZPL/SGD, kopiowanie z drukarki w sieci, weryfikacja każdego ustawienia odczytem |
| Sieć | Zmiana IPv4, maski i bramy na obsługiwanym interfejsie Wi-Fi lub Ethernet, weryfikacja nowego IP i SN, kontrola powtórzonych adresów w ewidencji |
| Serwis | Diagnostyka, liczniki, bateria ZQ, przebieg głowicy od wymiany i czyszczenia z limitem km, trendem i prognozą dni do limitu |
| Flota | Wersje firmware według modeli z wersją docelową i wyborem nieaktualnych, porównanie ustawień z drukarką wzorcową i szablon z wzorca, pliki na E:/R: (lista, wgrywanie grafiki jako GRF i czcionek TTF, usuwanie z weryfikacją) |
| Raport floty | CSV i HTML do druku dla całej ewidencji: model, firmware, SN, DPI, ostatni stan, głowica i limit, licznik etykiet, etykiety na dzień, dni bez wydruku; podsumowanie modeli, wersji i drukarek do uwagi |
| Historia | Wyniki operacji grupowych, filtrowanie błędów, raporty i eksport CSV. Pełne odpowiedzi konsoli nie trafiają do historii |
| Ustawienia | TCP, limity czasu, jasny/ciemny motyw, ekran startowy, dźwięki, folder danych, kopia JSON, aktualizacje z publicznego GitHub |


## Utrzymanie floty

- **Kreator nośnika** (Serwis): rodzaj nośnika (`ezpl.media_type`: gap/notch, mark, continuous), metoda druku, szerokość i długość w mm. Długość idzie przez `^LL` z zapisem `^JUS`. Każde ustawienie jest sprawdzane odczytem, potem opcjonalnie kalibracja `~JC` i arkusz testowy w nowym formacie.
- **Nazwy z ewidencji → drukarki**: zapis `device.friendly_name` z odczytem kontrolnym. Polskie znaki są zamieniane na łacińskie. Jeśli firmware skróci nazwę, operacja kończy się błędem z tym, co drukarka zapisała.
- **Zegar**: `rtc.date` (MM-DD-YYYY) i `rtc.time` z czasu tego komputera, liczonego osobno dla każdej drukarki w chwili wysyłki. Drukarki bez zegara zgłaszają błąd zamiast udawać sukces.
- **Restart**: `device.reset`, potem aplikacja czeka do 150 s, aż drukarka wróci, i sprawdza, czy to ten sam numer seryjny.
- **Druk z CSV** (Konsola ZPL): skrypt z edytora jest szablonem z polami `{kolumna}`, np. `^XA^FO30,30^A0N,40,40^FD{Lokalizacja}^FS^XZ`. Jedna etykieta na wiersz, do 10 000 wierszy, wysyłka paczkami na jedną wybraną drukarkę. Znaki `^` i `~` w danych zamieniane są na spację, a przy polskich znakach dochodzi `^CI28`.
- **Kontrola wydruków skanerem** (Etykiety): skaner USB/Bluetooth w trybie klawiatury. Skan QR i Code 128 z arkusza testowego sam przypisuje się do wydruku; oba kody oznaczają wydruk jako zaliczony.
- **Szablony**: eksport wszystkich do jednego pliku JSON i import listy (np. do drugiego magazynu).
- **Harmonogram diagnostyki** (Ustawienia): raz dziennie po wybranej godzinie, gdy aplikacja jest otwarta, na całej ewidencji albo zapisanym zestawie. Zbiera stan, głowicę i licznik etykiet do statystyk na stronie Flota, a problemy przekazuje do alarmów. W historii zostaje jeden wpis na przebieg.
- **Wspólny folder** (Ustawienia → Dane): kilka komputerów pracuje na jednym `desktop.json` w udziale sieciowym. Każdy zapis ma numer wersji; jeśli ktoś zapisał w międzyczasie, aplikacja pyta, czy wczytać aktualne dane, czy nadpisać. Bezczynne kopie same wczytują zmiany co 30 s. Wskaźnik do folderu jest w `%LOCALAPPDATA%\ITHW\PrintHUB\location.json`; przycisk „Wróć do danych lokalnych” go usuwa. Ustawienia sieci i alarmów są wtedy wspólne, a dźwięki, wygląd i wybrane okna zostają na każdym komputerze osobno.

## Karty połączeń

Dodaj kartę przyciskiem „+ Karta”. Zaznacz urządzenia w ewidencji osobno w każdej karcie. Opcje karty pozwalają zmienić nazwę, powielić wybór i zamknąć kartę. Nazwy i wybory zostają na dysku. Edytor, podgląd zmian, wyniki i filtry są lokalne dla karty do zakończenia sesji. Historia, szablony i ewidencja są wspólne. Jednocześnie do sześciu połączeń, do 100 odbiorców na kartę. W czasie operacji możesz przełączyć kartę. Wspólny odbiorca blokuje kolejną wysyłkę.

## Ustawienia drukarki

Kliknij nazwę drukarki. Pobierz raport allcv i zapisz TXT. Raport może zawierać dane poufne. Nie jest obrazem pamięci drukarki. Zawartość zależy od firmware. Klonowanie obejmuje wybrane pola drukowania. Odczytaj parametry, wskaż inną kartę, porównaj i zatwierdź zgodne urządzenia. IP konfiguruje się osobno dla każdego urządzenia. Odczytaj interfejs Wi-Fi lub Ethernet, podaj wolny adres, maskę i bramę. Po aktywacji zmian zweryfikuj numer seryjny i adres. Sprawdzenie duplikatu dotyczy ewidencji. Poprzednie ustawienia sieci są w networkBackups w kopii JSON.

## Aktualizacja

### Interfejs od v1.16

W Ustawieniach otwórz aktualizacje i wybierz **Sprawdź interfejs**. Kliknij **Pobierz interfejs**, zamknij program i otwórz go ponownie. W tym samym oknie **Cofnij** przywraca poprzednią edycję, a następnie wersję wbudowaną. Jeśli pierwszy start nie zakończy się poprawnie, zamknij okno i uruchom program ponownie. Poprzedni interfejs wróci automatycznie. Kopia interfejsu nie cofa zmian w danych.

Przy włączonym sprawdzaniu aktualizacji program szuka też edycji interfejsu. Pakiety pochodzą z publicznej gałęzi przypisanej do wersji silnika. Program sprawdza SHA-256 przy zatwierdzeniu i odczycie lokalnej kopii. Suma wykrywa zmianę pobranej treści, nie zastępuje podpisu wydawcy. Dostęp do zapisu na tej gałęzi powinny mieć wyłącznie osoby uprawnione do wydawania programu. Kod interfejsu korzysta z uprawnień aplikacji.

### Wydanie interfejsu bez kompilacji

Na gałęzi `ui-1.16.0` zmień już ładowane moduły JS lub CSS. Uruchom `node tests/interface.cjs` i `node tests/ui.cjs` na Windows. Utwórz pełną paczkę komendą `node tools/interface.cjs 1 "Opis zmian"` zwiększając numer przy każdej edycji. Zatwierdź razem zmiany w ui i channel.json na tej samej gałęzi. Nie dodawaj danych prywatnych. Dla tej gałęzi nie uruchamia się build.yml. Przenieś też poprawki do kolejnego wydania silnika. Przy nowej wersji silnika utwórz osobną gałąź ui-X.Y.Z z jej źródeł i plikiem channel.json z numerem edycji 0 i pustym obiektem files. Nowy silnik zaczyna od wbudowanego interfejsu.

Zmiany w Rust, nowych zasobach, index.html, boot.js, js/updater.js i instalatorze nadal wymagają pełnego wydania. Poniższe zasady wersjonowania instalatora dotyczą main.

### Instalator

Aktualizacje pobierają się same z publicznych wydań na GitHub. Nie trzeba żadnego konta, tokenu ani dodatkowego programu.

- **Ręcznie:** Ustawienia → Sprawdź aktualizacje (albo przycisk „Nowa wersja” w menu, gdy program sam ją znajdzie), potem „Zainstaluj”.
- **Co robi:** pobiera instalator z zakładki Releases, sprawdza jego sumę SHA-256, zamyka się, instaluje po cichu z paskiem postępu i sam uruchamia nową wersję. Dane i ustawienia zostają.
- **Przy starcie:** po 20 s od uruchomienia program po cichu sprawdza, czy jest nowsza wersja, najwyżej raz na 6 godzin. Wyłączysz to w oknie aktualizacji.
- **Wersje:** numery mają postać `1.08`, `1.09`, `1.10`. Wersje testowe (`1.09-beta.1`) dostaje tylko ten, kto już ma testową.
- GitHub ogranicza zapytania bez logowania do 60 na godzinę z jednego adresu IP. Przy sprawdzaniu raz na 6 godzin to w zupełności wystarcza, ale w dużej sieci za jednym adresem komunikat o limicie może się pojawić. Wtedy spróbuj za godzinę.

### Podpisywanie EXE

Bez certyfikatu kompilacja jest niepodpisana i SmartScreen ostrzega przy pierwszym uruchomieniu (Więcej informacji → Uruchom mimo to). Aby CI podpisywało program i instalator, dodaj w repozytorium sekrety `SIGN_PFX_BASE64` (plik .pfx certyfikatu do podpisywania kodu zakodowany w base64) i `SIGN_PFX_PASSWORD`.

### Jak powstaje nowa wersja

Każda zmiana w kodzie to nowa wersja. Reguły są w pliku [CLAUDE.md](CLAUDE.md) (czytają je też inne narzędzia AI przez [AGENTS.md](AGENTS.md)):

1. Podnieś wersję w `Cargo.toml` i `tauri.conf.json` (muszą być takie same), np. `1.9.0` to wydanie `v1.09`.
2. Dopisz sekcję `## v1.09 · data` na górze `CHANGELOG.md`.
3. Wypchnij na `main`. CI sprawdza zgodność wersji, buduje, testuje i samo tworzy wydanie `v1.09` w Releases z instalatorem, wersją przenośną i `SHA256.txt`. Opis wydania to sekcja z CHANGELOG.

Jeśli wersja już została wydana, a kod się zmienił, CI zatrzyma się z komunikatem, że trzeba ją podnieść. Wydania są niezmienne.

## Instalacja

Pobierz `PrintHUB-Setup-x64.exe` z [Releases](https://github.com/Blackworldpl/ITHW-PrintHUB/releases/latest) albo `PrintHUB.exe` (wersja przenośna, bez instalowania). Obie używają tych samych danych. Instalator działa bez uprawnień administratora, instaluje do profilu użytkownika i zostawia dane przy odinstalowaniu. Sumy kontrolne są w `SHA256.txt`. Wymagany jest Microsoft WebView2 Runtime (Windows 11 i większość Windows 10 ma go od razu). Jeśli go brakuje, instalator o tym powie.

## Pierwsze uruchomienie

Przy pierwszym starcie program sam przenosi ewidencję, szablony, kopie, historię i zestawy z poprzednich wersji tego programu, jeśli są na komputerze. Nowe dane trafiają do `%LOCALAPPDATA%\ITHW\PrintHUB`, a starych plików program nie rusza. Gdyby plik danych się uszkodził, program sam wraca do kopii `desktop.json.bak`.

1. Wybierz jedną drukarkę i sprawdź identyfikację oraz status. Dołączony CSV pokazuje format importu.
2. Przetestuj pojedynczy wydruk i odczyt kodów. Widok etykiety jest schematem. Generator obsługuje poziomy układ od 48 × 24 mm.
3. Porównaj szablon. Aplikacja tworzy kopię zmienianych pól przed zapisem i ponownie odczytuje parametry. Przy błędzie weryfikacji sprawdź rzeczywiste wartości przed kolejną próbą. Polecenia konsoli trafiają bezpośrednio do odbiorców i nie tworzą kopii.
4. Maksymalnie 100 urządzeń naraz. Anulowanie zatrzymuje oczekujące operacje. Sukces wysyłki nie potwierdza fizycznego wydruku.

## Dane i prywatność

Program działa lokalnie. Dane (ewidencja, szablony, historia) są w pliku na Twoim komputerze albo we wspólnym folderze, który sam wskażesz. Poza sprawdzaniem aktualizacji (publiczne API GitHub, bez wysyłania jakichkolwiek danych o Tobie lub drukarkach) program nie łączy się z internetem. Powiadomienia webhook wysyła tylko na adres, który sam wpiszesz.

## Budowanie

Struktura: `src/` to Rust (`printer.rs` połączenia i operacje, `device.rs` nazwy/zegar/restart/nośnik/druk, `files.rs` pliki E:/R:, `service.rs` diagnostyka, `label.rs` arkusz testowy, `storage.rs` dane i wspólny folder, `alerts.rs` webhooki, `updates.rs` aktualizacje), `ui/js/` to interfejs podzielony na moduły ładowane po kolei z `ui/index.html`. Testy interfejsu: `node tests/ui.cjs` (potrzebny Chrome lub Edge). CI sprawdza `cargo fmt --check` i `cargo clippy` (błędy z grup correctness i suspicious zatrzymują build).

Rust stable x64 MSVC, narzędzia Visual Studio C++ z Windows SDK. Uruchom `cargo test --release` i `cargo build --release`. Paczkę robi Inno Setup 6 (kroki w `.github/workflows/build.yml`). Plik `Cargo.lock` jest w repozytorium, a CI buduje z `--locked`, więc każda kompilacja używa tych samych wersji zależności.
