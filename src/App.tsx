import { useCallback, useEffect, useMemo, useState } from 'react'
import { bboxOf, ellipse, loadData } from './data'
import { MapView, type MapFocus, type MapState, type NextRepair } from './MapView'
import { StrategyChart } from './StrategyChart'
import { STAGE_KEYS, fmt, setNumberLang } from './theme'
import { LangContext, STRINGS, useT, type Lang, type Strings } from './i18n'
import { iconSvg } from './icons'
import type { AppData, Mode, Network, ScenarioKey, StyleSpec } from './types'
import { useCountUp } from './useCountUp'

const PARAMS = new URLSearchParams(window.location.search)
const AUTOPLAY = PARAMS.has('autoplay')
const REPORT_MS = 3200 // czas na jeden meldunek przy odtwarzaniu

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

function initialLang(): Lang {
  const q = PARAMS.get('lang')
  if (q === 'en' || q === 'pl') return q
  try {
    const s = window.localStorage.getItem('lifeline-lang')
    if (s === 'en' || s === 'pl') return s
  } catch { /* przeglądarka bez localStorage */ }
  return 'pl'
}

export default function App() {
  const [data, setData] = useState<AppData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [lang, setLang] = useState<Lang>(initialLang)
  setNumberLang(lang)
  const t = STRINGS[lang]
  useEffect(() => { loadData().then(setData).catch((e) => setError(String(e.message ?? e))) }, [])
  useEffect(() => {
    document.documentElement.lang = t.htmlLang
    try { window.localStorage.setItem('lifeline-lang', lang) } catch { /* bez zapisu */ }
  }, [lang, t])

  let body
  if (error) {
    body = (
      <div className="fatal">
        <h1>{t.fatalTitle}</h1>
        <p>{error}</p>
        <p>{t.fatalHint}</p>
      </div>
    )
  } else if (!data) {
    body = <div className="loading" aria-live="polite">{t.loading}</div>
  } else {
    body = <Lifeline data={data} lang={lang} setLang={setLang} />
  }
  return <LangContext.Provider value={t}>{body}</LangContext.Provider>
}

function edgesOf(n: Network, groups: (number | null)[]) {
  return groups.flatMap((g) => (g === null ? [] : n.repairs.get(g)?.edgeIds ?? []))
}

const typeLabel = (t: Strings, style: StyleSpec, type: string) => t.ivType[type] ?? style.intervention_type?.[type]?.label ?? type
const decisionLabel = (t: Strings, style: StyleSpec, d: string) => t.decision[d] ?? style.field_report_decision?.[d]?.label ?? d

function TypeChip({ type, style }: { type: string; style: StyleSpec }) {
  const t = useT()
  const ts = style.intervention_type?.[type]
  if (!type) return null
  return (
    <span className="type-chip" style={{ ['--c' as string]: ts?.color ?? '#455a64' }}>
      <i dangerouslySetInnerHTML={{ __html: iconSvg(ts?.icon ?? 'road') }} />
      {typeLabel(t, style, type)}
    </span>
  )
}

