import { useEffect, useRef } from 'react'
import * as maplibregl from 'maplibre-gl'
import type { ExpressionSpecification, StyleSpecification } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// MapLibre 6 ładuje worker z osobnego pliku; Vite kopiuje go do dist/ i podaje adres.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type { AppData, Repair } from './types'
import { COLORS, fmt } from './theme'

maplibregl.setWorkerUrl(workerUrl)

export interface MapState {
  stage: number // 0 before, 1 copernicus, 2 damage, 3 cut off, 4 restore
  impassable: string[] // edge_ids impassable after the event
  repairedEdges: string[]
  repairedFeatures: string[]
  litEdges: string[]
  cutTowns: string[]
  backTowns: string[]
  noAccessTowns: string[]
  unreachableServices: string[]
  next: Repair | null
  nextGain: number
  firstRepair: boolean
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
const inList = (prop: string, ids: string[]): ExpressionSpecification => ['in', ['get', prop], ['literal', ids]]
const notInList = (prop: string, ids: string[]): ExpressionSpecification => ['!', inList(prop, ids)]

const SERVICE_ICON: Record<string, string> = {
  hospital: '<svg viewBox="0 0 20 20"><rect x="1" y="1" width="18" height="18" rx="3"/><path d="M8 4.5h4v3.5h3.5v4H12v3.5H8V12H4.5V8H8z" class="g"/></svg>',
  aid_point: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="9"/><path d="M8.5 5h3v3.5H15v3h-3.5V15h-3v-3.5H5v-3h3.5z" class="g"/></svg>',
  fire_station: '<svg viewBox="0 0 20 20"><path d="M10 1l9 17H1z"/><path d="M10 7.5c1.8 2 2.6 3.4 2.6 4.8a2.6 2.6 0 0 1-5.2 0c0-1.4.8-2.8 2.6-4.8z" class="g"/></svg>',
  shelter: '<svg viewBox="0 0 20 20"><path d="M10 1.5l8.5 7.5V19h-17V9z"/><rect x="7.5" y="11" width="5" height="8" class="g"/></svg>',
}

function hatchImage(): ImageData {
  const s = 12
  const c = document.createElement('canvas')
  c.width = c.height = s
  const ctx = c.getContext('2d')!
  ctx.strokeStyle = 'rgba(190, 205, 210, 0.55)'
  ctx.lineWidth = 1.4
  ctx.beginPath()
  ctx.moveTo(0, s)
  ctx.lineTo(s, 0)
  ctx.moveTo(-s / 2, s / 2)
  ctx.lineTo(s / 2, -s / 2)
  ctx.moveTo(s / 2, s * 1.5)
  ctx.lineTo(s * 1.5, s / 2)
  ctx.stroke()
  return ctx.getImageData(0, 0, s, s)
}

function repairAnchor(data: AppData, rep: Repair): [number, number] | null {
  const ids = new Set(rep.edge_ids)
  const pts: [number, number][] = []
  data.roads?.features.forEach((f) => {
    if (ids.has(f.properties?.edge_id) && f.geometry.type === 'LineString') pts.push(...(f.geometry.coordinates as [number, number][]))
  })
  if (!pts.length) {
    const fids = new Set(rep.feature_ids)
    data.damage.features.forEach((f) => {
      if (fids.has(f.properties?.feature_id) && f.geometry.type === 'LineString') pts.push(...(f.geometry.coordinates as [number, number][]))
    })
  }
  if (!pts.length) return null
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length
  const my = pts.reduce((a, p) => a + p[1], 0) / pts.length
  return pts.reduce((best, p) => (Math.hypot(p[0] - mx, p[1] - my) < Math.hypot(best[0] - mx, best[1] - my) ? p : best))
}

export function MapView({ data, state, rightInset, bottomInset, topInset, onRepair }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const readyRef = useRef(false)
  const townLabels = useRef<Map<string, HTMLElement>>(new Map())
  const serviceEls = useRef<Map<string, HTMLElement>>(new Map())
  const callout = useRef<maplibregl.Marker | null>(null)
  const onRepairRef = useRef(onRepair)
  const stateRef = useRef(state)
  onRepairRef.current = onRepair
  stateRef.current = state

  // --- create map once ---------------------------------------------------------------
  useEffect(() => {
    const st = data.style
    const style: StyleSpecification = {
      version: 8,
      sources: {
        basemap: {
          type: 'raster',
          tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
          tileSize: 256,
          maxzoom: 19,
        },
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
      bounds: data.summary.map_view.bbox_4326,
      fitBoundsOptions: { padding: { top: topInset, bottom: bottomInset + 40, left: 40, right: rightInset + 40 } },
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
      map.addSource('towns', { type: 'geojson', data: data.towns ?? EMPTY })

      const aoiFilter: ExpressionSpecification = ['==', ['get', 'kind'], 'aoi']
      map.addLayer({ id: 'aoi-fill', type: 'fill', source: 'aoi', filter: aoiFilter, paint: { 'fill-color': COLORS.valley, 'fill-opacity': 0.55 } })
      map.addLayer({
        id: 'aoi-line', type: 'line', source: 'aoi', filter: aoiFilter,
        paint: { 'line-color': COLORS.aoiLine, 'line-width': 1, 'line-dasharray': [3, 2] },
      })

      const hz = st.hazard_type
      map.addLayer({
        id: 'hazard', type: 'fill', source: 'hazard',
        paint: {
          'fill-color': ['match', ['get', 'hazard_type'],
            'flooded_area', hz.flooded_area?.fill ?? '#3b82f6',
            'flood_trace', hz.flood_trace?.fill ?? '#9cc3f5',
            'landslide', hz.landslide?.fill ?? '#8d6e63', '#9cc3f5'],
          'fill-opacity': 0,
          'fill-opacity-transition': { duration: 900 },
        },
      })
      map.addLayer({
        id: 'na', type: 'fill', source: 'na',
        paint: { 'fill-pattern': 'hatch', 'fill-opacity': 0, 'fill-opacity-transition': { duration: 900 } },
      })

      // roads: open network, then damaged roads drawn as normal until the damage stage
      const width = (k: number): ExpressionSpecification =>
        ['interpolate', ['linear'], ['zoom'], 10, ['*', k, ['match', ['get', 'road_class'], 'primary', 1.6, 'secondary', 1.1, 0.8]],
          14, ['*', k * 2.4, ['match', ['get', 'road_class'], 'primary', 1.6, 'secondary', 1.1, 0.8]]]
      map.addLayer({
        id: 'roads-casing', type: 'line', source: 'roads', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': COLORS.night, 'line-width': width(3.2), 'line-opacity': 0.9 },
      })
      map.addLayer({
        id: 'roads', type: 'line', source: 'roads', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': COLORS.road, 'line-width': width(1.6) },
      })
      map.addLayer({
        id: 'roads-doomed', type: 'line', source: 'roads', filter: inList('edge_id', []),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': COLORS.road, 'line-width': width(1.6), 'line-opacity': 1, 'line-opacity-transition': { duration: 1100 } },
      })
      for (const s of ['closed', 'likely_closed'] as const) {
        map.addLayer({
          id: `roads-${s}`, type: 'line', source: 'roads', filter: ['==', ['get', 'status'], s],
          layout: { 'line-cap': 'butt', 'line-join': 'round' },
          paint: {
            'line-color': st.lifeline_status[s].color,
            'line-width': width(1.5),
            'line-dasharray': s === 'closed' ? [1.2, 1.4] : [2.2, 1.6],
            'line-opacity': 0,
            'line-opacity-transition': { duration: 900, delay: 500 },
          },
        })
      }
      map.addLayer({
        id: 'roads-unknown', type: 'line', source: 'roads', filter: ['==', ['get', 'status'], 'unknown'],
        layout: { 'line-cap': 'round' },
        paint: {
          'line-color': st.lifeline_status.unknown.color, 'line-width': width(1.1), 'line-dasharray': [0.4, 1.8],
          'line-opacity': 0, 'line-opacity-transition': { duration: 900, delay: 500 },
        },
      })
      map.addLayer({
        id: 'roads-repaired', type: 'line', source: 'roads', filter: inList('edge_id', []),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': COLORS.connected, 'line-width': width(1.8) },
      })
      map.addLayer({
        id: 'roads-lit', type: 'line', source: 'roads', filter: inList('edge_id', []),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': COLORS.connected, 'line-width': width(5), 'line-blur': 4,
          'line-opacity': 0, 'line-opacity-transition': { duration: 1600 },
        },
      })
      map.addLayer({
        id: 'repair-glow', type: 'line', source: 'roads', filter: inList('edge_id', []),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': COLORS.highlight, 'line-width': width(6), 'line-blur': 5, 'line-opacity': 0.8 },
      })

      // Copernicus damage layer (real data)
      map.addLayer({
        id: 'damage', type: 'line', source: 'damage', layout: { 'line-cap': 'round' },
        paint: {
          'line-color': ['match', ['get', 'lifeline_status'],
            'closed', st.lifeline_status.closed.color, 'likely_closed', st.lifeline_status.likely_closed.color,
            st.lifeline_status.unknown.color],
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, ['match', ['get', 'lifeline_status'], 'closed', 2.6, 'likely_closed', 2, 1.4],
            15, ['match', ['get', 'lifeline_status'], 'closed', 7, 'likely_closed', 5.5, 4]],
          'line-opacity': 0,
          'line-opacity-transition': { duration: 900, delay: 250 },
        },
      })
      map.addLayer({
        id: 'damage-next', type: 'line', source: 'damage', filter: inList('feature_id', []),
        layout: { 'line-cap': 'round' },
        paint: { 'line-color': COLORS.highlight, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 15, 8] },
      })

      // towns
      const radius: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'],
        10, ['+', 3, ['*', 0.07, ['sqrt', ['get', 'population']]]],
        14, ['+', 6, ['*', 0.16, ['sqrt', ['get', 'population']]]]]
      map.addLayer({
        id: 'towns-pulse', type: 'circle', source: 'towns', filter: inList('town_id', []),
        paint: { 'circle-radius': radius, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': COLORS.cut, 'circle-stroke-width': 2, 'circle-stroke-opacity': 0 },
      })
      map.addLayer({
        id: 'towns', type: 'circle', source: 'towns',
        paint: { 'circle-radius': radius, 'circle-color': COLORS.connected, 'circle-stroke-color': COLORS.night, 'circle-stroke-width': 2 },
      })

      // HTML labels (no glyph server needed, works offline)
      data.towns?.features.forEach((f) => {
        const p = f.properties!
        const div = document.createElement('div')
        div.className = 'town-label'
        div.innerHTML = `<span class="tn"></span><span class="tp"></span>`
        div.querySelector('.tn')!.textContent = p.name
        townLabels.current.set(p.town_id, div)
        new maplibregl.Marker({ element: div, anchor: 'left', offset: [10, 0] })
          .setLngLat((f.geometry as GeoJSON.Point).coordinates as [number, number]).addTo(map)
      })
      data.services?.features.forEach((f) => {
        const p = f.properties!
        const div = document.createElement('div')
        div.className = `service service-${p.type}`
        div.innerHTML = SERVICE_ICON[p.type] ?? SERVICE_ICON.aid_point
        div.title = p.name
        div.setAttribute('aria-label', p.name)
        serviceEls.current.set(p.service_id, div)
        new maplibregl.Marker({ element: div }).setLngLat((f.geometry as GeoJSON.Point).coordinates as [number, number]).addTo(map)
      })

      // tooltips
      const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10, className: 'tip' })
      const showTip = (e: maplibregl.MapLayerMouseEvent, html: string) => {
        map.getCanvas().style.cursor = 'pointer'
        popup.setLngLat(e.lngLat).setHTML(html).addTo(map)
      }
      const hideTip = () => { map.getCanvas().style.cursor = ''; popup.remove() }
      const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
      map.on('mousemove', 'damage', (e) => {
        const p = e.features?.[0]?.properties
        if (!p || stateRef.current.stage < 1) return
        const kind = p.transport_type === 'bridge' ? 'Bridge' : p.transport_type === 'railway' ? 'Railway' : 'Road'
        showTip(e, `<b>${esc(kind)}${p.name && p.name !== 'Unknown' ? `, ${esc(p.name)}` : ''}</b>
          <span>${esc(st.lifeline_status[p.lifeline_status as 'closed']?.label ?? p.lifeline_status)}</span>
          <span class="m">Copernicus class: ${esc(p.cems_class)}, ${esc(p.image_sensor)} ${esc(p.image_date)}</span>`)
      })
      map.on('mouseleave', 'damage', hideTip)
      map.on('mousemove', 'towns', (e) => {
        const p = e.features?.[0]?.properties
        if (!p) return
        const s = stateRef.current
        const cut = s.stage >= 3 && s.cutTowns.includes(p.town_id)
        const status = s.noAccessTowns.includes(p.town_id) ? 'No service within reach before the flood'
          : cut ? 'Cut off from hospital and aid points' : 'Hospital or aid point in reach'
        showTip(e, `<b>${esc(p.name)}</b><span>${fmt(p.population)} residents</span><span class="m">${status}</span>`)
      })
      map.on('mouseleave', 'towns', hideTip)

