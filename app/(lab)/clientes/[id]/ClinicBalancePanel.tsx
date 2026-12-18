"use client"
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { addClinicBalance, deleteBalanceMove, refundClinicBalance } from "@/actions/clinicBalance"
import { PAYMENT_METHODS, formatCOP } from "@/lib/payment"

export type BalanceMoveRow = {
  id: string; kind: string; label: string; amount: number; method: string | null; note: string | null
  orderId: string | null; by: string | null; when: string
}

// Saldo a favor del cliente (lib/clinicBalance.ts): registrar lo que pagó de más / dejó abonado, devolverlo y ver el historial.
// Se usa desde cada muestra con "Pagar con saldo a favor".
export default function ClinicBalancePanel({ clinicId, balance, moves, canEdit }: {
  clinicId: string; balance: number; moves: BalanceMoveRow[]; canEdit: boolean
}) {
  const router = useRouter()
  const [mode, setMode] = useState<"" | "add" | "refund">("")
  const [amount, setAmount] = useState("")
  const [method, setMethod] = useState("")
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const n = Number(amount.replace(/[^\d]/g, "")) || 0

  function submit() {
    setError(null)
    start(async () => {
      const r = mode === "add" ? await addClinicBalance(clinicId, n, method, note) : await refundClinicBalance(clinicId, n, method, note)
      if (r.error) return setError(r.error)
      setMode(""); setAmount(""); setMethod(""); setNote("")
      router.refresh()
    })
  }
  function remove(m: BalanceMoveRow) {
    if (!confirm(`¿Borrar este movimiento de ${formatCOP(Math.abs(m.amount))}? Úsalo solo si quedó mal registrado.`)) return
    setError(null)
    start(async () => {
      const r = await deleteBalanceMove(m.id)
      if (r.error) setError(r.error)
      else router.refresh()
    })
  }

  const input = "w-full border border-black/20 bg-white px-3 py-2 text-base sm:text-sm font-sans"
  const btn = "font-mono text-[9px] tracking-[0.15em] uppercase px-3 py-2 border"
  return (
    <div className="border border-black/10 bg-white px-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-sans text-[11px] text-ink-2">Saldo a favor disponible</p>
          <p className={`font-serif text-[26px] font-medium ${balance > 0 ? "text-azul-700" : "text-ink"}`}>{formatCOP(balance)}</p>
        </div>
        {canEdit && !mode && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setMode("add")} className={`${btn} border-azul-700 bg-azul-700 text-bone`}>+ Agregar saldo a favor</button>
            {balance > 0 && <button type="button" onClick={() => setMode("refund")} className={`${btn} border-black/20 bg-white text-ink`}>Devolver al cliente</button>}
          </div>
        )}
      </div>

      {mode && (
        <div className="mt-4 border-t border-black/10 pt-4 space-y-3">
          <p className="font-sans text-sm font-medium text-ink">
            {mode === "add" ? "Agregar saldo a favor (pagó de más o dejó plata abonada)" : "Devolverle plata al cliente"}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="font-sans text-[11px] text-ink-2">Valor</span>
              <input value={n ? n.toLocaleString("es-CO") : ""} onChange={e => setAmount(e.target.value)} inputMode="numeric" placeholder="$" className={input} />
            </label>
            <div>
              <span className="font-sans text-[11px] text-ink-2">{mode === "add" ? "¿Cómo pagó?" : "¿Cómo se le devolvió?"}</span>
              <div className="flex gap-2 mt-0.5">
                {PAYMENT_METHODS.map(m => (
                  <button key={m.value} type="button" onClick={() => setMethod(m.value)}
                    className={`flex-1 border px-3 py-2 font-sans text-sm ${method === m.value ? "border-azul-700 bg-azul-700 text-bone" : "border-black/20 bg-white text-ink"}`}>
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <label className="block">
            <span className="font-sans text-[11px] text-ink-2">{mode === "add" ? "Motivo" : "Nota (opcional)"}</span>
            <input value={note} onChange={e => setNote(e.target.value)} maxLength={300}
              placeholder={mode === "add" ? "Ej. transfirió $200.000 y la muestra 2026-01500 valía $150.000" : ""} className={input} />
          </label>
          <div className="flex gap-2">
            <button type="button" onClick={submit} disabled={pending || !n || !method}
              className={`${btn} border-azul-700 bg-azul-700 text-bone disabled:opacity-50`}>{pending ? "Guardando…" : "Guardar"}</button>
            <button type="button" onClick={() => { setMode(""); setError(null) }} disabled={pending} className={`${btn} border-transparent text-ink-2`}>Cancelar</button>
          </div>
        </div>
      )}
      {error && <p className="font-sans text-xs text-red-700 mt-2">{error}</p>}

      <p className="font-sans text-[11px] text-ink-2 mt-3">
        Se usa en cada muestra con <strong>&quot;Pagar con saldo a favor&quot;</strong> (en el pago de la muestra). Si se quita el pago o se
        elimina la muestra, la plata vuelve a este saldo.
      </p>

      {moves.length > 0 && (
        <div className="mt-4 border-t border-black/10 pt-3">
          <p className="font-mono text-[8px] tracking-[0.18em] text-salvia-700 uppercase mb-2">Movimientos</p>
          <div className="divide-y divide-black/[0.06] max-h-[320px] overflow-y-auto">
            {moves.map(m => (
              <div key={m.id} className="py-2 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 font-sans text-[13px]">
                <span className={`font-medium ${m.amount > 0 ? "text-azul-700" : "text-ink"}`}>{m.amount > 0 ? "+" : "−"}{formatCOP(Math.abs(m.amount))}</span>
                <span className="text-ink">{m.label}{m.method ? ` · ${m.method === "TRANSFERENCIA" ? "Transferencia" : "Efectivo"}` : ""}</span>
                {m.orderId
                  ? <Link href={`/muestras/${m.orderId}`} className="text-ink-2 underline">{m.note}</Link>
                  : m.note && <span className="text-ink-2">{m.note}</span>}
                <span className="ml-auto text-[11px] text-ink-2">{m.by ?? "—"} · {m.when}</span>
                {canEdit && m.kind !== "USO" && (
                  <button type="button" onClick={() => remove(m)} disabled={pending} className="text-[11px] text-ink-2 hover:text-red-700 underline">Borrar</button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
