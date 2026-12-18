"use client"
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { releaseUnpaid, setOrderPaid } from "@/actions/payments"
import { setOrderCredit } from "@/actions/credit"
import { returnBalanceFromOrder, payOrderWithBalance } from "@/actions/clinicBalance"
import Link from "next/link"
import { PAYMENT_METHODS, formatCOP, type OrderPayment } from "@/lib/payment"
import { termLabel } from "@/lib/creditTerms"

// Pago de la muestra (arriba en el detalle). Marcar "Pagado" registra el pago completo en Caja y
// libera el resultado a la clínica; mientras no haya pago, el resultado queda retenido.
export default function PaymentModule({
  orderId, payment, hasResults, canMark, clinicName, credit, window, balance,
}: {
  orderId: string
  payment: OrderPayment
  hasResults: boolean // algún examen completado
  canMark: boolean
  clinicName: string | null
  // Línea de crédito activa del cliente (/credito), si está en mora y el plazo/vencimiento de esta orden si va a crédito
  credit?: { line: { termDays: number; limit: number; used: number } | null; inMora: boolean; days: number | null; due: string | null }
  // Ventana de 1 día (lib/payWindow.ts): si se puede liberar sin pago, si ya se liberó y la deuda del cliente
  // Saldo a favor del cliente (lib/clinicBalance.ts): disponible y lo que ya se usó en esta muestra
  balance?: { available: number; usedHere: number; clinicId: string | null }
  window?: { canRelease: boolean; released: { by: string; day: string } | null; debt: { total: number; since: string; blocked: boolean; count: number } | null }
}) {
  const [notice, setNotice] = useState<string | null>(null)
  const router = useRouter()
  const [asking, setAsking] = useState(false) // "¿Cómo pagó?" al marcar pagado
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

  // Marcar pagado pide cómo pagó (efectivo o transferencia); si la orden ya estaba facturada, el pago pasa solo a
  // contabilidad (Siigo, lib/siigoReceipts.ts)
  function toggle(paid: boolean, method?: string) {
    if (!paid && !confirm("¿Quitar el pago de esta muestra? Sin pago, la clínica deja de ver el resultado.")) return
    setError(null)
    setNotice(null)
    setAsking(false)
    startTransition(async () => {
      try {
        const r = await setOrderPaid(orderId, paid, method)
        if (r?.warning) setNotice(r.warning)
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
  function payWithBalance() {
    if (!balance) return
    const use = Math.min(balance.available, payment.balance)
    if (!confirm(`¿Pagar ${formatCOP(use)} de esta muestra con el saldo a favor de ${clinicName ?? "el cliente"}?`)) return
    setError(null)
    setNotice(null)
    startTransition(async () => {
      const r = await payOrderWithBalance(orderId)
      if (r.error) setError(r.error)
      else {
        if (r.warning) setNotice(r.warning)
        router.refresh()
      }
    })
  }
  function returnBalance() {
    if (!confirm("¿Devolver al saldo a favor lo que se usó en esta muestra? La muestra vuelve a quedar con ese saldo pendiente.")) return
    setError(null)
    setNotice(null)
    startTransition(async () => {
      const r = await returnBalanceFromOrder(orderId)
      if (r.error) setError(r.error)
      else {
        if (r.warning) setNotice(r.warning)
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
            {payment.fullyPaid ? (
              <>
                <span className="border border-azul-700 bg-azul-700 text-bone font-mono text-[10px] tracking-[0.18em] uppercase px-3 py-1.5">
                  {pending ? "Guardando…" : "Pagado"}
                </span>
                <button type="button" onClick={() => toggle(false)} disabled={pending} className="font-mono text-[9px] tracking-[0.15em] uppercase text-ink-2 hover:text-red-700 underline">
                  Quitar pago
                </button>
              </>
            ) : asking ? (
              <>
                <span className="font-sans text-[12px] text-ink">¿Cómo pagó?</span>
                {PAYMENT_METHODS.map(m => (
                  <button key={m.value} type="button" onClick={() => toggle(true, m.value)} disabled={pending}
                    className="border border-azul-700 bg-white text-azul-700 font-mono text-[10px] tracking-[0.15em] uppercase px-3 py-1.5 hover:bg-azul-700 hover:text-bone">
                    {m.label}
                  </button>
                ))}
                <button type="button" onClick={() => setAsking(false)} disabled={pending} className="font-mono text-[9px] tracking-[0.15em] uppercase text-ink-2 underline">Cancelar</button>
              </>
            ) : (
              <button type="button" onClick={() => setAsking(true)} disabled={pending}
                className="border border-black/30 bg-white text-ink font-mono text-[10px] tracking-[0.18em] uppercase px-3 py-1.5 hover:border-azul-700">
                {pending ? "Guardando…" : "Marcar pagado"}
              </button>
            )}
          </div>
        )}
      </div>

      {balance && (balance.usedHere > 0 || (balance.available > 0 && payment.balance > 0)) && (
        <div className="flex flex-wrap items-center gap-3 mt-3 bg-white border border-azul-200 px-3 py-2">
          {balance.available > 0 && payment.balance > 0 && (
            <>
              <span className="font-sans text-[13px] text-ink">
                <strong className="text-azul-700">{clinicName ?? "El cliente"} tiene {formatCOP(balance.available)} de saldo a favor.</strong>
                {balance.available < payment.balance ? ` Alcanza para ${formatCOP(balance.available)} de los ${formatCOP(payment.balance)} que faltan.` : ""}
              </span>
              {canMark && (
                <button type="button" onClick={payWithBalance} disabled={pending}
                  className="border border-azul-700 bg-azul-700 text-bone font-mono text-[9px] tracking-[0.15em] uppercase px-3 py-1.5 disabled:opacity-60">
                  {pending ? "Guardando…" : "Pagar con saldo a favor"}
                </button>
              )}
            </>
          )}
          {balance.usedHere > 0 && (
            <span className="font-sans text-[12px] text-ink-2">
              {formatCOP(balance.usedHere)} de esta muestra se pagaron con saldo a favor.
              {canMark && <> <button type="button" onClick={returnBalance} disabled={pending} className="underline hover:text-red-700">Devolver al saldo</button></>}
            </span>
          )}
          {balance.clinicId && <Link href={`/clientes/${balance.clinicId}`} className="font-sans text-[11px] text-ink-2 underline ml-auto">Ver saldo del cliente</Link>}
        </div>
      )}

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
