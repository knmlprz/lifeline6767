import type { AppData, CurveKey, DamageStatus, FC, Network, Repair, RoadStatus, ScenarioKey, StyleSpec, Summary } from './types'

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

interface ReconnectSteps {
  threshold_min: number
  scenario: ScenarioKey
  strategies: Record<string, { order: number[]; cum_people_reconnected: number[] }>
  steps: { step: number; repaired_group: number | null; people_cut_off: number; settlements_cut_off: string[]; settlements_partial: string[] }[]
}

// Które statusy są nieprzejezdne w danym scenariuszu niepewności.
const IMPASSABLE: Record<ScenarioKey, RoadStatus[]> = {
  optimistic: ['closed'],
  base: ['closed', 'likely_closed'],
  pessimistic: ['closed', 'likely_closed', 'unknown'],
}

const CURVES: { key: CurveKey; src: string; label: string }[] = [
  { key: 'lifeline', src: 'LIFELINE', label: 'LIFELINE' },
  { key: 'largest_road', src: 'B_largest_road', label: 'Largest road' },
  { key: 'nearest', src: 'A_nearest_damage', label: 'Nearest damage' },
]

export async function loadData(): Promise<AppData> {
  const missing: string[] = []
  const [summary, style, damage, hazard, notAnalysed, aoi, roads, settlements, services, hospitals, interventions, steps] =
    await Promise.all([
      get<Summary>('summary.json', true, missing),
      get<StyleSpec>('style.json', true, missing),
      get<FC>('damage_transport.geojson', true, missing),
      get<FC>('hazard_extent.geojson', true, missing),
      get<FC>('not_analysed.geojson', false, missing),
      get<FC>('aoi.geojson', false, missing),
      get<FC>('roads.geojson', false, missing),
      get<FC>('settlements.geojson', false, missing),
      get<FC>('services.geojson', false, missing),
      get<FC>('hospitals.geojson', false, missing),
      get<FC>('interventions.geojson', false, missing),
      get<ReconnectSteps>('reconnect_steps.json', false, missing),
    ])

  const network = roads && settlements && interventions && steps && summary!.network
    ? buildNetwork(summary!, roads, settlements, interventions, steps)
    : null
  if (network) check(network, roads!, settlements!, damage!).forEach((p) => console.warn(`[LIFELINE data] ${p}`))

  return {
    summary: summary!, style: style!, damage: damage!, hazard: hazard!,
    notAnalysed, aoi, roads, settlements, services, hospitals, interventions, network, missing,
    bounds: viewBounds(summary!, settlements, aoi),
  }
}

function buildNetwork(summary: Summary, roads: FC, settlements: FC, interventions: FC, rs: ReconnectSteps): Network {
  const net = summary.network!
  const edgesByGroup = new Map<number, string[]>()
  for (const f of roads.features) {
    const g = f.properties?.intervention
    if (g === null || g === undefined) continue
    if (!edgesByGroup.has(g)) edgesByGroup.set(g, [])
    edgesByGroup.get(g)!.push(f.properties!.edge_id)
  }

  const repairs = new Map<number, Repair>()
  for (const f of interventions.features) {
    const p = f.properties!
    repairs.set(p.group, {
      group: p.group,
      rank: p.lifeline_rank ?? null,
      label: repairLabel(p.names, p.has_bridge, f.geometry, settlements),
      names: p.names,
      hasBridge: Boolean(p.has_bridge),
      worstStatus: p.worst_status as DamageStatus,
      damagedM: p.damaged_m,
      rvPeople: p.rv_people,
      edgeIds: edgesByGroup.get(p.group) ?? [],
      featureIds: String(p.cems_ids ?? '').split(';').filter(Boolean),
    })
  }

  const scenarios = {} as Network['scenarios']
  for (const key of ['optimistic', 'base', 'pessimistic'] as ScenarioKey[]) {
    const s = net.scenarios[key]
    const ids = (status: string) => settlements.features.filter((f) => f.properties?.[`status_${key}`] === status).map((f) => f.properties!.osm as string)
    scenarios[key] = {
      key,
      peopleCutOff: s.people_cut_off,
      noRoute: s.people_cut_off_no_route,
      facilitiesUnreachable: s.essential_facilities_unreachable,
      impassable: IMPASSABLE[key],
      cut: ids('cut_off'),
      partial: ids('partial'),
    }
  }

  return {
    thresholdMin: rs.threshold_min ?? net.threshold_min,
    repairs,
    stepScenario: rs.scenario ?? 'base',
    steps: rs.steps.map((s) => ({
      k: s.step, group: s.repaired_group, peopleCutOff: s.people_cut_off,
      cut: s.settlements_cut_off, partial: s.settlements_partial,
    })),
    scenarios,
    curves: CURVES.filter((c) => rs.strategies[c.src]).map((c) => ({
      key: c.key, label: c.label, values: [0, ...rs.strategies[c.src].cum_people_reconnected],
    })),
  }
}

