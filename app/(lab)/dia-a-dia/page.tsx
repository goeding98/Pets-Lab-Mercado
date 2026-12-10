import type { Metadata } from "next"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { can } from "@/lib/permissions"
import { prisma } from "@/lib/db"
import { MENSAJEROS } from "@/lib/messengerRoutes"
import { clinicDebts } from "@/lib/payWindow"
import { BONO_PAQUETE, COLOR_COOKIE, loadDay, PLAN_MENSAJEROS } from "@/lib/routeDay"
import { getManualRoutes } from "@/lib/manualRoutes"
import { monthBonus, thisMonth } from "@/lib/bonus"
import { ColorPicker } from "./Gate"
import DayRoute from "./DayRoute"
import Jornada from "./Jornada"
import { clock, hhmm, summarize, todayEvents } from "@/lib/jornada"
import { bogotaDay } from "@/lib/discounts"

export const metadata: Metadata = { title: "Día a día" }
export const dynamic = "force-dynamic"

// "Día a día" del mensajero (permiso diaadia: ADMIN y DOMICILIARIO)
export default async function DiaADiaPage() {
  const session = await getServerSession(authOptions)
  if (!session || !can(session.user.role, "diaadia")) redirect("/muestras")

  const jar = cookies()
  // Rojo y Azul, más los colores que tengan ruta en el mapa armado a mano ("Armar mapa")
  const manual = await getManualRoutes()
  const colors = MENSAJEROS.filter((m, i) => i < PLAN_MENSAJEROS || manual?.rutas.some(r => r.color === m.nombre && r.stops.length))
  const head = (
    <div className="mb-5">
      <p className="font-mono text-[9px] tracking-[0.22em] text-salvia-700 uppercase">Mensajeros</p>
      <h1 className="font-serif text-[26px] font-medium tracking-[-0.02em] mt-1">Día a día</h1>
    </div>
  )
  const color = jar.get(COLOR_COOKIE)?.value
  if (!color || !MENSAJEROS.some(m => m.nombre === color)) return <div className="px-4 py-6 md:px-8 md:py-8">{head}<ColorPicker options={colors} /></div>

  // Jornada (lib/jornada.ts): la ruta solo se ve en jornada; antes, en descanso o al terminar, solo el botón
  const sum = summarize(await todayEvents(session.user.id, bogotaDay()), true)
  const lastBreak = sum.breaks[sum.breaks.length - 1]
  const jornada = (
    <Jornada state={sum.state} worked={hhmm(sum.workedMin)} rest={hhmm(sum.breakMin)}
      since={sum.state === "DESCANSO" ? clock(lastBreak?.from ?? null) : sum.state === "TRABAJANDO" ? clock(sum.start) : null} />
  )
  if (sum.state !== "TRABAJANDO") return <div className="px-4 py-6 md:px-8 md:py-8"><div className="max-w-xl mx-auto">{head}</div>{jornada}</div>

  const [d, templates, top, [mine]] = await Promise.all([
    loadDay(session.user.id, color),
    prisma.examTemplate.findMany({
      where: { active: true },
      orderBy: [{ area: "asc" }, { name: "asc" }],
      select: { id: true, name: true, area: true, description: true, isCustom: true, clients: { select: { id: true } } },
    }),
    // Los 10 más pedidos en 90 días: botones de un toque al registrar
    prisma.orderExam.groupBy({
      by: ["templateId"],
      where: { order: { createdAt: { gte: new Date(Date.now() - 90 * 86400_000) } } },
      _count: true,
      orderBy: { _count: { templateId: "desc" } },
      take: 40,
    }),
    // Acumulado del mes (lib/bonus.ts): lo confirmado se paga a fin de mes
    monthBonus(thisMonth(), session.user.id),
  ])
  const month = { confirmed: mine?.confirmed ?? 0, pending: mine?.pending ?? 0, amount: mine?.amount ?? 0, paid: !!mine?.payment }

  return (
    <div className="px-4 py-4 md:px-8 md:py-6">
      {jornada}
      <DayRoute
        d={d}
        templates={templates.map(t => ({ id: t.id, name: t.name, area: t.area, description: t.description, isCustom: t.isCustom, clientIds: t.clients.map(c => c.id) }))}
        topIds={top.map(g => g.templateId)}
        colors={colors}
        bono={BONO_PAQUETE}
        month={month}
        debts={Object.fromEntries(Array.from((await clinicDebts()).values()).map(x => [x.clinicId, { total: x.total, since: x.since, blocked: x.blocked }]))}
      />
    </div>
  )
}
