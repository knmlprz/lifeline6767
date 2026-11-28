import { useEffect, useRef } from 'react'
import * as maplibregl from 'maplibre-gl'
import type { ExpressionSpecification, StyleSpecification } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// MapLibre 6 ładuje worker z osobnego pliku; Vite kopiuje go do dist/ i podaje adres.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { ellipse } from './data'
import type { AppData, Mode, Repair, RoadStatus } from './types'
import { COLORS } from './theme'
import type { Strings } from './i18n'
import { iconSvg } from './icons'

maplibregl.setWorkerUrl(workerUrl)

export interface NextRepair {
  group: number
  edgeIds: string[]
  featureIds: string[]
  gain: number
  first: boolean
}

export interface MapFocus {
  key: number // zmiana klucza = nowy ruch kamery
  bbox?: [number, number, number, number]
  center?: [number, number]
  zoom?: number
}

export interface MapState {
  mode: Mode
  stage: number // 0 before, 1 copernicus, 2 damage, 3 cut off, 4 restore
  impassable: RoadStatus[]
  repairedEdges: string[]
  repairedFeatures: string[]
  litEdges: string[]
  cutTowns: string[]
  partialTowns: string[]
  backTowns: string[]
  lostCounts: Record<string, number> | null // osoby bez dostępu w miejscowości (tylko stan po zdarzeniu)
  next: NextRepair | null
  repairs: Map<number, Repair> | null // naprawy dla bieżącego progu (ranking, rv_people)
  badges: number[] // grupy interwencji ze znacznikiem typu
  glowGroup: number | null // podświetlona interwencja bez przycisku (tryb patrol)
  verifyTop: number // ile odcinków do sprawdzenia pokazać (0 = żadnego)
  reports: string[] // widoczne meldunki
  reportFocus: string | null
  overlayClosed: string[] // drogi zamknięte przez meldunek
  overlayOpen: string[] // drogi otwarte przez meldunek
  alerts: boolean
  alertSel: string | null
  focus: MapFocus | null
  basemap: boolean
  reducedMotion: boolean
  t: Strings
}

interface Props {
  data: AppData
  state: MapState
  rightInset: number
  bottomInset: number
  topInset: number
  onRepair: () => void
  onAlert?: (osm: string) => void
}

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
const inList = (prop: string, ids: (string | number)[]): ExpressionSpecification => ['in', ['get', prop], ['literal', ids]]
const notIn = (prop: string, ids: (string | number)[]): ExpressionSpecification => ['!', inList(prop, ids)]
const LABEL_MIN_POP = 250
const COUNT_MIN = 100 // liczbę osób pod nazwą pokazujemy tylko od tej wartości, żeby nie zaśmiecać mapy
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

function hatchImage(): ImageData {
  const s = 12
  const c = document.createElement('canvas')
  c.width = c.height = s
  const ctx = c.getContext('2d')!
  ctx.strokeStyle = 'rgba(190, 205, 210, 0.5)'
  ctx.lineWidth = 1.4
  ctx.beginPath()
  ctx.moveTo(0, s); ctx.lineTo(s, 0)
  ctx.moveTo(-s / 2, s / 2); ctx.lineTo(s / 2, -s / 2)
  ctx.moveTo(s / 2, s * 1.5); ctx.lineTo(s * 1.5, s / 2)
  ctx.stroke()
  return ctx.getImageData(0, 0, s, s)
}

function shortHospital(name: string) {
  if (/kłodzk/i.test(name)) return 'Kłodzko'
  const part = name.split(',').pop() ?? name
  return part.replace(/\(.*?\)/g, '').trim()
}

// Szpitale leżą poza widokiem: wskaźnik na krawędzi obszaru, w ich kierunku.
function edgePoint(b: [number, number, number, number], target: [number, number]): { at: [number, number]; angle: number } {
  const cx = (b[0] + b[2]) / 2
  const cy = (b[1] + b[3]) / 2
  const k = Math.cos((cy * Math.PI) / 180)
  const dx = (target[0] - cx) * k
  const dy = target[1] - cy
  const hx = ((b[2] - b[0]) / 2) * k * 1.04
  const hy = ((b[3] - b[1]) / 2) * 1.04
  const t = Math.min(Math.abs(hx / (dx || 1e-9)), Math.abs(hy / (dy || 1e-9)), 1)
  return { at: [cx + (dx * t) / k, cy + dy * t], angle: (Math.atan2(-dy, dx) * 180) / Math.PI }
}

