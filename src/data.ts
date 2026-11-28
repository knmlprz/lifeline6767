import type { AppData, FC, Results, StyleSpec, Summary } from './types'

// Pliki leżą w public/data/ i są serwowane statycznie (Vercel i `vite preview` offline).
const BASE = `${import.meta.env.BASE_URL}data/`

async function get<T>(name: string, required: boolean, missing: string[]): Promise<T | null> {
  try {
    const res = await fetch(BASE + name, { cache: 'no-cache' })
    if (!res.ok) throw new Error(`${res.status}`)
    return (await res.json()) as T
  } catch (err) {
    missing.push(name)
    if (required) throw new Error(`Missing required file data/${name} (${String(err)})`)
    return null
  }
}

export async function loadData(): Promise<AppData> {
  const missing: string[] = []
  const [summary, style, damage, hazard, notAnalysed, aoi, roads, towns, services, results] = await Promise.all([
    get<Summary>('summary.json', true, missing),
    get<StyleSpec>('style.json', true, missing),
    get<FC>('damage_transport.geojson', true, missing),
    get<FC>('hazard_extent.geojson', true, missing),
    get<FC>('not_analysed.geojson', false, missing),
    get<FC>('aoi.geojson', false, missing),
    get<FC>('roads.geojson', false, missing),
    get<FC>('towns.geojson', false, missing),
    get<FC>('services.geojson', false, missing),
    get<Results>('results.json', false, missing),
  ])

  const problems = results ? checkResults(results, roads, towns, damage!) : []
  problems.forEach((p) => console.warn(`[LIFELINE data] ${p}`))

  return {
    summary: summary!,
    style: style!,
    damage: damage!,
    hazard: hazard!,
    notAnalysed,
    aoi,
    roads,
    towns,
    services,
    results,
    missing,
    isMock: Boolean(results?.mock || roads?.mock || towns?.mock),
  }
}

// Sprawdza, czy ID w results.json pasują do map. Błędy trafiają do konsoli, żeby
// przy podmianie prawdziwych plików od razu było widać, który klucz się nie zgadza.
function checkResults(r: Results, roads: FC | null, towns: FC | null, damage: FC): string[] {
  const out: string[] = []
  const edgeIds = new Set(roads?.features.map((f) => f.properties?.edge_id))
  const townIds = new Set(towns?.features.map((f) => f.properties?.town_id))
  const featureIds = new Set(damage.features.map((f) => f.properties?.feature_id))
  for (const rep of r.repairs) {
    rep.edge_ids.filter((e) => !edgeIds.has(e)).forEach((e) => out.push(`repair ${rep.repair_id}: edge_id ${e} not in roads.geojson`))
    rep.feature_ids.filter((f) => !featureIds.has(f)).forEach((f) => out.push(`repair ${rep.repair_id}: feature_id ${f} not in damage_transport.geojson`))
  }
  const repairIds = new Set(r.repairs.map((x) => x.repair_id))
  for (const [key, s] of Object.entries(r.strategies)) {
    for (const st of s.steps) {
      if (!repairIds.has(st.repair_id)) out.push(`strategy ${key} step ${st.k}: unknown repair_id ${st.repair_id}`)
      st.cut_off_town_ids.filter((t) => !townIds.has(t)).forEach((t) => out.push(`strategy ${key} step ${st.k}: town_id ${t} not in towns.geojson`))
    }
  }
  return out
}
