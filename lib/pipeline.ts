// Pipeline comercial (/pipeline). Mismo formato y reglas que Pipeline_Pets_and_Lab.xlsx (G:\Shared drives\Pets Lab\Comercial):
// hoja Pipeline (datos de la clínica / oportunidad / seguimiento / notas), Resumen y Listas. Las columnas "grises" del Excel se
// calculan aquí: probabilidad (por etapa), valor ponderado, días sin contacto y estado de seguimiento.
import { prisma } from "./db"
import { computeNetPrice } from "./billing"

export const STAGES = [
  { name: "1. Prospecto", prob: 0.05 },
  { name: "2. Contactado", prob: 0.15 },
  { name: "3. Visita / Reunión", prob: 0.3 },
  { name: "4. Prueba / Muestras", prob: 0.5 },
  { name: "5. Propuesta enviada", prob: 0.6 },
  { name: "6. Negociación", prob: 0.8 },
  { name: "7. Ganado", prob: 1 },
  { name: "8. Perdido", prob: 0 },
] as const
export const WON = "7. Ganado"
export const LOST = "8. Perdido"
export const CHANNELS = ["Visita presencial", "Llamada", "WhatsApp", "Email", "Evento / Congreso", "Redes sociales", "Otro"] as const
export const SOURCES = ["Visita en frío", "Referido", "Web / Redes", "Evento / Congreso", "Base de datos", "Cliente antiguo", "Otro"] as const
export const FOLLOW = ["Al día", "Seguimiento (15-30)", "Frío (+30 días)", "Sin contacto", "Cerrado"] as const
export type FollowStatus = (typeof FOLLOW)[number]

const TZ = "America/Bogota"
export const todayKey = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ })
const daysBetween = (from: string, to: string) =>
  Math.round((new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / 86400000)

export const probabilityOf = (stage: string | null | undefined) => STAGES.find(s => s.name === stage)?.prob ?? null

type LeadLike = { stage: string | null; monthlyValue: number | null; lastContactDate: string | null }
// Columnas calculadas (J, M, S, T del Excel)
export function computed(l: LeadLike, today = todayKey()) {
  const probability = probabilityOf(l.stage)
  const weighted = probability != null && l.monthlyValue != null ? l.monthlyValue * probability : null
  const daysSince = l.lastContactDate ? daysBetween(l.lastContactDate, today) : null
  const follow: FollowStatus = l.stage === WON || l.stage === LOST ? "Cerrado"
    : daysSince == null ? "Sin contacto"
    : daysSince > 30 ? "Frío (+30 días)"
    : daysSince > 14 ? "Seguimiento (15-30)" : "Al día"
  return { probability, weighted, daysSince, follow }
}

// Clientes actuales: cada clínica (sin Pets & Pets ni las de prueba) tiene su fila. Las que falten se crean solas con sus datos
// (nombre, ciudad, dirección, contacto, teléfono, correo) y etapa "7. Ganado" si ya envió muestras; el resto queda vacío
// para el comercial. Una clínica que envía su primera muestra pasa sola a "7. Ganado" (salvo que esté en "8. Perdido").
export async function ensureClientLeads() {
  const clinics = await prisma.clinic.findMany({
    where: { noCharge: false, pipelineLead: null },
    select: {
      id: true, name: true, city: true, address: true, contactName: true, phone: true, email: true,
      branches: { orderBy: { createdAt: "asc" }, select: { address: true } }, _count: { select: { orders: true } },
    },
  })
  for (const c of clinics) {
    if (c.name.replace(/[^\p{L}\p{N}]/gu, "").length < 2) continue // registros vacíos (".")
    await prisma.pipelineLead.create({
      data: {
        clinicId: c.id, name: c.name.trim(), city: c.city?.trim() || null,
        address: c.address?.trim() || c.branches.map(b => b.address).filter(Boolean).join(" / ") || null,
        contactName: c.contactName?.trim() || null, phone: c.phone?.trim() || null, email: c.email?.trim() || null,
        stage: c._count.orders > 0 ? WON : null, updatedByName: "Sistema (cliente actual)",
      },
    }).catch(() => null) // otro proceso la creó
  }
  await prisma.pipelineLead.updateMany({
    where: { clinicId: { not: null }, OR: [{ stage: null }, { stage: { notIn: [WON, LOST] } }], clinic: { orders: { some: {} } } },
    data: { stage: WON },
  })
}

// Muestras y venta real de los últimos 30 días por clínica (para comparar con lo estimado)
export async function realLast30(clinicIds: string[]) {
  const since = new Date(Date.now() - 30 * 86400000)
  const orders = await prisma.order.findMany({
    where: { clinicId: { in: clinicIds }, createdAt: { gte: since } },
    select: { clinicId: true, exams: { select: { price: true, discountType: true, discountValue: true } } },
  })
  const out = new Map<string, { exams: number; value: number }>()
  for (const o of orders) {
    const r = out.get(o.clinicId!) ?? { exams: 0, value: 0 }
    r.exams += o.exams.length
    r.value += o.exams.reduce((n, e) => n + computeNetPrice(e.price, e.discountType, e.discountValue), 0)
    out.set(o.clinicId!, r)
  }
  return out
}
