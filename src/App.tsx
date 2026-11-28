import { useCallback, useEffect, useMemo, useState } from 'react'
import { loadData } from './data'
import { MapView, type MapState, type NextRepair } from './MapView'
import { StrategyChart } from './StrategyChart'
import { SCENARIO_TEXT, STAGES, fmt } from './theme'
import type { AppData, Network, ScenarioKey } from './types'
import { useCountUp } from './useCountUp'

const AUTOPLAY = new URLSearchParams(window.location.search).has('autoplay')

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
  useEffect(() => { loadData().then(setData).catch((e) => setError(String(e.message ?? e))) }, [])

  if (error) {
    return (
      <div className="fatal">
        <h1>The map data did not load</h1>
        <p>{error}</p>
        <p>Put the files from the data package into <code>public/data/</code> and reload.</p>
      </div>
    )
  }
  if (!data) return <div className="loading" aria-live="polite">Loading the flood map</div>
  return <Lifeline data={data} />
}

function edgesOf(n: Network, groups: (number | null)[]) {
  return groups.flatMap((g) => (g === null ? [] : n.repairs.get(g)?.edgeIds ?? []))
}

function Lifeline({ data }: { data: AppData }) {
  const n = data.network
  const reducedMotion = useMedia('(prefers-reduced-motion: reduce)')
  const narrow = useMedia('(max-width: 860px)')
  const maxStage = n ? STAGES.length - 1 : 2

  const [stage, setStage] = useState(0)
  const [k, setK] = useState(0)
  const [scenario, setScenario] = useState<ScenarioKey>('base')
  const [basemap, setBasemap] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine))
  const [toast, setToast] = useState<string | null>(null)

  const T = n?.thresholdMin ?? 45
  const steps = useMemo(() => n?.steps ?? [], [n])
  const K = Math.max(0, steps.length - 1)
  const effScenario: ScenarioKey = k > 0 && n ? n.stepScenario : scenario
  const sc = n?.scenarios[effScenario]

  const view = useMemo(() => {
    if (!n || !sc) return null
    const now = steps[k]
    const prev = k > 0 ? steps[k - 1] : null
    const cut = k > 0 ? now.cut : sc.cut
    const partial = k > 0 ? now.partial : sc.partial
    const wasOff = prev ? new Set([...prev.cut, ...prev.partial]) : new Set<string>()
    const nowOff = new Set([...cut, ...partial])
    const appliedGroups = steps.slice(1, k + 1).map((s) => s.group)
    const nextStep = steps[k + 1] ?? null
    const nextRepair = nextStep?.group != null ? n.repairs.get(nextStep.group) ?? null : null
    const lost: Record<string, number> = {}
    data.settlements?.features.forEach((f) => { lost[f.properties!.osm] = f.properties![`lost_${effScenario}`] ?? 0 })
    return {
      cut, partial,
      back: prev ? [...wasOff].filter((id) => !nowOff.has(id)) : [],
      peopleCutOff: k > 0 ? now.peopleCutOff : sc.peopleCutOff,
      reconnected: k > 0 ? steps[0].peopleCutOff - now.peopleCutOff : 0,
      repairedEdges: edgesOf(n, appliedGroups),
      repairedFeatures: appliedGroups.flatMap((g) => (g === null ? [] : n.repairs.get(g)?.featureIds ?? [])),
      litEdges: k > 0 ? edgesOf(n, [now.group]) : [],
      nextRepair,
      nextGain: nextStep ? now.peopleCutOff - nextStep.peopleCutOff : 0,
      applied: steps.slice(1, k + 1).map((s, i) => ({ repair: n.repairs.get(s.group!)!, gain: steps[i].peopleCutOff - s.peopleCutOff })),
      lost: k === 0 ? lost : null,
    }
  }, [n, sc, steps, k, data.settlements, effScenario])

  const next: NextRepair | null = view?.nextRepair
    ? { group: view.nextRepair.group, edgeIds: view.nextRepair.edgeIds, featureIds: view.nextRepair.featureIds, gain: view.nextGain, first: k === 0 }
    : null

  const mapState: MapState = useMemo(() => ({
    stage,
    impassable: sc?.impassable ?? ['closed', 'likely_closed'],
    repairedEdges: view?.repairedEdges ?? [],
    repairedFeatures: view?.repairedFeatures ?? [],
    litEdges: view?.litEdges ?? [],
    cutTowns: view?.cut ?? [],
    partialTowns: view?.partial ?? [],
    backTowns: view?.back ?? [],
    lostCounts: view?.lost ?? null,
    next,
    basemap,
    reducedMotion,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [stage, sc, view, next?.group, next?.gain, k, basemap, reducedMotion])

  const repair = useCallback(() => {
    if (!view?.nextRepair || stage < 4) return
    setScenario(n!.stepScenario)
    setK((v) => v + 1)
    setToast(`Restored: ${view.nextRepair.label}. ${fmt(view.nextGain)} ${view.nextGain === 1 ? 'person' : 'people'} back in reach.`)
  }, [view, stage, n])

  const forward = useCallback(() => {
    if (stage < maxStage) setStage((s) => s + 1)
    else if (stage === 4) repair()
  }, [stage, maxStage, repair])
  const back = useCallback(() => { if (k > 0) setK((v) => v - 1); else setStage((s) => Math.max(0, s - 1)) }, [k])
  const reset = useCallback(() => { setK(0); setStage(0); setScenario('base'); setToast(null) }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select')) return
      if (e.key === ' ' && t.closest('button')) return
      if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); forward() }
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

  useEffect(() => {
    if (!AUTOPLAY) return
    const done = stage === maxStage && (maxStage < 4 || k >= Math.min(3, K))
    if (done) return
    const t = window.setTimeout(forward, stage === 4 ? 3200 : 2600)
    return () => window.clearTimeout(t)
  }, [stage, k, K, maxStage, forward])

  const showNumbers = stage >= 3 && view && sc
  const heroValue = useCountUp(showNumbers ? view.peopleCutOff : 0, reducedMotion)
  const backValue = useCountUp(view?.reconnected ?? 0, reducedMotion)
  const ev = data.summary.event
  const imagery = data.summary.imagery
  const nr = view?.nextRepair

  return (
    <div className={`app stage-${stage}`}>
      <div className="map-wrap">
        <MapView data={data} state={mapState} rightInset={narrow ? 0 : 400} bottomInset={narrow ? 90 : 110}
          topInset={narrow ? 120 : 205} onRepair={repair} />

        <header className="brand">
          <div className="wordmark">
            <svg viewBox="0 0 64 10" className={`mark ${k > 0 ? 'joined' : ''}`} aria-hidden="true">
              <path d="M1 5h26" /><path d="M37 5h26" /><path d="M27 5h10" className="gap" />
            </svg>
            <span>LIFELINE</span>
          </div>
        </header>

        <div className={`hero ${showNumbers ? 'on' : ''} ${stage >= 4 ? 'docked' : ''}`} aria-live="polite">
          {showNumbers ? (
            <>
              <p className="hero-num">{fmt(heroValue)}</p>
              <p className="hero-label">people without a hospital within {T} minutes*</p>
              <p className={`hero-back ${k > 0 ? 'on' : 'sub'}`}>
                {k > 0
                  ? `${fmt(backValue)} back in reach after ${k} ${k === 1 ? 'repair' : 'repairs'}`
                  : `${fmt(sc.noRoute)} of them have no route at all`}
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
            {stage === 4 && k > 0 && !nr ? `${k} repairs done. ${fmt(view!.peopleCutOff)} people still without a hospital within ${T} minutes.` : STAGES[stage].caption}
          </p>
          <div className="nav-btns">
            <button type="button" onClick={back} disabled={stage === 0 && k === 0} aria-label="Previous step">Back</button>
            <button type="button" className="primary" onClick={forward} disabled={stage === maxStage && (stage < 4 || !nr)}>
              {stage < maxStage ? 'Next' : nr ? 'Restore next' : 'Done'}
            </button>
          </div>
        </nav>

        <div className="toast" role="status" aria-live="polite">{toast && <p>{toast}</p>}</div>
      </div>

      <aside className="panel" aria-label="Decision panel">
        <section className="event">
          <h1>{ev.name}</h1>
          <p>{ev.area.replace(/:.*/, '')}, {ev.code}. Damage mapped from {imagery[0]?.resolution_m} m imagery, {imageryRange(imagery.map((i) => i.date))}.</p>
        </section>

        {n && view && sc ? (
          <>
            <dl className={`numbers ${showNumbers ? '' : 'pending'}`}>
              <div className="n-main">
                <dt>People without a hospital within {T} min*</dt>
                <dd>{showNumbers ? fmt(view.peopleCutOff) : '–'}</dd>
              </div>
              <div>
                <dt>Essential facilities unreachable</dt>
                <dd>{showNumbers ? <>{sc.facilitiesUnreachable}{k > 0 && <small> before repairs</small>}</> : '–'}</dd>
              </div>
              <div>
                <dt>Best first repair</dt>
                <dd>{showNumbers ? (nr ? <>+{fmt(view.nextGain)}<small>{effScenario === n.stepScenario ? ' people' : ' people, base'}</small></> : 'done') : '–'}</dd>
              </div>
              <p className="footnote">*{T} minutes is a demo value. There is no Polish norm for hospital travel time; the crisis centre sets this threshold.
                {showNumbers && k === 0 && <> {fmt(sc.noRoute)} people have no route at all, whatever the threshold.</>}</p>
            </dl>

            {stage >= 3 && (
              <fieldset className="scenario" disabled={k > 0}>
                <legend>How damaged are the uncertain roads?</legend>
                <div className="seg">
                  {(['optimistic', 'base', 'pessimistic'] as ScenarioKey[]).map((key) => (
                    <label key={key} className={effScenario === key ? 'on' : ''}>
                      <input type="radio" name="scenario" value={key} checked={effScenario === key} onChange={() => setScenario(key)} />
                      {SCENARIO_TEXT[key].label}
                      <span>{fmt(n.scenarios[key].peopleCutOff)}</span>
                    </label>
                  ))}
                </div>
                <p className="muted small">{k > 0 ? 'The repair plan is computed for the base assumption.' : SCENARIO_TEXT[effScenario].note}</p>
              </fieldset>
            )}

            <section className={`decision ${stage >= 4 ? 'on' : ''}`}>
              {stage < 4 ? (
                <p className="muted">{stage < 3 ? 'Step through the event to see who lost access.' : 'Next: the repair that reconnects the most people.'}</p>
              ) : nr ? (
                <>
                  <h2>{k === 0 ? 'Restore this first' : 'Restore next'}</h2>
                  <p className="rep-name">{nr.label}</p>
                  <p className="rep-meta">
                    <span className={`chip s-${nr.worstStatus}`}>{STATUS_TEXT[nr.worstStatus]}</span>
                    {nr.hasBridge && <span className="chip s-bridge">Includes a bridge</span>}
                    <span>{fmt(nr.damagedM)} m damaged</span>
                  </p>
                  <p className="rep-gain">
                    {view.nextGain > 0
                      ? <>Brings <b>{fmt(view.nextGain)}</b> people back within {T} minutes of a hospital.</>
                      : <>On its own this repair brings no one back in reach yet.</>}
                  </p>
                  {k > 0 && nr.rvPeople === 0 && view.nextGain > 0 && (
                    <p className="muted small">This road only pays off now that the earlier repairs are done.</p>
                  )}
                  {scenario !== n.stepScenario && k === 0 && (
                    <p className="muted small">The repair order is computed for the base assumption; restoring switches back to it.</p>
                  )}
                  <button type="button" className="cta" onClick={repair}>{k === 0 ? 'Restore this first' : 'Restore next'}</button>
                </>
              ) : (
                <>
                  <h2>Repair plan complete</h2>
                  <p className="rep-gain">{k} repairs in the LIFELINE order brought {fmt(view.reconnected)} people back in reach. {fmt(view.peopleCutOff)} still have no hospital within {T} minutes.</p>
                </>
              )}
            </section>

            {stage >= 4 && view.applied.length > 0 && (
              <section className="done-list">
                <h3>Restored so far</h3>
                <ol>{view.applied.map((a) => <li key={a.repair.group}><span>{a.repair.label}</span><b>+{fmt(a.gain)}</b></li>)}</ol>
              </section>
            )}

            {stage >= 3 && <StrategyChart network={n} ceiling={steps[0]?.peopleCutOff ?? sc.peopleCutOff} k={k} />}
          </>
        ) : (
          <section className="decision">
            <p className="muted">Access results are not loaded yet. Missing: {data.missing.join(', ')}. The Copernicus layers are real.</p>
          </section>
        )}

        <section className="legend">
          <h3>On the map</h3>
          <ul>
            <li><i className="lg-dot ok" />Village with a hospital in reach</li>
            <li><i className="lg-dot partial" />Partly cut off</li>
            <li><i className="lg-dot cut" />Cut off: at least half the residents without access</li>
            <li><i className="lg-line closed" />Destroyed road (Copernicus)</li>
            <li><i className="lg-line likely" />Damaged road, likely impassable</li>
            <li><i className="lg-line unknown" />Possibly damaged road</li>
            <li><i className="lg-svc" />Fire station, doctor, pharmacy or police</li>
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
            <p>Damage: Copernicus EMS rapid mapping ({ev.code}), an interpretation of 0.5 m satellite imagery taken about a week after the
              flood peak, not a field inspection. That is why roads carry a confidence class and the result is shown for three assumptions.</p>
            <p>Roads, villages and facilities: OpenStreetMap. Population: GHSL, aggregated; no data about individual people.</p>
            <p>Access means a drive to the hospital in Kłodzko or Polanica-Zdrój within {T} minutes. This threshold is a parameter for the user to set.</p>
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
