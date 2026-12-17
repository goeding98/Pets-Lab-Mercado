import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { canSeePipeline } from "@/lib/permissions"
import { CHANNELS, LOST, SOURCES, STAGES, WON, computed, ensureClientLeads, realLast30, todayKey } from "@/lib/pipeline"
import { formatCOP } from "@/lib/payment"
import PipelineBoard, { type BoardRow } from "./PipelineBoard"

export const metadata: Metadata = { title: "Pipeline comercial" }
export const dynamic = "force-dynamic"

const pct = (n: number) => `${Math.round(n * 100)}%`

// Pipeline comercial: mismo formato que Pipeline_Pets_and_Lab.xlsx (hojas Pipeline y Resumen). Comercial y ADMIN.
export default async function PipelinePage({ searchParams }: { searchParams: { vista?: string } }) {
  const session = await getServerSession(authOptions)
  if (!canSeePipeline(session?.user.role)) redirect("/dashboard")

  await ensureClientLeads()
  const leads = await prisma.pipelineLead.findMany({ orderBy: { createdAt: "asc" } })
  const real = await realLast30(leads.flatMap(l => (l.clinicId ? [l.clinicId] : [])))
  const today = todayKey()
  const rows: BoardRow[] = leads.map((l, i) => {
    const c = computed(l, today)
    return {
      ...l, idx: i + 1, createdAt: undefined, updatedAt: l.updatedAt.toISOString(),
      probability: c.probability, weighted: c.weighted, daysSince: c.daysSince, follow: c.follow,
      real: l.clinicId ? real.get(l.clinicId) ?? { exams: 0, value: 0 } : null,
    }
  })
  const vista = searchParams.vista === "resumen" ? "resumen" : "pipeline"

  // ── Resumen (hoja "Resumen" del Excel) ──
  const open = rows.filter(r => r.follow !== "Cerrado")
  const won = rows.filter(r => r.stage === WON).length
  const lost = rows.filter(r => r.stage === LOST).length
  const sum = (rs: BoardRow[], f: (r: BoardRow) => number | null) => rs.reduce((n, r) => n + (f(r) ?? 0), 0)
  const kpis: [string, string][] = [
    ["Clínicas en el pipeline", String(rows.length)],
    ["Oportunidades abiertas", String(open.length)],
    ["Clientes ganados", String(won)],
    ["Tasa de cierre (ganados / cerrados)", won + lost ? pct(won / (won + lost)) : "0%"],
    ["Valor mensual pipeline abierto", formatCOP(sum(open, r => r.monthlyValue))],
    ["Valor ponderado abierto", formatCOP(sum(open, r => r.weighted))],
    ["Valor mensual ganado", formatCOP(sum(rows.filter(r => r.stage === WON), r => r.monthlyValue))],
    ["Próximas acciones vencidas", String(open.filter(r => r.nextActionDate && r.nextActionDate < today).length)],
    ["Acciones próximos 7 días", String(open.filter(r => {
      if (!r.nextActionDate) return false
      const d = Math.round((new Date(`${r.nextActionDate}T12:00:00Z`).getTime() - new Date(`${today}T12:00:00Z`).getTime()) / 86400000)
      return d >= 0 && d <= 7
    }).length)],
    ["Clínicas frías (+30 días sin contacto)", String(rows.filter(r => r.follow === "Frío (+30 días)").length)],
  ]

  const tab = (k: string, l: string) => (
    <Link href={k === "pipeline" ? "/pipeline" : "/pipeline?vista=resumen"}
      className={`font-sans text-sm px-4 py-2.5 border ${vista === k ? "bg-salvia-700 border-salvia-700 text-bone font-medium" : "bg-white border-black/20 text-ink hover:border-salvia-700"}`}>
      {l}
    </Link>
  )

  return (
    <div className="px-4 py-5 md:px-8 md:py-8">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div>
          <p className="font-mono text-[9px] tracking-[0.22em] text-salvia-700 uppercase">Comercial</p>
          <h1 className="font-serif text-[24px] md:text-[28px] font-medium tracking-[-0.02em] mt-1">Pipeline comercial de clínicas</h1>
          <p className="font-sans text-[13px] text-ink-2 mt-1 max-w-3xl">
            Mismo formato del Excel del comercial. Las columnas grises (probabilidad, valor ponderado, días sin contacto y estado de seguimiento)
            se calculan solas. Los clientes actuales se agregan solos y pasan a &quot;7. Ganado&quot; cuando envían su primera muestra.
          </p>
        </div>
        <a href="/pipeline/excel" className="border border-salvia-700 text-salvia-700 font-mono text-[10px] tracking-[0.18em] uppercase px-4 py-2.5 hover:bg-salvia-50">
          Descargar Excel ↓
        </a>
      </div>
      <div className="flex gap-2 mb-5">{tab("pipeline", "Pipeline")}{tab("resumen", "Resumen")}</div>

      {vista === "pipeline" ? (
        <PipelineBoard rows={rows} today={today} stages={STAGES.map(s => s.name)} channels={[...CHANNELS]} sources={[...SOURCES]} />
      ) : (
        <div className="grid lg:grid-cols-2 gap-4 max-w-5xl">
          <section className="border border-black/10 bg-white">
            <h2 className="px-4 py-2.5 border-b border-black/10 font-mono text-[9px] tracking-[0.22em] uppercase text-salvia-700">Indicadores clave</h2>
            {kpis.map(([l, v]) => (
              <div key={l} className="flex justify-between gap-3 px-4 py-2 border-b border-black/[0.05] font-sans text-[13px]">
                <span className="text-ink-2">{l}</span><strong className="text-ink">{v}</strong>
              </div>
            ))}
          </section>
          <section className="border border-black/10 bg-white">
            <h2 className="px-4 py-2.5 border-b border-black/10 font-mono text-[9px] tracking-[0.22em] uppercase text-salvia-700">Pipeline por etapa</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left">
                    {["Etapa", "# Clínicas", "Valor mensual", "Valor ponderado"].map(h => (
                      <th key={h} className="px-4 py-2 font-mono text-[8px] tracking-[0.15em] uppercase text-ink-2 font-normal">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {STAGES.map(s => {
                    const rs = rows.filter(r => r.stage === s.name)
                    return (
                      <tr key={s.name} className="border-t border-black/[0.05]">
                        <td className="px-4 py-1.5 font-sans text-[13px]">{s.name}</td>
                        <td className="px-4 py-1.5 font-sans text-[13px]">{rs.length}</td>
                        <td className="px-4 py-1.5 font-sans text-[13px]">{formatCOP(sum(rs, r => r.monthlyValue))}</td>
                        <td className="px-4 py-1.5 font-sans text-[13px]">{formatCOP(sum(rs, r => r.weighted))}</td>
                      </tr>
                    )
                  })}
                  <tr className="border-t border-black/10 font-medium">
                    <td className="px-4 py-2 font-sans text-[13px]">Total</td>
                    <td className="px-4 py-2 font-sans text-[13px]">{rows.filter(r => r.stage).length}</td>
                    <td className="px-4 py-2 font-sans text-[13px]">{formatCOP(sum(rows, r => r.monthlyValue))}</td>
                    <td className="px-4 py-2 font-sans text-[13px]">{formatCOP(sum(rows, r => r.weighted))}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
          <section className="border border-black/10 bg-white">
            <h2 className="px-4 py-2.5 border-b border-black/10 font-mono text-[9px] tracking-[0.22em] uppercase text-salvia-700">Estado de seguimiento</h2>
            {(["Al día", "Seguimiento (15-30)", "Frío (+30 días)", "Sin contacto", "Cerrado"] as const).map(f => (
              <div key={f} className="flex justify-between px-4 py-2 border-b border-black/[0.05] font-sans text-[13px]">
                <span className="text-ink-2">{f}</span><strong>{rows.filter(r => r.follow === f).length}</strong>
              </div>
            ))}
          </section>
          <section className="border border-black/10 bg-white">
            <h2 className="px-4 py-2.5 border-b border-black/10 font-mono text-[9px] tracking-[0.22em] uppercase text-salvia-700">Clínicas por origen · último canal</h2>
            <div className="grid grid-cols-2">
              <div>
                {SOURCES.map(s => (
                  <div key={s} className="flex justify-between px-4 py-2 border-b border-black/[0.05] font-sans text-[12px]">
                    <span className="text-ink-2">{s}</span><strong>{rows.filter(r => r.leadSource === s).length}</strong>
                  </div>
                ))}
              </div>
              <div className="border-l border-black/[0.06]">
                {CHANNELS.map(s => (
                  <div key={s} className="flex justify-between px-4 py-2 border-b border-black/[0.05] font-sans text-[12px]">
                    <span className="text-ink-2">{s}</span><strong>{rows.filter(r => r.lastContactChannel === s).length}</strong>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
