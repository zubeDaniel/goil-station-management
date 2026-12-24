import { useEffect, useRef, useState } from 'react'
import { niceScale } from '../lib/scale'
import { compact, litres as fmtLitres, money, percent, signed, sum } from '../lib/format'
import { dayMonth, dayShort } from '../lib/dates'
import { useSeen } from '../lib/motion'

// Plain SVG, drawn at the size it is shown so text stays the same size on a phone
// and a monitor. Every chart has a tooltip; the figures behind each one are also
// in a table on the same page.

const COLOR = { sxp: 'var(--sxp)', dxp: 'var(--dxp)' }
const LEFT = 46

function useWidth() {
  const ref = useRef(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, width]
}

export function Frame({ height, label, legend, children }) {
  const [ref, width] = useWidth()
  const [seen, state] = useSeen()
  const [tip, setTip] = useState(null)
  const x = tip ? Math.min(Math.max(tip.x, 84), Math.max(width - 84, 84)) : 0
  return (
    <figure ref={seen}>
      {legend}
      <div className={`chart ${state}`} ref={ref} style={{ height }} onPointerLeave={() => setTip(null)}>
        {width > 0 && <svg width={width} height={height} role="img" aria-label={label}>{children(width, setTip)}</svg>}
        {tip && (
          <div className="tip" style={{ left: x, top: tip.y }}>
            <b>{tip.title}</b>
            {tip.rows.map(([k, v]) => <div key={k}><span>{k}</span><span>{v}</span></div>)}
          </div>
        )}
      </div>
    </figure>
  )
}

export const Legend = ({ items }) => (
  <div className="legend">{items.map(([label, color, kind]) => <span key={label}><i className={kind} style={{ background: color }} />{label}</span>)}</div>
)
const FUEL_LEGEND = [['Super (SXP)', COLOR.sxp], ['Diesel (DXP)', COLOR.dxp]]

const Grid = ({ scale, y, x0, x1, format = compact }) => scale.ticks.map(t => (
  <g key={t}><line className={t === 0 ? 'base' : 'grid'} x1={x0} x2={x1} y1={y(t)} y2={y(t)} /><text x={x0 - 8} y={y(t) + 4} textAnchor="end">{format(t)}</text></g>
))

// Square at the baseline, rounded at the data end.
const capped = (x, y, w, h, r = 3) => { const k = Math.min(r, h, w / 2); return `M${x},${y + h}V${y + k}Q${x},${y} ${x + k},${y}H${x + w - k}Q${x + w},${y} ${x + w},${y + k}V${y + h}Z` }

// Litres per day, Super at the bottom and Diesel on top. A day with no reading is a
// gap, not a zero. `slots` is the list of dates to leave room for.
export function DayBars({ days, slots, average, marks = [], height = 230, label }) {
  const dates = slots || days.map(d => d.date)
  const by = Object.fromEntries(days.map(d => [d.date, d]))
  const scale = niceScale(Math.max(...days.map(d => d.sxp + d.dxp), 1))
  const top = marks.length ? 26 : 10, bottom = 24
  return (
    <Frame height={height} label={label || `Litres sold per day, ${days.length} days`} legend={<Legend items={FUEL_LEGEND} />}>
      {(w, setTip) => {
        const y = (v) => height - bottom - (v / scale.max) * (height - top - bottom)
        const step = (w - LEFT) / dates.length, bw = Math.min(24, step * 0.68)
        const every = Math.ceil(52 / step)
        return (<>
          <Grid scale={scale} y={y} x0={LEFT} x1={w} />
          {dates.map((date, i) => {
            const d = by[date], cx = LEFT + step * (i + 0.5), x = cx - bw / 2
            const gap = d && d.sxp > 0 && d.dxp > 0 ? 2 : 0
            return (
              <g key={date}>
                <g className="grow" style={{ '--i': i, '--o': `${y(0)}px` }}>
                {d && d.sxp > 0 && (d.dxp > 0
                  ? <rect x={x} y={y(d.sxp)} width={bw} height={y(0) - y(d.sxp)} fill={COLOR.sxp} />
                  : <path d={capped(x, y(d.sxp), bw, y(0) - y(d.sxp))} fill={COLOR.sxp} />)}
                {d && d.dxp > 0 && <path d={capped(x, y(d.sxp + d.dxp), bw, Math.max(y(d.sxp) - y(d.sxp + d.dxp) - gap, 1))} fill={COLOR.dxp} />}
                </g>
                {i % every === 0 && <text x={cx} y={height - 6} textAnchor="middle">{dayMonth(date)}</text>}
                <rect className="hit" x={cx - step / 2} y={top} width={step} height={height - top - bottom}
                  onPointerEnter={() => setTip({ x: cx, y: d ? y(d.sxp + d.dxp) : y(0), title: dayShort(date), rows: d ? [['Super', fmtLitres(d.sxp)], ['Diesel', fmtLitres(d.dxp)], ['Total', fmtLitres(d.sxp + d.dxp)]] : [['No reading', '']] })} />
              </g>
            )
          })}
          {average > 0 && <g className="late" pointerEvents="none"><line className="ref" x1={LEFT} x2={w} y1={y(average)} y2={y(average)} /><text className="strong" x={w} y={y(average) - 6} textAnchor="end" style={{ paintOrder: 'stroke', stroke: 'var(--sheet)', strokeWidth: 4 }}>Average {money(average, 0)} L</text></g>}
          {marks.map((m, i) => {
            const at = dates.indexOf(m.date)
            if (at < 0) return null
            const mx = LEFT + step * at, end = mx > w * 0.65
            return <g key={i} className="late" pointerEvents="none"><line x1={mx} x2={mx} y1={14} y2={y(0)} stroke="var(--ink)" strokeWidth="1" /><text className="strong" x={mx + (end ? -5 : 5)} y={12} textAnchor={end ? 'end' : 'start'}>{m.label}</text></g>
          })}
        </>)
      }}
    </Frame>
  )
}

