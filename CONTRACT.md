# Kontrakt danych: frontend LIFELINE

Wszystkie pliki leżą w `public/data/`. Frontend nic nie liczy: wyświetla to, co policzyły Osoby 1–4.
Współrzędne: GeoJSON, EPSG:4326, kolejność lon/lat.

Generator `tools/make_mock_data.py` tworzy pliki 2–5 w dokładnie tym formacie (na sztucznej sieci dróg),
więc jest też działającym przykładem eksportu dla Osób 2 i 4.

## Klucze, które muszą się zgadzać między plikami

| Klucz | Skąd | Gdzie musi pasować |
|---|---|---|
| `feature_id` | `damage_transport.geojson` (Osoba 1, stały między przebiegami) | `roads.geojson → feature_ids`, `results.json → repairs[].feature_ids` |
| `edge_id` | `roads.geojson` (Osoba 2) | `results.json → event_state.closed_edge_ids`, `repairs[].edge_ids`, `steps[].reconnected_edge_ids` |
| `town_id` | `towns.geojson` (Osoba 3) | `results.json → *_town_ids` |
| `service_id` | `services.geojson` (Osoba 2) | `results.json → facilities_unreachable_ids` |
| `repair_id` | `results.json → repairs[]` (Osoba 4) | `strategies.*.steps[].repair_id` |

Przy starcie frontend sprawdza te powiązania i wypisuje w konsoli przeglądarki każde ID, które nie pasuje
(`[LIFELINE data] ...`). Po podmianie plików: otwórz konsolę (F12) i sprawdź, czy jest pusta.

Statusy: `open` | `closed` | `likely_closed` | `unknown` (jak w paczce Osoby 1).

## 1. Od Osoby 1 (już są, prawdziwe)

`summary.json`, `style.json`, `damage_transport.geojson`, `hazard_extent.geojson`, `not_analysed.geojson`,
`aoi.geojson`, `image_footprints.geojson`. Wymagane do startu: `summary.json`, `style.json`,
`damage_transport.geojson`, `hazard_extent.geojson`.

## 2. `roads.geojson` (Osoba 2)

Uproszczone krawędzie grafu do rysowania (nie `graph.graphml`, którego przeglądarka nie wczyta).
Najlepiej scalić krawędzie OSM w ciągi o jednym statusie i klasie, zaokrąglić współrzędne do 5–6 miejsc.

```json
{ "type": "Feature",
  "geometry": { "type": "LineString", "coordinates": [[16.86, 50.31], [16.87, 50.32]] },
  "properties": {
    "edge_id": "E043",
    "status": "closed",
    "road_class": "primary",          // primary | secondary | tertiary (grubość linii)
    "feature_ids": ["AOI19_GRA_MONIT01_L0051_0"],   // odcinki CEMS, które ją uszkodziły; [] dla open
    "length_m": 412, "travel_time_s": 30,
    "way_id": "W22"                   // opcjonalne
  } }
```

## 3. `towns.geojson` (Osoba 3)

```json
{ "type": "Feature", "geometry": { "type": "Point", "coordinates": [16.87, 50.30] },
  "properties": { "town_id": "T01", "name": "Stronie Śląskie", "population": 5200 } }
```

## 4. `services.geojson` (Osoba 2)

```json
{ "type": "Feature", "geometry": { "type": "Point", "coordinates": [16.65, 50.43] },
  "properties": { "service_id": "S0", "name": "Szpital Kłodzko", "type": "hospital" } }
```
`type`: `hospital` | `aid_point` | `fire_station` | `shelter` (każdy ma swoją ikonę).

## 5. `results.json` (Osoba 4)

```jsonc
{
  "schema_version": 1,
  "mock": false,                       // true pokazuje znacznik "Test data"
  "event": "EMSR756",
  "params": { "threshold_min": 30, "impassable_statuses": ["closed", "likely_closed"], "unknown_policy": "open" },
  "headline": {
    "population_total": 14963,
    "people_cut_off": 0,               // PEOPLE CUT OFF
    "facilities_unreachable": 0,       // ESSENTIAL FACILITIES UNREACHABLE
    "facilities_total": 0,
    "best_first_repair": { "repair_id": "R-W22", "people_reconnected": 0 }   // BEST FIRST REPAIR
  },
  "baseline": { "no_access_town_ids": [] },        // bez dostępu już przed zdarzeniem (szare)
  "event_state": {
    "closed_edge_ids": ["E043"],                   // nieprzejezdne po zdarzeniu
    "cut_off_town_ids": ["T03"],                   // straciły dostęp przez zdarzenie
    "facilities_unreachable_ids": ["S1"]
  },
  "repairs": [{
    "repair_id": "R-W22", "label": "Most, ul. Kościuszki", "transport_type": "bridge",
    "lifeline_status": "likely_closed", "edge_ids": ["E043", "E045"], "feature_ids": ["..."],
    "length_m": 1117, "people_reconnected": 710, "rank": 1
  }],
  "strategies": {                                  // trzy krzywe do wykresu, ten sam format
    "lifeline":     { "label": "LIFELINE",       "steps": [ /* Step */ ] },
    "nearest":      { "label": "Nearest damage", "steps": [] },
    "largest_road": { "label": "Largest road",   "steps": [] }
  },
  "stability": { "runs": 120, "top_repair_share": 0.56 }   // opcjonalne
}
```

`Step` = stan po k-tej naprawie danej strategii:

```json
{ "k": 1, "repair_id": "R-W22", "people_reconnected": 710, "cumulative_reconnected": 710,
  "cut_off_town_ids": ["T04"], "facilities_unreachable_ids": ["S1"],
  "reconnected_town_ids": ["T08"], "reconnected_edge_ids": ["E039", "E043"] }
```

`reconnected_edge_ids` (opcjonalne): drogi na trasie odzyskanych miejscowości do usługi; to one świecą
na zielono po kliknięciu ("cała gałąź robi się zielona").

## Ważna uwaga dla Osoby 4

W dolinach sieć dróg jest drzewem, a szkody CEMS leżą jedna za drugą. Naprawa jednego krótkiego odcinka
zwykle daje RV(e) = 0, bo kilometr dalej jest następna przerwa. Na danych testowych tak wyszło dla
wszystkich pojedynczych odcinków. Dlatego `repairs[]` mają listę `edge_ids`: jedna naprawa = cała droga
między skrzyżowaniami lub miejscowościami. Jeśli i tak RV = 0, generator sprawdza pary napraw.
