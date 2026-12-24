// The front page every full report shares: a stacked title, slanted bars, and the station
// in a round frame over an orange triangle. All the slants run at 45 degrees.
import { INK } from './pdfCharts'
const X = 18
const SAND = [240, 237, 230], SAND_DOT = [217, 211, 198], PEACH = [255, 236, 224], PEACH_DOT = [253, 214, 190]

export function drawCover(doc, { station, tagline, first, when, notes = [], foot, photo }) {
  const font = (size, style, color) => { doc.setFont('Archivo', style); doc.setFontSize(size); doc.setTextColor(...color) }
  const bar = (x, y, long, wide, peach) => {
    doc.setLineCap('round'); doc.setLineWidth(wide); doc.setDrawColor(...(peach ? PEACH : SAND)); doc.line(x, y, x + long, y - long)
    doc.setFillColor(...(peach ? PEACH_DOT : SAND_DOT)); doc.circle(x, y, wide / 2, 'F')
  }
  ;[[118, 49, 70, 6.5], [141, 42.5, 60, 8.5, true], [150, 63.5, 80, 9], [174.5, 56, 50, 6.5, true]].forEach(b => bar(...b))
  ;[[27, 160, -50, 6.5, true], [52, 152.5, -80, 8.5], [61, 173, -90, 8.5, true], [69, 180.5, -96, 6.5]].forEach(b => bar(...b))
  doc.setLineCap('butt')

  // The triangle: three corners rounded by the outline itself.
  const round = 11, [ax, ay] = [181, 122], [bx, by] = [181, 274], [cx, cy] = [29, 274]
  doc.setFillColor(...INK.canopy); doc.setDrawColor(...INK.canopy); doc.setLineWidth(round * 2); doc.setLineJoin('round')
  doc.triangle(ax, ay, bx, by, cx, cy, 'FD'); doc.setLineJoin('miter')

  const [px, py, r] = [116, 203, 48]
  doc.setFillColor(...INK.white); doc.circle(px, py, r + 2, 'F')
  if (photo) { doc.saveGraphicsState(); doc.circle(px, py, r, null); doc.clip(); doc.discardPath(); doc.addImage(photo, 'JPEG', px - r, py - r, r * 2, r * 2, 'cover', 'FAST'); doc.restoreGraphicsState() }

  // The site's own small sign: a canopy on two posts.
  const k = 13 / 32, sx = X, sy = 17
  doc.setFillColor(...INK.text); doc.roundedRect(sx, sy, 13, 13, 2.8, 2.8, 'F')
  doc.setFillColor(...INK.sxp); doc.rect(sx + 4 * k, sy + 8.5 * k, 19.5 * k, 9 * k, 'F'); doc.circle(sx + 23.5 * k, sy + 13 * k, 4.5 * k, 'F')
  doc.setFillColor(...INK.canopy); doc.rect(sx + 8 * k, sy + 17.5 * k, 3.5 * k, 9.5 * k, 'F'); doc.rect(sx + 18 * k, sy + 17.5 * k, 3.5 * k, 9.5 * k, 'F')
  font(14, 'display', INK.canopy); doc.text(station, sx + 17, sy + 6); font(9, 'normal', INK.charcoal); doc.text(tagline, sx + 17, sy + 11.4)

  font(38, 'normal', INK.text); doc.text(first, X, 78, { charSpace: -0.3 })
  font(66, 'bold', INK.canopy); doc.text('REPORT', X - 1, 100, { charSpace: -0.8 })
  font(29, 'normal', INK.text); doc.text(when, X, 115, { charSpace: -0.2 })
  notes.forEach((t, n) => { font(9.5, n ? 'normal' : 'bold', n ? INK.charcoal : INK.text); doc.text(t, X, 126 + n * 5.2) })
  if (foot) { font(9, 'bold', INK.white); doc.text(foot, 183, 276, { align: 'right' }) }
}
