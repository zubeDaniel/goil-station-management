// Makes one of the three report PDFs and saves it. The drawing code and the photo for the
// front page are fetched only now, so the page itself stays light on a phone.
import cover from '../assets/report-cover.jpg'

const asDataUrl = (blob) => new Promise((done, failed) => {
  const reader = new FileReader()
  reader.onload = () => done(reader.result)
  reader.onerror = () => failed(reader.error)
  reader.readAsDataURL(blob)
})
// A report without its photo is still a report: the front page keeps its shapes and words.
const coverPhoto = () => fetch(cover).then(r => (r.ok ? r.blob() : null)).then(b => b && asDataUrl(b)).catch(() => null)

export async function saveReport(kind, data) {
  const [{ jsPDF }, draw, photo] = await Promise.all([
    import('jspdf'),
    kind === 'annual' ? import('./annualPdf') : import('./monthlyPdf'),
    kind === 'summary' ? null : coverPhoto(),
  ])
  const [doc, file] = {
    summary: () => [draw.buildMonthlySummary(jsPDF, data), `GOIL-Kuntunso-${data.month}-summary.pdf`],
    detailed: () => [draw.buildMonthlyReport(jsPDF, data, { photo }), `GOIL-Kuntunso-${data.month}-detailed.pdf`],
    annual: () => [draw.buildAnnualReport(jsPDF, data, { photo }), `GOIL-Kuntunso-${data.year}-annual.pdf`],
  }[kind]()
  doc.save(file)
  return file
}
