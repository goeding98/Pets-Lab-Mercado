import path from "path"
import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import ExcelJS from "exceljs"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { canSeePipeline } from "@/lib/permissions"
import { ensureClientLeads, todayKey } from "@/lib/pipeline"

// Descarga del pipeline en el MISMO Excel del comercial (lib/templates/Pipeline_Pets_and_Lab.xlsx: colores, listas
// desplegables, hojas Resumen y Listas con sus fórmulas). Se llenan las filas 5–504 de la hoja Pipeline.
export const dynamic = "force-dynamic"

const FIRST = 5
const LAST = 504
const toDate = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`) : null)

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!canSeePipeline(session?.user.role)) return new NextResponse("No autorizado", { status: 403 })
  await ensureClientLeads()
  const leads = await prisma.pipelineLead.findMany({ orderBy: { createdAt: "asc" } })

  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(path.join(process.cwd(), "lib", "templates", "Pipeline_Pets_and_Lab.xlsx"))
  const ws = wb.getWorksheet("Pipeline")!
  ws.getCell("A2").value = `Generado desde Petslab el ${todayKey().split("-").reverse().join("/")}. Llena solo las columnas de fondo crema; las grises se calculan solas.`

  for (let r = FIRST; r <= LAST; r++) {
    const l = leads[r - FIRST]
    const row = ws.getRow(r)
    const set = (col: string, v: ExcelJS.CellValue) => { row.getCell(col).value = v }
    set("A", { formula: `IF(B${r}="","",ROW()-4)` })
    set("B", l?.name ?? null)
    set("C", l?.city ?? null)
    set("D", l?.address ?? null)
    set("E", l?.contactName ?? null)
    set("F", l?.contactRole ?? null)
    set("G", l?.phone ?? null)
    set("H", l?.email ?? null)
    set("I", l?.stage ?? null)
    set("J", { formula: `IF(I${r}="","",IFERROR(INDEX(Listas!$B$2:$B$9,MATCH(I${r},Listas!$A$2:$A$9,0)),""))` })
    set("K", l?.examsPerMonth ?? null)
    set("L", l?.monthlyValue ?? null)
    set("M", { formula: `IF(OR(L${r}="",J${r}=""),"",L${r}*J${r})` })
    set("N", l?.currentLab ?? null)
    set("O", l?.leadSource ?? null)
    set("P", toDate(l?.lastContactDate ?? null))
    set("Q", l?.lastContactChannel ?? null)
    set("R", l?.lastContactDetail ?? null)
    set("S", { formula: `IF(OR(B${r}="",P${r}=""),"",TODAY()-P${r})` })
    set("T", { formula: `IF(B${r}="","",IF(OR(I${r}="7. Ganado",I${r}="8. Perdido"),"Cerrado",IF(P${r}="","Sin contacto",IF(S${r}>30,"Frío (+30 días)",IF(S${r}>14,"Seguimiento (15-30)","Al día")))))` })
    set("U", l?.nextAction ?? null)
    set("V", toDate(l?.nextActionDate ?? null))
    set("W", l?.comments ?? null)
  }
  // Que Excel recalcule al abrir (las fórmulas no traen valor guardado)
  wb.calcProperties.fullCalcOnLoad = true

  const buf = await wb.xlsx.writeBuffer()
  return new NextResponse(Buffer.from(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="Pipeline_Pets_and_Lab_${todayKey()}.xlsx"`,
      "Cache-Control": "no-store",
    },
  })
}