function Lifeline({ data, lang, setLang }: { data: AppData; lang: Lang; setLang: (l: Lang) => void }) {
  const t = useT()
  const reducedMotion = useMedia('(prefers-reduced-motion: reduce)')
  const narrow = useMedia('(max-width: 860px)')

  const [mode, setMode] = useState<Mode>('demo')
  const [threshold, setThreshold] = useState<number>(data.network?.thresholdMin ?? 45)
  const n = data.networks.get(threshold) ?? data.network
  const maxStage = n ? STAGE_KEYS.length - 1 : 2

  const [stage, setStage] = useState(0)
  const [k, setK] = useState(0)
  const [scenario, setScenario] = useState<ScenarioKey>('base')
  const [basemap, setBasemap] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  const [toast, setToast] = useState<string | null>(null)
  const [focus, setFocus] = useState<MapFocus | null>(null)
  const flyTo = useCallback((f: Omit<MapFocus, 'key'>) => setFocus((old) => ({ ...f, key: (old?.key ?? 0) + 1 })), [])

  const T = n?.thresholdMin ?? 45
  const steps = useMemo(() => n?.steps ?? [], [n])
  const K = Math.max(0, steps.length - 1)
  const effScenario: ScenarioKey = k > 0 && n ? n.stepScenario : scenario
  const sc = n?.scenarios[effScenario]

  // --- tryb "Odbudowa": istniejący pokaz w 5 krokach -----------------------------------------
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
    return {
      cut, partial,
      back: prev ? [...wasOff].filter((id) => !nowOff.has(id)) : [],
      peopleCutOff: k > 0 ? now.peopleCutOff : sc.peopleCutOff,
      noRoute: k > 0 ? now.noRoute : sc.noRoute,
      reconnected: k > 0 ? steps[0].peopleCutOff - now.peopleCutOff : 0,
      appliedGroups,
      repairedEdges: edgesOf(n, appliedGroups),
      repairedFeatures: appliedGroups.flatMap((g) => (g === null ? [] : n.repairs.get(g)?.featureIds ?? [])),
      litEdges: k > 0 ? edgesOf(n, [now.group]) : [],
      nextRepair,
      nextGain: nextStep ? now.peopleCutOff - nextStep.peopleCutOff : 0,
      applied: steps.slice(1, k + 1).map((s, i) => ({ repair: n.repairs.get(s.group!)!, gain: steps[i].peopleCutOff - s.peopleCutOff })),
      lost: k === 0 ? n.lost?.[effScenario] ?? null : null,
    }
  }, [n, sc, steps, k, effScenario])

  const next: NextRepair | null = view?.nextRepair
    ? { group: view.nextRepair.group, edgeIds: view.nextRepair.edgeIds, featureIds: view.nextRepair.featureIds, gain: view.nextGain, first: k === 0 }
    : null

  // --- tryb "Patrol": meldunki Galileo / EGNOS ------------------------------------------------
  const P = data.patrol
  const R = P?.reports.length ?? 0
  const [phase, setPhase] = useState(0) // 0 = przed, 1..R = meldunki, R+1 = po
  const [playing, setPlaying] = useState(false)
  const pAfter = P !== null && phase > R
  const pSide = P ? (pAfter ? P.after : P.before) : null
  const pNet = P ? data.networks.get(P.thresholdMin) ?? data.network : null
  const shownReports = P ? P.reports.slice(0, Math.min(phase, R)) : []
  const curReport = P && phase >= 1 && phase <= R ? P.reports[phase - 1] : null

  const goPhase = useCallback((p: number) => {
    if (!P) return
    const q = Math.max(0, Math.min(R + 1, p))
    setPhase(q)
    const r = q >= 1 && q <= R ? P.reports[q - 1] : null
    if (r?.at) flyTo({ center: r.at, zoom: Math.min(17.5, Math.log2((100625 * 35) / Math.max(r.protectionM, 1))) })
    else flyTo({ bbox: data.bounds })
  }, [P, R, flyTo, data.bounds])

  useEffect(() => {
    if (!playing || phase > R) return
    const id = window.setTimeout(() => {
      if (phase + 1 > R) setPlaying(false)
      goPhase(phase + 1)
    }, phase === 0 ? 1600 : REPORT_MS)
    return () => window.clearTimeout(id)
  }, [playing, phase, R, goPhase])

  // bieżący meldunek (albo wynik) ma być widoczny w panelu
  useEffect(() => {
    if (mode !== 'patrol' || phase === 0) return
    const id = window.setTimeout(() => {
      document.querySelector('.report-list li.cur, .new-first')?.scrollIntoView({ block: 'nearest', behavior: reducedMotion ? 'auto' : 'smooth' })
    }, 60)
    return () => window.clearTimeout(id)
  }, [phase, mode, reducedMotion])

  // --- tryb "Alerty" ------------------------------------------------------------------------
  const A = data.alerts
  const [alertSel, setAlertSel] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const aNet = A ? data.networks.get(A.thresholdMin) ?? data.network : null
  const pickAlert = useCallback((osm: string) => {
    setAlertSel((cur) => {
      const nextSel = cur === osm ? null : osm
      const a = A?.items.find((x) => x.osm === osm)
      if (nextSel && a?.area) flyTo({ bbox: bboxOf(ellipse(a.area.lon, a.area.lat, a.area.a, a.area.b, a.area.az)), zoom: 14.5 })
      else if (!nextSel) flyTo({ bbox: data.bounds })
      return nextSel
    })
  }, [A, flyTo, data.bounds])

  const switchMode = useCallback((m: Mode) => {
    setMode(m)
    setPlaying(false)
    setPhase(0)
    setAlertSel(null)
    flyTo({ bbox: data.bounds })
  }, [flyTo, data.bounds])

  // --- stan mapy ------------------------------------------------------------------------------
  const mapState: MapState = useMemo(() => {
    const common = {
      basemap, reducedMotion, t, focus,
      repairedEdges: [] as string[], repairedFeatures: [] as string[], litEdges: [] as string[], backTowns: [] as string[],
      next: null, badges: [] as number[], glowGroup: null as number | null, verifyTop: 0, reports: [] as string[],
      reportFocus: null as string | null, overlayClosed: [] as string[], overlayOpen: [] as string[], alerts: false, alertSel: null as string | null,
    }
    if (mode === 'patrol' && P && pSide) {
      const applied = shownReports.filter((r) => r.decision === 'applied')
      return {
        ...common, mode, stage: 3,
        impassable: pNet?.scenarios.base.impassable ?? ['closed', 'likely_closed'],
        cutTowns: pSide.cut, partialTowns: pSide.partial,
        lostCounts: phase === 0 ? pNet?.lost?.base ?? null : null,
        repairs: pNet?.repairs ?? null,
        glowGroup: phase === 0 || pAfter ? pSide.headline.best?.group ?? null : null,
        verifyTop: phase === 0 ? 5 : 0,
        reports: shownReports.map((r) => r.id),
        reportFocus: curReport?.id ?? null,
        overlayClosed: applied.filter((r) => r.after === 'closed').flatMap((r) => r.edgeIds),
        overlayOpen: applied.filter((r) => r.after === 'open').flatMap((r) => r.edgeIds),
      }
    }
    if (mode === 'patrol' || mode === 'alerts') {
      const base = (mode === 'alerts' ? aNet : n)?.scenarios.base
      return {
        ...common, mode, stage: 3,
        impassable: base?.impassable ?? ['closed', 'likely_closed'],
        cutTowns: base?.cut ?? [], partialTowns: base?.partial ?? [],
        lostCounts: (mode === 'alerts' ? aNet : n)?.lost?.base ?? null,
        repairs: n?.repairs ?? null,
        verifyTop: mode === 'patrol' ? 5 : 0,
        alerts: mode === 'alerts', alertSel,
      }
    }
    const applied = new Set(view?.appliedGroups ?? [])
    return {
      ...common, mode, stage,
      impassable: sc?.impassable ?? ['closed', 'likely_closed'],
      repairedEdges: view?.repairedEdges ?? [],
      repairedFeatures: view?.repairedFeatures ?? [],
      litEdges: view?.litEdges ?? [],
      cutTowns: view?.cut ?? [],
      partialTowns: view?.partial ?? [],
      backTowns: view?.back ?? [],
      lostCounts: view?.lost ?? null,
      next,
      repairs: n?.repairs ?? null,
      badges: stage >= 4 && n ? [...n.repairs.values()].filter((r) => r.rank && !applied.has(r.group) && r.group !== next?.group).map((r) => r.group) : [],
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, stage, sc, view, next?.group, next?.gain, k, basemap, reducedMotion, t, focus, P, pSide, phase, pAfter, alertSel, n, aNet, pNet])

  // --- akcje pokazu ---------------------------------------------------------------------------
  const repair = useCallback(() => {
    if (!view?.nextRepair || stage < 4) return
    setScenario(n!.stepScenario)
    setK((v) => v + 1)
    setToast(t.toastRestored(view.nextRepair.label, view.nextGain))
  }, [view, stage, n, t])

  const forward = useCallback(() => {
    if (stage < maxStage) setStage((s) => s + 1)
    else if (stage === 4) repair()
  }, [stage, maxStage, repair])
  const back = useCallback(() => { if (k > 0) setK((v) => v - 1); else setStage((s) => Math.max(0, s - 1)) }, [k])
  const reset = useCallback(() => { setK(0); setStage(0); setScenario('base'); setToast(null) }, [])

  const changeThreshold = useCallback((v: number) => {
    if (v === threshold) return
    if (k > 0) setToast(t.thresholdToast(v))
    setK(0)
    setThreshold(v)
  }, [threshold, k, t])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.closest('input, textarea, select')) return
      if (e.key === ' ' && el.closest('button')) return
      if (e.key.toLowerCase() === 'b') { setBasemap((b) => !b); return }
      if (mode === 'patrol') {
        if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); setPlaying(false); goPhase(phase + 1) }
        else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); setPlaying(false); goPhase(phase - 1) }
        else if (e.key === 'Home' || e.key.toLowerCase() === 'r') { setPlaying(false); goPhase(0) }
        return
      }
      if (mode !== 'demo') return
      if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); forward() }
      else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); back() }
      else if (e.key === 'Home' || e.key.toLowerCase() === 'r') reset()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [forward, back, reset, mode, phase, goPhase])

  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(null), 4200)
    return () => window.clearTimeout(id)
  }, [toast])

  useEffect(() => {
    if (!AUTOPLAY || mode !== 'demo') return
    const done = stage === maxStage && (maxStage < 4 || k >= Math.min(3, K))
    if (done) return
    const id = window.setTimeout(forward, stage === 4 ? 3200 : 2600)
    return () => window.clearTimeout(id)
  }, [stage, k, K, maxStage, forward, mode])

  // --- wartości do wyświetlenia ----------------------------------------------------------------
  const showNumbers = stage >= 3 && view && sc
  const heroTarget = mode === 'patrol' && pSide ? pSide.headline.peopleCutOff : showNumbers ? view.peopleCutOff : 0
  const heroValue = useCountUp(heroTarget, reducedMotion)
  const backValue = useCountUp(view?.reconnected ?? 0, reducedMotion)
  const ev = data.summary.event
  const imagery = data.summary.imagery
  const nr = view?.nextRepair
  const notice = lang === 'pl' ? data.notice.pl : data.notice.en
  const best = n?.headline.best ?? null
  const outsideShare = sc && sc.outside !== null && sc.peopleCutOff > 0 ? Math.round((sc.outside / sc.peopleCutOff) * 100) : null
  const stages = t.stages
  const hasPatrol = Boolean(P || data.verify)
  const hasAlerts = Boolean(A?.items.length)
  const verifyTop = (data.verify?.features ?? []).filter((f) => (f.properties?.verify_rank ?? 99) <= 5)
    .sort((a, b) => a.properties!.verify_rank - b.properties!.verify_rank)
  const eventTitle = lang === 'pl' ? t.eventTitle(ev.event_date.slice(0, 4), ev.area.replace(/:.*/, '')) : ev.name
  const insetTop = narrow ? 120 : mode === 'demo' ? 205 : 150

  return (
    <div className={`app stage-${stage} mode-${mode}`}>
      <div className="map-wrap">
        <MapView data={data} state={mapState} rightInset={narrow ? 0 : 400} bottomInset={narrow ? 90 : mode === 'demo' ? 110 : 40}
          topInset={insetTop} onRepair={repair} onAlert={pickAlert} />

        <header className="brand">
          <div className="wordmark">
            <svg viewBox="0 0 64 10" className={`mark ${k > 0 ? 'joined' : ''}`} aria-hidden="true">
              <path d="M1 5h26" /><path d="M37 5h26" /><path d="M27 5h10" className="gap" />
            </svg>
            <span>LIFELINE</span>
          </div>
          {mode === 'patrol' && <p className="map-badge sim">{t.simulated}</p>}
          {mode === 'alerts' && <p className="map-badge">{t.alertsLabel}</p>}
        </header>

        {mode === 'demo' && (
          <div className={`hero ${showNumbers ? 'on' : ''} ${stage >= 4 ? 'docked' : ''}`} aria-live="polite">
            {showNumbers ? (
              <>
                <p className="hero-num">{fmt(heroValue)}</p>
                <p className="hero-label">{t.heroLabel(T)}</p>
                <p className={`hero-back ${k > 0 ? 'on' : 'sub'}`}>
                  {k > 0 ? t.heroBack(backValue, k) : t.heroNoRoute(sc.noRoute)}
                </p>
              </>
            ) : stage === 0 ? (
              <p className="hero-intro">{t.intro}</p>
            ) : null}
          </div>
        )}
        {mode === 'patrol' && pSide && (
          <div className="hero on docked patrol-hero" aria-live="polite">
            <p className="hero-num">{fmt(heroValue)}</p>
            <p className="hero-label">{t.pCut(P!.thresholdMin)}</p>
            <p className="hero-back sub">{pAfter ? t.phaseAfter : curReport ? t.phaseReport(curReport.id) : t.phaseBefore}</p>
          </div>
        )}

        {mode === 'demo' && (
          <nav className="stepper" aria-label={t.stepsLabel}>
            <ol>
              {stages.slice(0, maxStage + 1).map((s, i) => (
                <li key={STAGE_KEYS[i]}>
                  <button type="button" aria-current={i === stage ? 'step' : undefined}
                    className={i < stage ? 'done' : i === stage ? 'cur' : ''} onClick={() => { setStage(i); if (i < 4) setK(0) }}>
                    <span className="n">{i + 1}</span><span className="s-t">{s.title}</span>
                  </button>
                </li>
              ))}
            </ol>
            <p className="caption">
              {stage === 4 && k > 0 && !nr ? t.planDoneCaption(k, view!.peopleCutOff, T) : stages[stage].caption}
            </p>
            <div className="nav-btns">
              <button type="button" onClick={back} disabled={stage === 0 && k === 0} aria-label={t.back}>{t.back}</button>
              <button type="button" className="primary" onClick={forward} disabled={stage === maxStage && (stage < 4 || !nr)}>
                {stage < maxStage ? t.next : nr ? t.restoreNextShort : t.done}
              </button>
            </div>
          </nav>
        )}

        <div className="toast" role="status" aria-live="polite">{toast && <p>{toast}</p>}</div>
      </div>

      <aside className="panel" aria-label="LIFELINE">
        <section className="event">
          <div className="event-top">
            <h1>{eventTitle}</h1>
            <div className="lang" role="group" aria-label={t.langLabel}>
              {(['pl', 'en'] as Lang[]).map((l) => (
                <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}>{l.toUpperCase()}</button>
              ))}
            </div>
          </div>
          <p>{t.eventLine(ev.code, imagery[0]?.resolution_m, imageryRange(imagery.map((i) => i.date), t.dateLocale))}</p>
        </section>

        {(hasPatrol || hasAlerts) && (
          <div className="tabs" role="tablist" aria-label={t.tabsLabel}>
            {(['demo', 'patrol', 'alerts'] as Mode[]).filter((m) => m === 'demo' || (m === 'patrol' ? hasPatrol : hasAlerts)).map((m) => (
              <button key={m} type="button" role="tab" aria-selected={mode === m} className={mode === m ? 'on' : ''} onClick={() => switchMode(m)}>
                {t.tabs[m]}
              </button>
            ))}
          </div>
        )}

        {mode === 'demo' && (n && view && sc ? (
          <>
            <dl className={`numbers ${showNumbers ? '' : 'pending'}`}>
              <div className="n-main">
                <dt>{t.cutOffLabel(T)}</dt>
                <dd>{showNumbers ? fmt(view.peopleCutOff) : '–'}</dd>
                {showNumbers && view.noRoute !== null && (
                  <p className="n-sub">{view.noRoute >= view.peopleCutOff && k > 0 ? t.noRouteAll : k > 0 ? t.noRouteAfter(view.noRoute) : t.noRouteSub(view.noRoute)}</p>
                )}
              </div>
              <div>
                <dt>{t.facilities}</dt>
                <dd>{showNumbers ? <>{sc.facilitiesUnreachable}{k > 0 && <small>{t.beforeRepairs}</small>}</> : '–'}</dd>
              </div>
              {outsideShare !== null && (
                <div className="n-outside">
                  <dt>{t.outsideTile}{k > 0 && <span>{t.beforeRepairsParen}</span>}</dt>
                  <dd>{showNumbers ? `${outsideShare}%` : '–'}</dd>
                  {showNumbers && <p className="n-sub">{t.outsideOf(sc.outside!, sc.peopleCutOff)}</p>}
                </div>
              )}
              {best && (
                <div className="n-best">
                  <dt>{t.bestFirst}{effScenario !== 'base' && t.baseOnly}</dt>
                  <dd>
                    {showNumbers ? (
                      <>
                        <span className="best-name">{best.names}</span>
                        <span className="best-meta"><TypeChip type={best.type} style={data.style} /></span>
                        <span className="best-people">{t.bestPeople(best.people)}</span>
                      </>
                    ) : '–'}
                  </dd>
                </div>
              )}
              <p className="footnote">*{notice}</p>
            </dl>

            {stage >= 3 && data.thresholds.length > 1 && (
              <fieldset className="threshold">
                <legend>{t.thresholdLegend}</legend>
                <input type="range" min={0} max={data.thresholds.length - 1} step={1}
                  value={Math.max(0, data.thresholds.indexOf(threshold))}
                  onChange={(e) => changeThreshold(data.thresholds[Number(e.target.value)])}
                  aria-valuetext={`${threshold} min`} />
                <div className="th-ticks" aria-hidden="true">
                  {data.thresholds.map((v) => (
                    <button key={v} type="button" tabIndex={-1} className={v === threshold ? 'on' : ''} onClick={() => changeThreshold(v)}>{v} min</button>
                  ))}
                </div>
                <p className="muted small">{t.thresholdNote}{!n.lost && <> {t.noLostCounts}</>}</p>
              </fieldset>
            )}

            {stage >= 3 && (
              <fieldset className="scenario" disabled={k > 0}>
                <legend>{t.scenarioLegend}</legend>
                <div className="seg">
                  {(['optimistic', 'base', 'pessimistic'] as ScenarioKey[]).map((key) => (
                    <label key={key} className={effScenario === key ? 'on' : ''}>
                      <input type="radio" name="scenario" value={key} checked={effScenario === key} onChange={() => setScenario(key)} />
                      {t.scenario[key].label}
                      <span>{fmt(n.scenarios[key].peopleCutOff)}</span>
                    </label>
                  ))}
                </div>
                <p className="muted small">{k > 0 ? t.scenarioPlanNote : t.scenario[effScenario].note}</p>
              </fieldset>
            )}

            <section className={`decision ${stage >= 4 ? 'on' : ''}`}>
              {stage < 4 ? (
                <p className="muted">{stage < 3 ? t.stepThrough : t.nextIsRepair}</p>
              ) : nr ? (
                <>
                  <h2>{k === 0 ? t.restoreFirst : t.restoreNext}</h2>
                  <p className="rep-name">{nr.label}</p>
                  <p className="rep-meta">
                    <TypeChip type={nr.type} style={data.style} />
                    <span className={`chip s-${nr.worstStatus}`}>{t.status[nr.worstStatus]}</span>
                    {nr.damagedBridges > 0 ? <span className="chip s-bridge">{t.bridges(nr.damagedBridges)}</span>
                      : nr.hasBridge && <span className="chip s-bridge">{t.hasBridge}</span>}
                    <span>{t.damagedM(nr.damagedM)}</span>
                  </p>
                  {nr.typeLabel && <p className="rep-type">{nr.typeLabel}</p>}
                  <p className="rep-gain">{view.nextGain > 0 ? t.gain(view.nextGain, T) : t.noGain}</p>
                  {k > 0 && nr.rvPeople === 0 && view.nextGain > 0 && <p className="muted small">{t.paysOffLater}</p>}
                  {scenario !== n.stepScenario && k === 0 && <p className="muted small">{t.orderIsBase}</p>}
                  <button type="button" className="cta" onClick={repair}>{k === 0 ? t.restoreFirst : t.restoreNext}</button>
                </>
              ) : (
                <>
                  <h2>{t.planComplete}</h2>
                  <p className="rep-gain">{t.planCompleteText(k, view.reconnected, view.peopleCutOff, T)}</p>
                </>
              )}
            </section>

            {stage >= 4 && view.applied.length > 0 && (
              <section className="done-list">
                <h3>{t.restoredSoFar}</h3>
                <ol>{view.applied.map((a) => <li key={a.repair.group}><span>{a.repair.label}</span><b>+{fmt(a.gain)}</b></li>)}</ol>
              </section>
            )}

            {stage >= 3 && <StrategyChart network={n} ceiling={steps[0]?.peopleCutOff ?? sc.peopleCutOff} k={k} />}
          </>
        ) : (
          <section className="decision">
            <p className="muted">{t.noResults(data.missing.join(', '))}</p>
          </section>
        ))}

        {mode === 'patrol' && (
          <>
            <section className="patrol">
              <h2>{t.patrolTitle}</h2>
              <p className="muted small">{t.patrolIntro}</p>
              {verifyTop.length > 0 && phase > 0 && (
                <button type="button" className="linkish" onClick={() => { setPlaying(false); goPhase(0) }}>{t.showVerify}</button>
              )}
              {verifyTop.length > 0 && phase === 0 && (
                <ol className="verify-list">
                  {verifyTop.map((f) => {
                    const p = f.properties!
                    return (
                      <li key={p.verify_rank}>
                        <button type="button" onClick={() => { setPlaying(false); setPhase(0); flyTo({ bbox: bboxOf(f.geometry), zoom: 15.5 }) }}>
                          <span className="v-rank">{p.verify_rank}</span>
                          <span className="v-body">
                            <b>{p.names}</b>
                            <span>{t.question(p.question)}</span>
                          </span>
                          <span className="v-stake">{t.atStake(p.people_at_stake)}</span>
                        </button>
                      </li>
                    )
                  })}
                </ol>
              )}
            </section>

            {P && pSide && (
              <section className="reports">
                <div className="reports-head">
                  <h2>{t.reportsTitle}</h2>
                  <p className="sim-badge">{t.simulated}</p>
                </div>
                <div className="r-actions">
                  <button type="button" className="cta" disabled={playing}
                    onClick={() => { goPhase(0); setPlaying(true) }}>
                    {playing ? t.replaying : phase > 0 ? t.replayAgain : t.replay}
                  </button>
                  {phase <= R && <button type="button" className="ghost" onClick={() => { setPlaying(false); goPhase(R + 1) }}>{t.skip}</button>}
                </div>
                {threshold !== P.thresholdMin && <p className="muted small">{t.patrolThreshold(P.thresholdMin)}</p>}

                <table className="ba">
                  <thead><tr><th /><th className={!pAfter ? 'cur' : ''}>{t.phaseBefore}</th><th className={pAfter ? 'cur' : ''}>{t.phaseAfter}</th></tr></thead>
                  <tbody>
                    <tr className="big"><th>{t.pCut(P.thresholdMin)}</th><td>{fmt(P.before.headline.peopleCutOff)}</td><td>{pAfter ? fmt(P.after.headline.peopleCutOff) : '–'}</td></tr>
                    <tr><th>{t.pNoRoute}</th><td>{fmt(P.before.headline.noRoute)}</td><td>{pAfter ? fmt(P.after.headline.noRoute) : '–'}</td></tr>
                    <tr><th>{t.pFacilities}</th><td>{P.before.headline.facilities}</td><td>{pAfter ? P.after.headline.facilities : '–'}</td></tr>
                    <tr><th>{t.pBand}</th>
                      <td>{bandText(P.before.band)}</td><td>{pAfter ? bandText(P.after.band) : '–'}</td></tr>
                  </tbody>
                </table>

                {pSide.headline.best && (
                  <p className={`first-line ${pAfter ? 'changed' : ''}`}>
                    <b>{t.pFirst}:</b> {pSide.headline.best.names} <TypeChip type={pSide.headline.best.type} style={data.style} />
                    <span>{t.bestPeople(pSide.headline.best.people)}</span>
                  </p>
                )}
                {pAfter && P.after.headline.best && P.before.headline.best && P.after.headline.best.group !== P.before.headline.best.group && (
                  <p className="new-first">
                    {t.newFirst(P.after.headline.best.names, P.after.headline.best.people)}
                  </p>
                )}

                {shownReports.length === 0 ? (
                  <p className="muted small">{t.reportsWaiting}</p>
                ) : (
                  <ol className="report-list">
                    {shownReports.map((r) => (
                      <li key={r.id} className={curReport?.id === r.id ? 'cur' : ''}>
                        <button type="button" onClick={() => { setPlaying(false); goPhase(P.reports.indexOf(r) + 1) }}>
                          <span className="r-id" style={{ ['--c' as string]: data.style.field_report_decision?.[r.decision]?.color ?? '#888' }}>{r.id}</span>
                          <span className="r-body">
                            <b>{decisionLabel(t, data.style, r.decision)}</b>
                            <span>{t.observation[r.observation] ?? r.observation}{r.road ? `, ${r.road}` : ''}</span>
                            <span>{t.reason(r)}</span>
                            {r.road && r.after && <span className="r-change">{r.road}: {t.roadStatus[r.before ?? ''] ?? r.before} → {t.roadStatus[r.after] ?? r.after}</span>}
                            <span className="m">{t.protection(r.protectionM)}. {t.osnma(r.osnma)}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
                {curReport && curReport.at && !inBounds(curReport.at, data.bounds) && <p className="muted small">{t.r4Far}</p>}
              </section>
            )}
          </>
        )}

        {mode === 'alerts' && A && (
          <section className="alerts">
            <h2>{t.alertsTitle}</h2>
            <p className="map-badge-inline">{t.alertsLabel}</p>
            <p className="muted small">{t.alertsNote}</p>
            <p className="muted small">{t.alertsHint}</p>
            <ul className="alert-list">
              {A.items.map((a) => {
                const on = alertSel === a.osm
                return (
                  <li key={a.osm} className={on ? 'on' : ''}>
                    <button type="button" aria-expanded={on} onClick={() => pickAlert(a.osm)}>
                      <span className="a-name">{a.settlement}</span>
                      <span className={`a-status st-${a.status}`}>{t.aStatus[a.status] ?? a.status}</span>
                      <span className="a-people">{t.aPeople(a.people)}</span>
                      {a.help && <span className="a-help">{t.aHelp}: {a.help.name} ({t.aMinutes(a.help.minutes)})</span>}
                    </button>
                    {on && (
                      <div className="a-detail">
                        <p className="a-text">{t.alertText(a)}</p>
                        {a.noRoute && <p className="a-flag">{t.aNoRoute}</p>}
                        <button type="button" className="ghost" onClick={() => {
                          navigator.clipboard?.writeText(t.alertText(a)).then(() => setCopied(a.osm)).catch(() => setCopied(null))
                        }}>{copied === a.osm ? t.copied : t.copy}</button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        <section className="legend">
          <h3>{t.legendTitle}</h3>
          <ul>
            <li><i className="lg-dot ok" />{t.legend.ok}</li>
            <li><i className="lg-dot partial" />{t.legend.partial}</li>
            <li><i className="lg-dot cut" />{t.legend.cut}</li>
            <li><i className="lg-line closed" />{t.legend.closed}</li>
            <li><i className="lg-line likely" />{t.legend.likely}</li>
            <li><i className="lg-line unknown" />{t.legend.unknown}</li>
            <li><i className="lg-svc" />{t.legend.svc}</li>
            <li><i className="lg-fill flood" />{t.legend.flood}</li>
            <li><i className="lg-fill hatch" />{t.legend.hatch}</li>
            {mode === 'patrol' && <li><i className="lg-line verify" style={{ borderColor: data.style.verify_priority?.color }} />{t.legend.verify}</li>}
            {mode === 'alerts' && <li><i className="lg-fill alert" />{t.legend.alert}</li>}
          </ul>
          {mode === 'demo' && stage >= 4 && data.style.intervention_type && (
            <>
              <h3 className="lg-sub">{t.legend.interventions}</h3>
              <ul className="lg-types">
                {Object.keys(data.style.intervention_type).map((type) => <li key={type}><TypeChip type={type} style={data.style} /></li>)}
              </ul>
            </>
          )}
          {mode === 'patrol' && data.style.field_report_decision && (
            <>
              <h3 className="lg-sub">{t.legend.reports}</h3>
              <ul>
                {Object.entries(data.style.field_report_decision).map(([d, s]) => (
                  <li key={d}><i className="lg-ring" style={{ borderColor: s.color, background: `${s.color}55` }} />{decisionLabel(t, data.style, d)}</li>
                ))}
              </ul>
            </>
          )}
        </section>

        <footer className="about">
          <label className="toggle">
            <input type="checkbox" checked={basemap} onChange={(e) => setBasemap(e.target.checked)} />
            {t.basemap}
          </label>
          <details>
            <summary>{t.aboutTitle}</summary>
            <p>{t.about1(ev.code)}</p>
            <p>{t.about2}</p>
            <p>{t.about3(T)}</p>
          </details>
          <p className="keys">{t.keys}</p>
          <div className="credits">
            <h3>{t.credits}</h3>
            <ul>{data.attribution.map((a) => <li key={a}>{a}</li>)}</ul>
          </div>
        </footer>
      </aside>
    </div>
  )
}

function bandText(b: Partial<Record<ScenarioKey, number>>) {
  return b.optimistic !== undefined && b.pessimistic !== undefined ? `${fmt(b.optimistic)}–${fmt(b.pessimistic)}` : '–'
}

function inBounds(p: [number, number], b: [number, number, number, number]) {
  return p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]
}

function imageryRange(dates: string[], locale: string) {
  const ds = [...new Set(dates)].sort()
  if (!ds.length) return ''
  const f = (d: string) => new Date(d + 'T00:00:00Z')
  const a = f(ds[0])
  const b = f(ds[ds.length - 1])
  const month = (d: Date) => d.toLocaleString(locale, { month: 'short', timeZone: 'UTC' }).replace('.', '')
  if (ds.length === 1) return `${a.getUTCDate()} ${month(a)} ${a.getUTCFullYear()}`
  return `${a.getUTCDate()}–${b.getUTCDate()} ${month(b)} ${b.getUTCFullYear()}`
}
