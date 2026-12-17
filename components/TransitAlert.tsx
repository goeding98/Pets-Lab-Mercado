"use client"
import { useCallback, useEffect, useState, useTransition } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { markArrived } from "@/actions/transit"

// Alerta roja arriba en el LIMS: muestras que un mensajero ya tiene y no han llegado al laboratorio (lib/transit.ts).
// Se refresca cada 3 min (solo con la pestaña visible), al volver a la pestaña y al cambiar de página. Más de 2 h en camino = urgente.

type Item = { id: string; orderNumber: string; patientName: string; clinic: string | null; by: string | null; since: string; min: number; urgent: boolean }

function elapsed(min: number) {
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60), m = min % 60
  return m ? `${h} h ${m} min` : `${h} h`
}

export default function TransitAlert() {
  const path = usePathname()
  const router = useRouter()
  const [items, setItems] = useState<Item[]>([])
  const [canMark, setCanMark] = useState(false)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [, start] = useTransition()

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/transit", { cache: "no-store" })
      if (!r.ok) return
      const d = await r.json()
      setItems(d.items ?? [])
      setCanMark(!!d.canMark)
    } catch { /* sin red: se intenta en el próximo ciclo */ }
  }, [])

  useEffect(() => { load() }, [load, path])
  // Cada 3 min y solo con la pestaña visible (pestañas olvidadas abiertas gastaban CPU de Vercel);
  // al volver a la pestaña se refresca de inmediato.
  useEffect(() => {
    const tick = () => { if (document.visibilityState === "visible") load() }
    const t = setInterval(tick, 180000)
    document.addEventListener("visibilitychange", tick)
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", tick) }
  }, [load])

  if (items.length === 0) return null
  const urgent = items.filter(i => i.urgent).length

  const arrived = (id: string) => {
    setBusy(id)
    start(async () => {
      const r = await markArrived(id)
      if (r.error) alert(r.error)
      else setItems(list => list.filter(i => i.id !== id))
      setBusy(null)
      router.refresh()
    })
  }

  return (
    <div className={`text-white ${urgent ? "bg-red-700" : "bg-red-600"}`}>
      <button type="button" onClick={() => setOpen(o => !o)}
        className="w-full flex items-center gap-2 px-4 py-2 text-left font-sans text-[13px] font-medium">
        <span className="relative flex h-2.5 w-2.5 shrink-0">
          <span className="absolute inline-flex h-full w-full rounded-full bg-white opacity-75 animate-ping" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-white" />
        </span>
        <span className="flex-1">
          {items.length === 1 ? "1 muestra en camino" : `${items.length} muestras en camino`} al laboratorio
          {urgent > 0 && <strong className="ml-2 bg-white text-red-700 px-1.5 py-0.5 text-[11px] uppercase tracking-wide">{urgent} con más de 2 h</strong>}
        </span>
        <span className="text-[11px] opacity-80">{open ? "Ocultar ▲" : "Ver ▼"}</span>
      </button>
      {open && (
        <ul className="border-t border-white/20 divide-y divide-white/15 bg-red-800/40">
          {items.map(i => (
            <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 font-sans text-[12px]">
              <Link href={`/muestras/${i.id}`} className="font-mono underline underline-offset-2">{i.orderNumber}</Link>
              <span className="font-medium">{i.patientName}</span>
              {i.clinic && <span className="opacity-85">· {i.clinic}</span>}
              {i.by && <span className="opacity-85">· lleva {i.by}</span>}
              <span className={`ml-auto ${i.urgent ? "bg-white text-red-700 font-semibold px-1.5" : "opacity-90"}`}>
                {i.urgent ? "URGENTE · " : ""}{elapsed(i.min)} en camino
              </span>
              {canMark && (
                <button type="button" disabled={busy === i.id} onClick={() => arrived(i.id)}
                  className="bg-white text-red-700 font-semibold px-2.5 py-1 text-[11px] uppercase tracking-wide disabled:opacity-60">
                  {busy === i.id ? "…" : "Llegó"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
