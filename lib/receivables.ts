// Cuentas por cobrar (/cobros): TODO lo que debe cada cliente (órdenes con saldo, sin Pets & Pets), sea a crédito,
// liberado sin pago (lib/payWindow.ts), retenido con resultado listo o aún en proceso. Lo usan la página interna y el
// estado de cuenta público que se le reenvía al cliente (/cuenta/<token>, token kind "c" de lib/shareLink.ts).
import { prisma } from "./db"
import { orderPayment } from "./payment"
import { daysBetween, dayKey, dueDateOf, moraClinics, todayKey } from "./credit"
import { pagoTexto } from "./paymentInfo"
import { clinicBalances } from "./clinicBalance"

export type ReceivableKind = "CREDITO" | "LIBERADO" | "RETENIDO" | "EN_PROCESO"
export const KIND_LABEL: Record<ReceivableKind, string> = {
  CREDITO: "A crédito",
  LIBERADO: "Entregado sin pago",
  RETENIDO: "Resultado listo, pendiente de pago",
  EN_PROCESO: "En proceso",
}

export type ReceivableOrder = {
  id: string; orderNumber: string; day: string; patientName: string; exams: string[]
  total: number; paid: number; balance: number; invoice: string | null
  kind: ReceivableKind; due: string | null; overdue: boolean; ageDays: number
}
export type ClientReceivable = {
  clinicId: string; name: string; nit: string | null; phone: string | null; email: string | null
  total: number; overdue: number; oldest: string; orders: ReceivableOrder[]
  favor: number // saldo a favor del cliente (lib/clinicBalance.ts), aún sin usar en las muestras
  byKind: Record<ReceivableKind, number>
  aging: { d0_7: number; d8_30: number; d30: number }
}

export async function getReceivables(clinicIds?: string[]): Promise<ClientReceivable[]> {
  const orders = await prisma.order.findMany({
    where: { clinicId: clinicIds ? { in: clinicIds } : { not: null }, clinic: { noCharge: false } },
    orderBy: { createdAt: "asc" },
    select: {
      id: true, orderNumber: true, patientName: true, createdAt: true, clinicId: true, creditDays: true, releasedUnpaidAt: true,
      invoiceNumber: true, invoicedAt: true,
      clinic: { select: { name: true, nit: true, phone: true, email: true, billingEmail: true } },
      exams: { select: { status: true, price: true, discountType: true, discountValue: true, amountPaid: true, template: { select: { name: true } } } },
    },
  })
  const withBalance = orders.filter(o => orderPayment(o.exams).balance > 0)
  const mora = await moraClinics(withBalance.filter(o => o.creditDays != null).map(o => o.clinicId))
  const today = todayKey()
  const map = new Map<string, ClientReceivable>()
  for (const o of withBalance) {
    const pay = orderPayment(o.exams, false, { onCredit: o.creditDays != null, inMora: mora.has(o.clinicId!), releasedUnpaid: !!o.releasedUnpaidAt })
    const day = dayKey(o.createdAt)
    const due = dueDateOf(o)
    const kind: ReceivableKind = o.creditDays != null ? "CREDITO"
      : o.releasedUnpaidAt ? "LIBERADO"
      : o.exams.some(e => e.status === "COMPLETADO") ? "RETENIDO" : "EN_PROCESO"
    // Contado: se debe desde que se entregó/está listo. Crédito: después de su vencimiento.
    const overdue = kind === "CREDITO" ? !!due && due < today : kind !== "EN_PROCESO" && day < today
    const ageDays = daysBetween(day, today)
    const invoice = o.invoiceNumber && !o.invoiceNumber.startsWith("EMITIENDO") ? o.invoiceNumber : null
    let c = map.get(o.clinicId!)
    if (!c) {
      c = {
        clinicId: o.clinicId!, name: o.clinic!.name, nit: o.clinic!.nit, phone: o.clinic!.phone, email: o.clinic!.billingEmail ?? o.clinic!.email,
        total: 0, overdue: 0, favor: 0, oldest: day, orders: [], byKind: { CREDITO: 0, LIBERADO: 0, RETENIDO: 0, EN_PROCESO: 0 }, aging: { d0_7: 0, d8_30: 0, d30: 0 },
      }
      map.set(o.clinicId!, c)
    }
    c.orders.push({
      id: o.id, orderNumber: o.orderNumber, day, patientName: o.patientName, exams: o.exams.map(e => e.template.name),
      total: pay.total, paid: pay.paid, balance: pay.balance, invoice, kind, due, overdue, ageDays,
    })
    c.total += pay.balance
    if (overdue) c.overdue += pay.balance
    c.byKind[kind] += pay.balance
    if (ageDays <= 7) c.aging.d0_7 += pay.balance
    else if (ageDays <= 30) c.aging.d8_30 += pay.balance
    else c.aging.d30 += pay.balance
  }
  const favor = await clinicBalances(Array.from(map.keys()))
  for (const c of Array.from(map.values())) c.favor = favor.get(c.clinicId) ?? 0
  return Array.from(map.values()).sort((a, b) => b.total - a.total)
}

const fmtDay = (d: string) => d.split("-").reverse().join("/")
const cop = (n: number) => n.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 })

// Mensaje de WhatsApp con el resumen y el enlace al estado de cuenta
export function receivableMessage(c: ClientReceivable, link: string) {
  const lines = c.orders.slice(0, 10).map(o => `• ${fmtDay(o.day)} · ${o.patientName} (${o.orderNumber}): ${cop(o.balance)}`)
  const more = c.orders.length > 10 ? [`• … y ${c.orders.length - 10} más`] : []
  return [
    `Hola, ${c.name}. Te compartimos tu estado de cuenta con Pets & Lab al ${fmtDay(todayKey())}:`,
    "",
    `*Total pendiente: ${cop(c.total)}* (${c.orders.length} ${c.orders.length === 1 ? "muestra" : "muestras"})`,
    ...lines, ...more,
    ...(c.favor > 0 ? ["", `Tienes *${cop(c.favor)} de saldo a favor*, que se aplica a estas muestras: quedarían por pagar ${cop(Math.max(0, c.total - c.favor))}.`] : []),
    "",
    `Detalle completo: ${link}`,
    "",
    `Puedes pagar a: ${pagoTexto()}.`,
    "¡Gracias por confiar en nosotros!",
  ].join("\n")
}
