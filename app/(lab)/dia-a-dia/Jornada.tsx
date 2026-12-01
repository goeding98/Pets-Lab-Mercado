"use client"
// Jornada del mensajero (lib/jornada.ts): Comenzar → Tomar descanso / Retomar → Terminar. Fuera de jornada no ve la ruta.
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { workEvent } from "@/actions/routeDay"
import type { WorkState, WorkType } from "@/lib/jornada"

const LABEL: Record<WorkType, string> = {
  INICIO: "Comenzar jornada",
  DESCANSO: "Tomar descanso",
  RETOMA: "Retomar jornada",
  FIN: "Terminar jornada",
}

export default function Jornada({ state, since, worked, rest }: { state: WorkState; since: string | null; worked: string; rest: string }) {
  const router = useRouter()
  const [ask, setAsk] = useState(false)
  const [msg, setMsg] = useState("")
  const [pending, start] = useTransition()
  const go = (type: WorkType) => start(async () => {
    setMsg("")
    const r = await workEvent(type).catch(() => ({ error: "No hubo conexión. Vuelve a tocar el botón." }))
    setAsk(false)
    if (r.error) setMsg(r.error)
    else router.refresh()
  })
  const big = "w-full py-4 px-4 font-sans text-[16.5px] font-semibold text-center disabled:opacity-60"
  const err = msg && <p className="font-sans text-sm text-red-700 mt-2">{msg}</p>
  const finish = ask ? (
    <div className="border border-black/15 bg-white p-3 mt-2 space-y-2">
      <p className="font-sans text-sm">¿Terminar la jornada de hoy? Ya no podrás seguir con la ruta.</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={pending} onClick={() => go("FIN")} className="bg-ink text-bone py-3 font-sans text-sm font-semibold disabled:opacity-60">
          {pending ? "Guardando…" : "Sí, terminar"}
        </button>
        <button type="button" onClick={() => setAsk(false)} className="border border-black/20 py-3 font-sans text-sm">No</button>
      </div>
    </div>
  ) : null

  // En jornada: franja compacta arriba de la ruta
  if (state === "TRABAJANDO") {
    return (
      <div className="max-w-xl mx-auto mb-3">
        <div className="flex items-center justify-between gap-2 border border-salvia-700/30 bg-salvia-50 px-3 py-2">
          <span className="font-sans text-[13px] text-ink">
            <b>En jornada</b>{since ? ` desde ${since}` : ""} · {worked}
          </span>
          <span className="flex gap-1.5">
            <button type="button" disabled={pending} onClick={() => go("DESCANSO")}
              className="bg-amber-500 text-white font-mono text-[9.5px] tracking-[0.12em] uppercase px-2.5 py-2 disabled:opacity-60">Tomar descanso</button>
            <button type="button" disabled={pending} onClick={() => setAsk(true)}
              className="border border-ink font-mono text-[9.5px] tracking-[0.12em] uppercase px-2.5 py-2">Terminar</button>
          </span>
        </div>
        {finish}
        {err}
      </div>
    )
  }

  // Fuera de jornada: la ruta no se ve
  return (
    <div className="max-w-xl mx-auto border-2 border-ink bg-white p-5 space-y-3">
      {state === "SIN_INICIAR" && (
        <>
          <p className="font-serif text-[22px] font-semibold">Buen día</p>
          <p className="font-sans text-sm text-ink-2">Antes de salir, comienza tu jornada. Así queda registrada tu hora de inicio.</p>
          <button type="button" disabled={pending} onClick={() => go("INICIO")} className={`${big} bg-salvia-700 text-bone`}>
            {pending ? "Guardando…" : LABEL.INICIO}
          </button>
        </>
      )}
      {state === "DESCANSO" && (
        <>
          <p className="font-serif text-[22px] font-semibold">En descanso{since ? ` desde ${since}` : ""}</p>
          <p className="font-sans text-sm text-ink-2">La ruta está pausada. Cuando vuelvas, retoma la jornada. Llevas {worked} trabajados y {rest} de descanso.</p>
          <button type="button" disabled={pending} onClick={() => go("RETOMA")} className={`${big} bg-salvia-700 text-bone`}>
            {pending ? "Guardando…" : LABEL.RETOMA}
          </button>
          {!ask && (
            <button type="button" onClick={() => setAsk(true)} className="w-full font-mono text-[10px] tracking-[0.15em] uppercase underline text-ink-2 py-1">
              Terminar jornada
            </button>
          )}
          {finish}
        </>
      )}
      {state === "TERMINADA" && (
        <>
          <p className="font-serif text-[22px] font-semibold">Jornada terminada</p>
          <p className="font-sans text-sm text-ink-2">Trabajaste {worked}{rest !== "0 h 00 min" ? ` y descansaste ${rest}` : ""}. ¡Gracias, hasta mañana!</p>
        </>
      )}
      {err}
    </div>
  )
}
