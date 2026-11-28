// Kontrakt danych: patrz CONTRACT.md. Zmiany tutaj = zmiany w kontrakcie z Osobami 1-4.

export type DamageStatus = 'closed' | 'likely_closed' | 'unknown'
export type RoadStatus = DamageStatus | 'open'

export interface Summary {
  event: { code: string; name: string; event_date: string; area: string }
  map_view: { bbox_4326: [number, number, number, number]; center_4326: [number, number]; zoom: number }
  damage_transport: Record<DamageStatus, { count: number; km: number }>
  bridges: number
  population_ghsl?: Record<string, number>
  imagery: { aoi: string; sensor: string; resolution_m: number; date: string; note?: string }[]
  attribution: string[]
}

export interface StyleSpec {
  lifeline_status: Record<RoadStatus, { color: string; width: number; label: string }>
  hazard_type: Record<string, { fill: string; opacity: number; label: string }>
  not_analysed: { fill: string; opacity: number; label: string }
}

export interface Repair {
  repair_id: string
  label: string
  transport_type: 'road' | 'bridge' | 'railway'
  lifeline_status: DamageStatus
  edge_ids: string[]
  feature_ids: string[]
  length_m: number
  road_class?: string
  people_reconnected: number
  rank: number
}

export interface Step {
  k: number
  repair_id: string
  people_reconnected: number
  cumulative_reconnected: number
  cut_off_town_ids: string[]
  facilities_unreachable_ids: string[]
  reconnected_town_ids: string[]
  reconnected_edge_ids?: string[]
}

export interface Strategy {
  label: string
  description?: string
  steps: Step[]
}

export type StrategyKey = 'lifeline' | 'nearest' | 'largest_road'

export interface Results {
  schema_version: number
  mock?: boolean
  mock_note?: string
  event: string
  generated_at?: string
  params: {
    threshold_min: number
    impassable_statuses: DamageStatus[]
    unknown_policy: 'open' | 'closed'
    access_service_types?: string[]
  }
  headline: {
    population_total: number
    people_cut_off: number
    facilities_unreachable: number
    facilities_total: number
    best_first_repair: { repair_id: string; people_reconnected: number } | null
  }
  baseline?: { no_access_town_ids: string[] }
  event_state: {
    closed_edge_ids: string[]
    cut_off_town_ids: string[]
    facilities_unreachable_ids: string[]
  }
  repairs: Repair[]
  strategies: Record<StrategyKey, Strategy>
  stability?: { runs: number; top_repair_share: number; assumptions?: Record<string, number> }
}

export type FC = GeoJSON.FeatureCollection & { mock?: boolean }

export interface AppData {
  summary: Summary
  style: StyleSpec
  damage: FC
  hazard: FC
  notAnalysed: FC | null
  aoi: FC | null
  roads: FC | null
  towns: FC | null
  services: FC | null
  results: Results | null
  missing: string[]
  isMock: boolean
}
