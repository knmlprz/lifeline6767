import { useEffect, useRef } from 'react'
import * as maplibregl from 'maplibre-gl'
import type { ExpressionSpecification, StyleSpecification } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// MapLibre 6 ładuje worker z osobnego pliku; Vite kopiuje go do dist/ i podaje adres.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { centroidOf } from './data'
import type { AppData, RoadStatus } from './types'
import { COLORS, fmt } from './theme'

maplibregl.setWorkerUrl(workerUrl)

export interface NextRepair {
  group: number
  edgeIds: string[]
  featureIds: string[]
  gain: number
  first: boolean
}

export interface MapState {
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
  basemap: boolean
  reducedMotion: boolean
}

interface Props {
  data: AppData
  state: MapState
  rightInset: number
  bottomInset: number
  topInset: number
  onRepair: () => void
}

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
const inList = (prop: string, ids: (string | number)[]): ExpressionSpecification => ['in', ['get', prop], ['literal', ids]]
const notIn = (prop: string, ids: (string | number)[]): ExpressionSpecification => ['!', inList(prop, ids)]
const LABEL_MIN_POP = 250
const COUNT_MIN = 100 // liczbę osób pod nazwą pokazujemy tylko od tej wartości, żeby nie zaśmiecać mapy

const AMENITY: Record<string, string> = {
  fire_station: 'Fire station', doctors: 'Doctor', pharmacy: 'Pharmacy', police: 'Police', townhall: 'Town hall', hospital: 'Hospital',
}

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

export function MapView({ data, state, rightInset, bottomInset, topInset, onRepair }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const readyRef = useRef(false)
  const townLabels = useRef<Map<string, HTMLElement>>(new Map())
  const callout = useRef<maplibregl.Marker | null>(null)
  const onRepairRef = useRef(onRepair)
  const stateRef = useRef(state)
  useEffect(() => { onRepairRef.current = onRepair; stateRef.current = state })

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
      fitBoundsOptions: { padding: { top: topInset, bottom: bottomInset + 30, left: 40, right: rightInset + 40 } },
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      maxZoom: 17,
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
        ['interpolate', ['linear'], ['zoom'], 10, ['*', k, cls], 14, ['*', k * 2.4, cls]]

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
        div.querySelector('span')!.textContent = `Hospital, ${shortHospital(f.properties?.name ?? '')}`
        new maplibregl.Marker({ element: div, anchor: 'center' }).setLngLat(at).addTo(map)
      })

      // podpowiedzi
      const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10, className: 'tip' })
      const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
      const show = (e: maplibregl.MapLayerMouseEvent, html: string) => { map.getCanvas().style.cursor = 'pointer'; popup.setLngLat(e.lngLat).setHTML(html).addTo(map) }
      const hide = () => { map.getCanvas().style.cursor = ''; popup.remove() }
      map.on('mousemove', 'damage', (e) => {
        const p = e.features?.[0]?.properties
        if (!p || stateRef.current.stage < 1) return
        const kind = p.transport_type === 'bridge' ? 'Bridge' : p.transport_type === 'railway' ? 'Railway' : 'Road'
        show(e, `<b>${esc(kind)}${p.name && p.name !== 'Unknown' ? `, ${esc(p.name)}` : ''}</b>
          <span>Copernicus: ${esc(p.cems_class)}</span><span class="m">${esc(p.image_sensor)}, ${esc(p.image_date)}</span>`)
      })
      map.on('mouseleave', 'damage', hide)
      map.on('mousemove', 'towns', (e) => {
        const p = e.features?.[0]?.properties
        if (!p) return
        const s = stateRef.current
        const st3 = s.stage >= 3
        const status = st3 && s.cutTowns.includes(p.osm) ? 'Cut off: most residents without a hospital in reach'
          : st3 && s.partialTowns.includes(p.osm) ? 'Partly cut off' : 'Hospital in reach'
        const lost = st3 && s.lostCounts?.[p.osm] ? `<span>${fmt(s.lostCounts[p.osm])} without access</span>` : ''
        show(e, `<b>${esc(p.name)}</b><span>${fmt(p.pop)} residents (GHSL)</span>${lost}<span class="m">${status}</span>`)
      })
      map.on('mouseleave', 'towns', hide)
      map.on('mousemove', 'services', (e) => {
        const p = e.features?.[0]?.properties
        if (!p) return
        show(e, `<b>${esc(p.name || AMENITY[p.amenity] || p.amenity)}</b><span class="m">${esc(AMENITY[p.amenity] ?? p.amenity)}</span>`)
      })
      map.on('mouseleave', 'services', hide)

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

    const showNext = st >= 4 && s.next
    map.setFilter('repair-glow', inList('group', showNext ? [s.next!.group] : []))
    map.setFilter('damage-next', inList('feature_id', showNext ? s.next!.featureIds : []))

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
      elx.classList.toggle('show', elx.dataset.big === 'true' || isCut || back.includes(id))
      const n = s.lostCounts?.[id] ?? 0
      elx.querySelector('.tp')!.textContent = (isCut || isPartial) && n >= COUNT_MIN ? `${fmt(n)} without access` : ''
    })

    callout.current?.remove()
    callout.current = null
    if (showNext) {
      const f = data.interventions?.features.find((x) => x.properties?.group === s.next!.group)
      if (f) {
        const div = document.createElement('div')
        div.className = 'callout'
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'callout-btn'
        btn.innerHTML = '<span class="cb-a"></span><span class="cb-b"></span>'
        btn.querySelector('.cb-a')!.textContent = s.next!.first ? 'Restore this first' : 'Restore next'
        btn.querySelector('.cb-b')!.textContent = s.next!.gain > 0 ? `+${fmt(s.next!.gain)} people back in reach` : 'No one back in reach yet'
        btn.addEventListener('click', (e) => { e.stopPropagation(); onRepairRef.current() })
        div.appendChild(btn)
        callout.current = new maplibregl.Marker({ element: div, anchor: 'bottom', offset: [0, -14] }).setLngLat(centroidOf(f.geometry)).addTo(map)
      }
    }
  }

  // Etykiety: najważniejsze (najwięcej osób bez dostępu) wygrywają, kolidujące chowamy.
  function declutter() {
    const s = stateRef.current
    const pops = new Map(data.settlements?.features.map((f) => [f.properties!.osm as string, (f.properties!.pop as number) ?? 0]))
    const items = [...townLabels.current.entries()].filter(([, e]) => e.classList.contains('show'))
    items.forEach(([, e]) => e.classList.remove('collide', 'no-count'))
    const prio = (id: string) => (s.stage >= 3 && s.cutTowns.includes(id) ? 1500 : 0) + (s.lostCounts?.[id] ?? 0) * 10 + (pops.get(id) ?? 0)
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
        if (s.stage >= 4 && s.next) {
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
      <div ref={el} className="map" role="region" aria-label="Map of the flood area, roads and villages" />
      <p className="attribution">
        {data.summary.attribution.join('. ')}. Map: <a href="https://maplibre.org" target="_blank" rel="noreferrer">MapLibre</a>
      </p>
    </>
  )
}
