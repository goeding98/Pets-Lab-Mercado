import Link from "next/link"
import { formatCOP } from "@/lib/payment"
import { fmtDebtDay, type ClinicDebt } from "@/lib/payWindow"

// Aviso de deuda "liberada sin pago" de un cliente (ventana de 1 día, lib/payWindow.ts). Rojo si ya se pasó la ventana
// (sus resultados nuevos quedan retenidos hasta que pague), ámbar si todavía está dentro del día.
export default function DebtBanner({ debt, clinicName, excludeId, links = true }: { debt: ClinicDebt; clinicName: string; excludeId?: string; links?: boolean }) {
  const orders = debt.orders.filter(o => o.id !== excludeId)
  if (orders.length === 0) return null
  const total = orders.reduce((n, o) => n + o.balance, 0)
  return (
    <div className={`border px-4 py-3 font-sans text-[13px] ${debt.blocked ? "border-red-300 bg-red-50 text-red-900" : "border-amber-300 bg-amber-50 text-amber-900"}`}>
      <p>
        <strong>{clinicName} debe {formatCOP(total)}</strong> de {orders.length} {orders.length === 1 ? "muestra liberada" : "muestras liberadas"} sin pago
        {" "}desde el {fmtDebtDay(orders[0].day)}.{" "}
        {debt.blocked
          ? "Se pasó la ventana de 1 día: sus resultados nuevos quedan retenidos hasta que pague lo anterior y lo nuevo."
          : "Debe pagarlo hoy; si no, mañana sus resultados nuevos quedan retenidos."}
      </p>
      {links && (
        <p className="mt-1 font-mono text-[10px] flex flex-wrap gap-x-3">
          {orders.map(o => (
            <Link key={o.id} href={`/muestras/${o.id}`} className="underline underline-offset-2">
              {o.orderNumber} · {o.patientName} · {formatCOP(o.balance)}
            </Link>
          ))}
        </p>
      )}
    </div>
  )
}