// One or two lines over the same dates. series: [{ key, label, color }]
export function Lines({ points, series, height = 230, format = compact, tipFormat = (v) => money(v, 0), band, refs = [], label }) {
  const all = points.flatMap(p => series.map(s => p[s.key] ?? 0)).concat(refs.map(r => r.value))
  const scale = niceScale(Math.max(...all, 1))
  const top = 12, bottom = 24
  return (
    <Frame height={height} label={label || series.map(s => s.label).join(' and ')} legend={series.length > 1 ? <Legend items={series.map(s => [s.label, s.color, 'line'])} /> : null}>
      {(w, setTip) => {
        const y = (v) => height - bottom - (Math.max(v, 0) / scale.max) * (height - top - bottom)
        const step = (w - LEFT - 8) / Math.max(points.length - 1, 1)
        const x = (i) => LEFT + step * i
        // A day with no figure breaks the line instead of being drawn across.
        const known = (p, k) => p && p[k] !== null && p[k] !== undefined
        const path = (k) => points.map((p, i) => (known(p, k) ? `${known(points[i - 1], k) ? 'L' : 'M'}${x(i)},${y(p[k])}` : '')).join('')
        const every = Math.ceil(56 / step)
        return (<>
          <Grid scale={scale} y={y} x0={LEFT} x1={w} format={format} />
          <g className="draw">
          {band && points.length > 1 && <path d={`${path(band[0])}${[...points].reverse().map((p, i) => `L${x(points.length - 1 - i)},${y(p[band[1]])}`).join('')}Z`} fill="var(--ink)" opacity=".07" />}
          {series.length === 1 && points.length > 1 && <path d={`${path(series[0].key)}V${y(0)}H${x(0)}Z`} fill={series[0].color} opacity=".1" />}
          </g>
          {refs.map(r => <g key={r.label} className="late"><line className="ref" x1={LEFT} x2={w} y1={y(r.value)} y2={y(r.value)} /><text className="strong" x={w} y={y(r.value) - 6} textAnchor="end">{r.label}</text></g>)}
          <g className="draw">{series.map(s => <path key={s.key} d={path(s.key)} fill="none" stroke={s.color} strokeWidth={s.width || 2} strokeLinejoin="round" strokeLinecap="round" />)}</g>
          {series.length === 1 && points.map((p, i) => (p.received > 0 ? <circle key={p.date} className="late" cx={x(i)} cy={y(p[series[0].key])} r="4.5" fill={series[0].color} stroke="var(--sheet)" strokeWidth="2" /> : null))}
          {points.map((p, i) => (
            <g key={p.date}>
              {i % every === 0 && <text x={x(i)} y={height - 6} textAnchor="middle">{dayMonth(p.date)}</text>}
              <rect className="hit" x={x(i) - step / 2} y={top} width={step} height={height - top - bottom}
                onPointerEnter={() => setTip({ x: x(i), y: y(Math.max(...series.map(s => p[s.key] ?? 0))), title: dayShort(p.date), rows: [...series.filter(s => p[s.key] !== null).map(s => [s.label, tipFormat(p[s.key])]), ...(p.received > 0 ? [['Delivery', fmtLitres(p.received)]] : []), ...(band ? [['Gap', tipFormat(p[band[0]] - p[band[1]])]] : [])] })} />
            </g>
          ))}
        </>)
      }}
    </Frame>
  )
}

