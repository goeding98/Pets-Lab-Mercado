"use client"
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { releaseUnpaid, setOrderPaid } from "@/actions/payments"
import { setOrderCredit } from "@/actions/credit"
import { PAYMENT_METHODS, formatCOP, type OrderPayment } from "@/lib/payment"
import { termLabel } from "@/lib/creditTerms"

// Pago de la muestra (arriba en el detalle). Marcar "Pagado" registra el pago completo en Caja y
// libera el resultado a la clínica; mientras no haya pago, el resultado queda retenido.
export default function PaymentModule({
  orderId, payment, hasResults, canMark, clinicName, credit, window,
}: {
  orderId: string
  payment: OrderPayment
  hasResults: boolean // algún examen completado
  canMark: boolean
  clinicName: string | null
  // Línea de crédito activa del cliente (/credito), si está en mora y el plazo/vencimiento de esta orden si va a crédito
  credit?: { line: { termDays: number; limit: number; used: number } | null; inMora: boolean; days: number | null; due: string | null }
  // Ventana de 1 día (lib/payWindow.ts): si se puede liberar sin pago, si ya se liberó y la deuda del cliente
  window?: { canRelease: boolean; released: { by: string; day: string } | null; debt: { total: number; since: string; blocked: boolean; count: number } | null }
}) {
  const [notice, setNotice] = useState<string | null>(null)
  const router = useRouter()
  const [method, setMethod] = useState<string>(PAYMENT_METHODS[0].value)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  if (payment.noCharge) {
    return (
      <div className="border border-salvia-700/30 bg-salvia-50 px-4 py-3 mb-8 font-sans text-sm text-ink">
        <span className="font-mono text-[8px] tracking-[0.2em] text-salvia-700 uppercase mr-2">Pago</span>
        {clinicName ?? "Este cliente"} es <strong>cliente sin cobro</strong>: los resultados se entregan siempre, sin bloqueo.
      </div>
    )
  }

  function toggle(paid: boolean) {
    if (!paid && !confirm("¿Quitar el pago de esta muestra? Si no hay ningún pago, la clínica deja de ver el resultado.")) return
    setError(null)
    startTransition(async () => {
      try {
        await setOrderPaid(orderId, paid, method)
        router.refresh()
      } catch (e) {
        setError((e as Error).message || "No se pudo guardar el pago.")
      }
    })
  }

  function toggleCredit(on: boolean) {
    if (!on && !confirm("¿Quitar el crédito? La orden queda de contado y, sin pago, el resultado se retiene.")) return
    setError(null)
    setNotice(null)
    startTransition(async () => {
      const res = await setOrderCredit(orderId, on)
      if (res.error) setError(res.error)
      else {
        if (res.warning) setNotice(res.warning)
        router.refresh()
      }
    })
  }
  const fmtDay = (d: string) => d.split("-").reverse().join("/")

  function release() {
    if (!confirm("¿Liberar el resultado sin pago? La clínica lo ve ya y queda debiendo. Si mañana no ha pagado, sus próximos resultados quedan retenidos.")) return
    setError(null)
    startTransition(async () => {
      const r = await releaseUnpaid(orderId)
      if (r.error) setError(r.error)
      else router.refresh()
    })
  }
  const unpaidOpen = !payment.onCredit && !payment.fullyPaid && payment.total > 0

  const retained = !payment.released && hasResults
  const box = retained ? "border-red-300 bg-red-50" : payment.released ? "border-azul-200 bg-azul-50/60" : "border-amber-300 bg-amber-50"

  return (
    <div className={`border ${box} px-4 py-4 mb-8`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-wrap gap-x-8 gap-y-2">
          {[
            ["Total a pagar", formatCOP(payment.total)],
            ["Pagado", formatCOP(payment.paid)],
            ["Saldo", formatCOP(payment.balance)],
          ].map(([l, v]) => (
            <div key={l}>
              <p className="font-mono text-[8px] tracking-[0.2em] text-salvia-700 uppercase mb-0.5">{l}</p>
              <p className="font-sans text-base font-medium text-ink">{v}</p>
            </div>
          ))}
        </div>

        {canMark && payment.total > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {!payment.fullyPaid && (
              <select value={method} onChange={e => setMethod(e.target.value)} disabled={pending}
                className="border border-black/20 bg-white px-2 py-1.5 text-xs font-sans">
                {PAYMENT_METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            )}
            <label className={`flex items-center gap-2 border px-3 py-1.5 cursor-pointer select-none ${payment.fullyPaid ? "border-azul-700 bg-azul-700 text-bone" : "border-black/30 bg-white text-ink"} ${pending ? "opacity-60" : ""}`}>
              <input
                type="checkbox"
                checked={payment.fullyPaid}
                disabled={pending}
                onChange={e => toggle(e.target.checked)}
                className="w-4 h-4 accent-azul-700"
              />
              <span className="font-mono text-[10px] tracking-[0.18em] uppercase">{pending ? "Guardando…" : "Pagado"}</span>
            </label>
          </div>
        )}
      </div>

      {payment.onCredit && (
        <div className="flex flex-wrap items-center gap-3 mt-3">
          <span className="font-mono text-[9px] tracking-[0.18em] uppercase bg-azul-700 text-bone px-2 py-1">
            A crédito · {credit?.days != null ? termLabel(credit.days) : ""}{credit?.due ? ` · vence ${fmtDay(credit.due)}` : ""}
          </span>
          {canMark && !payment.fullyPaid && (
            <button type="button" onClick={() => toggleCredit(false)} disabled={pending} className="font-mono text-[9px] tracking-[0.15em] uppercase text-ink-2 hover:text-red-700 underline">
              Quitar crédito
            </button>
          )}
        </div>
      )}
      {!payment.onCredit && canMark && credit?.line && !credit.inMora && !payment.fullyPaid && payment.total > 0 && (
        <div className="flex flex-wrap items-center gap-3 mt-3">
          <button type="button" onClick={() => toggleCredit(true)} disabled={pending}
            className="border border-azul-700 text-azul-700 bg-white font-mono text-[9px] tracking-[0.15em] uppercase px-3 py-1.5 hover:bg-azul-50">
            {pending ? "Guardando…" : `Pasar a crédito (${termLabel(credit.line.termDays)})`}
          </button>
          <span className="font-sans text-[11px] text-ink-2">
            Cupo {formatCOP(credit.line.limit)} · debe {formatCOP(credit.line.used)}
            {credit.line.used + payment.balance > credit.line.limit && <strong className="text-red-700"> · con esta orden queda sobre cupo</strong>}
          </span>
        </div>
      )}

      {unpaidOpen && !payment.released && window?.debt?.blocked && (
        <p className="font-sans text-[13px] mt-3 bg-white border border-red-300 text-red-800 px-3 py-2">
          <strong>No se puede liberar sin pago:</strong> {clinicName ?? "el cliente"} debe {formatCOP(window.debt.total)} desde el {fmtDay(window.debt.since)}
          ({window.debt.count} {window.debt.count === 1 ? "muestra" : "muestras"}). Primero debe pagar eso y esta muestra.
        </p>
      )}
      {unpaidOpen && !payment.released && window?.canRelease && !window.debt?.blocked && hasResults && (
        <div className="flex flex-wrap items-center gap-3 mt-3">
          <button type="button" onClick={release} disabled={pending}
            className="border border-amber-700 text-amber-900 bg-white font-mono text-[9px] tracking-[0.15em] uppercase px-3 py-1.5 hover:bg-amber-50">
            {pending ? "Guardando…" : "Liberar resultado sin pago"}
          </button>
          <span className="font-sans text-[11px] text-ink-2">Queda como deuda de hoy{window.debt ? ` (ya debe ${formatCOP(window.debt.total)} de hoy)` : ""}. Si mañana no ha pagado, sus próximos resultados quedan retenidos.</span>
        </div>
      )}
      {unpaidOpen && window?.released && (
        <p className="font-sans text-[13px] mt-3 bg-white border border-amber-300 text-amber-900 px-3 py-2">
          <strong>Liberado sin pago</strong> por {window.released.by} el {fmtDay(window.released.day)}: la clínica ya ve el resultado y debe {formatCOP(payment.balance)}.
          Hay que cobrarlo; si no paga, sus próximos resultados quedan retenidos.
        </p>
      )}

      <p className="font-sans text-[13px] mt-3 text-ink">
        {payment.total <= 0 ? (
          <>Esta muestra no tiene precio: el resultado se entrega sin cobro. Si se debe cobrar, ponle precio en Caja.</>
        ) : payment.onCredit && !payment.fullyPaid && payment.paid === 0 ? (
          credit?.inMora
            ? <><strong className="text-red-700">Cliente en mora:</strong> tiene facturas a crédito vencidas, así que este resultado queda retenido hasta que se ponga al día (Cartera).</>
            : <>A crédito: la clínica recibe el resultado sin pagar. Saldo {formatCOP(payment.balance)} en Cartera.</>
        ) : retained ? (
          <><strong className="text-red-700">Resultado retenido:</strong> el cliente no ha pagado. La clínica no lo ve hasta que se marque el pago completo ({formatCOP(payment.balance)}).</>
        ) : !payment.released ? (
          <>Pendiente de pago. Si no se paga antes, el resultado quedará retenido cuando esté listo.</>
        ) : payment.fullyPaid ? (
          <>Pagado. La clínica recibe el resultado apenas esté listo.</>
        ) : window?.released ? (
          <>Saldo pendiente {formatCOP(payment.balance)}.</>
        ) : (
          <>Pago parcial: saldo pendiente {formatCOP(payment.balance)}.</>
        )}
      </p>
      {notice && <p className="font-sans text-xs text-red-700 font-medium mt-2">{notice}</p>}
      {error && <p className="font-sans text-xs text-red-600 mt-2">{error}</p>}
    </div>
  )
}
