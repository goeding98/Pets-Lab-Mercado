// "Por cobrar": clientes de contado con resultados liberados sin pago (ventana de 1 día, lib/payWindow.ts), arriba de
// /muestras para que el laboratorio y Germán cobren todos los días. Rojo = ya se pasó la ventana (resultados retenidos).
import Link from "next/link"
import { prisma } from "@/lib/db"
import { formatCOP } from "@/lib/payment"
import { clinicDebts, fmtDebtDay } from "@/lib/payWindow"

export default async function UnpaidDebts() {
  const debts = Array.from((await clinicDebts()).values())
  if (debts.length === 0) return null
  const names = new Map((await prisma.clinic.findMany({ where: { id: { in: debts.map(d => d.clinicId) } }, select: { id: true, name: true } })).map(c => [c.id, c.name]))
  debts.sort((a, b) => Number(b.blocked) - Number(a.blocked) || a.since.localeCompare(b.since))
  return (
    <section className="mb-6 border border-red-200 bg-red-50/40">
      <header className="px-4 py-2.5 border-b border-red-200 flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-mono text-[9px] tracking-[0.22em] uppercase text-red-800">Por cobrar · liberado sin pago ({debts.length})</p>
        <p className="font-sans text-[11px] text-ink-2">Se marca &quot;Pagado&quot; en cada muestra. Sin pagar al día siguiente, sus resultados nuevos quedan retenidos.</p>
      </header>
      <div className="divide-y divide-red-100">
        {debts.map(d => (
          <div key={d.clinicId} className="px-4 py-2.5 font-sans text-[13px] flex flex-wrap items-center gap-x-4 gap-y-1">
            <Link href={`/clientes/${d.clinicId}`} className="font-medium hover:underline">{names.get(d.clinicId) ?? "Cliente"}</Link>
            <span className={d.blocked ? "text-red-700 font-medium" : "text-amber-900"}>
              {formatCOP(d.total)} · desde el {fmtDebtDay(d.since)}{d.blocked ? " · retenido" : " · de hoy"}
            </span>
            <span className="font-mono text-[10px] flex flex-wrap gap-x-3">
              {d.orders.map(o => <Link key={o.id} href={`/muestras/${o.id}`} className="text-salvia-700 underline underline-offset-2">{o.orderNumber}</Link>)}
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}