// Over and under, day by day. The shaded band is the amount nobody needs to look into.
export function OverUnder({ points, unit = 'L', tolerance = 0, height = 170, label }) {
  const max = niceScale(Math.max(...points.map(p => Math.abs(p.value)), tolerance * 1.3, 1), 2).max
  const bottom = 24, top = 8
  return (
    <Frame height={height} label={label}>
      {(w, setTip) => {
        const mid = top + (height - top - bottom) / 2, k = (height - top - bottom) / 2 / max
        const step = (w - LEFT) / points.length, bw = Math.min(18, step * 0.62), every = Math.ceil(52 / step)
        return (<>
          {tolerance > 0 && <rect x={LEFT} y={mid - tolerance * k} width={w - LEFT} height={tolerance * k * 2} fill="var(--concrete-2)" />}
          {[max, 0, -max].map(v => <g key={v}><line className={v ? 'grid' : 'base'} x1={LEFT} x2={w} y1={mid - v * k} y2={mid - v * k} /><text x={LEFT - 8} y={mid - v * k + 4} textAnchor="end">{v ? signed(v, 0) : '0'}</text></g>)}
          {points.map((p, i) => {
            const cx = LEFT + step * (i + 0.5), h = Math.max(Math.abs(p.value) * k, p.value ? 1 : 0)
            return (
              <g key={p.date}>
                <rect className="grow" style={{ '--i': i, '--o': `${mid}px` }} x={cx - bw / 2} y={p.value > 0 ? mid - h : mid} width={bw} height={h} fill={Math.abs(p.value) <= tolerance ? 'var(--quiet)' : p.value < 0 ? 'var(--red)' : tolerance ? 'var(--amber)' : 'var(--green)'} />
                {i % every === 0 && <text x={cx} y={height - 6} textAnchor="middle">{dayMonth(p.date)}</text>}
                <rect className="hit" x={cx - step / 2} y={top} width={step} height={height - top - bottom}
                  onPointerEnter={() => setTip({ x: cx, y: mid - Math.max(p.value, 0) * k, title: dayShort(p.date), rows: [[p.value < 0 ? 'Short by' : 'Over by', `${money(Math.abs(p.value))} ${unit}`]] })} />
              </g>
            )
          })}
        </>)
      }}
    </Frame>
  )
}

// Columns for a handful of named things (weekdays, months). The highest is picked out.
export function Columns({ rows, height = 200, unit = 'L', stacked = false, label }) {
  const total = (r) => (stacked ? r.sxp + r.dxp : r.value)
  const best = Math.max(...rows.map(total), 1)
  const scale = niceScale(best)
  const top = 22, bottom = 24
  return (
    <Frame height={height} label={label} legend={stacked ? <Legend items={FUEL_LEGEND} /> : null}>
      {(w, setTip) => {
        const y = (v) => height - bottom - (v / scale.max) * (height - top - bottom)
        const step = (w - LEFT) / rows.length, bw = Math.min(42, step * 0.6)
        return (<>
          <Grid scale={scale} y={y} x0={LEFT} x1={w} />
          {rows.map((r, i) => {
            const cx = LEFT + step * (i + 0.5), v = total(r)
            return (
              <g key={r.label}>
                <g className="grow" style={{ '--i': i * 4, '--o': `${y(0)}px` }}>{stacked ? (<>
                  {r.sxp > 0 && <rect x={cx - bw / 2} y={y(r.sxp)} width={bw} height={y(0) - y(r.sxp)} fill={COLOR.sxp} />}
                  {r.dxp > 0 && <path d={capped(cx - bw / 2, y(v), bw, Math.max(y(r.sxp) - y(v) - 2, 1))} fill={COLOR.dxp} />}
                </>) : v > 0 && <path d={capped(cx - bw / 2, y(v), bw, y(0) - y(v))} fill={v === best ? 'var(--orange)' : 'var(--quiet)'} />}</g>
                {v > 0 && step > 38 && <text className="strong late" x={cx} y={y(v) - 6} textAnchor="middle">{compact(v)}</text>}
                <text x={cx} y={height - 6} textAnchor="middle">{step < 54 ? r.label.slice(0, 3) : r.label}</text>
                <rect className="hit" x={cx - step / 2} y={top} width={step} height={height - top - bottom}
                  onPointerEnter={() => setTip({ x: cx, y: y(v), title: r.title || r.label, rows: v > 0 ? [...(stacked ? [['Super', fmtLitres(r.sxp)], ['Diesel', fmtLitres(r.dxp)]] : []), [stacked ? 'Total' : 'Average', `${money(v, 0)} ${unit}`], ...(r.note || [])] : [['No records', '']] })} />
              </g>
            )
          })}
        </>)
      }}
    </Frame>
  )
}

