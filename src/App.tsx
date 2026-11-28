import { useCallback, useEffect, useMemo, useState } from 'react'
import { loadData } from './data'
import { MapView, type MapState } from './MapView'
import { StrategyChart } from './StrategyChart'
import { STAGES, fmt } from './theme'
import type { AppData, Repair, StrategyKey } from './types'
import { useCountUp } from './useCountUp'

const params = new URLSearchParams(window.location.search)
const AUTOPLAY = params.has('autoplay')
const CLEAN = params.has('clean') // ukrywa znacznik danych testowych, np. do nagrania

function useMedia(q: string) {
  const [m, setM] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const mq = window.matchMedia(q)
    const h = () => setM(mq.matches)
    mq.addEventListener('change', h)
    return () => mq.removeEventListener('change', h)
  }, [q])
  return m
}

const STATUS_TEXT: Record<string, string> = {
  closed: 'Destroyed (Copernicus)',
  likely_closed: 'Damaged, likely impassable',
  unknown: 'Possibly damaged',
}

export default function App() {
  const [data, setData] = useState<AppData | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    loadData().then(setData).catch((e) => setError(String(e.message ?? e)))
  }, [])

  if (error) {
    return (
      <div className="fatal">
        <h1>The map data did not load</h1>
        <p>{error}</p>
        <p>Put the files from the Copernicus package into <code>public/data/</code> and reload.</p>
      </div>
    )
  }
  if (!data) return <div className="loading" aria-live="polite">Loading the flood map</div>
  return <Lifeline data={data} />
}

