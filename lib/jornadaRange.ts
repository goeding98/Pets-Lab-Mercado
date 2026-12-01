// Filtro de fechas de /jornada-mensajeros (y su descarga): hoy, ayer, esta semana, semana pasada, este mes, mes pasado o
// un rango a mano. Días AAAA-MM-DD en hora de Colombia, inclusive.
import { bogotaDay } from "@/lib/discounts"
import { addDays } from "@/lib/credit"

export const RANGOS = [
  ["hoy", "Hoy"], ["ayer", "Ayer"], ["semana", "Esta semana"], ["semana-pasada", "Semana pasada"],
  ["mes", "Este mes"], ["mes-pasado", "Mes pasado"],
] as const

const valid = (s?: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s)

export function resolveRange(q: { rango?: string | null; desde?: string | null; hasta?: string | null }) {
  const today = bogotaDay()
  const monday = addDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7))
  const firstOfMonth = `${today.slice(0, 7)}-01`
  if (valid(q.desde) || valid(q.hasta)) {
    const from = valid(q.desde) ? q.desde! : (q.hasta as string)
    const to = valid(q.hasta) ? q.hasta! : today
    return { key: "rango", from: from <= to ? from : to, to: from <= to ? to : from, today }
  }
  switch (q.rango) {
    case "ayer": return { key: "ayer", from: addDays(today, -1), to: addDays(today, -1), today }
    case "semana": return { key: "semana", from: monday, to: today, today }
    case "semana-pasada": return { key: "semana-pasada", from: addDays(monday, -7), to: addDays(monday, -1), today }
    case "mes": return { key: "mes", from: firstOfMonth, to: today, today }
    case "mes-pasado": {
      const last = addDays(firstOfMonth, -1)
      return { key: "mes-pasado", from: `${last.slice(0, 7)}-01`, to: last, today }
    }
    default: return { key: "hoy", from: today, to: today, today }
  }
}

export const fmtDay = (d: string) => d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4)
export const weekday = (d: string) => ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"][new Date(`${d}T12:00:00Z`).getUTCDay()]
