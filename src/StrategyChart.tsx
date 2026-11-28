import { useState } from 'react'
import type { Network } from './types'
import { SERIES, fmt } from './theme'
import { useT } from './i18n'

interface Props {
  network: Network
  ceiling: number // osoby odcięte po zdarzeniu
  k: number // ile napraw LIFELINE wykonano na mapie
}

const W = 340
const H = 190
const M = { top: 14, right: 96, bottom: 30, left: 44 }

function niceMax(v: number) {
  if (v <= 0) return 10
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  const n = v / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : n <= 6 ? 6 : 10) * p
}

export function StrategyChart({ network, ceiling, k }: Props) {
  const t = useT()
  const [hover, setHover] = useState<number | null>(null)
  const [table, setTable] = useState(false)
  const series = network.curves
  const K = Math.max(...series.map((s) => s.values.length - 1))
  const yMax = niceMax(Math.max(ceiling, ...series.flatMap((s) => s.values)))
  const iw = W - M.left - M.right
  const ih = H - M.top - M.bottom
  const x = (i: number) => M.left + (K ? (i / K) * iw : 0)
  const y = (v: number) => M.top + ih - (v / yMax) * ih
  const ticks = [0, yMax / 2, yMax]

  const ends = series.map((s) => ({ key: s.key, label: t.series[s.key], y: y(s.values[s.values.length - 1]) })).sort((a, b) => a.y - b.y)
  // długie etykiety (PL) łamiemy na dwie linie, żeby zmieściły się na prawym marginesie
  const lines = (l: string) => (l.length > 13 && l.includes(' ') ? [l.slice(0, l.indexOf(' ')), l.slice(l.indexOf(' ') + 1)] : [l])
  for (let i = 1; i < ends.length; i++) {
    const gap = 14 * lines(ends[i - 1].label).length
    if (ends[i].y - ends[i - 1].y < gap) ends[i].y = ends[i - 1].y + gap
  }
  const drawOrder = [...series.filter((s) => s.key !== 'lifeline'), ...series.filter((s) => s.key === 'lifeline')]

  return (
    <figure className="chart">
      <figcaption>
        <span className="chart-title">{t.chartTitle}</span>
        <button type="button" className="linkish" onClick={() => setTable((t) => !t)}>{table ? t.showChart : t.showTable}</button>
      </figcaption>
      <ul className="legend-row" aria-label={t.strategies}>
        {series.map((s) => (
          <li key={s.key} className={`legend-item ${s.key === 'lifeline' ? 'on' : ''}`}>
            <svg width="22" height="10" aria-hidden="true"><line x1="1" y1="5" x2="21" y2="5" stroke={SERIES[s.key].color} strokeWidth="2.5" strokeDasharray={SERIES[s.key].dash} /></svg>
            {t.series[s.key]}
          </li>
        ))}
      </ul>

      {table ? (
        <table className="chart-table">
          <thead><tr><th>{t.repairsCol}</th>{series.map((s) => <th key={s.key}>{t.series[s.key]}</th>)}</tr></thead>
          <tbody>
            {Array.from({ length: K }, (_, i) => i + 1).map((i) => (
              <tr key={i} className={i === k ? 'cur' : ''}><td>{i}</td>{series.map((s) => <td key={s.key}>{s.values[i] !== undefined ? fmt(s.values[i]) : ''}</td>)}</tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="chart-box">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t.chartAria}
            onMouseLeave={() => setHover(null)}
            onMouseMove={(e) => {
              const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect()
              const px = ((e.clientX - r.left) / r.width) * W
              const i = Math.round(((px - M.left) / iw) * K)
              setHover(i >= 0 && i <= K ? i : null)
            }}>
            {ticks.map((v) => (
              <g key={v}>
                <line x1={M.left} x2={M.left + iw} y1={y(v)} y2={y(v)} className="grid" />
                <text x={M.left - 6} y={y(v) + 4} className="axis" textAnchor="end">{v >= 1000 ? t.thousand(v / 1000) : fmt(v)}</text>
              </g>
            ))}
            <line x1={M.left} x2={M.left + iw} y1={y(ceiling)} y2={y(ceiling)} className="ceiling" />
            <text x={M.left + 4} y={y(ceiling) - 5} className="axis">{t.everyoneCut(ceiling)}</text>
            {Array.from({ length: K + 1 }, (_, i) => i).map((i) => (
              <text key={i} x={x(i)} y={H - M.bottom + 16} className="axis" textAnchor="middle">{i}</text>
            ))}
            <text x={M.left + iw} y={H - 2} className="axis" textAnchor="end">{t.repairsAxis}</text>
            {k > 0 && <line x1={x(k)} x2={x(k)} y1={M.top} y2={M.top + ih} className="now" />}
            {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={M.top} y2={M.top + ih} className="cross" />}
            {drawOrder.map((s) => (
              <g key={s.key} opacity={s.key === 'lifeline' ? 1 : 0.8}>
                <polyline fill="none" stroke={SERIES[s.key].color} strokeWidth={s.key === 'lifeline' ? 2.5 : 2}
                  strokeDasharray={SERIES[s.key].dash} strokeLinejoin="round" points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
                {s.values.map((v, i) => (
                  <circle key={i} cx={x(i)} cy={y(v)} r={i === k && s.key === 'lifeline' ? 5 : 3.2} fill={SERIES[s.key].color} stroke="var(--paper)" strokeWidth="2" />
                ))}
              </g>
            ))}
            {ends.map((e) => (
              <text key={e.key} x={M.left + iw + 8} y={e.y + 4} className="endlabel">
                {lines(e.label).map((l, i) => <tspan key={i} x={M.left + iw + 8} dy={i ? 12 : 0}>{l}</tspan>)}
              </text>
            ))}
          </svg>
          {hover !== null && (
            <div className="chart-tip" style={{ left: `${(x(hover) / W) * 100}%` }}>
              <b>{t.afterN(hover)}</b>
              {series.map((s) => (
                <span key={s.key}><i style={{ background: SERIES[s.key].color }} />{t.series[s.key]}<em>{s.values[hover] !== undefined ? fmt(s.values[hover]) : ''}</em></span>
              ))}
            </div>
          )}
        </div>
      )}
    </figure>
  )
}
