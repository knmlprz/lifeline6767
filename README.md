# LIFELINE: frontend demo

Satellites show what was destroyed. LIFELINE shows who it disconnected.

Mapa EMSR756 (dolina Białej Lądeckiej) w trzech zakładkach:

- **Odbudowa**: pięć kroków: sieć dróg → warstwa Copernicus → drogi znikają → miejscowości odcięte →
  „Napraw to najpierw” → klik → gałąź wraca. Obok liczby z `headline_base` (odcięci z progiem, w tym bez żadnej
  drogi, placówki, 44% poza strefą zalania, najlepsza pierwsza interwencja z typem), suwak progu 30/45/60/90 min,
  scenariusze niepewności i wykres LIFELINE vs dwa baseline'y. Znaczniki interwencji mają ikonę i kolor typu.
- **Patrol**: 5 odcinków do sprawdzenia (Galileo/EGNOS), przycisk „Odtwórz meldunki”: przed → R1–R4 (okrąg
  o promieniu błędu EGNOS) → po. Stała etykieta „Meldunki symulowane – demonstracja działania”.
- **Alerty**: odcięte miejscowości z tekstem komunikatu, pomocą na miejscu i elipsą obszaru pod Galileo EWSS.

Interfejs jest po polsku, z przełącznikiem PL / EN w panelu (albo `?lang=en` w adresie).

Stack: Vite + React + TypeScript + MapLibre GL. Strona jest statyczna, więc działa na Vercelu i offline.

## Dane

Wszystkie pliki w `public/data/` są prawdziwe: paczka `lifeline_team_package/frontend` z 28.11 (Copernicus EMS
EMSR756, OSM, GHSL, wyniki analizy dostępu, progi, patrol, alerty). Frontend tylko je czyta, niczego nie zmienia. Co frontend czyta z którego pliku i które klucze muszą się zgadzać:
**[CONTRACT.md](CONTRACT.md)**.

Próg 45 minut jest parametrem, nie normą: strona pokazuje go z gwiazdką i przypisem, a obok liczbę osób
bez żadnej trasy (2 595), która od progu nie zależy.

## Uruchomienie

```bash
npm install
npm run dev          # http://localhost:5173, z przeładowaniem na żywo
npm run offline      # build + podgląd na http://localhost:4173, dokładnie to, co pójdzie na Vercel
```

## Nowy przebieg analizy

1. `bash scripts/run_all.sh` w repo analizy, rozpakuj nowy zip do `public/data/` (nadpisz pliki).
2. `npm run dev`, otwórz konsolę przeglądarki (F12). Każde niepasujące ID pojawi się jako `[LIFELINE data] ...`.
3. Commit i push: Vercel sam wdroży nową wersję.

## Wdrożenie na Vercel

1. Wrzuć repo na GitHub.
2. vercel.com → **Add New → Project** → wybierz repo. Framework wykryje się sam (Vite); `vercel.json` ustawia
   build `npm run build` i katalog `dist`.
3. **Deploy**. Każdy push na `main` aktualizuje produkcję, każdy branch dostaje link podglądowy.

Albo z terminala: `npx vercel` (podgląd), `npx vercel --prod` (produkcja).

Dane mają nagłówek bez cache, więc po podmianie plików jury od razu widzi nowe liczby.

## Pokaz na scenie

| Klawisz | Działanie |
|---|---|
| → / spacja / PageDown | następny krok, w kroku 5 kolejna naprawa (działa też pilot do prezentacji) |
| ← / PageUp | wstecz |
| R | od początku |
| B | podkład OpenStreetMap (domyślnie włączony, gdy jest internet) |

W zakładce **Patrol** te same klawisze przechodzą po meldunkach (przed → R1 … R4 → po), więc pilot działa też tam.

Adres specjalny `?autoplay`: cała sekwencja sama z trzema naprawami, do nagrania zapasowego.

W kroku „Cut off” przełącznik optymistyczny / bazowy / pesymistyczny odpowiada na pytanie jury
„a jeśli Copernicus się myli?”.

Offline: `npm run offline` na laptopie i otwórz `http://localhost:4173`. Fonty i dane są w paczce,
mapa nie potrzebuje kafelków z internetu (bez sieci podkład OSM startuje wyłączony).

Meldunek R4 leży ok. 25 km na zachód od doliny: przy odtwarzaniu mapa do niego przelatuje. Bez internetu
nie widać tam dróg (w sieci dróg demo ich nie ma), więc ten krok najlepiej pokazywać z podkładem OSM.

## Struktura

```
src/App.tsx            zakładki, sekwencja demo, suwak progu, patrol, alerty, klawiatura, autoplay
src/MapView.tsx        MapLibre: warstwy, animacje, znaczniki interwencji, okręgi EGNOS, elipsy EWSS
src/StrategyChart.tsx  wykres strategii (najechanie, tabela)
src/data.ts            wczytanie paczki (NaN → null), model dla każdego progu, sprawdzenie zgodności ID
src/i18n.ts            wszystkie teksty interfejsu, PL i EN
src/icons.ts           ikony typów interwencji
src/types.ts           typy kontraktu danych
src/theme.ts           kolory (sprawdzone pod daltonizm), format liczb
```

Wymagane podpisy (`style.json → attribution`: Copernicus EMS EMSR756, GHSL, OpenStreetMap) są na mapie w prawym
górnym rogu i w stopce panelu.
