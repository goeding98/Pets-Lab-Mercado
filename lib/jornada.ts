// Jornada de los mensajeros: en el Día a día tocan Comenzar jornada → (Tomar descanso → Retomar jornada)* → Terminar
// jornada (modelo WorkEvent, hora del servidor). En descanso no ven la ruta. El comercial lo ve en /jornada-mensajeros.
import { prisma } from "@/lib/db"

export type WorkType = "INICIO" | "DESCANSO" | "RETOMA" | "FIN"
export type WorkState = "SIN_INICIAR" | "TRABAJANDO" | "DESCANSO" | "TERMINADA"

// Qué puede tocar en cada estado
export const NEXT: Record<WorkState, WorkType[]> = {
  SIN_INICIAR: ["INICIO"],
  TRABAJANDO: ["DESCANSO", "FIN"],
  DESCANSO: ["RETOMA", "FIN"],
  TERMINADA: [],
}

type Ev = { type: string; at: Date }

export function stateOf(events: Ev[]): WorkState {
  const last = events[events.length - 1]?.type
  return !last ? "SIN_INICIAR" : last === "FIN" ? "TERMINADA" : last === "DESCANSO" ? "DESCANSO" : "TRABAJANDO"
}

export type DaySummary = {
  state: WorkState
  start: Date | null
  end: Date | null
  breaks: { from: Date; to: Date | null }[]
  workedMin: number
  breakMin: number
  open: boolean // un día pasado que quedó sin "Terminar jornada"
}

// Minutos trabajados y de descanso. Si el día sigue abierto: hoy cuenta hasta ahora; un día pasado sin terminar cuenta
// hasta el último toque (y queda marcado "sin terminar").
export function summarize(events: Ev[], isToday: boolean, now = new Date()): DaySummary {
  const state = stateOf(events)
  const start = events.find(e => e.type === "INICIO")?.at ?? null
  const end = events.find(e => e.type === "FIN")?.at ?? null
  const breaks: DaySummary["breaks"] = []
  let worked = 0, rest = 0
  let since: Date | null = null, mode: "W" | "B" | null = null
  const close = (t: Date) => {
    if (since && mode) {
      const m = (t.getTime() - since.getTime()) / 60000
      if (mode === "W") worked += m
      else { rest += m; breaks[breaks.length - 1].to = t }
    }
  }
  for (const e of events) {
    close(e.at)
    if (e.type === "INICIO" || e.type === "RETOMA") { since = e.at; mode = "W" }
    else if (e.type === "DESCANSO") { since = e.at; mode = "B"; breaks.push({ from: e.at, to: null }) }
    else { since = null; mode = null }
  }
  if (mode && isToday) close(now)
  return { state, start, end, breaks, workedMin: Math.round(worked), breakMin: Math.round(rest), open: !isToday && state !== "TERMINADA" && !!start }
}

export async function todayEvents(userId: string, day: string) {
  return prisma.workEvent.findMany({ where: { userId, day }, orderBy: { at: "asc" } })
}

export type JornadaRow = { userId: string; userName: string; day: string } & DaySummary

// Jornadas de todos los mensajeros entre dos días (AAAA-MM-DD, inclusive), la más reciente primero
export async function jornadas(from: string, to: string, today: string): Promise<JornadaRow[]> {
  const events = await prisma.workEvent.findMany({
    where: { day: { gte: from, lte: to } },
    include: { user: { select: { name: true } } },
    orderBy: { at: "asc" },
  })
  const groups = new Map<string, typeof events>()
  for (const e of events) {
    const k = `${e.day}|${e.userId}`
    groups.set(k, [...(groups.get(k) ?? []), e])
  }
  return Array.from(groups.values())
    .map(es => ({ userId: es[0].userId, userName: es[0].user.name, day: es[0].day, ...summarize(es, es[0].day === today) }))
    .sort((a, b) => b.day.localeCompare(a.day) || a.userName.localeCompare(b.userName))
}

export const hhmm = (min: number) => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min`
export const clock = (d: Date | null) => (d ? d.toLocaleTimeString("es-CO", { timeZone: "America/Bogota", hour: "numeric", minute: "2-digit" }) : "—")