function coordsOf(g: GeoJSON.Geometry): [number, number][] {
  const out: [number, number][] = []
  const walk = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === 'number') out.push(c as [number, number])
    else if (Array.isArray(c)) c.forEach(walk)
  }
  if ('coordinates' in g) walk(g.coordinates)
  return out
}

export function centroidOf(g: GeoJSON.Geometry): [number, number] {
  const pts = coordsOf(g)
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length
  const my = pts.reduce((a, p) => a + p[1], 0) / pts.length
  // punkt leżący na linii, najbliższy środka (żeby dymek nie wisiał w pustce)
  return pts.reduce((b, p) => (Math.hypot(p[0] - mx, p[1] - my) < Math.hypot(b[0] - mx, b[1] - my) ? p : b), pts[0])
}

function repairLabel(names: string, hasBridge: boolean, geom: GeoJSON.Geometry, settlements: FC): string {
  const list = String(names ?? '').split(';').map((s) => s.trim()).filter((s) => s && s !== '(bez nazwy)')
  if (list.length) return list.slice(0, 2).join(', ')
  const [x, y] = centroidOf(geom)
  let best = ''
  let bd = Infinity
  for (const f of settlements.features) {
    const [sx, sy] = (f.geometry as GeoJSON.Point).coordinates
    const d = Math.hypot((sx - x) * 0.64, sy - y)
    if (d < bd) { bd = d; best = f.properties!.name }
  }
  return `${hasBridge ? 'Road and bridge' : 'Road'} near ${best}`
}

function viewBounds(summary: Summary, settlements: FC | null, aoi: FC | null): [number, number, number, number] {
  const pts: [number, number][] = []
  settlements?.features.forEach((f) => pts.push((f.geometry as GeoJSON.Point).coordinates as [number, number]))
  aoi?.features.filter((f) => f.properties?.kind === 'aoi').forEach((f) => pts.push(...coordsOf(f.geometry)))
  if (!pts.length) return summary.map_view.bbox_4326
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

// Sprawdza powiązania ID między plikami; problemy trafiają do konsoli przeglądarki.
function check(n: Network, roads: FC, settlements: FC, damage: FC): string[] {
  const out: string[] = []
  const sIds = new Set(settlements.features.map((f) => f.properties?.osm))
  const fIds = new Set(damage.features.map((f) => f.properties?.feature_id))
  const eIds = new Set(roads.features.map((f) => f.properties?.edge_id))
  for (const s of n.steps) {
    if (s.group !== null && !n.repairs.has(s.group)) out.push(`step ${s.k}: repaired_group ${s.group} not in interventions.geojson`)
    ;[...s.cut, ...s.partial].filter((i) => !sIds.has(i)).forEach((i) => out.push(`step ${s.k}: settlement ${i} not in settlements.geojson`))
  }
  for (const r of n.repairs.values()) {
    if (!r.edgeIds.length) out.push(`intervention ${r.group}: no roads with intervention = ${r.group}`)
    r.edgeIds.filter((e) => !eIds.has(e)).forEach((e) => out.push(`intervention ${r.group}: edge ${e} missing`))
    r.featureIds.filter((f) => !fIds.has(f)).forEach((f) => out.push(`intervention ${r.group}: CEMS id ${f} not in damage_transport.geojson`))
  }
  return out
}
