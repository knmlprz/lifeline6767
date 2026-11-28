# LIFELINE: frontend demo

Satellites show what was destroyed. LIFELINE shows who it disconnected.

Mapa EMSR756 (dolina Białej Lądeckiej) w pięciu krokach: sieć dróg → warstwa Copernicus → drogi znikają →
miejscowości odcięte → „Restore this first” → klik → gałąź wraca. Obok trzy liczby, kolejka napraw
i wykres porównania LIFELINE z dwoma baseline'ami.

Stack: Vite + React + TypeScript + MapLibre GL. Strona jest statyczna, więc działa na Vercelu i offline.

## Stan danych

| Plik w `public/data/` | Stan |
|---|---|
| `damage_transport`, `hazard_extent`, `not_analysed`, `aoi`, `image_footprints`, `summary`, `style` | **prawdziwe** (paczka Osoby 1) |
| `roads.geojson`, `towns.geojson`, `services.geojson`, `results.json` | **testowe** (`"mock": true`) |

Dane testowe robi `tools/make_mock_data.py`: szkielet dróg wyznacza z kształtu dolin, które pokazują szkody
CEMS, miejscowości i ludność wymyśla, a potem liczy prawdziwy algorytm z planu (Access, RV, strategia
zachłanna, baseline A i B, Monte Carlo). Liczby na ekranie są więc spójne, ale **nie są prawdziwe**,
dlatego strona pokazuje znacznik „Test data”. Znika sam, gdy `results.json` ma `"mock": false`.

Format plików i klucze między nimi: **[CONTRACT.md](CONTRACT.md)**.

## Uruchomienie

```bash
npm install
npm run dev          # http://localhost:5173, z przeładowaniem na żywo
npm run offline      # build + podgląd na http://localhost:4173, dokładnie to, co pójdzie na Vercel
npm run mock         # odtwarza dane testowe (wymaga: pip install networkx shapely)
```

## Podmiana na prawdziwe dane

1. Wrzuć pliki od Osób 2–4 do `public/data/` pod tymi samymi nazwami.
2. `npm run dev`, otwórz konsolę przeglądarki (F12). Każde niepasujące ID pojawi się jako `[LIFELINE data] ...`.
3. Brak `results.json` nie psuje strony: zostają prawdziwe warstwy Copernicus i informacja, czego brakuje.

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
| B | podkład OpenStreetMap (tylko z internetem) |

Adresy specjalne:
- `?autoplay`: cała sekwencja sama z trzema naprawami, do nagrania zapasowego.
- `?clean`: bez znacznika danych testowych (tylko do nagrania na prawdziwych danych).

Offline: `npm run offline` na laptopie i otwórz `http://localhost:4173`. Fonty i dane są w paczce,
mapa nie potrzebuje kafelków z internetu (podkład OSM jest domyślnie wyłączony).

## Struktura

```
src/App.tsx            sekwencja demo, panel decyzji, klawiatura, autoplay
src/MapView.tsx        MapLibre: warstwy, animacje, dymek „Restore this first”
src/StrategyChart.tsx  wykres strategii (najechanie, tabela, wybór strategii steruje mapą)
src/data.ts            wczytanie plików i sprawdzenie zgodności ID
src/types.ts           typy kontraktu danych
src/theme.ts           kolory (sprawdzone pod daltonizm), teksty kroków
tools/make_mock_data.py generator danych testowych = przykład eksportu dla Osób 2 i 4
```

Wymagane podpisy (Copernicus EMS, GHSL, OSM przy podkładzie) są na mapie w prawym górnym rogu.
