import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { canSeeBonos } from "@/lib/permissions"
import { clock, jornadas } from "@/lib/jornada"
import { fmtDay, resolveRange, weekday } from "@/lib/jornadaRange"

const ESTADO: Record<string, string> = { TRABAJANDO: "En jornada", DESCANSO: "En descanso", TERMINADA: "Terminada", SIN_INICIAR: "No ha comenzado" }
const horas = (min: number) => (min / 60).toFixed(2).replace(".", ",")

// Jornadas de los mensajeros en CSV para Excel (una fila por mensajero y día), con el mismo filtro de la página
export async function GET(req: Request) {
  const session = await getServerSession(authOptions)
  if (!canSeeBonos(session?.user.role, session?.user.email)) return new NextResponse("No autorizado", { status: 403 })

  const q = new URL(req.url).searchParams
  const r = resolveRange({ rango: q.get("rango"), desde: q.get("desde"), hasta: q.get("hasta") })
  const m = q.get("m")
  const rows = (await jornadas(r.from, r.to, r.today)).filter(x => !m || x.userId === m)
    .sort((a, b) => a.day.localeCompare(b.day) || a.userName.localeCompare(b.userName))

  const cell = (v: string | number) => {
    const s = String(v)
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const header = ["Fecha", "Día", "Mensajero", "Comenzó", "Terminó", "Horas trabajadas", "Minutos trabajados", "Minutos de descanso", "N° descansos", "Descansos", "Estado"]
  const data = rows.map(x => [
    fmtDay(x.day), weekday(x.day), x.userName, clock(x.start), clock(x.end), horas(x.workedMin), x.workedMin, x.breakMin, x.breaks.length,
    x.breaks.map(b => `${clock(b.from)}-${b.to ? clock(b.to) : "…"}`).join(", "),
    x.open ? "No terminó" : ESTADO[x.state],
  ])
  // Punto y coma + BOM: Excel en español lo abre en columnas y con tildes
  const csv = "﻿" + [header, ...data].map(row => row.map(cell).join(";")).join("\r\n")
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="jornada-mensajeros-${r.from}-a-${r.to}.csv"`,
      "Cache-Control": "no-store",
    },
  })
}
