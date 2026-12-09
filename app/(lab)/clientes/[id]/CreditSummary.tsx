import Link from "next/link"
import { prisma } from "@/lib/db"
import { daysBetween, getClinicCredit, isCorte, QUINCENAL, SEMANAL, termLabel, todayKey } from "@/lib/credit"
import { formatCOP } from "@/lib/payment"

const fmtDay = (d: string) => d.split("-").reverse().join("/")

// Crédito en la ficha del cliente (/clientes/[id]): si tiene línea, cómo va (debe, vencido, próximo pago, último abono)
// y si está congelado. Registrar pagos y abrir/cambiar la línea sigue en /cartera y /credito.
export default async function CreditSummary({ clinicId, canCartera, canManage }: { clinicId: string; canCartera: boolean; canManage: boolean }) {
  const [credit, lastPay] = await Promise.all([
    getClinicCredit(clinicId),
    prisma.creditPayment.findFirst({ where: { clinicId }, orderBy: { createdAt: "desc" }, select: { amount: true, date: true } }),
  ])
  const line = credit.line
  const today = todayKey()

  if (!line?.active) {
    return (
      <div className="border border-black/10 bg-white px-5 py-4">
        <p className="font-sans text-sm">
          <strong>Sin crédito.</strong> Paga de contado{line ? " (tuvo una línea que se cerró)" : ""}.
          {credit.used > 0 && <> Aún debe {formatCOP(credit.used)} de órdenes que quedaron a crédito.</>}
        </p>
        {canManage && <Link href="/credito" className="inline-block mt-2 font-mono text-[9px] tracking-[0.15em] uppercase text-salvia-700 hover:underline">Abrir línea de crédito →</Link>}
      </div>
    )
  }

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
    </div>
  )
}
