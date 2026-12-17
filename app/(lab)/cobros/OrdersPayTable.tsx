"use client"
import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { setOrderPaid } from "@/actions/payments"
import { PAYMENT_METHODS, formatCOP } from "@/lib/payment"
import type { ReceivableKind, ReceivableOrder } from "@/lib/receivables"

const fmtDay = (d: string) => d.split("-").reverse().join("/")
const KIND_LABEL: Record<ReceivableKind, string> = {
  CREDITO: "A crédito",
  LIBERADO: "Entregado sin pago",
  RETENIDO: "Resultado listo, pendiente de pago",
  EN_PROCESO: "En proceso",
}
const KIND_CLS: Record<ReceivableKind, string> = {
  CREDITO: "bg-azul-100 text-azul-800",
  LIBERADO: "bg-amber-100 text-amber-900",
  RETENIDO: "bg-red-100 text-red-800",
  EN_PROCESO: "bg-black/[0.06] text-ink-2",
}

// Detalle de las muestras de un cliente en /cobros, con casillas para marcarlas pagadas (misma acción que la casilla
// "Pagado" de la muestra: pone el pago completo, libera el resultado y, si ya estaba facturada, hace el recibo en Siigo)
export default function OrdersPayTable({ orders, canOpen, canMark }: { orders: ReceivableOrder[]; canOpen: boolean; canMark: boolean }) {
  const router = useRouter()
  const [sel, setSel] = useState<string[]>([])
  const [method, setMethod] = useState<string>(PAYMENT_METHODS[1].value)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, startTransition] = useTransition()
  const chosen = orders.filter(o => sel.includes(o.id))
  const sum = chosen.reduce((n, o) => n + o.balance, 0)
  const all = sel.length === orders.length && orders.length > 0

  const toggle = (id: string) => setSel(s => (s.includes(id) ? s.filter(x => x !== id) : [...s, id]))

  function markPaid() {
    if (chosen.length === 0) return
    const label = PAYMENT_METHODS.find(m => m.value === method)?.label
    if (!confirm(`¿Marcar ${chosen.length} ${chosen.length === 1 ? "muestra" : "muestras"} como pagadas (${formatCOP(sum)}, ${label})?`)) return
    setMsg(null)
    startTransition(async () => {
      const failed: string[] = []
      const warnings: string[] = []
      for (const o of chosen) {
        try {
          const r = await setOrderPaid(o.id, true, method)
          if (r?.warning) warnings.push(r.warning)
        } catch {
          failed.push(o.orderNumber)
        }
      }
      setSel([])
      setMsg(failed.length
        ? { ok: false, text: `No se pudieron marcar: ${failed.join(", ")}. Inténtalo desde la muestra.` }
        : { ok: true, text: `Listo: ${chosen.length} ${chosen.length === 1 ? "muestra pagada" : "muestras pagadas"} (${formatCOP(sum)}).${warnings.length ? " " + warnings.join(" ") : ""}` })
      router.refresh()
    })
  }

  return (
    <div className="mt-3">
      {canMark && (
        <div className={`flex flex-wrap items-center gap-2 mb-2 px-3 py-2 border ${chosen.length ? "border-salvia-700 bg-salvia-50" : "border-black/10 bg-black/[0.02]"}`}>
          <span className="font-sans text-xs text-ink">
            {chosen.length ? <><strong>{chosen.length}</strong> {chosen.length === 1 ? "seleccionada" : "seleccionadas"} · <strong>{formatCOP(sum)}</strong></> : "Marca las muestras que ya pagó:"}
          </span>
          <select value={method} onChange={e => setMethod(e.target.value)} disabled={pending}
            className="border border-black/20 bg-white px-2 py-1.5 text-base sm:text-xs font-sans">
            {PAYMENT_METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
          <button type="button" onClick={markPaid} disabled={pending || chosen.length === 0}
            className="bg-azul-700 text-bone font-mono text-[9px] tracking-[0.15em] uppercase px-3 py-2 disabled:opacity-40">
            {pending ? "Guardando…" : "Marcar pagadas"}
          </button>
        </div>
      )}
      {msg && <p className={`font-sans text-xs mb-2 ${msg.ok ? "text-salvia-700" : "text-red-700"}`}>{msg.text}</p>}

      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[640px]">
          <thead>
            <tr className="text-left border-b border-black/10">
              {canMark && (
                <th className="py-1.5 pr-2 w-6">
                  <input type="checkbox" aria-label="Seleccionar todas" checked={all} disabled={pending}
                    onChange={() => setSel(all ? [] : orders.map(o => o.id))} className="w-4 h-4 accent-azul-700" />
                </th>
              )}
              {["Fecha", "Orden", "Paciente", "Exámenes", "Estado", "Factura", "Saldo"].map(h => (
                <th key={h} className="py-1.5 pr-3 font-mono text-[8px] tracking-[0.18em] uppercase text-salvia-700 font-normal">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {orders.map(o => (
              <tr key={o.id} onClick={canMark && !pending ? () => toggle(o.id) : undefined}
                className={`border-b border-black/[0.05] align-top ${canMark ? "cursor-pointer" : ""} ${sel.includes(o.id) ? "bg-salvia-50" : ""}`}>
                {canMark && (
                  <td className="py-1.5 pr-2">
                    <input type="checkbox" aria-label={`Pagada ${o.orderNumber}`} checked={sel.includes(o.id)} disabled={pending}
                      onChange={() => toggle(o.id)} onClick={e => e.stopPropagation()} className="w-4 h-4 accent-azul-700" />
                  </td>
                )}
                <td className="py-1.5 pr-3 font-sans text-xs whitespace-nowrap">{fmtDay(o.day)}<span className="block text-[10px] text-ink-2">{o.ageDays} d</span></td>
                <td className="py-1.5 pr-3 font-mono text-[11px]" onClick={e => e.stopPropagation()}>
                  {canOpen ? <Link href={`/muestras/${o.id}`} className="text-salvia-700 hover:underline">{o.orderNumber}</Link> : o.orderNumber}
                </td>
                <td className="py-1.5 pr-3 font-sans text-xs">{o.patientName}</td>
                <td className="py-1.5 pr-3 font-sans text-xs text-ink-2">{o.exams.join(", ")}</td>
                <td className="py-1.5 pr-3">
                  <span className={`font-mono text-[8px] tracking-[0.12em] uppercase px-1.5 py-0.5 whitespace-nowrap ${o.overdue ? "bg-red-100 text-red-800" : KIND_CLS[o.kind]}`}>
                    {KIND_LABEL[o.kind]}{o.kind === "CREDITO" && o.due ? ` · vence ${fmtDay(o.due)}` : ""}
                  </span>
                </td>
                <td className="py-1.5 pr-3 font-sans text-xs">{o.invoice ?? "—"}</td>
                <td className="py-1.5 font-sans text-xs font-medium whitespace-nowrap">
                  {formatCOP(o.balance)}{o.paid > 0 && <span className="block text-[10px] text-ink-2 font-normal">abonó {formatCOP(o.paid)}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
