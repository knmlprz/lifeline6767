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
| `summary.json → network.headline_base` | `people_cut_off`, `people_cut_off_no_route`, `essential_facilities_unreachable`, `people_cut_off_outside_event_extent`, `best_first_intervention` (`group`, `names`, `intervention_type`, `intervention_label`, `people_reconnected`, `cems_ids`); `network.threshold_notice.pl/.en` (przypis *) |
| `thresholds.json` | `default_min`, `presets["30"\|"45"\|"60"\|"90"]`: `headline_base`, `scenarios`, `settlement_status.<scenariusz>[osm]`, `intervention_rank[group]`, `intervention_rv_people[group]`, `steps`, `strategies` |
| `interventions.geojson` (nowe pola) | `label`, `intervention_type`, `intervention_label`, `damaged_bridges` |
| `style.json` (nowe pola) | `intervention_type.<typ>.{color,icon,label}`, `field_report_decision.<decyzja>.{color,label}`, `verify_priority.color`, `attribution` |
| `verify_priority.geojson` | `verify_rank` (pokazujemy 1–5), `names`, `question`, `people_at_stake` |
| `field_reports.geojson` | `report_id`, położenie punktu |
| `field_reports_demo.json` | `threshold_min`, `simulated`, `decisions[]` (`report_id`, `observation`, `protection_level_m`, `osnma_authenticated`, `decision`, `reason`, `edge_ids`, `road`, `cems_status_before`, `status_after`), `before`/`after` (`headline_base`, `uncertainty_band_people_cut_off`, `settlement_status_base`) |
| `alerts.json` | `threshold_min`, `alerts[]` (`settlement_osm`, `settlement`, `status`, `people_affected`, `no_route_at_all`, `local_help.{name,minutes}`, `ewss_area.{centre_lat,centre_lon,semi_major_m,semi_minor_m,azimuth_deg}`, `text_pl`, `text_en`) |

Bez `thresholds.json` suwak progu znika, a strona działa na `summary.json` + `reconnect_steps.json` jak wcześniej.
Bez plików patrolu albo alertów nie ma odpowiedniej zakładki.

## Klucze, które muszą się zgadzać

| Klucz | Gdzie |
|---|---|
| `osm` miejscowości | `settlements.geojson` ↔ `reconnect_steps.json → steps[].settlements_*` |
| `group` naprawy | `interventions.geojson` ↔ `roads.geojson → intervention` ↔ `steps[].repaired_group` |
| `feature_id` CEMS | `damage_transport.geojson` ↔ `interventions.geojson → cems_ids` ↔ `best_first_intervention.cems_ids` |
| `edge_id` drogi | `roads.geojson` ↔ `field_reports_demo.json → decisions[].edge_ids` |
| `report_id` | `field_reports.geojson` ↔ `field_reports_demo.json → decisions[]` |

Przy starcie frontend sprawdza te powiązania. Każdy problem trafia do konsoli przeglądarki jako
`[LIFELINE data] ...`.

**Uwagi do paczki `lifeline_team_package` z 28.11** (frontend sobie z nimi radzi, ale warto poprawić u źródła):

1. `field_reports_demo.json` nie jest poprawnym JSON-em: 8 wartości `NaN` (R3 i R4: `edge_ids`, `road`,
   `cems_status_before`, `status_after`). Przeglądarka odrzuca taki plik; frontend zamienia `NaN` na `null`
   przy wczytywaniu. Poprawka w Pythonie: `df.where(df.notna(), None)` albo `json.dump(..., allow_nan=False)`.
2. W `field_reports_demo.json → after` numery grup są nadane od nowa: `best_first_intervention.group = 3`
   to w `interventions.geojson` grupa **4** (te same `cems_ids`, 1052,2 m), a w `intervention_order` jest
   grupa 26, której nie ma. Frontend dopasowuje #1 po `cems_ids`. Lepiej, żeby przebieg „po meldunkach”
   używał tych samych numerów grup co `interventions.geojson`.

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
