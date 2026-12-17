import type { Metadata } from "next"
import Link from "next/link"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { can, canSeeCartera } from "@/lib/permissions"
import { KIND_LABEL, getReceivables, receivableMessage, type ReceivableKind } from "@/lib/receivables"
import { makeShareToken } from "@/lib/shareLink"
import { formatCOP } from "@/lib/payment"
import SendStatement from "./SendStatement"

export const metadata: Metadata = { title: "Cuentas por cobrar" }
export const dynamic = "force-dynamic"

const fmtDay = (d: string) => d.split("-").reverse().join("/")
const KIND_CLS: Record<ReceivableKind, string> = {
  CREDITO: "bg-azul-100 text-azul-800",
  LIBERADO: "bg-amber-100 text-amber-900",
  RETENIDO: "bg-red-100 text-red-800",
  EN_PROCESO: "bg-black/[0.06] text-ink-2",
}

// Cuentas por cobrar: todo lo que debe cada cliente, con su resumen y el estado de cuenta para reenviarle.
// Michel, Guillermo, Germán y Contabilidad (lib/permissions.ts: canSeeCartera; también en middleware).
export default async function CobrosPage({ searchParams }: { searchParams: { q?: string; ver?: string } }) {
  const session = await getServerSession(authOptions)
  if (!canSeeCartera(session?.user.role, session?.user.email)) redirect("/dashboard")
  const canOpen = can(session?.user.role, "muestras.ver")

  const all = await getReceivables()
  const q = searchParams.q?.trim().toLowerCase()
  const ver = searchParams.ver === "vencido" || searchParams.ver === "30" ? searchParams.ver : "todos"
  const list = all
    .filter(c => !q || c.name.toLowerCase().includes(q) || (c.nit ?? "").includes(q))
    .filter(c => ver === "vencido" ? c.overdue > 0 : ver === "30" ? c.aging.d30 > 0 : true)

  const host = headers().get("host") ?? "www.petslab.com.co"
  const base = `${host.startsWith("localhost") ? "http" : "https"}://${host}`
  const sum = (f: (c: (typeof all)[number]) => number) => all.reduce((n, c) => n + f(c), 0)
  const total = sum(c => c.total)

  return (
    <div className="px-4 py-5 md:px-8 md:py-8 max-w-5xl">
      <p className="font-mono text-[9px] tracking-[0.22em] text-salvia-700 uppercase">Cobranza</p>
      <h1 className="font-serif text-[24px] md:text-[28px] font-medium tracking-[-0.02em] mt-1">Cuentas por cobrar</h1>
      <p className="font-sans text-[13px] text-ink-2 mt-1 mb-6 max-w-2xl">
        Todo lo que debe cada cliente (sin Pets &amp; Pets): a crédito, entregado sin pago, con resultado listo retenido o en proceso.
        Desde aquí se le reenvía su estado de cuenta por WhatsApp; el enlace siempre muestra el saldo del día en que lo abre.
      </p>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        {([
          ["Por cobrar", formatCOP(total), `${all.length} clientes · ${sum(c => c.orders.length)} muestras`, ""],
          ["Vencido", formatCOP(sum(c => c.overdue)), "contado ya entregado + crédito vencido", "text-red-700"],
          ["Más de 30 días", formatCOP(sum(c => c.aging.d30)), `8–30 días: ${formatCOP(sum(c => c.aging.d8_30))}`, "text-red-700"],
          ["Retenido sin pagar", formatCOP(sum(c => c.byKind.RETENIDO)), "resultado listo que la clínica no ve", "text-amber-800"],
        ] as const).map(([l, v, sub, cls]) => (
          <div key={l} className="border border-black/10 bg-white px-4 py-3">
            <p className="font-mono text-[8px] tracking-[0.18em] uppercase text-ink-2 mb-0.5">{l}</p>
            <p className={`font-sans text-lg md:text-xl font-medium ${cls || "text-ink"}`}>{v}</p>
            <p className="font-sans text-[11px] text-ink-2">{sub}</p>
          </div>
        ))}
      </div>

      <form method="get" className="grid grid-cols-[1fr_auto] sm:flex gap-2 mb-3">
        {ver !== "todos" && <input type="hidden" name="ver" value={ver} />}
        <input name="q" type="search" defaultValue={searchParams.q} placeholder="Buscar cliente o NIT…"
          className="sm:flex-1 border border-black/20 bg-white px-3 py-2.5 text-base sm:text-sm font-sans" />
        <button type="submit" className="bg-salvia-700 text-bone font-mono text-[9px] tracking-[0.18em] uppercase px-5 py-2.5">Buscar</button>
      </form>
      <div className="grid grid-cols-3 sm:flex gap-2 mb-5">
        {([["todos", "Todos"], ["vencido", "Con vencido"], ["30", "Más de 30 días"]] as const).map(([k, l]) => (
          <Link key={k} href={`/cobros?${new URLSearchParams({ ...(q ? { q: searchParams.q! } : {}), ...(k !== "todos" ? { ver: k } : {}) })}`}
            className={`text-center font-sans text-sm px-4 py-2.5 border ${ver === k ? "bg-salvia-700 border-salvia-700 text-bone font-medium" : "bg-white border-black/20 text-ink hover:border-salvia-700"}`}>
            {l}
          </Link>
        ))}
      </div>

      {list.length === 0 ? (
        <p className="border border-black/10 bg-white px-4 py-8 text-center font-sans text-sm text-ink-2">
          {all.length === 0 ? "Ningún cliente debe dinero." : "Ningún cliente con este filtro."}
        </p>
      ) : (
        <div className="space-y-3">
          {list.map(c => {
            const link = `${base}/cuenta/${makeShareToken({ kind: "c", id: c.clinicId })}`
            const kinds = (Object.keys(c.byKind) as ReceivableKind[]).filter(k => c.byKind[k] > 0)
            return (
              <details key={c.clinicId} className={`group border bg-white ${c.aging.d30 > 0 ? "border-red-300" : "border-black/10"}`}>
                <summary className="list-none cursor-pointer px-4 py-3 [&::-webkit-details-marker]:hidden">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-sans text-[15px] font-medium text-ink">{c.name}</p>
                      <p className="font-sans text-xs text-ink-2 mt-0.5">
                        {c.orders.length} {c.orders.length === 1 ? "muestra" : "muestras"} · desde el {fmtDay(c.oldest)}{c.nit ? ` · NIT ${c.nit}` : ""}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-sans text-lg font-medium text-ink">{formatCOP(c.total)}</p>
                      {c.overdue > 0 && <p className="font-sans text-xs text-red-700 font-medium">Vencido {formatCOP(c.overdue)}</p>}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    {kinds.map(k => (
                      <span key={k} className={`font-mono text-[8px] tracking-[0.12em] uppercase px-2 py-0.5 ${KIND_CLS[k]}`}>
                        {KIND_LABEL[k]} {formatCOP(c.byKind[k])}
                      </span>
                    ))}
                    {c.aging.d30 > 0 && <span className="font-mono text-[8px] tracking-[0.12em] uppercase px-2 py-0.5 bg-red-600 text-white">+30 días {formatCOP(c.aging.d30)}</span>}
                    <span className="ml-auto font-mono text-[9px] tracking-[0.15em] uppercase text-salvia-700 group-open:hidden">Ver detalle ▾</span>
                    <span className="ml-auto font-mono text-[9px] tracking-[0.15em] uppercase text-salvia-700 hidden group-open:inline">Ocultar ▴</span>
                  </div>
                </summary>

                <div className="border-t border-black/[0.06] px-4 py-3">
                  <SendStatement phone={c.phone} message={receivableMessage(c, link)} link={link} />
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-sm min-w-[620px]">
                      <thead>
                        <tr className="text-left border-b border-black/10">
                          {["Fecha", "Orden", "Paciente", "Exámenes", "Estado", "Factura", "Saldo"].map(h => (
                            <th key={h} className="py-1.5 pr-3 font-mono text-[8px] tracking-[0.18em] uppercase text-salvia-700 font-normal">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {c.orders.map(o => (
                          <tr key={o.id} className="border-b border-black/[0.05] align-top">
                            <td className="py-1.5 pr-3 font-sans text-xs whitespace-nowrap">{fmtDay(o.day)}<span className="block text-[10px] text-ink-2">{o.ageDays} d</span></td>
                            <td className="py-1.5 pr-3 font-mono text-[11px]">
                              {canOpen ? <Link href={`/muestras/${o.id}`} className="text-salvia-700 hover:underline">{o.orderNumber}</Link> : o.orderNumber}
                            </td>
                            <td className="py-1.5 pr-3 font-sans text-xs">{o.patientName}</td>
                            <td className="py-1.5 pr-3 font-sans text-xs text-ink-2">{o.exams.join(", ")}</td>
                            <td className="py-1.5 pr-3">
                              <span className={`font-mono text-[8px] tracking-[0.12em] uppercase px-1.5 py-0.5 whitespace-nowrap ${o.overdue ? "bg-red-100 text-red-800" : KIND_CLS[o.kind]}`}>
                                {KIND_LABEL[o.kind]}{o.kind === "CREDITO" && o.due ? ` · vence ${fmtDay(o.due)}` : ""}
                              </span>
                            </td>
                            <td className="py-1.5 pr-3 font-sans text-xs">{o.invoice ?? "—"}</td>
                            <td className="py-1.5 font-sans text-xs font-medium whitespace-nowrap">
                              {formatCOP(o.balance)}{o.paid > 0 && <span className="block text-[10px] text-ink-2 font-normal">abonó {formatCOP(o.paid)}</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="font-sans text-[11px] text-ink-2 mt-2">
                    Para registrar un pago: casilla &quot;Pagado&quot; en cada muestra{c.byKind.CREDITO > 0 ? <>, o abono en <Link href={`/cartera/${c.clinicId}`} className="text-salvia-700 underline">Cartera</Link> para lo de crédito</> : null}.
                  </p>
                </div>
              </details>
            )
          })}
        </div>
      )}
    </div>
  )
}