      readyRef.current = true
      apply()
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

    map.setLayoutProperty('basemap', 'visibility', s.basemap ? 'visible' : 'none')
    map.setPaintProperty('hazard', 'fill-opacity', st >= 1 ? (st === 1 ? 0.62 : 0.4) : 0)
    map.setPaintProperty('na', 'fill-opacity', st >= 1 ? 1 : 0)
    map.setPaintProperty('damage', 'line-opacity', st === 1 ? 1 : st >= 2 ? 0.32 : 0)

    const stillClosed = s.impassable.filter((e) => !s.repairedEdges.includes(e))
    // roads under the doomed layer must not show through once it fades
    map.setFilter('roads', notInList('edge_id', s.impassable))
    map.setFilter('roads-casing', st >= 2 ? notInList('edge_id', stillClosed) : null)
    map.setFilter('roads-doomed', inList('edge_id', st >= 2 ? stillClosed : s.impassable))
    map.setPaintProperty('roads-doomed', 'line-opacity', st >= 2 ? 0 : 1)
    for (const k of ['closed', 'likely_closed']) {
      map.setFilter(`roads-${k}`, ['all', ['==', ['get', 'status'], k], inList('edge_id', stillClosed)])
      map.setPaintProperty(`roads-${k}`, 'line-opacity', st >= 2 ? 1 : 0)
    }
    map.setPaintProperty('roads-unknown', 'line-opacity', st >= 2 ? 0.95 : 0)
    map.setFilter('roads-repaired', inList('edge_id', s.repairedEdges))
    map.setFilter('damage', notInList('feature_id', s.repairedFeatures))