export function MapView({ data, state, rightInset, bottomInset, topInset, onRepair, onAlert }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const readyRef = useRef(false)
  const townLabels = useRef<Map<string, HTMLElement>>(new Map())
  const hospitalEls = useRef<{ el: HTMLElement; name: string }[]>([])
  const badgeEls = useRef<Map<number, HTMLElement>>(new Map())
  const verifyEls = useRef<{ el: HTMLElement; rank: number }[]>([])
  const popupRef = useRef<maplibregl.Popup | null>(null)
  const callout = useRef<maplibregl.Marker | null>(null)
  const focusKey = useRef<number>(-1)
  const onRepairRef = useRef(onRepair)
  const onAlertRef = useRef(onAlert)
  const stateRef = useRef(state)
  const padRef = useRef({ top: topInset, bottom: bottomInset + 30, left: 40, right: rightInset + 40 })
  useEffect(() => {
    onRepairRef.current = onRepair
    onAlertRef.current = onAlert
    stateRef.current = state
    padRef.current = { top: topInset, bottom: bottomInset + 30, left: 40, right: rightInset + 40 }
  })

  const decisionColor = (d: string) => data.style.field_report_decision?.[d]?.color ?? '#888888'
  const typeStyle = (type: string) => data.style.intervention_type?.[type] ?? { color: '#455a64', icon: 'road', label: type }

  // --- create map once ---------------------------------------------------------------
  useEffect(() => {
    const st = data.style
    const style: StyleSpecification = {
      version: 8,
      sources: {
        basemap: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19 },
      },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': COLORS.night } },
        {
          id: 'basemap', type: 'raster', source: 'basemap', layout: { visibility: 'none' },
          paint: { 'raster-saturation': -0.85, 'raster-brightness-max': 0.42, 'raster-opacity': 0.9, 'raster-contrast': 0.1 },
        },
      ],
    }
    const map = new maplibregl.Map({
      container: el.current!,
      style,
      bounds: data.bounds,
      fitBoundsOptions: { padding: padRef.current },
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      maxZoom: 18,
    })
    mapRef.current = map
    map.touchZoomRotate.disableRotation()
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')

    map.on('load', () => {
      map.addImage('hatch', hatchImage(), { pixelRatio: 2 })
      map.addSource('aoi', { type: 'geojson', data: data.aoi ?? EMPTY })
      map.addSource('hazard', { type: 'geojson', data: data.hazard })
      map.addSource('na', { type: 'geojson', data: data.notAnalysed ?? EMPTY })
      map.addSource('damage', { type: 'geojson', data: data.damage })
      map.addSource('roads', { type: 'geojson', data: data.roads ?? EMPTY })
      map.addSource('iv', { type: 'geojson', data: data.interventions ?? EMPTY })
      map.addSource('towns', { type: 'geojson', data: data.settlements ?? EMPTY })
      map.addSource('services', { type: 'geojson', data: data.services ?? EMPTY })
      map.addSource('verify', { type: 'geojson', data: data.verify ?? EMPTY })

      // meldunki: punkt + okrąg o promieniu błędu EGNOS (w metrach)
      const reports = data.patrol?.reports.filter((r) => r.at) ?? []
      map.addSource('reports', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: reports.map((r) => ({ type: 'Feature', properties: { id: r.id, decision: r.decision }, geometry: { type: 'Point', coordinates: r.at! } })) },
      })
      map.addSource('report-areas', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: reports.map((r) => ({ type: 'Feature', properties: { id: r.id, decision: r.decision }, geometry: ellipse(r.at![0], r.at![1], r.protectionM, r.protectionM) })) },
      })
      // alerty: elipsa obszaru pod Galileo EWSS
      map.addSource('alerts', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: (data.alerts?.items ?? []).filter((a) => a.area).map((a) => ({
            type: 'Feature', properties: { osm: a.osm, name: a.settlement, people: a.people },
            geometry: ellipse(a.area!.lon, a.area!.lat, a.area!.a, a.area!.b, a.area!.az),
          })),
        },
      })

      const aoiFilter: ExpressionSpecification = ['==', ['get', 'kind'], 'aoi']
      map.addLayer({ id: 'aoi-fill', type: 'fill', source: 'aoi', filter: aoiFilter, paint: { 'fill-color': COLORS.valley, 'fill-opacity': 0.55 } })
      map.addLayer({ id: 'aoi-line', type: 'line', source: 'aoi', filter: aoiFilter, paint: { 'line-color': COLORS.aoiLine, 'line-width': 1, 'line-dasharray': [3, 2] } })

      const hz = st.hazard_type
      map.addLayer({
        id: 'hazard', type: 'fill', source: 'hazard',
        paint: {
          'fill-color': ['match', ['get', 'hazard_type'],
            'flooded_area', hz.flooded_area?.fill ?? '#3b82f6',
            'flood_trace', hz.flood_trace?.fill ?? '#9cc3f5',
            'landslide', hz.landslide?.fill ?? '#8d6e63', '#9cc3f5'],
          'fill-opacity': 0, 'fill-opacity-transition': { duration: 900 },
        },
      })
      map.addLayer({ id: 'na', type: 'fill', source: 'na', paint: { 'fill-pattern': 'hatch', 'fill-opacity': 0, 'fill-opacity-transition': { duration: 900 } } })

      // klasa drogi z OSM highway (np. "residential;tertiary" -> najwyższa)
      const cls: ExpressionSpecification = ['case',
        ['any', ['in', 'primary', ['get', 'highway']], ['in', 'secondary', ['get', 'highway']]], 1.6,
        ['in', 'tertiary', ['get', 'highway']], 1.1, 0.7]
      const width = (k: number): ExpressionSpecification =>
        ['interpolate', ['linear'], ['zoom'], 10, ['*', k, cls], 14, ['*', k * 2.4, cls], 17, ['*', k * 5, cls]]

      map.addLayer({ id: 'roads-casing', type: 'line', source: 'roads', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': COLORS.night, 'line-width': width(3) } })
      map.addLayer({ id: 'roads', type: 'line', source: 'roads', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': COLORS.road, 'line-width': width(1.5) } })
      map.addLayer({
        id: 'roads-doomed', type: 'line', source: 'roads', filter: inList('edge_id', []), layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': COLORS.road, 'line-width': width(1.5), 'line-opacity': 1, 'line-opacity-transition': { duration: 1100 } },
      })
      for (const s of ['closed', 'likely_closed', 'unknown'] as const) {
        map.addLayer({
          id: `roads-${s}`, type: 'line', source: 'roads', filter: ['==', ['get', 'status'], s],
          layout: { 'line-cap': s === 'unknown' ? 'round' : 'butt', 'line-join': 'round' },
          paint: {
            'line-color': st.lifeline_status[s].color,
            'line-width': width(s === 'unknown' ? 1.1 : 1.5),
            'line-dasharray': s === 'closed' ? [1.2, 1.4] : s === 'likely_closed' ? [2.2, 1.6] : [0.4, 1.8],
            'line-opacity': 0, 'line-opacity-transition': { duration: 900, delay: 500 },
          },
        })
      }
      map.addLayer({ id: 'roads-repaired', type: 'line', source: 'roads', filter: inList('edge_id', []), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': COLORS.connected, 'line-width': width(1.8) } })
      map.addLayer({
        id: 'roads-lit', type: 'line', source: 'roads', filter: inList('edge_id', []), layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': COLORS.connected, 'line-width': width(6), 'line-blur': 5, 'line-opacity': 0, 'line-opacity-transition': { duration: 1600 } },
      })
      map.addLayer({
        id: 'repair-glow', type: 'line', source: 'iv', filter: inList('group', []), layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': COLORS.highlight, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 7, 14, 16], 'line-blur': 5, 'line-opacity': 0.8 },
      })

      // warstwa szkód Copernicus (prawdziwa)
      map.addLayer({
        id: 'damage', type: 'line', source: 'damage', layout: { 'line-cap': 'round' },
        paint: {
          'line-color': ['match', ['get', 'lifeline_status'],
            'closed', st.lifeline_status.closed.color, 'likely_closed', st.lifeline_status.likely_closed.color, st.lifeline_status.unknown.color],
          'line-width': ['interpolate', ['linear'], ['zoom'],
            11, ['match', ['get', 'lifeline_status'], 'closed', 2.6, 'likely_closed', 2, 1.4],
            15, ['match', ['get', 'lifeline_status'], 'closed', 7, 'likely_closed', 5.5, 4]],
          'line-opacity': 0, 'line-opacity-transition': { duration: 900, delay: 250 },
        },
      })
      map.addLayer({
        id: 'damage-next', type: 'line', source: 'damage', filter: inList('feature_id', []), layout: { 'line-cap': 'round' },
        paint: { 'line-color': COLORS.highlight, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 15, 8] },
      })

      // drogi, których status zmienił meldunek z terenu
      map.addLayer({ id: 'roads-rep-closed', type: 'line', source: 'roads', filter: inList('edge_id', []), layout: { 'line-cap': 'round' }, paint: { 'line-color': st.lifeline_status.closed.color, 'line-width': width(2.6) } })
      map.addLayer({ id: 'roads-rep-open', type: 'line', source: 'roads', filter: inList('edge_id', []), layout: { 'line-cap': 'round' }, paint: { 'line-color': COLORS.connected, 'line-width': width(2.6) } })

      // odcinki do sprawdzenia przez patrol
      const vColor = st.verify_priority?.color ?? COLORS.verify
      map.addLayer({ id: 'verify-casing', type: 'line', source: 'verify', filter: ['<=', ['get', 'verify_rank'], 0], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': COLORS.night, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 7, 15, 16] } })
      map.addLayer({ id: 'verify', type: 'line', source: 'verify', filter: ['<=', ['get', 'verify_rank'], 0], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': vColor, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 4, 15, 10] } })

      // obszary alertów (EWSS)
      map.addLayer({ id: 'alert-fill', type: 'fill', source: 'alerts', layout: { visibility: 'none' }, paint: { 'fill-color': COLORS.alert, 'fill-opacity': 0.07 } })
      map.addLayer({ id: 'alert-line', type: 'line', source: 'alerts', layout: { visibility: 'none' }, paint: { 'line-color': COLORS.alert, 'line-width': 1.2, 'line-dasharray': [3, 2], 'line-opacity': 0.7 } })
      map.addLayer({ id: 'alert-sel', type: 'line', source: 'alerts', filter: inList('osm', []), paint: { 'line-color': COLORS.alert, 'line-width': 3 } })

      // obszary meldunków
      const dColor: ExpressionSpecification = ['match', ['get', 'decision'],
        'applied', decisionColor('applied'), 'rejected', decisionColor('rejected'), 'ambiguous', decisionColor('ambiguous'), '#888888']
      map.addLayer({ id: 'report-area', type: 'fill', source: 'report-areas', filter: inList('id', []), paint: { 'fill-color': dColor, 'fill-opacity': 0.28 } })
      map.addLayer({ id: 'report-area-line', type: 'line', source: 'report-areas', filter: inList('id', []), paint: { 'line-color': dColor, 'line-width': 2 } })

      // lokalne placówki (OSM)
      map.addLayer({
        id: 'services', type: 'circle', source: 'services',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 2.2, 14, 4.5],
          'circle-color': COLORS.service, 'circle-stroke-color': COLORS.night, 'circle-stroke-width': 1,
        },
      })

      // miejscowości
      const radius: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'],
        10, ['+', 2.5, ['*', 0.075, ['sqrt', ['get', 'pop']]]],
        14, ['+', 5, ['*', 0.17, ['sqrt', ['get', 'pop']]]]]
      map.addLayer({
        id: 'towns-pulse', type: 'circle', source: 'towns', filter: inList('osm', []),
        paint: { 'circle-radius': radius, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': COLORS.cut, 'circle-stroke-width': 2, 'circle-stroke-opacity': 0 },
      })
      map.addLayer({
        id: 'towns', type: 'circle', source: 'towns',
        paint: { 'circle-radius': radius, 'circle-color': COLORS.connected, 'circle-stroke-color': COLORS.night, 'circle-stroke-width': 1.6 },
      })

      // punkt meldunku na wierzchu (widoczny także przy małym przybliżeniu)
      map.addLayer({
        id: 'report-dot', type: 'circle', source: 'reports', filter: inList('id', []),
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 5, 16, 6], 'circle-color': dColor, 'circle-stroke-color': COLORS.night, 'circle-stroke-width': 2 },
      })

      // etykiety jako HTML (bez serwera glifów, działa offline)
      data.settlements?.features.forEach((f) => {
        const p = f.properties!
        const div = document.createElement('div')
        div.className = 'town-label'
        div.innerHTML = '<span class="tn"></span><span class="tp"></span>'
        div.querySelector('.tn')!.textContent = p.name
        div.dataset.big = String((p.pop ?? 0) >= LABEL_MIN_POP)
        townLabels.current.set(p.osm, div)
        new maplibregl.Marker({ element: div, anchor: 'left', offset: [8, 0] })
          .setLngLat((f.geometry as GeoJSON.Point).coordinates as [number, number]).addTo(map)
      })

      // szpitale poza mapą: wskaźniki na krawędzi
      data.hospitals?.features.forEach((f) => {
        const target = (f.geometry as GeoJSON.Point).coordinates as [number, number]
        const { at, angle } = edgePoint(data.bounds, target)
        const div = document.createElement('div')
        const cx = (data.bounds[0] + data.bounds[2]) / 2
        const cy = (data.bounds[1] + data.bounds[3]) / 2
        div.className = `hospital-pointer ${target[0] < cx ? 'to-w' : 'to-e'} ${target[1] > cy ? 'to-n' : 'to-s'}`
        div.title = f.properties?.name ?? 'Hospital'
        div.innerHTML = `<div class="hp-in"><svg viewBox="0 0 20 20" style="transform:rotate(${angle}deg)" aria-hidden="true"><path d="M2 10h12M10 5l5 5-5 5"/></svg><span></span></div>`
        hospitalEls.current.push({ el: div, name: shortHospital(f.properties?.name ?? '') })
        new maplibregl.Marker({ element: div, anchor: 'center' }).setLngLat(at).addTo(map)
      })

      // podpowiedzi
      const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10, className: 'tip', maxWidth: '300px' })
      popupRef.current = popup
      const show = (e: maplibregl.MapLayerMouseEvent, html: string) => { map.getCanvas().style.cursor = 'pointer'; popup.setLngLat(e.lngLat).setHTML(html).addTo(map) }
      const hide = () => { map.getCanvas().style.cursor = ''; popup.remove() }

      // znaczniki typu interwencji (HTML, ukryte do czasu kroku "Odbudowa")
      data.interventions?.features.forEach((f) => {
        const p = f.properties!
        const r = data.network?.repairs.get(p.group)
        if (!r) return
        const ts = typeStyle(r.type)
        const b = document.createElement('div')
        b.className = 'iv-badge'
        b.style.setProperty('--c', ts.color)
        b.innerHTML = `${iconSvg(ts.icon)}<span class="iv-rank"></span>`
        b.addEventListener('mouseenter', () => {
          const s = stateRef.current
          const rr = s.repairs?.get(p.group) ?? r
          const tl = s.t.ivType[rr.type] ?? ts.label
          popup.setLngLat(rr.at).setHTML(`<b>${esc(rr.label)}</b>
            <span class="tip-type" style="--c:${ts.color}">${iconSvg(ts.icon, 'ti')}${esc(tl)}</span>
            ${rr.typeLabel ? `<span class="m">${esc(rr.typeLabel)}</span>` : ''}
            <span>${esc(s.t.alone(rr.rvPeople))}</span>
            ${rr.damagedBridges ? `<span>${esc(s.t.bridges(rr.damagedBridges))}</span>` : ''}
            ${rr.rank ? `<span class="m">${esc(s.t.rankOf(rr.rank))}</span>` : ''}`).addTo(map)
        })
        b.addEventListener('mouseleave', () => popup.remove())
        badgeEls.current.set(p.group, b)
        new maplibregl.Marker({ element: b, anchor: 'center' }).setLngLat(r.at).addTo(map)
      })

      // numery odcinków do sprawdzenia
      data.verify?.features.forEach((f) => {
        const rank = f.properties?.verify_rank
        if (!rank || rank > 10) return
        const g = f.geometry as GeoJSON.LineString
        const mid = g.coordinates[Math.floor(g.coordinates.length / 2)] as [number, number]
        const div = document.createElement('div')
        div.className = 'verify-num'
        div.textContent = String(rank)
        verifyEls.current.push({ el: div, rank })
        new maplibregl.Marker({ element: div, anchor: 'center' }).setLngLat(mid).addTo(map)
      })

      map.on('mousemove', 'damage', (e) => {
        const p = e.features?.[0]?.properties
        const s = stateRef.current
        if (!p || s.stage < 1) return
        const kind = s.t.kind[p.transport_type] ?? s.t.kind.road
        show(e, `<b>${esc(kind)}${p.name && p.name !== 'Unknown' ? `, ${esc(p.name)}` : ''}</b>
          <span>Copernicus: ${esc(p.cems_class)}</span><span class="m">${esc(p.image_sensor)}, ${esc(p.image_date)}</span>`)
      })
      map.on('mouseleave', 'damage', hide)
      map.on('mousemove', 'towns', (e) => {
        const p = e.features?.[0]?.properties
        if (!p) return
        const s = stateRef.current
        const st3 = s.stage >= 3
        const status = st3 && s.cutTowns.includes(p.osm) ? s.t.townCut : st3 && s.partialTowns.includes(p.osm) ? s.t.townPartial : s.t.townOk
        const lost = st3 && s.lostCounts?.[p.osm] ? `<span>${esc(s.t.withoutAccess(s.lostCounts[p.osm]))}</span>` : ''
        show(e, `<b>${esc(p.name)}</b><span>${esc(s.t.residents(p.pop))}</span>${lost}<span class="m">${esc(status)}</span>`)
      })
      map.on('mouseleave', 'towns', hide)
      map.on('mousemove', 'services', (e) => {
        const p = e.features?.[0]?.properties
        if (!p) return
        const t = stateRef.current.t
        show(e, `<b>${esc(p.name || t.amenity[p.amenity] || p.amenity)}</b><span class="m">${esc(t.amenity[p.amenity] ?? p.amenity)}</span>`)
      })
      map.on('mouseleave', 'services', hide)
      map.on('mousemove', 'verify', (e) => {
        const p = e.features?.[0]?.properties
        if (!p) return
        const t = stateRef.current.t
        show(e, `<b>#${esc(p.verify_rank)} ${esc(p.names)}</b><span>${esc(t.question(p.question))}</span><span class="m">${esc(t.atStake(p.people_at_stake))}</span>`)
      })
      map.on('mouseleave', 'verify', hide)
      const reportTip = (e: maplibregl.MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties?.id
        const r = data.patrol?.reports.find((x) => x.id === id)
        if (!r) return
        const t = stateRef.current.t
        const dl = t.decision[r.decision] ?? data.style.field_report_decision?.[r.decision]?.label ?? r.decision
        const change = r.road && r.after ? `<span>${esc(r.road)}: ${esc(t.roadStatus[r.before ?? ''] ?? r.before)} → ${esc(t.roadStatus[r.after] ?? r.after)}</span>` : ''
        show(e, `<b>${esc(r.id)}: ${esc(dl)}</b><span>${esc(t.reason(r))}</span>${change}
          <span class="m">${esc(t.protection(r.protectionM))}. ${esc(t.osnma(r.osnma))}</span>`)
      }
      map.on('mousemove', 'report-dot', reportTip)
      map.on('mousemove', 'report-area', reportTip)
      map.on('mouseleave', 'report-dot', hide)
      map.on('mouseleave', 'report-area', hide)
      map.on('mousemove', 'alert-fill', (e) => {
        if (!stateRef.current.alerts) return
        const p = e.features?.[0]?.properties
        if (!p) return
        const t = stateRef.current.t
        show(e, `<b>${esc(p.name)}</b><span>${esc(t.aPeople(p.people))}</span><span class="m">${esc(t.alertsLabel)}</span>`)
      })
      map.on('mouseleave', 'alert-fill', hide)
      map.on('click', 'alert-fill', (e) => {
        const osm = e.features?.[0]?.properties?.osm
        if (osm && stateRef.current.alerts) onAlertRef.current?.(osm)
      })

      readyRef.current = true
      apply()
      window.setTimeout(declutter, 50)
    })

    return () => { readyRef.current = false; map.remove(); mapRef.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])

  // --- push state into the map ---------------------------------------------------------
  function apply() {
    const map = mapRef.current
    if (!map || !readyRef.current) return
    const s = stateRef.current
    const t = s.t
    const st = s.stage
    const imp = s.impassable
    const isImp: ExpressionSpecification = inList('status', imp)
    const notRepaired = notIn('edge_id', s.repairedEdges)

    map.setLayoutProperty('basemap', 'visibility', s.basemap ? 'visible' : 'none')
    map.setPaintProperty('hazard', 'fill-opacity', st >= 1 ? (st === 1 ? 0.62 : 0.4) : 0)
    map.setPaintProperty('na', 'fill-opacity', st >= 1 ? 1 : 0)
    map.setPaintProperty('damage', 'line-opacity', st === 1 ? 1 : st >= 2 ? 0.3 : 0)
    map.setFilter('damage', notIn('feature_id', s.repairedFeatures))

    map.setFilter('roads', ['!', isImp])
    map.setFilter('roads-casing', st >= 2 ? ['any', ['!', isImp], ['!', notRepaired]] : null)
    map.setFilter('roads-doomed', ['all', isImp, notRepaired])
    map.setPaintProperty('roads-doomed', 'line-opacity', st >= 2 ? 0 : 1)
    for (const k of ['closed', 'likely_closed', 'unknown'] as const) {
      const f: ExpressionSpecification = k === 'unknown'
        ? ['==', ['get', 'status'], 'unknown']
        : ['all', ['==', ['get', 'status'], k], isImp, notRepaired]
      map.setFilter(`roads-${k}`, f)
      map.setPaintProperty(`roads-${k}`, 'line-opacity', st >= 2 ? (k === 'unknown' ? 0.9 : 1) : 0)
    }
    map.setFilter('roads-repaired', inList('edge_id', s.repairedEdges))

    map.setFilter('roads-lit', inList('edge_id', s.litEdges))
    map.setPaintProperty('roads-lit', 'line-opacity-transition', { duration: 0 })
    map.setPaintProperty('roads-lit', 'line-opacity', s.litEdges.length ? 1 : 0)
    if (s.litEdges.length) {
      window.setTimeout(() => {
        if (!mapRef.current) return
        map.setPaintProperty('roads-lit', 'line-opacity-transition', { duration: s.reducedMotion ? 0 : 1800 })
        map.setPaintProperty('roads-lit', 'line-opacity', 0.3)
      }, 60)
    }

    const showNext = s.mode === 'demo' && st >= 4 && s.next
    const glow = showNext ? s.next!.group : s.glowGroup
    map.setFilter('repair-glow', inList('group', glow !== null && glow !== undefined ? [glow] : []))
    map.setFilter('damage-next', inList('feature_id', showNext ? s.next!.featureIds : []))

    // meldunki, odcinki do sprawdzenia, alerty
    map.setFilter('roads-rep-closed', inList('edge_id', s.overlayClosed))
    map.setFilter('roads-rep-open', inList('edge_id', s.overlayOpen))
    map.setFilter('verify', ['<=', ['get', 'verify_rank'], s.verifyTop])
    map.setFilter('verify-casing', ['<=', ['get', 'verify_rank'], s.verifyTop])
    verifyEls.current.forEach(({ el, rank }) => el.classList.toggle('show', rank <= s.verifyTop))
    map.setFilter('report-dot', inList('id', s.reports))
    map.setFilter('report-area', inList('id', s.reports))
    map.setFilter('report-area-line', inList('id', s.reports))
    for (const id of ['alert-fill', 'alert-line']) map.setLayoutProperty(id, 'visibility', s.alerts ? 'visible' : 'none')
    map.setPaintProperty('alert-fill', 'fill-opacity', ['case', ['==', ['get', 'osm'], s.alertSel ?? ''], 0.22, 0.07])
    map.setFilter('alert-sel', inList('osm', s.alerts && s.alertSel ? [s.alertSel] : []))

    const cut = st >= 3 ? s.cutTowns : []
    const partial = st >= 3 ? s.partialTowns : []
    const back = st >= 3 ? s.backTowns : []
    map.setPaintProperty('towns', 'circle-color', ['case', inList('osm', cut), COLORS.night, inList('osm', partial), COLORS.partial, COLORS.connected])
    map.setPaintProperty('towns', 'circle-stroke-color', ['case', inList('osm', cut), COLORS.cut, inList('osm', back), COLORS.highlight, COLORS.night])
    map.setPaintProperty('towns', 'circle-stroke-width', ['case', inList('osm', cut), 3, inList('osm', back), 2.6, 1.6])
    map.setFilter('towns-pulse', inList('osm', cut))

    townLabels.current.forEach((elx, id) => {
      const isCut = cut.includes(id)
      const isPartial = partial.includes(id)
      elx.classList.toggle('is-cut', isCut)
      elx.classList.toggle('is-partial', isPartial)
      elx.classList.toggle('is-back', back.includes(id))
      elx.classList.toggle('is-alert', s.alerts && s.alertSel === id)
      elx.classList.toggle('show', elx.dataset.big === 'true' || isCut || back.includes(id) || (s.alerts && s.alertSel === id))
      const n = s.lostCounts?.[id] ?? 0
      elx.querySelector('.tp')!.textContent = (isCut || isPartial) && n >= COUNT_MIN ? t.withoutAccess(n) : ''
    })
    hospitalEls.current.forEach(({ el, name }) => { el.querySelector('span')!.textContent = t.hospital(name) })

    // znaczniki typu interwencji
    const badges = new Set(s.badges)
    badgeEls.current.forEach((b, g) => {
      const on = badges.has(g)
      b.classList.toggle('show', on)
      const rank = s.repairs?.get(g)?.rank
      b.querySelector('.iv-rank')!.textContent = rank ? String(rank) : ''
    })

    callout.current?.remove()
    callout.current = null
    if (showNext) {
      const r = s.repairs?.get(s.next!.group)
      if (r) {
        const ts = typeStyle(r.type)
        const div = document.createElement('div')
        div.className = 'callout'
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'callout-btn'
        btn.style.setProperty('--c', ts.color)
        btn.innerHTML = `<span class="cb-ic">${iconSvg(ts.icon)}</span><span class="cb-t"><span class="cb-a"></span><span class="cb-b"></span></span>`
        btn.querySelector('.cb-a')!.textContent = s.next!.first ? t.restoreFirst : t.restoreNext
        btn.querySelector('.cb-b')!.textContent = s.next!.gain > 0 ? t.calloutGain(s.next!.gain) : t.calloutNone
        btn.title = `${r.label}. ${t.ivType[r.type] ?? ts.label}`
        btn.addEventListener('click', (e) => { e.stopPropagation(); onRepairRef.current() })
        div.appendChild(btn)
        callout.current = new maplibregl.Marker({ element: div, anchor: 'bottom', offset: [0, -14] }).setLngLat(r.at).addTo(map)
      }
    }

    // ruch kamery (patrol, alerty, powrót do widoku)
    if (s.focus && s.focus.key !== focusKey.current) {
      focusKey.current = s.focus.key
      popupRef.current?.remove()
      const duration = s.reducedMotion ? 0 : 1600
      map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 })
      if (s.focus.bbox) map.fitBounds(s.focus.bbox, { padding: padRef.current, duration, maxZoom: s.focus.zoom ?? 16.5 })
      else if (s.focus.center) {
        // offset zamiast padding: padding w flyTo zostaje w kamerze na stałe i psuje późniejsze dopasowania
        const p = padRef.current
        map.flyTo({ center: s.focus.center, zoom: s.focus.zoom ?? 16, offset: [(p.left - p.right) / 2, (p.top - p.bottom) / 2], duration })
      }
    }
  }

  // Etykiety: najważniejsze (najwięcej osób bez dostępu) wygrywają, kolidujące chowamy.
  function declutter() {
    const s = stateRef.current
    // znaczniki interwencji: wyższa pozycja w rankingu wygrywa; nic nie wchodzi pod przycisk "Napraw"
    const taken: DOMRect[] = []
    const cr = callout.current?.getElement().getBoundingClientRect()
    if (cr) taken.push(cr)
    const overl = (r: DOMRect) => taken.some((p) => r.left < p.right + 2 && r.right > p.left - 2 && r.top < p.bottom + 2 && r.bottom > p.top - 2)
    ;[...badgeEls.current.entries()]
      .filter(([, e]) => e.classList.contains('show'))
      .sort((a, b) => (s.repairs?.get(a[0])?.rank ?? 99) - (s.repairs?.get(b[0])?.rank ?? 99))
      .forEach(([, e]) => {
        e.classList.remove('collide')
        const r = e.getBoundingClientRect()
        if (overl(r)) e.classList.add('collide')
        else taken.push(r)
      })

    const pops = new Map(data.settlements?.features.map((f) => [f.properties!.osm as string, (f.properties!.pop as number) ?? 0]))
    const items = [...townLabels.current.entries()].filter(([, e]) => e.classList.contains('show'))
    items.forEach(([, e]) => e.classList.remove('collide', 'no-count'))
    const prio = (id: string) => (s.alerts && s.alertSel === id ? 1e6 : 0) + (s.stage >= 3 && s.cutTowns.includes(id) ? 1500 : 0) + (s.lostCounts?.[id] ?? 0) * 10 + (pops.get(id) ?? 0)
    items.sort((a, b) => prio(b[0]) - prio(a[0]))
    const placed: DOMRect[] = []
    const hits = (r: DOMRect) => placed.some((p) => r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top)
    for (const [, e] of items) {
      let r = e.getBoundingClientRect()
      if (hits(r)) { e.classList.add('no-count'); r = e.getBoundingClientRect() }
      if (hits(r)) { e.classList.add('collide'); continue }
      placed.push(r)
    }
  }

  useEffect(() => {
    apply()
    const id = window.setTimeout(declutter, 30)
    return () => window.clearTimeout(id)
  }, [state]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const h = () => declutter()
    map.on('moveend', h)
    return () => { map.off('moveend', h) }
  }, [data]) // eslint-disable-line react-hooks/exhaustive-deps

  // --- pulsowanie (z poszanowaniem reduced motion) ----------------------------------------
  useEffect(() => {
    let raf = 0
    const t0 = performance.now()
    const tick = (t: number) => {
      const map = mapRef.current
      const s = stateRef.current
      if (map && readyRef.current && !s.reducedMotion) {
        const ph = ((t - t0) % 1600) / 1600
        if (s.stage >= 3) {
          map.setPaintProperty('towns-pulse', 'circle-stroke-opacity', 0.9 * (1 - ph))
          map.setPaintProperty('towns-pulse', 'circle-stroke-width', 2 + 10 * ph)
        }
        if ((s.mode === 'demo' && s.stage >= 4 && s.next) || s.glowGroup !== null) {
          const w = 0.5 + 0.5 * Math.sin(((t - t0) / 900) * Math.PI)
          map.setPaintProperty('repair-glow', 'line-opacity', 0.4 + 0.55 * w)
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    map.resize()
    map.fitBounds(data.bounds, { padding: { top: topInset, bottom: bottomInset + 30, left: 40, right: rightInset + 40 }, duration: 0 })
  }, [rightInset, bottomInset, topInset, data])

  return (
    <>
      <div ref={el} className="map" role="region" aria-label={state.t.mapAria} />
      <p className="attribution">
        {data.attribution.join('. ')}. Map: <a href="https://maplibre.org" target="_blank" rel="noreferrer">MapLibre</a>
      </p>
    </>
  )
}

