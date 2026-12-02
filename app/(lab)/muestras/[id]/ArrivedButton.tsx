"use client"
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { markArrived } from "@/actions/transit"

// "Llegó" en la muestra en camino (solo Dr. Marcelo y Dra. Steffany, lib/transit.ts)
export default function ArrivedButton({ orderId }: { orderId: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState("")
  return (
    <span className="flex items-center gap-2">
      {error && <span className="text-[11px]">{error}</span>}
      <button type="button" disabled={pending}
        onClick={() => start(async () => {
          const r = await markArrived(orderId)
          if (r.error) setError(r.error)
          else router.refresh()
        })}
        className="bg-white text-red-700 font-mono text-[10px] font-semibold tracking-[0.15em] uppercase px-4 py-2 disabled:opacity-60">
        {pending ? "Guardando…" : "Llegó al laboratorio"}
      </button>
    </span>
  )
}