// Ranked shares. rows: [{ label, value, color }]
export function Bars({ rows, format = (v) => money(v, 0), share = true }) {
  const max = Math.max(...rows.map(r => r.value), 1), total = sum(rows, 'value')
  const [ref, state] = useSeen()
  return (
    <ul className={`bars ${state}`} ref={ref}>
      {rows.map(r => (
        <li key={r.label}>
          <span>{r.label}</span>
          <span className="track"><i style={{ width: `${(r.value / max) * 100}%`, background: r.color }} /></span>
          <span className="v">{format(r.value)}{share && total > 0 && <small>{percent((r.value / total) * 100, 0)}</small>}</span>
        </li>
      ))}
    </ul>
  )
}

// ── Report charts ──────────────────────────────────────────────

// The month's daily litres as a skyline under the report's headline.
export function Skyline({ days, slots, marks = [], height = 150 }) {
  const by = Object.fromEntries(days.map(d => [d.date, d])), max = Math.max(...days.map(d => d.litres), 1)
  const best = days.reduce((a, b) => (a && a.litres >= b.litres ? a : b), null)
  return (
    <Frame height={height} label={`Litres sold each day, highest ${money(max, 0)}`} legend={<Legend items={[['Super', COLOR.sxp], ['Diesel', COLOR.dxp]]} />}>
      {(w, setTip) => {
        const top = 24, bottom = 20, y = (v) => height - bottom - (v / max) * (height - top - bottom), step = w / slots.length, bw = Math.min(step * 0.78, 44), every = Math.ceil(24 / step)
        return slots.map((date, i) => {
          const d = by[date], x = step * i + (step - bw) / 2, cx = step * (i + 0.5)
          const price = marks.find(m => m.date === date)
          return (
            <g key={date}>
              <g className="grow" style={{ '--i': i, '--o': `${y(0)}px` }}>
              {d && d.sxp > 0 && <rect x={x} y={y(d.sxp)} width={bw} height={y(0) - y(d.sxp)} fill={COLOR.sxp} />}
              {d && d.dxp > 0 && <path d={capped(x, y(d.litres), bw, Math.max(y(d.sxp) - y(d.litres) - (d.sxp > 0 ? 2 : 0), 1))} fill={COLOR.dxp} />}
              </g>
              {days.length > 2 && d && d === best && <text className="strong late" x={Math.min(Math.max(cx, 44), w - 44)} y={y(d.litres) - 8} textAnchor="middle">Best, {money(d.litres, 0)} L</text>}
              {i % every === 0 && <text x={cx} y={height - 4} textAnchor="middle">{parseInt(date.slice(8), 10)}</text>}
              <rect className="hit" x={step * i} y={0} width={step} height={height - bottom}
                onPointerEnter={() => setTip({ x: cx, y: d ? y(d.litres) : y(0), title: dayShort(date), rows: d ? [['Litres', fmtLitres(d.litres)], ['Pump sales', `GHS ${money(d.revenue, 0)}`], ...(price ? [['New price', price.label]] : [])] : [['No reading', '']] })} />
            </g>
          )
        })
      }}
    </Frame>
  )
}

// The month as a calendar. The darker the day, the more it sold.
export function MonthCalendar({ weeks, headings }) {
  const [ref, state] = useSeen()
  return (
    <div className={`cal ${state}`} ref={ref} role="table" aria-label="Litres sold on each day of the month">
      <div className="cal-row cal-head" role="row">{headings.map(h => <span key={h} role="columnheader">{h.slice(0, 3)}</span>)}</div>
      {weeks.map((week, i) => (
        <div className="cal-row" role="row" key={i}>
          {week.map((c, j) => (c
            ? (
              <div key={c.date} role="cell" className={`cal-day l${c.level}`} style={{ '--i': i * 7 + j }} title={c.recorded ? `${dayShort(c.date)}: GHS ${money(c.revenue, 0)} at the pumps, GHS ${money(c.earnings, 0)} margin` : `${dayShort(c.date)}: nothing recorded`}>
                <span>{c.day}</span>{c.mark && <em>{c.mark}</em>}
                <b>{c.litres > 0 ? money(c.litres, 0) : ''}</b>
              </div>
            )
            : <div key={j} role="cell" className="cal-day is-out" />))}
        </div>
      ))}
    </div>
  )
}