    // reconnected branch flash
    map.setFilter('roads-lit', inList('edge_id', s.litEdges))
    map.setPaintProperty('roads-lit', 'line-opacity-transition', { duration: 0 })
    map.setPaintProperty('roads-lit', 'line-opacity', s.litEdges.length ? 0.95 : 0)
    if (s.litEdges.length) {
      window.setTimeout(() => {
        if (!mapRef.current) return
        map.setPaintProperty('roads-lit', 'line-opacity-transition', { duration: s.reducedMotion ? 0 : 1800 })
        map.setPaintProperty('roads-lit', 'line-opacity', 0.28)
      }, 60)
    }

    // recommended repair
    const showNext = st >= 4 && s.next
    map.setFilter('repair-glow', inList('edge_id', showNext ? s.next!.edge_ids : []))
    map.setFilter('damage-next', inList('feature_id', showNext ? s.next!.feature_ids : []))

    // towns
    const cut = st >= 3 ? s.cutTowns : []
    const back = st >= 3 ? s.backTowns : []
    map.setPaintProperty('towns', 'circle-color', ['case',
      inList('town_id', s.noAccessTowns), COLORS.noAccess,
      inList('town_id', cut), COLORS.night,
      COLORS.connected])
    map.setPaintProperty('towns', 'circle-stroke-color', ['case',
      inList('town_id', cut), COLORS.cut,
      inList('town_id', back), COLORS.highlight,
      COLORS.night])
    map.setPaintProperty('towns', 'circle-stroke-width', ['case', inList('town_id', cut), 3.2, inList('town_id', back), 2.6, 2])
    map.setFilter('towns-pulse', inList('town_id', cut))

