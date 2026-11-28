# Pliki, które czyta frontend LIFELINE

Wszystko w `public/data/`, GeoJSON w EPSG:4326 (lon/lat). Format = paczka `lifeline_frontend_data`
z `bash scripts/run_all.sh`. Po każdym nowym przebiegu wystarczy podmienić pliki; frontend nic nie liczy.

## Wymagane do startu
`summary.json`, `style.json`, `damage_transport.geojson`, `hazard_extent.geojson`.
Bez plików sieciowych strona pokazuje same warstwy Copernicus i informację, czego brakuje.

## Co frontend bierze z którego pliku

| Plik | Pola używane przez frontend |
|---|---|
| `summary.json` | `event`, `imagery`, `attribution`, `network.scenarios.{optimistic,base,pessimistic}` (`people_cut_off`, `people_cut_off_no_route`, `essential_facilities_unreachable`), `network.threshold_min` |
| `damage_transport.geojson` | `feature_id`, `lifeline_status`, `cems_class`, `transport_type`, `name`, `image_sensor`, `image_date` |
| `roads.geojson` | `edge_id`, `status` (`open`/`closed`/`likely_closed`/`unknown`), `highway` (grubość linii), `intervention` (nr grupy naprawy lub null) |
| `interventions.geojson` | `group`, `lifeline_rank`, `rv_people`, `damaged_m`, `worst_status`, `has_bridge`, `names`, `cems_ids` (lista `feature_id` rozdzielona `;`) |
| `settlements.geojson` | `osm` (klucz), `name`, `pop`, `status_<scenariusz>` (`cut_off`/`partial`/`ok`), `lost_<scenariusz>` |
| `reconnect_steps.json` | `threshold_min`, `scenario`, `steps[]` (`step`, `repaired_group`, `people_cut_off`, `settlements_cut_off`, `settlements_partial`), `strategies.{LIFELINE,B_largest_road,A_nearest_damage}.cum_people_reconnected` |
| `hospitals.geojson` | `name`, położenie (wskaźnik na krawędzi mapy) |
| `services.geojson` | `name`, `amenity` |
| `not_analysed`, `aoi` (`kind` = `aoi`) | geometrie |

## Klucze, które muszą się zgadzać

| Klucz | Gdzie |
|---|---|
| `osm` miejscowości | `settlements.geojson` ↔ `reconnect_steps.json → steps[].settlements_*` |
| `group` naprawy | `interventions.geojson` ↔ `roads.geojson → intervention` ↔ `steps[].repaired_group` |
| `feature_id` CEMS | `damage_transport.geojson` ↔ `interventions.geojson → cems_ids` |

Przy starcie frontend sprawdza te powiązania. Każdy problem trafia do konsoli przeglądarki jako
`[LIFELINE data] ...`. Na paczce z 28.11 konsola jest pusta.

## Jak frontend interpretuje dane

- Scenariusze niepewności: optymistyczny = nieprzejezdne tylko `closed`; bazowy = `closed` + `likely_closed`;
  pesymistyczny = także `unknown`. Kolory miejscowości z `status_<scenariusz>`.
- Kroki napraw są tylko dla scenariusza bazowego (`reconnect_steps.scenario`). Kliknięcie naprawy przełącza
  widok na bazowy.
- Zysk z naprawy = różnica `people_cut_off` między krokami (nie `rv_people`, które jest wartością
  pojedynczej naprawy; np. naprawa #3 ma `rv_people` = 0, ale po naprawach #1 i #2 daje 476 osób).
- Baseline'y (`A_nearest_damage`, `B_largest_road`) mają tylko krzywe, więc są na wykresie, ale nie na mapie.
- „Essential facilities unreachable” jest znane tylko dla stanu po zdarzeniu; po naprawach panel pisze
  „before repairs”.

## Czego by się przydało (opcjonalnie)

- `steps[].facilities_unreachable`: liczba placówek po każdej naprawie.
- Stan `settlements` po krokach dla baseline'ów, żeby pokazać je też na mapie.
- Wynik testu stabilności (Monte Carlo), np. `stability.top_repair_share`; panel ma na to miejsce.
