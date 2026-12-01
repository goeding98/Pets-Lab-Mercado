import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { canSeeBonos } from "@/lib/permissions"
import { clock, extraMin, hhmm, jornadasCompletas, type JornadaRow } from "@/lib/jornada"
import { RANGOS, fmtDay, resolveRange, weekday } from "@/lib/jornadaRange"

export const metadata: Metadata = { title: "Jornada mensajeros" }
export const dynamic = "force-dynamic"

const STATE: Record<string, [string, string]> = {
  TRABAJANDO: ["En jornada", "bg-salvia-50 text-salvia-700"],
  DESCANSO: ["En descanso", "bg-amber-100 text-amber-900"],
  TERMINADA: ["Terminada", "bg-black/[0.06] text-ink"],
  SIN_TERMINAR: ["No terminó", "bg-red-100 text-red-800"],
  SIN_INICIAR: ["No ha comenzado", "bg-red-100 text-red-800"],
  NO_TRABAJO: ["No trabajó", "bg-black/[0.04] text-ink-2"],
}
const stateKey = (x: JornadaRow, today: string) =>
  x.open ? "SIN_TERMINAR" : x.state !== "SIN_INICIAR" ? x.state : x.day === today ? "SIN_INICIAR" : "NO_TRABAJO"

// Horas de los mensajeros (jornada del Día a día, lib/jornada.ts): todos los días del periodo, con descansos y horas
// extra (más de 7 h trabajadas). Comercial, Michel y Guillermo (canSeeBonos).
export default async function JornadaPage({ searchParams }: { searchParams: { rango?: string; desde?: string; hasta?: string; m?: string } }) {
  const session = await getServerSession(authOptions)
  if (!canSeeBonos(session?.user.role, session?.user.email)) redirect("/dashboard")

  const r = resolveRange(searchParams)
  const m = searchParams.m ?? ""
  const [rows, messengers] = await Promise.all([
    jornadasCompletas(r.from, r.to, r.today, m || null),
    prisma.user.findMany({ where: { role: "DOMICILIARIO" }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ])
  // Más reciente primero en pantalla
  const list = [...rows].sort((a, b) => b.day.localeCompare(a.day) || a.userName.localeCompare(b.userName))
  const totals = new Map<string, { name: string; days: number; worked: number; rest: number; extra: number; night: number; sunday: number; open: number }>()
  for (const x of rows) {
    const t = totals.get(x.userId) ?? { name: x.userName, days: 0, worked: 0, rest: 0, extra: 0, night: 0, sunday: 0, open: 0 }
    if (x.start) t.days++
    t.worked += x.workedMin; t.rest += x.breakMin; t.extra += extraMin(x.workedMin); if (x.open) t.open++
    t.night += x.nightMin; t.sunday += x.sundayMin
    totals.set(x.userId, t)
  }
  const qs = new URLSearchParams({ ...(r.key === "rango" ? { desde: r.from, hasta: r.to } : { rango: r.key }), ...(m ? { m } : {}) }).toString()
  const linkCls = (on: boolean) => `font-sans text-sm px-3.5 py-2 border ${on ? "bg-salvia-700 border-salvia-700 text-bone font-medium" : "bg-white border-black/20 text-ink hover:border-salvia-700"}`

  return (
    <div className="px-4 py-5 md:px-8 md:py-8 max-w-6xl">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div>
          <p className="font-mono text-[9px] tracking-[0.22em] text-salvia-700 uppercase">Mensajeros</p>
          <h1 className="font-serif text-[24px] md:text-[28px] font-medium tracking-[-0.02em] mt-1">Jornada de los mensajeros</h1>
          <p className="font-sans text-[13px] text-ink-2 mt-1 max-w-2xl">
            Lo que marcan en el Día a día. Jornada: 7 h trabajadas + 1 h de descanso; lo que pase de 7 h trabajadas en el día es
            hora extra. Nocturna: de 7 pm a 5 am. Dominical: todo el domingo (un domingo de noche es dominical y nocturna). Las
            horas trabajadas no incluyen los descansos.
          </p>
        </div>
        <a href={`/jornada-mensajeros/excel?${qs}`} className="border border-salvia-700 text-salvia-700 font-mono text-[10px] tracking-[0.18em] uppercase px-4 py-2.5 hover:bg-salvia-50">
          Descargar Excel
        </a>
      </div>

      <div className="flex flex-wrap gap-2 mb-3">
        {RANGOS.map(([k, l]) => (
          <Link key={k} href={`/jornada-mensajeros?${new URLSearchParams({ rango: k, ...(m ? { m } : {}) })}`} className={linkCls(r.key === k)}>{l}</Link>
        ))}
      </div>
      <form className="flex flex-wrap items-end gap-2 mb-6">
        <label className="font-sans text-xs text-ink-2">Desde
          <input type="date" name="desde" defaultValue={r.from} className="block border border-black/20 bg-white px-2 py-1.5 text-sm text-ink" />
        </label>
        <label className="font-sans text-xs text-ink-2">Hasta
          <input type="date" name="hasta" defaultValue={r.to} className="block border border-black/20 bg-white px-2 py-1.5 text-sm text-ink" />
        </label>
        <label className="font-sans text-xs text-ink-2">Mensajero
          <select name="m" defaultValue={m} className="block border border-black/20 bg-white px-2 py-1.5 text-sm text-ink">
            <option value="">Todos</option>
            {messengers.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </label>
        <button className="bg-ink text-bone font-mono text-[10px] tracking-[0.15em] uppercase px-4 py-2.5">Ver</button>
        <span className="font-sans text-xs text-ink-2 ml-1 pb-2">{r.from === r.to ? fmtDay(r.from) : `${fmtDay(r.from)} a ${fmtDay(r.to)}`}</span>
      </form>

      {totals.size > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-6">
          {Array.from(totals.values()).map(t => (
            <div key={t.name} className="border border-black/10 bg-white px-4 py-3">
              <p className="font-sans text-[15px] font-medium text-ink">{t.name}</p>
              <p className="font-sans text-xl font-medium text-ink mt-0.5">
                {hhmm(t.worked)}
                {t.extra > 0 && <span className="text-[14px] text-amber-800"> · {hhmm(t.extra)} extra</span>}
              </p>
              <p className="font-sans text-xs text-ink-2">
                {t.days} {t.days === 1 ? "día trabajado" : "días trabajados"}
                {t.days > 0 && ` · promedio ${hhmm(Math.round(t.worked / t.days))}`} · descanso {hhmm(t.rest)}
                {t.open > 0 && <b className="text-red-700"> · {t.open} sin terminar</b>}
              </p>
              {(t.night > 0 || t.sunday > 0) && (
                <p className="font-sans text-xs mt-1 flex flex-wrap gap-1.5">
                  {t.night > 0 && <span className="bg-violet-100 text-violet-800 font-semibold px-1.5 py-0.5">{hhmm(t.night)} nocturnas</span>}
                  {t.sunday > 0 && <span className="bg-blue-100 text-blue-800 font-semibold px-1.5 py-0.5">{hhmm(t.sunday)} dominicales</span>}
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      {list.length === 0 ? (
        <p className="border border-black/10 bg-white px-4 py-8 text-center font-sans text-sm text-ink-2">No hay mensajeros en estas fechas.</p>
      ) : (
        <div className="border border-black/10 bg-white overflow-x-auto">
          <table className="w-full text-sm min-w-[1080px]">
            <thead>
              <tr className="bg-salvia-50 border-b border-black/10 text-left">
                {["Fecha", "Mensajero", "Comenzó", "Inicio descanso", "Fin descanso", "Tiempo descanso", "Terminó", "Trabajado", "Horas extra", "Nocturnas", "Dominicales", "Estado"].map(h => (
                  <th key={h} className="px-3 py-2 font-mono text-[8px] tracking-[0.18em] uppercase text-salvia-700 font-normal">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map(x => {
                const st = stateKey(x, r.today)
                const ex = extraMin(x.workedMin)
                const off = !x.start
                return (
                  <tr key={`${x.day}|${x.userId}`} className={`border-b border-black/[0.06] align-top ${off ? "text-ink-2/70" : ""}`}>
                    <td className="px-3 py-2 font-sans text-xs whitespace-nowrap">{weekday(x.day)} {fmtDay(x.day)}</td>
                    <td className="px-3 py-2 font-sans text-sm">{x.userName}</td>
                    <td className="px-3 py-2 font-sans text-sm whitespace-nowrap">{clock(x.start)}</td>
                    <td className="px-3 py-2 font-sans text-sm whitespace-nowrap">{x.breaks.length ? x.breaks.map((b, i) => <span key={i} className="block">{clock(b.from)}</span>) : "—"}</td>
                    <td className="px-3 py-2 font-sans text-sm whitespace-nowrap">{x.breaks.length ? x.breaks.map((b, i) => <span key={i} className="block">{b.to ? clock(b.to) : "…"}</span>) : "—"}</td>
                    <td className="px-3 py-2 font-sans text-sm whitespace-nowrap">{hhmm(x.breakMin)}</td>
                    <td className="px-3 py-2 font-sans text-sm whitespace-nowrap">{clock(x.end)}</td>
                    <td className="px-3 py-2 font-sans text-sm font-medium whitespace-nowrap">{hhmm(x.workedMin)}</td>
                    <td className={`px-3 py-2 font-sans text-sm whitespace-nowrap ${ex ? "text-amber-800 font-semibold" : ""}`}>{ex ? hhmm(ex) : "—"}</td>
                    <td className="px-3 py-2 font-sans text-sm whitespace-nowrap">
                      {x.nightMin ? <span className="bg-violet-100 text-violet-800 font-semibold px-1.5 py-0.5">{hhmm(x.nightMin)}</span> : "—"}
                    </td>
                    <td className="px-3 py-2 font-sans text-sm whitespace-nowrap">
                      {x.sundayMin ? <span className="bg-blue-100 text-blue-800 font-semibold px-1.5 py-0.5">{hhmm(x.sundayMin)}</span> : "—"}
                    </td>
                    <td className="px-3 py-2">
                      <span className={`font-mono text-[8px] tracking-[0.15em] uppercase px-2 py-0.5 whitespace-nowrap ${STATE[st][1]}`}>{STATE[st][0]}</span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="font-sans text-[11px] text-ink-2 mt-3">
        &quot;No terminó&quot;: un día pasado en que no tocó &quot;Terminar jornada&quot;; las horas cuentan hasta su último toque.
      </p>
    </div>
  )
}
