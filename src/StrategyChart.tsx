import { useMemo, useState } from 'react'
import type { Results, StrategyKey } from './types'
import { SERIES, fmt } from './theme'

interface Props {
  results: Results
  active: StrategyKey
  k: number
  onSelect: (s: StrategyKey) => void
}

const KEYS: StrategyKey[] = ['lifeline', 'nearest', 'largest_road']
const W = 340
const H = 190
const M = { top: 14, right: 96, bottom: 30, left: 44 }

function niceMax(v: number) {
  if (v <= 0) return 10
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  const n = v / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p
}

export function StrategyChart({ results, active, k, onSelect }: Props) {
  const [hover, setHover] = useState<number | null>(null)
  const [table, setTable] = useState(false)

  const series = useMemo(
    () => KEYS.filter((key) => results.strategies[key]).map((key) => ({
      key,
      label: results.strategies[key].label,
      values: [0, ...results.strategies[key].steps.map((s) => s.cumulative_reconnected)],
    })),
    [results],
  )
  const K = Math.max(...series.map((s) => s.values.length - 1))
  const yMax = niceMax(Math.max(results.headline.people_cut_off, ...series.flatMap((s) => s.values)))
  const iw = W - M.left - M.right
  const ih = H - M.top - M.bottom
  const x = (i: number) => M.left + (K ? (i / K) * iw : 0)
  const y = (v: number) => M.top + ih - (v / yMax) * ih
  const ticks = [0, yMax / 2, yMax]

  // direct labels at line ends, nudged apart so they never collide
  const ends = series.map((s) => ({ key: s.key, label: s.label, y: y(s.values[s.values.length - 1]) }))
    .sort((a, b) => a.y - b.y)
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14

  const hv = hover ?? null

  return (
    <figure className="chart">
      <figcaption>
        <span className="chart-title">People back in reach after each repair</span>
        <button type="button" className="linkish" onClick={() => setTable((t) => !t)}>{table ? 'Show chart' : 'Show table'}</button>
      </figcaption>

      <div className="legend-row" role="radiogroup" aria-label="Repair strategy shown on the map">
        {series.map((s) => (
          <button key={s.key} type="button" role="radio" aria-checked={active === s.key}
            className={`legend-item ${active === s.key ? 'on' : ''}`} onClick={() => onSelect(s.key)}>
            <svg width="22" height="10" aria-hidden="true"><line x1="1" y1="5" x2="21" y2="5" stroke={SERIES[s.key].color} strokeWidth="2.5" strokeDasharray={SERIES[s.key].dash} /></svg>
            {s.label}
          </button>
        ))}
      </div>

      {table ? (
        <table className="chart-table">
          <thead><tr><th>Repairs</th>{series.map((s) => <th key={s.key}>{s.label}</th>)}</tr></thead>
          <tbody>
            {Array.from({ length: K }, (_, i) => i + 1).map((i) => (
              <tr key={i} className={i === k ? 'cur' : ''}><td>{i}</td>{series.map((s) => <td key={s.key}>{s.values[i] !== undefined ? fmt(s.values[i]) : ''}</td>)}</tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="chart-box">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Line chart comparing people back in reach per repair for three strategies"
            onMouseLeave={() => setHover(null)}
            onMouseMove={(e) => {
              const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect()
              const px = ((e.clientX - r.left) / r.width) * W
              const i = Math.round(((px - M.left) / iw) * K)
              setHover(i >= 0 && i <= K ? i : null)
            }}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={M.left} x2={M.left + iw} y1={y(t)} y2={y(t)} className="grid" />
                <text x={M.left - 6} y={y(t) + 4} className="axis" textAnchor="end">{t >= 1000 ? `${fmt(t / 1000)}k` : fmt(t)}</text>
              </g>
            ))}
            <line x1={M.left} x2={M.left + iw} y1={y(results.headline.people_cut_off)} y2={y(results.headline.people_cut_off)} className="ceiling" />
            <text x={M.left + 4} y={y(results.headline.people_cut_off) - 5} className="axis">everyone cut off</text>
            {Array.from({ length: K + 1 }, (_, i) => i).map((i) => (
              <text key={i} x={x(i)} y={H - M.bottom + 16} className="axis" textAnchor="middle">{i}</text>
            ))}
            <text x={M.left + iw} y={H - 2} className="axis" textAnchor="end">repairs</text>
            {k > 0 && <line x1={x(k)} x2={x(k)} y1={M.top} y2={M.top + ih} className="now" />}
            {hv !== null && <line x1={x(hv)} x2={x(hv)} y1={M.top} y2={M.top + ih} className="cross" />}
            {[...series.filter((s) => s.key !== active), ...series.filter((s) => s.key === active)].map((s) => (
              <g key={s.key} opacity={s.key === active ? 1 : 0.75}>
                <polyline fill="none" stroke={SERIES[s.key].color} strokeWidth={s.key === active ? 2.5 : 2}
                  strokeDasharray={SERIES[s.key].dash} strokeLinejoin="round"
                  points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
                {s.values.map((v, i) => (
                  <circle key={i} cx={x(i)} cy={y(v)} r={i === k && s.key === active ? 5 : 3.2}
                    fill={SERIES[s.key].color} stroke="var(--paper)" strokeWidth="2" />
                ))}
              </g>
            ))}
            {ends.map((e) => (
              <text key={e.key} x={M.left + iw + 8} y={e.y + 4} className="endlabel">{e.label}</text>
            ))}
          </svg>
          {hv !== null && (
            <div className="chart-tip" style={{ left: `${(x(hv) / W) * 100}%` }}>
              <b>After {hv} {hv === 1 ? 'repair' : 'repairs'}</b>
              {series.map((s) => (
                <span key={s.key}><i style={{ background: SERIES[s.key].color }} />{s.label}<em>{s.values[hv] !== undefined ? fmt(s.values[hv]) : 'done'}</em></span>
              ))}
            </div>
          )}
        </div>
      )}
    </figure>
  )
}
