"use client"
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { applyBalanceToClinic } from "@/actions/clinicBalance"
import { formatCOP } from "@/lib/payment"

// Botón "Aplicar saldo a favor": paga con el saldo del cliente sus muestras pendientes, de la más antigua a la más nueva
export default function ApplyBalance({ clinicId, favor, owed }: { clinicId: string; favor: number; owed: number }) {
  const router = useRouter()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  if (favor <= 0 || owed <= 0) return null
  function go() {
    if (!confirm(`¿Aplicar ${formatCOP(Math.min(favor, owed))} de saldo a favor a las muestras pendientes, empezando por la más antigua?`)) return
    setMsg(null)
    start(async () => {
      const r = await applyBalanceToClinic(clinicId)
      if (r.error) return setMsg({ ok: false, text: r.error })
      setMsg({ ok: true, text: `Listo: ${formatCOP(r.used ?? 0)} aplicados en ${r.orders} ${r.orders === 1 ? "muestra" : "muestras"}.${r.warning ? ` ${r.warning}` : ""}` })
      router.refresh()
    })
  }
  return (
    <div className="flex flex-wrap items-center gap-3 mb-3 border border-azul-200 bg-azul-50/60 px-3 py-2">
      <span className="font-sans text-[13px] text-ink">Tiene <strong className="text-azul-700">{formatCOP(favor)}</strong> de saldo a favor.</span>
      <button type="button" onClick={go} disabled={pending}
        className="border border-azul-700 bg-azul-700 text-bone font-mono text-[9px] tracking-[0.15em] uppercase px-3 py-1.5 disabled:opacity-60">
        {pending ? "Aplicando…" : "Aplicar a lo que debe"}
      </button>
      {msg && <span className={`font-sans text-xs ${msg.ok ? "text-salvia-700" : "text-red-700"}`}>{msg.text}</span>}
    </div>
  )
}