// What is earned, what each kind of expense takes away, and what is left.
export function Fall({ steps, height = 260 }) {
  const color = { start: 'var(--orange)', less: '#B9AE9A', end: 'var(--green)', loss: 'var(--red)' }
  const top = 24, bottom = 54, low = Math.min(...steps.map(s => Math.min(s.from, s.to)), 0), high = Math.max(...steps.map(s => Math.max(s.from, s.to)), 1)
  return (
    <Frame height={height} label={`Margin and expenses: ${steps.map(s => `${s.label} ${money(s.value, 0)}`).join(', ')}`}>
      {(w, setTip) => {
        const y = (v) => top + ((high - v) / (high - low)) * (height - top - bottom), step = w / steps.length, bw = Math.min(step * 0.7, 92)
        return (<>
          <line className="base" x1={0} x2={w} y1={y(0)} y2={y(0)} />
          {steps.map((s, i) => {
            const x = step * i + (step - bw) / 2, a = y(Math.max(s.from, s.to)), h = Math.max(Math.abs(y(s.from) - y(s.to)), 2)
            const words = s.label.split(' ')
            const lines = step < 100 && words.length > 1 ? [words.slice(0, -1).join(' '), words.at(-1)] : [s.label]
            return (
              <g key={s.label} className="step" style={{ '--i': i }}>
                {i < steps.length - 1 && <line className="grid" x1={x + bw} x2={x + step} y1={y(s.to)} y2={y(s.to)} />}
                <rect x={x} y={a} width={bw} height={h} rx="3" fill={color[s.kind]} />
                <text className="strong" x={x + bw / 2} y={a - 7} textAnchor="middle">{s.value < 0 ? '\u2212' : ''}{money(Math.abs(s.value), 0)}</text>
                {lines.map((t, k) => <text key={k} x={x + bw / 2} y={height - bottom + 17 + (k + (step < 74 && i % 2 ? 2 : 0)) * 13} textAnchor="middle">{t}</text>)}
                <rect className="hit" x={step * i} y={top} width={step} height={height - top - bottom} onPointerEnter={() => setTip({ x: x + bw / 2, y: a, title: s.label, rows: [['GHS', money(Math.abs(s.value))], ...(s.kind === 'less' ? [['Left after it', money(s.to)]] : [])] })} />
              </g>
            )
          })}
        </>)
      }}
    </Frame>
  )
}

// A tank seen from the side: filled to the last dip, dashed at the lowest point of the month.
export function TankGauge({ fill, low, fuel, label, children }) {
  const [ref, state] = useSeen()
  return (
    <div className={`gauge fuel-${fuel.toLowerCase()} ${state}`} ref={ref} role="img" aria-label={label}>
      <i style={{ height: `${fill * 100}%` }} /><s style={{ bottom: `${low * 100}%` }} /><div>{children}</div>
    </div>
  )
}

// Days across, books down: a filled square is a day that was entered in full.
export function RecordGrid({ dates, rows }) {
  return (
    <div className="kept"><table>
      <thead><tr><th>Book</th>{dates.map(d => <th key={d}>{parseInt(d.slice(8), 10)}</th>)}<th className="n">Days</th></tr></thead>
      <tbody>{rows.map(r => (
        <tr key={r.label}><th scope="row">{r.label}</th>{r.days.map((s, i) => <td key={i}><i className={s} style={{ '--i': i }} title={`${dayShort(dates[i])}: ${s === 'full' ? 'entered' : s === 'part' ? 'partly entered' : 'not entered'}`} /></td>)}<td className="n">{r.kept} of {dates.length}</td></tr>
      ))}</tbody>
    </table></div>
  )
}

// Ranked bars split by fuel. rows: [{ label, sxp, dxp, value }]
export function FuelBars({ rows }) {
  const max = Math.max(...rows.map(r => r.value), 1), total = sum(rows, 'value')
  const [ref, state] = useSeen()
  return (<>
    <Legend items={FUEL_LEGEND} />
    <ul className={`bars ${state}`} ref={ref}>
      {rows.map(r => (
        <li key={r.label}>
          <span>{r.label}</span>
          <span className="track"><i style={{ width: `${(r.value / max) * 100}%`, background: 'none' }}>{[['sxp', r.sxp], ['dxp', r.dxp]].map(([k, v]) => v > 0 && <b key={k} style={{ width: `${(v / r.value) * 100}%`, background: COLOR[k] }} title={`${k === 'sxp' ? 'Super' : 'Diesel'} ${fmtLitres(v)}`} />)}</i></span>
          <span className="v">{fmtLitres(r.value)}<small>{percent((r.value / total) * 100, 0)}</small></span>
        </li>
      ))}
    </ul>
  </>)
}
