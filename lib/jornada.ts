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
  nightMin: number // trabajado entre 7 pm y 5 am (hora de Colombia)
  sundayMin: number // trabajado en domingo (las 24 h); puede ser también nocturno
  sundayNightMin: number // la parte del dominical que además es nocturna
  open: boolean // un día pasado que quedó sin "Terminar jornada"
}

// Recargos: nocturna de 7 pm a 5 am; dominical todo el domingo (se cruzan: domingo de noche cuenta en las dos)
export const NOCHE_DESDE = 19, NOCHE_HASTA = 5
function surcharges(intervals: [Date, Date][]) {
  let night = 0, sunday = 0, sundayNight = 0
  for (const [a, b] of intervals) {
    for (let t = a.getTime(); t < b.getTime(); t += 60000) {
      const local = new Date(t - 5 * 3600000) // Colombia, UTC-5 sin horario de verano
      const h = local.getUTCHours()
      const isNight = h >= NOCHE_DESDE || h < NOCHE_HASTA, isSunday = local.getUTCDay() === 0
      if (isNight) night++
      if (isSunday) sunday++
      if (isNight && isSunday) sundayNight++
    }
  }
  return { night, sunday, sundayNight }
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
  const work: [Date, Date][] = []
  const close = (t: Date) => {
    if (since && mode) {
      const m = (t.getTime() - since.getTime()) / 60000
      if (mode === "W") { worked += m; work.push([since, t]) }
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
  const { night, sunday, sundayNight } = surcharges(work)
  return { state, start, end, breaks, workedMin: Math.round(worked), breakMin: Math.round(rest), nightMin: night, sundayMin: sunday, sundayNightMin: sundayNight, open: !isToday && state !== "TERMINADA" && !!start }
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

// Jornada máxima: 7 h trabajadas (+1 h de descanso), empiece a la hora que empiece. Lo que pase es hora extra.
export const JORNADA_MIN = 7 * 60
export const extraMin = (workedMin: number) => Math.max(workedMin - JORNADA_MIN, 0)

// Todos los días del periodo (hasta hoy) para cada mensajero, también los que no trabajó (en cero). Mensajeros = los
// DOMICILIARIO (menos la cuenta de prueba) y cualquiera que haya marcado jornada en el periodo.
export async function jornadasCompletas(from: string, to: string, today: string, userId?: string | null): Promise<JornadaRow[]> {
  const worked = (await jornadas(from, to, today)).filter(x => !userId || x.userId === userId)
  const users = new Map<string, string>()
  const staff = await prisma.user.findMany({ where: { role: "DOMICILIARIO", NOT: { email: { startsWith: "mensajeroprueba" } } }, select: { id: true, name: true } })
  for (const u of staff) if (!userId || u.id === userId) users.set(u.id, u.name)
  for (const x of worked) users.set(x.userId, x.userName)
  const out: JornadaRow[] = []
  const last = to < today ? to : today
  for (let d = from; d <= last; d = nextDay(d)) {
    for (const [id, name] of Array.from(users.entries())) {
      out.push(worked.find(x => x.userId === id && x.day === d) ?? { userId: id, userName: name, day: d, ...summarize([], d === today) })
    }
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.userName.localeCompare(b.userName))
}
function nextDay(d: string) {
  const x = new Date(`${d}T12:00:00Z`)
  x.setUTCDate(x.getUTCDate() + 1)
  return x.toISOString().slice(0, 10)
}

export const hhmm =(min: number) => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min`
export const clock = (d: Date | null) => (d ? d.toLocaleTimeString("es-CO", { timeZone: "America/Bogota", hour: "numeric", minute: "2-digit" }) : "—")
