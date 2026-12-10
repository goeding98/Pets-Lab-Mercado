import Link from "next/link"
import { prisma } from "@/lib/db"
import { corteDue, daysBetween, dueDateOf, getClinicCredit, isCorte, QUINCENAL, SEMANAL, termLabel, todayKey } from "@/lib/credit"
import { formatCOP, orderPayment } from "@/lib/payment"
import { formatDateTime } from "@/lib/dates"
import { clinicDebt } from "@/lib/payWindow"
import DebtBanner from "@/components/DebtBanner"

const fmtDay = (d: string) => d.split("-").reverse().join("/")

// Crédito en la ficha del cliente (/clientes/[id]): si tiene línea, cómo va (debe, vencido, próximo pago, último abono)
// y si está congelado. Registrar pagos y abrir/cambiar la línea sigue en /cartera y /credito.
export default async function CreditSummary({ clinicId, clinicName, canCartera, canManage }: { clinicId: string; clinicName: string; canCartera: boolean; canManage: boolean }) {
  const [credit, lastPay, recent] = await Promise.all([
    getClinicCredit(clinicId),
    prisma.creditPayment.findFirst({ where: { clinicId }, orderBy: { createdAt: "desc" }, select: { amount: true, date: true } }),
    // Órdenes a crédito de los últimos 75 días (cubre el corte actual y lo pendiente de cortes anteriores)
    prisma.order.findMany({
      where: { clinicId, creditDays: { not: null }, createdAt: { gte: new Date(Date.now() - 75 * 86400000) } },
      orderBy: { createdAt: "asc" },
      select: {
        id: true, orderNumber: true, patientName: true, createdAt: true, status: true, creditDays: true, invoicedAt: true, invoiceNumber: true,
        exams: { select: { price: true, discountType: true, discountValue: true, amountPaid: true, template: { select: { name: true } } } },
      },
    }),
  ])
  const line = credit.line
  const today = todayKey()

  if (!line?.active) {
    // Contado con ventana de 1 día: lo liberado sin pago que aún debe (lib/payWindow.ts)
    const debt = await clinicDebt(clinicId)
    return (
      <div className="border border-black/10 bg-white px-5 py-4">
        {debt ? <div className="mb-3"><DebtBanner debt={debt} clinicName={clinicName} /></div> : null}
        <p className="font-sans text-sm">
          <strong>Sin crédito.</strong> Paga de contado{line ? " (tuvo una línea que se cerró)" : ""}.
          {!debt && " No debe muestras liberadas sin pago."}
          {credit.used > 0 && <> Aún debe {formatCOP(credit.used)} de órdenes que quedaron a crédito.</>}
        </p>
        {canManage && <Link href="/credito" className="inline-block mt-2 font-mono text-[9px] tracking-[0.15em] uppercase text-salvia-700 hover:underline">Abrir línea de crédito →</Link>}
      </div>
    )
  }

  // Muestras por corte: el corte en curso (todas, pagadas o no) y los anteriores que aún deben
  const current = isCorte(line.termDays) ? corteDue(line.termDays, today) : null
  const rows = recent.map(o => {
    const p = orderPayment(o.exams)
    return {
      id: o.id, orderNumber: o.orderNumber, patientName: o.patientName, createdAt: o.createdAt, due: dueDateOf(o)!,
      exams: o.exams.map(e => e.template.name).join(", "), total: p.total, paid: p.paid, balance: p.balance,
    }
  }).filter(r => r.total > 0)
  const byDue = new Map<string, typeof rows>()
  for (const r of rows) if (r.due === current || r.balance > 0) byDue.set(r.due, [...(byDue.get(r.due) ?? []), r])
  const cortes = Array.from(byDue.entries()).sort((a, b) => b[0].localeCompare(a[0])).map(([due, rs]) => ({
    due, rows: rs,
    title: due === current ? "Muestras de este corte" : due < today ? "Corte vencido" : isCorte(line.termDays) ? "Corte" : "Por cobrar",
    total: rs.reduce((n, r) => n + r.total, 0), balance: rs.reduce((n, r) => n + r.balance, 0),
  }))

  // Próximo cobro: todo lo que vence en la fecha más próxima
  const next = credit.nextDue
  const nextAmount = credit.orders.filter(o => o.due === next).reduce((n, o) => n + o.balance, 0)
  const how = line.termDays === SEMANAL ? "Lo de lunes a domingo se paga el lunes siguiente."
    : line.termDays === QUINCENAL ? "Lo del 1 al 15 se paga el 16; lo del 16 a fin de mes, el 1."
    : `Cada factura vence a los ${line.termDays} días.`
  const estado = credit.inMora
    ? { t: "Congelado · en mora", c: "bg-red-600 text-white", d: `Tiene ${formatCOP(credit.overdue)} vencido: no toma crédito nuevo y sus resultados a crédito están retenidos hasta que pague.` }
    : { t: "Al día", c: "bg-salvia-700 text-bone", d: isCorte(line.termDays) ? "Sus órdenes nuevas quedan a crédito solas." : "Se puede marcar \"A crédito\" al registrar." }

  return (
    <div className={`border ${credit.inMora ? "border-red-300 bg-red-50/60" : "border-salvia-700/20 bg-salvia-50/60"}`}>
      <div className="flex flex-wrap items-center gap-3 px-5 pt-4">
        <span className={`font-mono text-[9px] tracking-[0.18em] uppercase px-2 py-1 ${estado.c}`}>{estado.t}</span>
        <span className="font-sans text-[13px]">Crédito {termLabel(line.termDays)} · cupo {formatCOP(line.limit)}</span>
      </div>
      <p className="font-sans text-xs text-ink-2 px-5 mt-2">{how} {estado.d}</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-5 py-4">
        {([
          ["Debe", formatCOP(credit.used), ""],
          ["Vencido", formatCOP(credit.overdue), credit.overdue > 0 ? "text-red-700" : ""],
          ["Disponible", formatCOP(Math.max(line.limit - credit.used, 0)), credit.overLimit ? "text-amber-800" : ""],
          ["Próximo pago", next ? `${formatCOP(nextAmount)} · ${fmtDay(next)}` : "Nada pendiente", next && next < today ? "text-red-700" : ""],
        ] as const).map(([l, v, cls]) => (
          <div key={l} className="border border-black/10 bg-white px-3 py-2.5">
            <p className="font-mono text-[8px] tracking-[0.18em] uppercase text-ink-2 mb-0.5">{l}</p>
            <p className={`font-sans text-sm font-medium ${cls || "text-ink"}`}>{v}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 pb-4 font-sans text-xs text-ink-2">
        <span>
          {lastPay ? `Último pago: ${formatCOP(lastPay.amount)} el ${fmtDay(lastPay.date)} (hace ${daysBetween(lastPay.date, today)} días)` : "Aún no registra pagos."}
        </span>
        {canCartera && <Link href={`/cartera/${clinicId}`} className="font-mono text-[9px] tracking-[0.15em] uppercase text-salvia-700 hover:underline">Ver cartera y registrar pago →</Link>}
        {canManage && <Link href="/credito" className="font-mono text-[9px] tracking-[0.15em] uppercase text-salvia-700 hover:underline">Cambiar cupo o plazo →</Link>}
      </div>
      {cortes.map(g => (
        <div key={g.due} className="border-t border-black/10 bg-white">
          <p className="flex flex-wrap justify-between gap-2 px-5 py-2.5 font-mono text-[9px] tracking-[0.18em] uppercase text-salvia-700">
            <span>{g.title} · vence {fmtDay(g.due)} · {g.rows.length} {g.rows.length === 1 ? "muestra" : "muestras"}</span>
            <span className={g.due < today && g.balance > 0 ? "text-red-700" : "text-ink"}>Total {formatCOP(g.total)}{g.balance < g.total ? ` · debe ${formatCOP(g.balance)}` : ""}</span>
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <tbody>
                {g.rows.map(r => (
                  <tr key={r.id} className="border-t border-black/[0.06]">
                    <td className="px-5 py-2 font-mono text-[11px]"><Link href={`/muestras/${r.id}`} className="text-salvia-700 hover:underline">{r.orderNumber}</Link></td>
                    <td className="px-3 py-2 font-mono text-[10px] text-ink-2 whitespace-nowrap">{formatDateTime(r.createdAt)}</td>
                    <td className="px-3 py-2 font-sans text-[13px]">{r.patientName}<span className="block text-[11px] text-ink-2">{r.exams}</span></td>
                    <td className="px-3 py-2 font-sans text-[13px] text-right whitespace-nowrap">{formatCOP(r.total)}</td>
                    <td className="px-5 py-2 text-right">
                      <span className={`font-mono text-[7px] tracking-[0.15em] uppercase px-1.5 py-0.5 ${r.balance <= 0 ? "bg-salvia-100 text-salvia-800" : "bg-amber-100 text-amber-900"}`}>
                        {r.balance <= 0 ? "Pagada" : r.paid > 0 ? `Abono ${formatCOP(r.paid)}` : "Por pagar"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  )
}
