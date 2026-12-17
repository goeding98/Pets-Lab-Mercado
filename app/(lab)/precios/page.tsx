import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { canEditPrices } from "@/lib/permissions"
import PriceTable, { type PriceRow } from "./PriceTable"

export const metadata: Metadata = { title: "Precios" }
export const dynamic = "force-dynamic"

// Precios de lista de todos los exámenes activos (catálogo, perfiles, promociones y personalizados). Solo PRICE_EMAILS.
export default async function PreciosPage() {
  const session = await getServerSession(authOptions)
  if (!canEditPrices(session?.user.role, session?.user.email)) redirect("/dashboard")

  const [templates, history] = await Promise.all([
    prisma.examTemplate.findMany({
      where: { active: true },
      orderBy: [{ area: "asc" }, { name: "asc" }],
      select: { id: true, name: true, area: true, price: true, isPromotion: true, isCustom: true, clients: { select: { name: true } } },
    }),
    prisma.examPriceChange.findMany({ orderBy: { createdAt: "desc" }, take: 300 }),
  ])
  const last = new Map<string, (typeof history)[number]>()
  for (const h of history) if (!last.has(h.templateId)) last.set(h.templateId, h)
  const fmt = (d: Date) => d.toLocaleString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })

  const rows: PriceRow[] = templates.map(t => {
    const h = last.get(t.id)
    return {
      id: t.id, name: t.name, area: t.area, price: t.price,
      kind: t.isCustom ? "Personalizado" : t.isPromotion ? "Promoción" : t.area === "Perfiles" ? "Perfil" : "Catálogo",
      clients: t.clients.map(c => c.name),
      last: h ? `${h.byName} · ${fmt(h.createdAt)}` : null,
    }
  })

  return (
    <div className="px-4 py-5 md:px-8 md:py-8 max-w-6xl">
      <p className="font-mono text-[9px] tracking-[0.22em] text-salvia-700 uppercase">Administración</p>
      <h1 className="font-serif text-[24px] md:text-[28px] font-medium tracking-[-0.02em] mt-1">Precios de los exámenes</h1>
      <p className="font-sans text-[13px] text-ink-2 mt-1 mb-6 max-w-3xl">
        Precio de lista de todos los exámenes activos. Un cambio aplica a las muestras que se registren <strong>desde ahora</strong>
        (Nueva muestra, Portal Vet y la página de Servicios); las ya registradas conservan su precio y se ajustan en Caja.
        Cada cambio queda en el historial con quién lo hizo.
      </p>
      <PriceTable rows={rows} />

      <section className="mt-10">
        <h2 className="font-mono text-[9px] tracking-[0.22em] uppercase text-salvia-700 mb-2">Historial de cambios</h2>
        {history.length === 0 ? (
          <p className="border border-black/10 bg-white px-4 py-5 font-sans text-sm text-ink-2">Aún no hay cambios de precio.</p>
        ) : (
          <div className="border border-black/10 bg-white divide-y divide-black/[0.06] max-h-[420px] overflow-y-auto">
            {history.slice(0, 100).map(h => (
              <div key={h.id} className="px-4 py-2 flex flex-wrap items-center gap-x-4 gap-y-0.5 font-sans text-[13px]">
                <span className="font-medium text-ink">{h.templateName}</span>
                <span className="text-ink-2">
                  {h.oldPrice == null ? "sin precio" : h.oldPrice.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 })}
                  {" → "}
                  <strong className="text-ink">{h.newPrice == null ? "sin precio" : h.newPrice.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 })}</strong>
                </span>
                <span className="ml-auto text-[11px] text-ink-2">{h.byName} · {fmt(h.createdAt)}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