    const pops = new Map(data.towns?.features.map((f) => [f.properties!.town_id, f.properties!.population as number]))
    townLabels.current.forEach((elx, id) => {
      const isCut = cut.includes(id)
      elx.classList.toggle('is-cut', isCut)
      elx.classList.toggle('is-back', back.includes(id))
      elx.querySelector('.tp')!.textContent = isCut ? `${fmt(pops.get(id) ?? 0)} cut off` : ''
    })
    serviceEls.current.forEach((elx, id) => elx.classList.toggle('is-unreachable', st >= 3 && s.unreachableServices.includes(id)))

    // callout with the action
    callout.current?.remove()
    callout.current = null
    if (showNext) {
      const at = repairAnchor(data, s.next!)
      if (at) {
        const div = document.createElement('div')
        div.className = 'callout'
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'callout-btn'
        btn.innerHTML = `<span class="cb-a"></span><span class="cb-b"></span>`
        btn.querySelector('.cb-a')!.textContent = s.firstRepair ? 'Restore this first' : 'Restore next'
        btn.querySelector('.cb-b')!.textContent = s.nextGain > 0 ? `+${fmt(s.nextGain)} people back in reach` : 'Nobody back in reach yet'
        btn.addEventListener('click', (e) => { e.stopPropagation(); onRepairRef.current() })
        div.appendChild(btn)
        callout.current = new maplibregl.Marker({ element: div, anchor: 'bottom', offset: [0, -14] }).setLngLat(at).addTo(map)
      }
    }
  }

  useEffect(apply, [state]) // eslint-disable-line react-hooks/exhaustive-deps

  // --- pulses (respect reduced motion) ---------------------------------------------------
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
          map.setPaintProperty('repair-glow', 'line-opacity', 0.45 + 0.5 * w)
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  // --- refit when layout insets change ------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    map.resize()
    map.fitBounds(data.summary.map_view.bbox_4326, {
      padding: { top: topInset, bottom: bottomInset + 40, left: 40, right: rightInset + 40 }, duration: 0,
    })
  }, [rightInset, bottomInset, topInset, data])

  return (
    <>
      <div ref={el} className="map" role="region" aria-label="Map of the flood area, roads and villages" />
      <p className="attribution">
        {data.summary.attribution.join('. ')}{state.basemap ? '. Background © OpenStreetMap contributors' : ''}.
        {' '}Map: <a href="https://maplibre.org" target="_blank" rel="noreferrer">MapLibre</a>
      </p>
    </>
  )
}

