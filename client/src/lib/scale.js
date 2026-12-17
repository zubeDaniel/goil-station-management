// Axis helpers shared by the on-screen charts and the PDF charts, so both show
// the same scale for the same month.
export function niceScale(max, ticks = 4) {
  const top = max > 0 ? max : 1
  const raw = top / ticks
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(m => m * pow).find(s => s >= raw - 1e-9)
  const end = Math.ceil(top / step - 1e-9) * step
  return { max: end, ticks: Array.from({ length: Math.round(end / step) + 1 }, (_, i) => i * step) }
}

export const dayOf = (date) => parseInt(date.slice(8, 10), 10)
export const isWeekend = (date) => [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay())
