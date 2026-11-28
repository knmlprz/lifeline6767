import type {
  Alert, AppData, CurveKey, DamageStatus, FC, Headline, Network, PatrolDemo, PatrolSide, RawHeadline, RawScenario,
  Repair, Report, RoadStatus, ScenarioKey, StyleSpec, Summary, TownStatus,
} from './types'

// Pliki leżą w public/data/ i są serwowane statycznie (Vercel i `vite preview` offline).
const BASE = `${import.meta.env.BASE_URL}data/`
const warn = (msg: string) => console.warn(`[LIFELINE data] ${msg}`)

// Python zapisuje brakujące wartości jako NaN, czego JSON.parse w przeglądarce nie przyjmuje.
// Nie zmieniamy plików zespołu: zamieniamy NaN na null przy wczytywaniu i zgłaszamy to w konsoli.
function parseLenient(name: string, txt: string): unknown {
  try {
    return JSON.parse(txt)
  } catch (err) {
    const fixed = txt.replace(/(:|\[|,)\s*-?(NaN|Infinity)\b/g, '$1 null')
    if (fixed === txt) throw err
    warn(`${name}: contains NaN/Infinity (not valid JSON). Read as null; please export with NaN → null.`)
    return JSON.parse(fixed)
  }
}

async function get<T>(name: string, required: boolean, missing: string[]): Promise<T | null> {
  try {
    const res = await fetch(BASE + name, { cache: 'no-cache' })
    if (!res.ok) throw new Error(`${res.status}`)
    return parseLenient(name, await res.text()) as T
  } catch (err) {
    missing.push(name)
    if (required) throw new Error(`Missing required file data/${name} (${String(err)})`)
    return null
  }
}

interface RawStep {
  step: number; repaired_group: number | null; people_cut_off: number; people_cut_off_no_route?: number
  settlements_cut_off: string[]; settlements_partial: string[]
}
type RawStrategies = Record<string, { order: number[]; cum_people_reconnected: number[] }>

interface ReconnectSteps {
  threshold_min: number
  scenario: ScenarioKey
  strategies: RawStrategies
  steps: RawStep[]
}

interface RawPreset {
  headline_base: RawHeadline
  scenarios: Record<ScenarioKey, RawScenario>
  settlement_status: Partial<Record<ScenarioKey, Record<string, TownStatus>>>
  intervention_rank: Record<string, number | null>
  intervention_rv_people: Record<string, number>
  strategies: RawStrategies
  steps: RawStep[]
}

interface Thresholds { default_min: number; notice?: string; presets: Record<string, RawPreset> }

interface RawPatrolSide {
  headline_base: RawHeadline
  uncertainty_band_people_cut_off?: Partial<Record<ScenarioKey, number>>
  intervention_order?: number[]
  settlement_status_base?: Record<string, TownStatus>
}
interface RawPatrol {
  threshold_min: number
  simulated?: boolean
  rules?: { max_protection_level_m?: number }
  decisions?: Record<string, unknown>[]
  before: RawPatrolSide
  after: RawPatrolSide
}
interface RawAlerts {
  threshold_min: number
  alerts: {
    settlement_osm: string; settlement: string; status: TownStatus; people_affected: number; no_route_at_all?: boolean
    reconnected_by_intervention_rank?: number | null
    local_help?: { name?: string; amenity?: string; minutes?: number } | null
    ewss_area?: { centre_lat: number; centre_lon: number; semi_major_m: number; semi_minor_m: number; azimuth_deg: number } | null
    text_pl?: string; text_en?: string
  }[]
}

// Które statusy są nieprzejezdne w danym scenariuszu niepewności.
const IMPASSABLE: Record<ScenarioKey, RoadStatus[]> = {
  optimistic: ['closed'],
  base: ['closed', 'likely_closed'],
  pessimistic: ['closed', 'likely_closed', 'unknown'],
}
const SCENARIOS: ScenarioKey[] = ['optimistic', 'base', 'pessimistic']

const CURVES: { key: CurveKey; src: string; label: string }[] = [
  { key: 'lifeline', src: 'LIFELINE', label: 'LIFELINE' },
  { key: 'largest_road', src: 'B_largest_road', label: 'Largest road' },
  { key: 'nearest', src: 'A_nearest_damage', label: 'Nearest damage' },
]

export async function loadData(): Promise<AppData> {
  const missing: string[] = []
  const [summary, style, damage, hazard, notAnalysed, aoi, roads, settlements, services, hospitals, interventions, steps,
    thresholds, verify, reports, patrolRaw, alertsRaw] = await Promise.all([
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
    get<Thresholds>('thresholds.json', false, missing),
    get<FC>('verify_priority.geojson', false, missing),
    get<FC>('field_reports.geojson', false, missing),
    get<RawPatrol>('field_reports_demo.json', false, missing),
    get<RawAlerts>('alerts.json', false, missing),
  ])

  const networks = new Map<number, Network>()
  let defaultT = summary!.network?.threshold_min ?? steps?.threshold_min ?? 45
  const base = roads && settlements && interventions ? baseRepairs(roads, settlements, interventions) : null

  if (base && steps && summary!.network) {
    const lostT = steps.threshold_min ?? summary!.network.threshold_min
    if (thresholds?.presets && Object.keys(thresholds.presets).length) {
      defaultT = thresholds.default_min ?? defaultT
      for (const [t, p] of Object.entries(thresholds.presets)) {
        networks.set(Number(t), buildNetwork(Number(t), p, base, settlements!, Number(t) === lostT))
      }
    } else {
      networks.set(lostT, buildNetwork(lostT, fallbackPreset(summary!, settlements!, interventions!, steps), base, settlements!, true))
    }
    if (!networks.has(defaultT)) defaultT = [...networks.keys()][0]
  }

  const patrol = patrolRaw && base ? buildPatrol(patrolRaw, reports, base) : null
  const alerts = alertsRaw ? buildAlerts(alertsRaw) : null

  for (const n of networks.values()) check(n, roads!, settlements!, damage!).forEach(warn)
  if (patrol) checkPatrol(patrol, base!, settlements).forEach(warn)
  regrouped.splice(0).forEach(warn)
  if (alerts && settlements) {
    const ids = new Set(settlements.features.map((f) => f.properties?.osm))
    alerts.items.filter((a) => !ids.has(a.osm)).forEach((a) => warn(`alerts: settlement ${a.osm} not in settlements.geojson`))
  }

  const notice = summary!.network?.threshold_notice
  return {
    summary: summary!, style: style!, damage: damage!, hazard: hazard!,
    notAnalysed, aoi, roads, settlements, services, hospitals, interventions,
    network: networks.get(defaultT) ?? null,
    networks,
    thresholds: [...networks.keys()].sort((a, b) => a - b),
    notice: {
      pl: notice?.pl ?? 'Próg czasu to parametr ustalany przez centrum zarządzania kryzysowego, nie przez LIFELINE.',
      en: notice?.en ?? thresholds?.notice ?? 'The travel-time threshold is a parameter set by the crisis centre, not by LIFELINE.',
    },
    verify, reports, patrol, alerts,
    attribution: style!.attribution?.length ? style!.attribution : summary!.attribution,
    missing,
    bounds: viewBounds(summary!, settlements, aoi),
  }
}

// --- naprawy: geometria i opis wspólne dla wszystkich progów ----------------------------------
function baseRepairs(roads: FC, settlements: FC, interventions: FC): Map<number, Repair> {
  const edgesByGroup = new Map<number, string[]>()
  for (const f of roads.features) {
    const g = f.properties?.intervention
    if (g === null || g === undefined) continue
    if (!edgesByGroup.has(g)) edgesByGroup.set(g, [])
    edgesByGroup.get(g)!.push(f.properties!.edge_id)
  }
  const out = new Map<number, Repair>()
  for (const f of interventions.features) {
    const p = f.properties!
    out.set(p.group, {
      group: p.group,
      rank: p.lifeline_rank ?? null,
      label: p.label || repairLabel(p.names, p.has_bridge, f.geometry, settlements),
      names: p.names,
      type: p.intervention_type ?? (p.has_bridge ? 'temporary_bridge' : 'clear_and_repair'),
      typeLabel: p.intervention_label ?? '',
      damagedBridges: Number(p.damaged_bridges ?? 0),
      hasBridge: Boolean(p.has_bridge),
      worstStatus: p.worst_status as DamageStatus,
      damagedM: p.damaged_m,
      rvPeople: p.rv_people ?? 0,
      edgeIds: edgesByGroup.get(p.group) ?? [],
      featureIds: String(p.cems_ids ?? '').split(';').filter(Boolean),
      at: centroidOf(f.geometry),
    })
  }
  return out
}

// Numer grupy nie zawsze jest stały między przebiegami (np. po meldunkach grupy są numerowane od nowa).
// Stabilny klucz to identyfikatory CEMS: szukamy interwencji z największą częścią wspólną cems_ids.
function resolveGroup(group: number, cemsIds: string | undefined, repairs: Map<number, Repair>): number {
  const ids = String(cemsIds ?? '').split(';').filter(Boolean)
  if (!ids.length) return group
  let best = group
  let bestN = 0
  for (const r of repairs.values()) {
    const n = r.featureIds.filter((f) => ids.includes(f)).length
    if (n > bestN) { bestN = n; best = r.group }
  }
  return best
}

const regrouped: string[] = []

function headlineOf(raw: RawHeadline, repairs: Map<number, Repair>, src = ''): Headline {
  const b = raw.best_first_intervention ?? raw.best_first_repair
  const g = b ? resolveGroup(b.group, (b as { cems_ids?: string }).cems_ids, repairs) : null
  if (b && g !== null && g !== b.group && src) regrouped.push(`${src}: best_first_intervention.group ${b.group} = interventions group ${g} by cems_ids (group ids are renumbered)`)
  const r = g !== null ? repairs.get(g) : undefined
  return {
    peopleCutOff: raw.people_cut_off,
    noRoute: raw.people_cut_off_no_route,
    outside: raw.people_cut_off_outside_event_extent ?? null,
    facilities: raw.essential_facilities_unreachable,
    best: b ? {
      group: g!,
      names: r?.label ?? b.names,
      type: (b as { intervention_type?: string }).intervention_type ?? r?.type ?? '',
      typeLabel: (b as { intervention_label?: string }).intervention_label ?? r?.typeLabel ?? '',
      people: b.people_reconnected,
    } : null,
  }
}

function idsWith(status: Record<string, TownStatus> | undefined, s: TownStatus) {
  return status ? Object.entries(status).filter(([, v]) => v === s).map(([k]) => k) : []
}

function buildNetwork(t: number, p: RawPreset, base: Map<number, Repair>, settlements: FC, hasLost: boolean): Network {
  const repairs = new Map<number, Repair>()
  for (const [g, r] of base) {
    const key = String(g)
    repairs.set(g, {
      ...r,
      rank: key in (p.intervention_rank ?? {}) ? p.intervention_rank[key] : r.rank,
      rvPeople: p.intervention_rv_people?.[key] ?? r.rvPeople,
    })
  }
  const scenarios = {} as Network['scenarios']
  for (const key of SCENARIOS) {
    const s = p.scenarios[key]
    const st = p.settlement_status?.[key]
    scenarios[key] = {
      key,
      peopleCutOff: s.people_cut_off,
      noRoute: s.people_cut_off_no_route,
      outside: s.people_cut_off_outside_event_extent ?? null,
      facilitiesUnreachable: s.essential_facilities_unreachable,
      impassable: IMPASSABLE[key],
      cut: idsWith(st, 'cut_off'),
      partial: idsWith(st, 'partial'),
    }
  }
  let lost: Network['lost'] = null
  if (hasLost) {
    lost = { optimistic: {}, base: {}, pessimistic: {} }
    for (const f of settlements.features) for (const key of SCENARIOS) lost[key][f.properties!.osm] = f.properties![`lost_${key}`] ?? 0
  }
  return {
    thresholdMin: t,
    headline: headlineOf(p.headline_base, repairs),
    repairs,
    stepScenario: 'base',
    steps: p.steps.map((s) => ({
      k: s.step, group: s.repaired_group, peopleCutOff: s.people_cut_off, noRoute: s.people_cut_off_no_route ?? null,
      cut: s.settlements_cut_off, partial: s.settlements_partial,
    })),
    scenarios,
    curves: CURVES.filter((c) => p.strategies?.[c.src]).map((c) => ({
      key: c.key, label: c.label, values: [0, ...p.strategies[c.src].cum_people_reconnected],
    })),
    lost,
  }
}

// Paczka bez thresholds.json: składamy ten sam kształt z summary + settlements + reconnect_steps.
function fallbackPreset(summary: Summary, settlements: FC, interventions: FC, rs: ReconnectSteps): RawPreset {
  const status = {} as RawPreset['settlement_status']
  for (const key of SCENARIOS) {
    status[key] = Object.fromEntries(settlements.features.map((f) => [f.properties!.osm, f.properties![`status_${key}`] ?? 'ok']))
  }
  return {
    headline_base: summary.network!.headline_base,
    scenarios: summary.network!.scenarios,
    settlement_status: status,
    intervention_rank: Object.fromEntries(interventions.features.map((f) => [String(f.properties!.group), f.properties!.lifeline_rank ?? null])),
    intervention_rv_people: Object.fromEntries(interventions.features.map((f) => [String(f.properties!.group), f.properties!.rv_people ?? 0])),
    strategies: rs.strategies,
    steps: rs.steps,
  }
}

// --- patrol: meldunki Galileo / EGNOS ---------------------------------------------------------
const splitIds = (v: unknown) => (typeof v === 'string' ? v.split(';').filter(Boolean) : [])
const strOrNull = (v: unknown) => (typeof v === 'string' && v ? v : null)

function buildPatrol(raw: RawPatrol, geo: FC | null, repairs: Map<number, Repair>): PatrolDemo {
  const coords = new Map<string, [number, number]>()
  geo?.features.forEach((f) => {
    if (f.geometry?.type === 'Point') coords.set(f.properties?.report_id, f.geometry.coordinates as [number, number])
  })
  const src = raw.decisions?.length ? raw.decisions : (geo?.features.map((f) => f.properties ?? {}) ?? [])
  const reports: Report[] = src.map((d) => ({
    id: String(d.report_id),
    observation: String(d.observation ?? ''),
    protectionM: Number(d.protection_level_m ?? 0),
    osnma: Boolean(d.osnma_authenticated),
    decision: String(d.decision ?? ''),
    reason: String(d.reason ?? ''),
    road: strOrNull(d.road),
    edgeIds: splitIds(d.edge_ids),
    before: strOrNull(d.cems_status_before),
    after: strOrNull(d.status_after),
    at: coords.get(String(d.report_id)) ?? null,
  }))
  const side = (s: RawPatrolSide, name: string): PatrolSide => ({
    headline: headlineOf(s.headline_base, repairs, `field_reports_demo.json ${name}`),
    band: s.uncertainty_band_people_cut_off ?? {},
    order: s.intervention_order ?? [],
    cut: idsWith(s.settlement_status_base, 'cut_off'),
    partial: idsWith(s.settlement_status_base, 'partial'),
  })
  return {
    thresholdMin: raw.threshold_min,
    simulated: raw.simulated !== false,
    maxProtectionM: raw.rules?.max_protection_level_m ?? null,
    reports,
    before: side(raw.before, 'before'),
    after: side(raw.after, 'after'),
  }
}

function buildAlerts(raw: RawAlerts): AppData['alerts'] {
  const items: Alert[] = (raw.alerts ?? []).map((a) => ({
    osm: a.settlement_osm,
    settlement: a.settlement,
    status: a.status,
    people: a.people_affected,
    noRoute: Boolean(a.no_route_at_all),
    rank: a.reconnected_by_intervention_rank ?? null,
    help: a.local_help?.name ? { name: a.local_help.name, amenity: a.local_help.amenity ?? '', minutes: a.local_help.minutes ?? 0 } : null,
    area: a.ewss_area ? {
      lat: a.ewss_area.centre_lat, lon: a.ewss_area.centre_lon,
      a: a.ewss_area.semi_major_m, b: a.ewss_area.semi_minor_m, az: a.ewss_area.azimuth_deg,
    } : null,
    textPl: a.text_pl ?? '',
    textEn: a.text_en ?? a.text_pl ?? '',
  }))
  items.sort((x, y) => y.people - x.people)
  return { thresholdMin: raw.threshold_min, items }
}

// --- geometria --------------------------------------------------------------------------------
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

export function bboxOf(g: GeoJSON.Geometry): [number, number, number, number] {
  const pts = coordsOf(g)
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

// Okrąg lub elipsa w metrach jako wielokąt (lon/lat). Azymut: od północy, zgodnie z zegarem, oś wielka.
export function ellipse(lon: number, lat: number, a: number, b: number, azDeg = 0, n = 72): GeoJSON.Polygon {
  const mLat = 111_320
  const mLon = 111_320 * Math.cos((lat * Math.PI) / 180)
  const az = (azDeg * Math.PI) / 180
  const ring: [number, number][] = []
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * 2 * Math.PI
    const u = a * Math.cos(t) // wzdłuż osi wielkiej
    const v = b * Math.sin(t)
    const north = u * Math.cos(az) - v * Math.sin(az)
    const east = u * Math.sin(az) + v * Math.cos(az)
    ring.push([lon + east / mLon, lat + north / mLat])
  }
  return { type: 'Polygon', coordinates: [ring] }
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
  return `${hasBridge ? 'Droga i most' : 'Droga'} (okolice: ${best})`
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

// --- kontrola powiązań ID między plikami; problemy trafiają do konsoli przeglądarki -----------
function check(n: Network, roads: FC, settlements: FC, damage: FC): string[] {
  const out: string[] = []
  const T = `[${n.thresholdMin} min]`
  const sIds = new Set(settlements.features.map((f) => f.properties?.osm))
  const fIds = new Set(damage.features.map((f) => f.properties?.feature_id))
  const eIds = new Set(roads.features.map((f) => f.properties?.edge_id))
  for (const s of n.steps) {
    if (s.group !== null && !n.repairs.has(s.group)) out.push(`${T} step ${s.k}: repaired_group ${s.group} not in interventions.geojson`)
    ;[...s.cut, ...s.partial].filter((i) => !sIds.has(i)).forEach((i) => out.push(`${T} step ${s.k}: settlement ${i} not in settlements.geojson`))
  }
  const first = [...n.repairs.values()].find((r) => r.rank === 1)
  if (first && n.steps[1] && n.steps[1].group !== first.group) out.push(`${T} rank 1 is group ${first.group}, but steps[1] repairs group ${n.steps[1].group}`)
  for (const r of n.repairs.values()) {
    if (!r.edgeIds.length) out.push(`intervention ${r.group}: no roads with intervention = ${r.group}`)
    r.edgeIds.filter((e) => !eIds.has(e)).forEach((e) => out.push(`intervention ${r.group}: edge ${e} missing`))
    r.featureIds.filter((f) => !fIds.has(f)).forEach((f) => out.push(`intervention ${r.group}: CEMS id ${f} not in damage_transport.geojson`))
  }
  return [...new Set(out)]
}

function checkPatrol(p: PatrolDemo, repairs: Map<number, Repair>, settlements: FC | null): string[] {
  const out: string[] = []
  for (const side of ['before', 'after'] as const) {
    const unknown = p[side].order.filter((g) => !repairs.has(g))
    if (unknown.length) out.push(`field_reports_demo.json ${side}.intervention_order: groups ${unknown.join(', ')} not in interventions.geojson`)
    if (settlements) {
      const ids = new Set(settlements.features.map((f) => f.properties?.osm))
      ;[...p[side].cut, ...p[side].partial].filter((i) => !ids.has(i)).forEach((i) => out.push(`field_reports_demo.json ${side}: settlement ${i} not in settlements.geojson`))
    }
  }
  p.reports.filter((r) => !r.at).forEach((r) => out.push(`report ${r.id}: no point in field_reports.geojson`))
  return out
}
