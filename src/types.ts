// Model danych frontendu. Pliki zespołu (format: CONTRACT.md) tłumaczy na ten model src/data.ts.

export type DamageStatus = 'closed' | 'likely_closed' | 'unknown'
export type RoadStatus = DamageStatus | 'open'
export type ScenarioKey = 'optimistic' | 'base' | 'pessimistic'
export type CurveKey = 'lifeline' | 'largest_road' | 'nearest'
export type TownStatus = 'cut_off' | 'partial' | 'ok'
export type Mode = 'demo' | 'patrol' | 'alerts'

export type FC = GeoJSON.FeatureCollection

export interface RawHeadline {
  people_cut_off: number
  people_cut_off_no_route: number
  people_cut_off_outside_event_extent?: number
  people_beyond_threshold_only?: number
  essential_facilities_unreachable: number
  best_first_intervention?: {
    group: number; names: string; intervention_type?: string; intervention_label?: string
    people_reconnected: number; has_bridge?: boolean; damaged_m?: number
  }
  best_first_repair?: { group: number; names: string; people_reconnected: number; has_bridge: boolean; damaged_m: number }
}

export interface RawScenario {
  people_cut_off: number
  people_cut_off_no_route: number
  people_cut_off_outside_event_extent?: number
  essential_facilities_unreachable: number
  impassable_edges?: number
}

export interface Summary {
  event: { code: string; name: string; event_date: string; area: string }
  map_view: { bbox_4326: [number, number, number, number]; center_4326: [number, number]; zoom: number }
  imagery: { aoi: string; sensor: string; resolution_m: number; date: string; note?: string }[]
  attribution: string[]
  network?: {
    headline_base: RawHeadline
    scenarios: Record<ScenarioKey, RawScenario>
    threshold_min: number
    threshold_notice?: { pl?: string; en?: string }
  }
}

export interface StyleSpec {
  lifeline_status: Record<RoadStatus, { color: string; width: number; label: string }>
  hazard_type: Record<string, { fill: string; opacity: number; label: string }>
  not_analysed: { fill: string; opacity: number; label: string }
  intervention_type?: Record<string, { color: string; icon: string; label: string }>
  field_report_decision?: Record<string, { color: string; label: string }>
  verify_priority?: { color: string; label: string }
  attribution?: string[]
}

export interface Repair {
  group: number
  rank: number | null // pozycja w kolejności LIFELINE (1-10) dla danego progu, null = poza top 10
  label: string // czytelna nazwa (pole label z paczki)
  names: string
  type: string // intervention_type
  typeLabel: string // intervention_label (PL, pełny opis)
  damagedBridges: number
  hasBridge: boolean
  worstStatus: DamageStatus
  damagedM: number
  rvPeople: number // wartość pojedynczej naprawy w stanie po zdarzeniu (dla danego progu)
  edgeIds: string[] // roads.geojson edge_id
  featureIds: string[] // damage_transport feature_id (CEMS)
  at: [number, number] // punkt na linii do znacznika i dymka
}

export interface Step {
  k: number // 0 = stan po zdarzeniu, k = po k-tej naprawie LIFELINE
  group: number | null
  peopleCutOff: number
  noRoute: number | null
  cut: string[]
  partial: string[]
}

export interface ScenarioState {
  key: ScenarioKey
  peopleCutOff: number
  noRoute: number
  outside: number | null
  facilitiesUnreachable: number
  impassable: RoadStatus[]
  cut: string[]
  partial: string[]
}

export interface Headline {
  peopleCutOff: number
  noRoute: number
  outside: number | null
  facilities: number
  best: { group: number; names: string; type: string; typeLabel: string; people: number } | null
}

export interface Network {
  thresholdMin: number
  headline: Headline
  repairs: Map<number, Repair>
  steps: Step[] // tylko scenariusz bazowy
  scenarios: Record<ScenarioKey, ScenarioState>
  curves: { key: CurveKey; label: string; values: number[] }[] // skumulowani odzyskani, od 0
  stepScenario: ScenarioKey
  lost: Record<ScenarioKey, Record<string, number>> | null // osoby bez dostępu w miejscowości (tylko próg z settlements.geojson)
}

export interface Report {
  id: string
  observation: string
  protectionM: number
  osnma: boolean
  decision: string
  reason: string
  road: string | null
  edgeIds: string[]
  before: string | null
  after: string | null
  at: [number, number] | null
}

export interface PatrolSide {
  headline: Headline
  band: Partial<Record<ScenarioKey, number>>
  order: number[]
  cut: string[]
  partial: string[]
}

export interface PatrolDemo {
  thresholdMin: number
  simulated: boolean
  maxProtectionM: number | null
  reports: Report[]
  before: PatrolSide
  after: PatrolSide
}

export interface Alert {
  osm: string
  settlement: string
  status: TownStatus
  people: number
  noRoute: boolean
  rank: number | null
  help: { name: string; amenity: string; minutes: number } | null
  area: { lat: number; lon: number; a: number; b: number; az: number } | null
  textPl: string
  textEn: string
}

export interface AppData {
  summary: Summary
  style: StyleSpec
  damage: FC
  hazard: FC
  notAnalysed: FC | null
  aoi: FC | null
  roads: FC | null
  settlements: FC | null
  services: FC | null
  hospitals: FC | null
  interventions: FC | null
  network: Network | null // próg domyślny
  networks: Map<number, Network> // wszystkie progi z thresholds.json (albo tylko domyślny)
  thresholds: number[]
  notice: { pl: string; en: string }
  verify: FC | null
  reports: FC | null
  patrol: PatrolDemo | null
  alerts: { thresholdMin: number; items: Alert[] } | null
  attribution: string[]
  missing: string[]
  bounds: [number, number, number, number]
}
