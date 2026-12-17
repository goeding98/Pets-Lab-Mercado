// Carga inicial del pipeline: agrega los clientes actuales (ensureClientLeads) y los prospectos que el comercial ya tenía en
// Pipeline_Pets_and_Lab.xlsx (filas 6+; la 5 es el ejemplo de Pets & Pets). Los prospectos que ya son clientes se unen a la
// fila del cliente (MATCH, revisado a mano por dirección y nombre). Sin --apply es un ensayo que no escribe.
//   npx tsx --env-file=.env scripts/pipeline-inicial.ts "<ruta del xlsx>" [--apply]
import ExcelJS from "exceljs"
import { prisma } from "../lib/db"
import { ensureClientLeads, STAGES, WON } from "../lib/pipeline"

const MATCH: Record<string, string> = {
  "San Anton": "CV San Antón",
  "Cachorritos Vet": "Cachorritos PetShop",
  "BabyCan Emergencias": "Emergencia Baby Can Clínica Veterinaria Y Spa",
  Dogomedical: "Dogomedical",
  "Dra Yessica Osorio": "Dra. Yessica Osorio",
  "Medical Vet": "MEDICAL VET",
  "Hospital Animal": "Hospital Animal",
  Iyapi: "IYAPI Medicina Animal",
}

const text = (v: ExcelJS.CellValue): string => {
  if (v == null) return ""
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map(t => t.text).join("")
    if ("text" in v) return text(v.text as ExcelJS.CellValue)
    if ("result" in v) return text(v.result as ExcelJS.CellValue)
    return ""
  }
  return String(v)
}
const clean = (s: string) => s.replace(/\s+/g, " ").replace(/[\s,/]+$/, "").trim()

async function main() {
  const file = process.argv[2]
  const apply = process.argv.includes("--apply")
  if (!file) throw new Error("Falta la ruta del Excel")
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(file)
  const ws = wb.getWorksheet("Pipeline")!

  if (apply) await ensureClientLeads()
  const clinics = await prisma.clinic.findMany({ select: { id: true, name: true, _count: { select: { orders: true } } } })
  const existing = await prisma.pipelineLead.findMany({ select: { name: true, clinicId: true } })

  let created = 0, merged = 0, skipped = 0
  for (let r = 6; r <= ws.rowCount; r++) {
    const row = ws.getRow(r)
    const name = clean(text(row.getCell("B").value))
    if (!name) continue
    const city = clean(text(row.getCell("C").value)) || null
    const address = clean(text(row.getCell("D").value)) || null
    const contact = clean(text(row.getCell("E").value)) || null
    const stageRaw = clean(text(row.getCell("I").value))
    const stage = STAGES.some(s => s.name === stageRaw) ? stageRaw : null
    const target = MATCH[name]
    if (target) {
      const c = clinics.find(x => x.name.trim() === target)
      if (!c) { console.log(`!! No encontré la clínica "${target}" para "${name}"`); continue }
      console.log(`UNIR  ${name} → ${c.name} (órdenes ${c._count.orders}) · cargo "${contact ?? ""}" · etapa ${c._count.orders > 0 ? WON : stage ?? "-"}`)
      if (apply) {
        const lead = await prisma.pipelineLead.findUnique({ where: { clinicId: c.id } })
        if (lead) {
          await prisma.pipelineLead.update({
            where: { id: lead.id },
            data: {
              contactRole: lead.contactRole ?? contact,
              city: lead.city ?? city,
              address: lead.address ?? address,
              stage: c._count.orders > 0 ? WON : lead.stage ?? stage,
              comments: lead.comments ?? `En el Excel del comercial como "${name}".`,
              updatedByName: "Importado del Excel del comercial",
            },
          })
        }
      }
      merged++
      continue
    }
    if (existing.some(e => !e.clinicId && e.name.toLowerCase() === name.toLowerCase())) { skipped++; console.log(`YA    ${name}`); continue }
    console.log(`NUEVO ${name} · ${city ?? ""} · ${address ?? ""} · ${contact ?? ""} · ${stage ?? "-"}`)
    if (apply) {
      await prisma.pipelineLead.create({
        data: { name, city, address, contactName: contact, stage, updatedByName: "Importado del Excel del comercial" },
      })
    }
    created++
  }
  console.log(`\n${apply ? "APLICADO" : "ENSAYO (sin --apply no se escribe)"}: ${created} prospectos nuevos, ${merged} unidos a clientes, ${skipped} ya estaban`)
  if (apply) console.log("Filas en el pipeline:", await prisma.pipelineLead.count())
}
main().finally(() => prisma.$disconnect())
