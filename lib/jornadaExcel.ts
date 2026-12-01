// Excel de /jornada-mensajeros (exceljs). Hoja Resumen (por mensajero) y hoja Detalle: por mensajero, TODOS los días del
// periodo (los no trabajados en cero), con inicio, descanso (inicio, fin y tiempo), fin, horas trabajadas y horas extra
// (lo que pase de 7 h trabajadas en el día, lib/jornada.ts: JORNADA_MIN), y un total por mensajero.
// Los tiempos van como duración de Excel ([h]:mm) para que se puedan sumar.
import ExcelJS from "exceljs"
import { clock, extraMin, type JornadaRow } from "@/lib/jornada"
import { fmtDay, weekday } from "@/lib/jornadaRange"

const DUR = "[h]:mm"
const dur = (min: number) => min / 1440 // minutos → fracción de día (formato de duración de Excel)
const estado = (x: JornadaRow, today: string) =>
  x.open ? "No terminó"
    : x.state === "TERMINADA" ? "Terminada"
    : x.state === "TRABAJANDO" ? "En jornada"
    : x.state === "DESCANSO" ? "En descanso"
    : x.day === today ? "No ha comenzado" : "No trabajó"

export async function jornadaXlsx(rows: JornadaRow[], r: { from: string; to: string; today: string }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = "Pets & Lab"
  const head = (ws: ExcelJS.Worksheet) => {
    const h = ws.getRow(1)
    h.font = { bold: true, color: { argb: "FFFFFFFF" } }
    h.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF3A4A3F" } }
    h.alignment = { vertical: "middle", wrapText: true }
    h.height = 30
    ws.views = [{ state: "frozen", ySplit: 1 }]
  }
  const bold = (row: ExcelJS.Row, argb = "FFEEF2EC") => {
    row.font = { bold: true }
    row.fill = { type: "pattern", pattern: "solid", fgColor: { argb } }
  }
  const periodo = r.from === r.to ? fmtDay(r.from) : `${fmtDay(r.from)} a ${fmtDay(r.to)}`

  const byUser = new Map<string, JornadaRow[]>()
  for (const x of rows) byUser.set(x.userId, [...(byUser.get(x.userId) ?? []), x])
  const groups = Array.from(byUser.values())
    .map(rs => rs.sort((a, b) => a.day.localeCompare(b.day)))
    .sort((a, b) => a[0].userName.localeCompare(b[0].userName))

  // Resumen por mensajero
  const res = wb.addWorksheet("Resumen")
  res.columns = [
    { header: "Mensajero", key: "n", width: 26 },
    { header: "Días del periodo", key: "dp", width: 12 },
    { header: "Días trabajados", key: "d", width: 12 },
    { header: "Horas trabajadas", key: "h", width: 13, style: { numFmt: DUR } },
    { header: "Horas extra", key: "x", width: 12, style: { numFmt: DUR } },
    { header: "Días con horas extra", key: "dx", width: 13 },
    { header: "Horas nocturnas", key: "nn", width: 12, style: { numFmt: DUR } },
    { header: "Horas dominicales", key: "dd", width: 12, style: { numFmt: DUR } },
    { header: "Dominicales nocturnas", key: "dn", width: 13, style: { numFmt: DUR } },
    { header: "Tiempo de descanso", key: "b", width: 13, style: { numFmt: DUR } },
    { header: "Promedio por día trabajado", key: "p", width: 15, style: { numFmt: DUR } },
    { header: "Días sin terminar", key: "o", width: 12 },
  ]
  head(res)
  for (const rs of groups) {
    const w = rs.reduce((n, x) => n + x.workedMin, 0)
    const days = rs.filter(x => x.start).length
    res.addRow({
      n: rs[0].userName, dp: rs.length, d: days, h: dur(w), x: dur(rs.reduce((n, x) => n + extraMin(x.workedMin), 0)),
      dx: rs.filter(x => extraMin(x.workedMin) > 0).length, b: dur(rs.reduce((n, x) => n + x.breakMin, 0)),
      nn: dur(rs.reduce((n, x) => n + x.nightMin, 0)), dd: dur(rs.reduce((n, x) => n + x.sundayMin, 0)),
      dn: dur(rs.reduce((n, x) => n + x.sundayNightMin, 0)),
      p: dur(days ? Math.round(w / days) : 0), o: rs.filter(x => x.open).length,
    })
  }
  res.addRow([])
  res.addRow([`Periodo: ${periodo}`]).font = { italic: true, color: { argb: "FF666666" } }
  res.addRow(["Jornada: 7 h trabajadas + 1 h de descanso. Horas extra = lo trabajado por encima de 7 h cada día."]).font = { italic: true, color: { argb: "FF666666" } }
  res.addRow(["Nocturna: de 7 pm a 5 am. Dominical: las 24 h del domingo. Un domingo de noche cuenta en las dos (Dominicales nocturnas)."]).font = { italic: true, color: { argb: "FF666666" } }

  // Detalle: todos los días, por mensajero, con total
  const det = wb.addWorksheet("Detalle")
  det.columns = [
    { header: "Mensajero", key: "n", width: 22 },
    { header: "Fecha", key: "f", width: 11 },
    { header: "Día", key: "wd", width: 6 },
    { header: "Comenzó", key: "i", width: 11 },
    { header: "Inicio descanso", key: "bi", width: 11 },
    { header: "Fin descanso", key: "bf", width: 11 },
    { header: "Tiempo de descanso", key: "b", width: 11, style: { numFmt: DUR } },
    { header: "Terminó", key: "e", width: 11 },
    { header: "Horas trabajadas", key: "h", width: 11, style: { numFmt: DUR } },
    { header: "Horas extra", key: "x", width: 10, style: { numFmt: DUR } },
    { header: "Horas nocturnas (7 pm–5 am)", key: "nn", width: 13, style: { numFmt: DUR } },
    { header: "Horas dominicales", key: "dd", width: 12, style: { numFmt: DUR } },
    { header: "Estado", key: "s", width: 15 },
  ]
  head(det)
  for (const rs of groups) {
    const first = det.rowCount + 1
    for (const x of rs) {
      const row = det.addRow({
        n: x.userName, f: fmtDay(x.day), wd: weekday(x.day), i: x.start ? clock(x.start) : "",
        bi: x.breaks.map(b => clock(b.from)).join("\n"), bf: x.breaks.map(b => (b.to ? clock(b.to) : "…")).join("\n"),
        b: dur(x.breakMin), e: x.end ? clock(x.end) : "", h: dur(x.workedMin), x: dur(extraMin(x.workedMin)),
        nn: dur(x.nightMin), dd: dur(x.sundayMin), s: estado(x, r.today),
      })
      // Recargos resaltados: nocturna (morado) y dominical (azul)
      if (x.nightMin > 0) row.getCell("nn").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEDE4FB" } }
      if (x.sundayMin > 0) row.getCell("dd").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDBEAFE" } }
      if (x.nightMin > 0) row.getCell("nn").font = { bold: true, color: { argb: "FF6D28D9" } }
      if (x.sundayMin > 0) row.getCell("dd").font = { bold: true, color: { argb: "FF1D4ED8" } }
      if (x.breaks.length > 1) row.alignment = { wrapText: true, vertical: "top" }
      if (!x.start) row.font = { color: { argb: "FF9CA3AF" } }
      if (extraMin(x.workedMin) > 0) row.getCell("x").font = { bold: true, color: { argb: "FFB45309" } }
      if (x.open) row.getCell("s").font = { bold: true, color: { argb: "FFB91C1C" } }
    }
    const last = det.rowCount
    const t = det.addRow({ n: `Total ${rs[0].userName}`, f: `${rs.filter(x => x.start).length} días trabajados` })
    for (const k of ["b", "h", "x", "nn", "dd"]) {
      const col = det.getColumn(k).letter
      t.getCell(k).value = { formula: `SUM(${col}${first}:${col}${last})` }
    }
    bold(t)
    det.addRow([])
  }

  return Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer)
}