function Lifeline({ data }: { data: AppData }) {
  const r = data.results
  const reducedMotion = useMedia('(prefers-reduced-motion: reduce)')
  const narrow = useMedia('(max-width: 860px)')
  const maxStage = r && data.roads && data.towns ? STAGES.length - 1 : 2

  const [stage, setStage] = useState(0)
  const [strategy, setStrategy] = useState<StrategyKey>('lifeline')
  const [k, setK] = useState(0)
  const [basemap, setBasemap] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  const repairsById = useMemo(() => new Map<string, Repair>(r?.repairs.map((x) => [x.repair_id, x]) ?? []), [r])
  const steps = r?.strategies[strategy]?.steps ?? []
  const K = steps.length
  const nextStep = steps[k] ?? null
  const next = nextStep ? repairsById.get(nextStep.repair_id) ?? null : null
  const nextGain = nextStep?.people_reconnected ?? 0

  const derived = useMemo(() => {
    const applied = steps.slice(0, k)
    const last = applied[applied.length - 1]
    const reps = applied.map((s) => repairsById.get(s.repair_id)).filter(Boolean) as Repair[]
    return {
      repairedEdges: reps.flatMap((x) => x.edge_ids),
      repairedFeatures: reps.flatMap((x) => x.feature_ids),
      cutTowns: last ? last.cut_off_town_ids : r?.event_state.cut_off_town_ids ?? [],
      backTowns: last?.reconnected_town_ids ?? [],
      litEdges: last?.reconnected_edge_ids ?? [],
      unreachable: last ? last.facilities_unreachable_ids : r?.event_state.facilities_unreachable_ids ?? [],
      reconnected: last?.cumulative_reconnected ?? 0,
      appliedReps: reps,
    }
  }, [steps, k, repairsById, r])

  const mapState: MapState = useMemo(() => ({
    stage,
    impassable: r?.event_state.closed_edge_ids
      ?? (data.roads?.features.filter((f) => ['closed', 'likely_closed'].includes(f.properties?.status)).map((f) => f.properties!.edge_id as string) ?? []),
    repairedEdges: derived.repairedEdges,
    repairedFeatures: derived.repairedFeatures,
    litEdges: derived.litEdges,
    cutTowns: derived.cutTowns,
    backTowns: derived.backTowns,
    noAccessTowns: r?.baseline?.no_access_town_ids ?? [],
    unreachableServices: derived.unreachable,
    next,
    nextGain,
    firstRepair: k === 0,
    basemap,
    reducedMotion,
  }), [stage, r, data.roads, derived, next, nextGain, k, basemap, reducedMotion])

  const repair = useCallback(() => {
    if (!next || stage < 4) return
    setK((v) => v + 1)
    setToast(`Restored: ${next.label}. ${fmt(nextGain)} ${nextGain === 1 ? 'person' : 'people'} back in reach.`)
  }, [next, nextGain, stage])

  const forward = useCallback(() => {
    if (stage < maxStage) setStage((s) => s + 1)
    else if (stage === 4) repair()
  }, [stage, maxStage, repair])

  const back = useCallback(() => {
    if (k > 0) setK((v) => v - 1)
    else setStage((s) => Math.max(0, s - 1))
  }, [k])

  const reset = useCallback(() => { setK(0); setStage(0); setToast(null) }, [])

  const chooseStrategy = useCallback((s: StrategyKey) => {
    setStrategy(s)
    setK(0)
    if (stage < 4 && maxStage === 4) setStage(4)
  }, [stage, maxStage])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select')) return
      if (['ArrowRight', 'PageDown', ' '].includes(e.key) && !t.closest('button')) { e.preventDefault(); forward() }
      else if (['ArrowRight', 'PageDown'].includes(e.key)) { e.preventDefault(); forward() }
      else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); back() }
      else if (e.key === 'Home' || e.key.toLowerCase() === 'r') reset()
      else if (e.key.toLowerCase() === 'b') setBasemap((b) => !b)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [forward, back, reset])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 4200)
    return () => window.clearTimeout(t)
  }, [toast])

  // ?autoplay: cała sekwencja sama, np. do nagrania zapasowego
  useEffect(() => {
    if (!AUTOPLAY) return
    const done = stage === maxStage && (maxStage < 4 || k >= Math.min(3, K))
    if (done) return
    const t = window.setTimeout(forward, stage === 4 ? 3200 : 2600)
    return () => window.clearTimeout(t)
  }, [stage, k, K, maxStage, forward])

  const showNumbers = stage >= 3 && r
  const peopleCutOff = r ? Math.max(0, r.headline.people_cut_off - derived.reconnected) : 0
  const heroValue = useCountUp(showNumbers ? peopleCutOff : 0, reducedMotion)
  const reconnectedValue = useCountUp(derived.reconnected, reducedMotion)
  const panelWidth = narrow ? 0 : 400
  const stabilityPct = r?.stability ? Math.round(r.stability.top_repair_share * 100) : null
  const ev = data.summary.event
  const imagery = data.summary.imagery
  const strategyLabel = r?.strategies[strategy]?.label ?? ''

  return (
    <div className={`app stage-${stage}`}>
      <div className="map-wrap">
        <MapView data={data} state={mapState} rightInset={panelWidth} bottomInset={narrow ? 90 : 110} topInset={narrow ? 120 : 175} onRepair={repair} />

        <header className="brand">
          <div className="wordmark">
            <svg viewBox="0 0 64 10" className={`mark ${k > 0 ? 'joined' : ''}`} aria-hidden="true">
              <path d="M1 5h26" /><path d="M37 5h26" /><path d="M27 5h10" className="gap" />
            </svg>
            <span>LIFELINE</span>
          </div>
          {data.isMock && !CLEAN && !narrow && (
            <p className="mock-badge" title={r?.mock_note}>Test data: roads, villages and population are synthetic. Copernicus layers are real.</p>
          )}
        </header>

        <div className={`hero ${showNumbers ? 'on' : ''} ${stage >= 4 ? 'docked' : ''}`} aria-live="polite">
          {showNumbers ? (
            <>
              <p className="hero-num">{fmt(heroValue)}</p>
              <p className="hero-label">people cut off from a hospital or aid point</p>
              <p className={`hero-back ${k > 0 ? 'on' : ''}`}>
                {k > 0 ? `${fmt(reconnectedValue)} back in reach after ${k} ${k === 1 ? 'repair' : 'repairs'}` : ' '}
              </p>
            </>
          ) : stage === 0 ? (
            <p className="hero-intro">Satellites show what was destroyed. LIFELINE shows who it disconnected.</p>
          ) : null}
        </div>

        <nav className="stepper" aria-label="Demo steps">
          <ol>
            {STAGES.slice(0, maxStage + 1).map((s, i) => (
              <li key={s.key}>
                <button type="button" aria-current={i === stage ? 'step' : undefined}
                  className={i < stage ? 'done' : i === stage ? 'cur' : ''} onClick={() => { setStage(i); if (i < 4) setK(0) }}>
                  <span className="n">{i + 1}</span><span className="s-t">{s.title}</span>
                </button>
              </li>
            ))}
          </ol>
          <p className="caption">
            {stage === 4 && k > 0 && !next ? 'Every village is back within reach.' : STAGES[stage].caption}
          </p>
          <div className="nav-btns">
            <button type="button" onClick={back} disabled={stage === 0 && k === 0} aria-label="Previous step">Back</button>
            <button type="button" className="primary" onClick={forward}
              disabled={stage === maxStage && (stage < 4 || !next)}>
              {stage < maxStage ? 'Next' : next ? 'Restore next' : 'Done'}
            </button>
          </div>
        </nav>

        <div className="toast" role="status" aria-live="polite">{toast && <p>{toast}</p>}</div>
      </div>

      <aside className="panel" aria-label="Decision panel">
        <section className="event">
          {data.isMock && !CLEAN && narrow && <p className="mock-inline">{r?.mock_note ?? 'Test data.'}</p>}
          <h1>{ev.name}</h1>
          <p>{ev.area.replace(/:.*/, '')}, {ev.code}. Damage mapped from {imagery[0]?.resolution_m} m imagery, {imageryRange(imagery.map((i) => i.date))}.</p>
        </section>

        {r ? (
          <>
            <dl className={`numbers ${showNumbers ? '' : 'pending'}`}>
              <div className="n-main">
                <dt>People cut off</dt>
                <dd>{showNumbers ? fmt(peopleCutOff) : '–'}</dd>
              </div>
              <div>
                <dt>Essential facilities unreachable</dt>
                <dd>{showNumbers ? <>{derived.unreachable.length}<small> of {r.headline.facilities_total}</small></> : '–'}</dd>
              </div>
              <div>
                <dt>Best first repair</dt>
                <dd>{showNumbers ? (next ? <>+{fmt(nextGain)}<small> people</small></> : 'done') : '–'}</dd>
              </div>
            </dl>

            <section className={`decision ${stage >= 4 ? 'on' : ''}`}>
              {stage < 4 ? (
                <p className="muted">
                  {stage < 3 ? 'Step through the event to see who lost access.' : 'Next: the repair that reconnects the most people.'}
                </p>
              ) : next ? (
                <>
                  <h2>{k === 0 ? 'Restore this first' : 'Restore next'}</h2>
                  <p className="rep-name">{next.label}</p>
                  <p className="rep-meta">
                    <span className={`chip s-${next.lifeline_status}`}>{STATUS_TEXT[next.lifeline_status]}</span>
                    <span>{next.transport_type === 'bridge' ? 'Bridge' : 'Road'}, {fmt(next.length_m)} m to reopen</span>
                  </p>
                  <p className="rep-gain">
                    {nextGain > 0
                      ? <>Brings <b>{fmt(nextGain)}</b> people back within {r.params.threshold_min} minutes of a hospital or aid point.</>
                      : <>This repair alone brings nobody back in reach: the route is still broken further on.</>}
                  </p>
                  <button type="button" className="cta" onClick={repair}>{k === 0 ? 'Restore this first' : 'Restore next'}</button>
                  {strategy === 'lifeline' && k === 0 && stabilityPct !== null && (
                    <p className="stability">Still the top pick in {stabilityPct}% of {r.stability!.runs} scenarios that vary the uncertain roads.</p>
                  )}
                  {strategy !== 'lifeline' && (
                    <p className="stability">Showing the “{strategyLabel}” order for comparison.</p>
                  )}
                </>
              ) : (
                <>
                  <h2>All villages reconnected</h2>
                  <p className="rep-gain">{k} {k === 1 ? 'repair' : 'repairs'} with the {strategyLabel} order brought {fmt(derived.reconnected)} people back in reach.</p>
                </>
              )}
            </section>

            {stage >= 4 && derived.appliedReps.length > 0 && (
              <section className="done-list">
                <h3>Restored so far</h3>
                <ol>
                  {derived.appliedReps.map((rep, i) => (
                    <li key={rep.repair_id}><span>{rep.label}</span><b>+{fmt(steps[i].people_reconnected)}</b></li>
                  ))}
                </ol>
              </section>
            )}

            {stage >= 3 && <StrategyChart results={r} active={strategy} k={k} onSelect={chooseStrategy} />}
          </>
        ) : (
          <section className="decision">
            <p className="muted">Access results are not loaded yet. Missing: {data.missing.join(', ')}. The Copernicus layers below are real.</p>
          </section>
        )}

        <section className="legend">
          <h3>On the map</h3>
          <ul>
            <li><i className="lg-dot ok" />Village with a hospital or aid point in reach</li>
            <li><i className="lg-dot cut" />Village cut off</li>
            <li><i className="lg-line closed" />Closed: destroyed</li>
            <li><i className="lg-line likely" />Likely closed: damaged</li>
            <li><i className="lg-line unknown" />Possibly damaged, treated as {r?.params.unknown_policy === 'closed' ? 'closed' : 'open'}</li>
            <li><i className="lg-fill flood" />Flooded area or flood trace</li>
            <li><i className="lg-fill hatch" />Not analysed: no imagery</li>
          </ul>
        </section>

        <footer className="about">
          <label className="toggle">
            <input type="checkbox" checked={basemap} onChange={(e) => setBasemap(e.target.checked)} />
            OpenStreetMap background (needs internet)
          </label>
          <details>
            <summary>About the data</summary>
            <p>
              Damage comes from Copernicus EMS rapid mapping ({ev.code}): an interpretation of satellite imagery taken about a week
              after the flood peak, not a field inspection. That is why roads carry a confidence class instead of a simple open or closed.
            </p>
            <p>Population: GHSL, aggregated. No data about individual people is used.</p>
            {r && <p>Access means a route to a hospital or aid point within {r.params.threshold_min} minutes. Possibly damaged roads are treated as {r.params.unknown_policy}.</p>}
          </details>
          <p className="keys">Keys: → or space next, ← back, R restart, B background</p>
        </footer>
      </aside>
    </div>
  )
}

function imageryRange(dates: string[]) {
  const ds = [...new Set(dates)].sort()
  if (!ds.length) return ''
  const f = (d: string) => new Date(d + 'T00:00:00Z')
  const a = f(ds[0])
  const b = f(ds[ds.length - 1])
  const month = (d: Date) => d.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })
  if (ds.length === 1) return `${a.getUTCDate()} ${month(a)} ${a.getUTCFullYear()}`
  return `${a.getUTCDate()}–${b.getUTCDate()} ${month(b)} ${b.getUTCFullYear()}`
}
