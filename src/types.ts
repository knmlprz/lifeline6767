// Model danych frontendu. Pliki zespołu (format: CONTRACT.md) tłumaczy na ten model src/data.ts.

export type DamageStatus = 'closed' | 'likely_closed' | 'unknown'
export type RoadStatus = DamageStatus | 'open'
export type ScenarioKey = 'optimistic' | 'base' | 'pessimistic'
export type CurveKey = 'lifeline' | 'largest_road' | 'nearest'

export type FC = GeoJSON.FeatureCollection

export interface Summary {
  event: { code: string; name: string; event_date: string; area: string }
  map_view: { bbox_4326: [number, number, number, number]; center_4326: [number, number]; zoom: number }
  imagery: { aoi: string; sensor: string; resolution_m: number; date: string; note?: string }[]
  attribution: string[]
  network?: {
    headline_base: {
      people_cut_off: number
      people_cut_off_no_route: number
      people_beyond_threshold_only?: number
      essential_facilities_unreachable: number
      best_first_repair?: { group: number; names: string; people_reconnected: number; has_bridge: boolean; damaged_m: number }
    }
    scenarios: Record<ScenarioKey, {
      people_cut_off: number
      people_cut_off_no_route: number
      essential_facilities_unreachable: number
      impassable_edges?: number
    }>
    threshold_min: number
  }
}

export interface StyleSpec {
  lifeline_status: Record<RoadStatus, { color: string; width: number; label: string }>
  hazard_type: Record<string, { fill: string; opacity: number; label: string }>
  not_analysed: { fill: string; opacity: number; label: string }
}

export interface Repair {
  group: number
  rank: number | null // pozycja w kolejności LIFELINE (1-10), null = poza top 10
  label: string
  names: string
  hasBridge: boolean
  worstStatus: DamageStatus
  damagedM: number
  rvPeople: number // wartość pojedynczej naprawy w stanie po zdarzeniu
  edgeIds: string[] // roads.geojson edge_id
  featureIds: string[] // damage_transport feature_id (CEMS)
}

export interface Step {
  k: number // 0 = stan po zdarzeniu, k = po k-tej naprawie LIFELINE
  group: number | null // naprawiona grupa w tym kroku
  peopleCutOff: number
  cut: string[] // osm id miejscowości odciętych (>= 50% bez dostępu)
  partial: string[] // częściowo odciętych
}

export interface ScenarioState {
  key: ScenarioKey
  peopleCutOff: number
  noRoute: number
  facilitiesUnreachable: number
  impassable: RoadStatus[]
  cut: string[]
  partial: string[]
}

export interface Network {
  thresholdMin: number
  repairs: Map<number, Repair>
  steps: Step[] // tylko scenariusz bazowy
  scenarios: Record<ScenarioKey, ScenarioState>
  curves: { key: CurveKey; label: string; values: number[] }[] // skumulowani odzyskani, od 0
  stepScenario: ScenarioKey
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
  network: Network | null
  missing: string[]
  bounds: [number, number, number, number]
}
