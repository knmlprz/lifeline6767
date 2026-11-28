# LIFELINE: frontend demo

Satellites show what was destroyed. LIFELINE shows who it disconnected.

Mapa EMSR756 (dolina Białej Lądeckiej) w pięciu krokach: sieć dróg → warstwa Copernicus → drogi znikają →
miejscowości odcięte → „Restore this first” → klik → gałąź wraca. Obok trzy liczby, kolejka napraw
i wykres porównania LIFELINE z dwoma baseline'ami.

Stack: Vite + React + TypeScript + MapLibre GL. Strona jest statyczna, więc działa na Vercelu i offline.

## Dane

Wszystkie pliki w `public/data/` są prawdziwe: paczka `lifeline_frontend_data` z 28.11 (Copernicus EMS EMSR756,
OSM, GHSL, wyniki analizy dostępu). Co frontend czyta z którego pliku i które klucze muszą się zgadzać:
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

Adres specjalny `?autoplay`: cała sekwencja sama z trzema naprawami, do nagrania zapasowego.

W kroku „Cut off” przełącznik optymistyczny / bazowy / pesymistyczny odpowiada na pytanie jury
„a jeśli Copernicus się myli?”.

Offline: `npm run offline` na laptopie i otwórz `http://localhost:4173`. Fonty i dane są w paczce,
mapa nie potrzebuje kafelków z internetu (podkład OSM jest domyślnie wyłączony).

## Struktura

```
src/App.tsx            sekwencja demo, panel decyzji, scenariusze, klawiatura, autoplay
src/MapView.tsx        MapLibre: warstwy, animacje, dymek „Restore this first”
src/StrategyChart.tsx  wykres strategii (najechanie, tabela, wybór strategii steruje mapą)
src/data.ts            wczytanie paczki, tłumaczenie na model frontendu, sprawdzenie zgodności ID
src/types.ts           typy kontraktu danych
src/theme.ts           kolory (sprawdzone pod daltonizm), teksty kroków
```

Wymagane podpisy (Copernicus EMS, GHSL, OpenStreetMap) są na mapie w prawym górnym rogu.
