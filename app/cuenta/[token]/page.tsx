import type { Metadata } from "next"
import Image from "next/image"
import { readShareToken } from "@/lib/shareLink"
import { KIND_LABEL, getReceivables } from "@/lib/receivables"
import { formatCOP } from "@/lib/payment"
import { PAGO } from "@/lib/paymentInfo"
import { todayKey } from "@/lib/credit"
import PrintButton from "./PrintButton"

// Estado de cuenta que se le reenvía al cliente por WhatsApp (sin sesión): /cuenta/<token firmado kind "c">.
// Muestra lo que debe HOY (se calcula al abrirlo). Lo genera /cobros.
export const metadata: Metadata = { title: "Estado de cuenta · Pets & Lab", robots: { index: false, follow: false } }
export const dynamic = "force-dynamic"

const fmtDay = (d: string) => d.split("-").reverse().join("/")

export default async function EstadoDeCuentaPage({ params }: { params: { token: string } }) {
  const target = readShareToken(params.token)
  const shell = "min-h-screen bg-[#f7f4ee] px-4 py-8 md:py-12"
  if (!target || target.kind !== "c") {
    return (
      <main className={shell}>
        <div className="max-w-md mx-auto bg-white border border-black/10 p-6 font-sans text-sm text-ink">
          Este enlace no es válido o ya venció. Pide tu estado de cuenta de nuevo a Pets &amp; Lab.
        </div>
      </main>
    )
  }
  const [c] = await getReceivables([target.id])
  const today = todayKey()

  return (
    <main className={shell}>
      <div className="max-w-3xl mx-auto bg-white border border-black/10 print:border-0">
        <header className="flex flex-wrap items-start justify-between gap-4 px-5 md:px-8 py-6 border-b border-black/10">
          <div>
            <Image src="/logos/pets-lab-salvia.png" alt="Pets & Lab" width={130} height={50} className="object-contain mb-3" />
            <p className="font-mono text-[9px] tracking-[0.22em] uppercase text-salvia-700">Estado de cuenta</p>
            <h1 className="font-serif text-[24px] md:text-[28px] font-medium tracking-[-0.02em]">{c?.name ?? "Cliente"}</h1>
            {c?.nit && <p className="font-sans text-xs text-ink-2">NIT {c.nit}</p>}
          </div>
          <div className="text-right">
            <p className="font-sans text-xs text-ink-2">Corte al {fmtDay(today)}</p>
            <p className="font-mono text-[9px] tracking-[0.18em] uppercase text-ink-2 mt-3">Total pendiente</p>
            <p className="font-serif text-[30px] font-medium text-ink leading-tight">{formatCOP(c?.total ?? 0)}</p>
            {!!c?.favor && (
              <p className="font-sans text-xs text-ink mt-1">Saldo a favor: <strong>{formatCOP(c.favor)}</strong> · por pagar {formatCOP(Math.max(0, c.total - c.favor))}</p>
            )}
            <div className="print:hidden mt-2"><PrintButton /></div>
          </div>
        </header>

        {!c ? (
          <p className="px-5 md:px-8 py-10 text-center font-sans text-sm text-ink">¡Estás al día! No tienes saldos pendientes con Pets &amp; Lab.</p>
        ) : (
          <>
            <div className="px-5 md:px-8 py-4 grid grid-cols-2 md:grid-cols-4 gap-3 border-b border-black/10">
              {([
                ["Muestras pendientes", String(c.orders.length)],
                ["Más antigua", fmtDay(c.oldest)],
                ["Vencido", formatCOP(c.overdue)],
                ["Abonado", formatCOP(c.orders.reduce((n, o) => n + o.paid, 0))],
              ] as const).map(([l, v]) => (
                <div key={l}>
                  <p className="font-mono text-[8px] tracking-[0.18em] uppercase text-ink-2">{l}</p>
                  <p className="font-sans text-[15px] font-medium text-ink">{v}</p>
                </div>
              ))}
            </div>

            {/* Celular: tarjetas */}
            <div className="md:hidden divide-y divide-black/[0.06]">
              {c.orders.map(o => (
                <div key={o.id} className="px-5 py-3">
                  <div className="flex justify-between gap-3">
                    <p className="font-sans text-[14px] font-medium">{o.patientName}</p>
                    <p className="font-sans text-[14px] font-medium">{formatCOP(o.balance)}</p>
                  </div>
                  <p className="font-sans text-[12px] text-ink-2">{fmtDay(o.day)} · {o.orderNumber}{o.invoice ? ` · Factura ${o.invoice}` : ""}</p>
                  <p className="font-sans text-[12px] text-ink">{o.exams.join(", ")}</p>
                  <p className="font-sans text-[11px] text-ink-2">
                    {KIND_LABEL[o.kind]}{o.due ? ` · vence ${fmtDay(o.due)}` : ""}{o.paid > 0 ? ` · abonado ${formatCOP(o.paid)}` : ""}
                  </p>
                </div>
              ))}
            </div>

            {/* Computador / impresión: tabla */}
            <div className="hidden md:block px-8 py-4">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left border-b border-black/10">
                    {["Fecha", "Orden", "Paciente", "Exámenes", "Factura", "Valor", "Abonado", "Saldo"].map(h => (
                      <th key={h} className="py-2 pr-3 font-mono text-[8px] tracking-[0.18em] uppercase text-salvia-700 font-normal">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {c.orders.map(o => (
                    <tr key={o.id} className="border-b border-black/[0.05] align-top">
                      <td className="py-2 pr-3 font-sans text-xs whitespace-nowrap">{fmtDay(o.day)}{o.due && <span className="block text-[10px] text-ink-2">vence {fmtDay(o.due)}</span>}</td>
                      <td className="py-2 pr-3 font-mono text-[11px]">{o.orderNumber}</td>
                      <td className="py-2 pr-3 font-sans text-xs">{o.patientName}</td>
                      <td className="py-2 pr-3 font-sans text-xs text-ink-2">{o.exams.join(", ")}</td>
                      <td className="py-2 pr-3 font-sans text-xs">{o.invoice ?? "—"}</td>
                      <td className="py-2 pr-3 font-sans text-xs">{formatCOP(o.total)}</td>
                      <td className="py-2 pr-3 font-sans text-xs">{o.paid > 0 ? formatCOP(o.paid) : "—"}</td>
                      <td className="py-2 font-sans text-xs font-medium">{formatCOP(o.balance)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td colSpan={7} className="pt-3 text-right font-mono text-[9px] tracking-[0.18em] uppercase text-ink-2 pr-3">Total pendiente</td>
                    <td className="pt-3 font-sans text-sm font-medium">{formatCOP(c.total)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </>
        )}

        <footer className="px-5 md:px-8 py-5 border-t border-black/10 bg-salvia-50/50 font-sans text-[13px] text-ink">
          <p className="font-mono text-[9px] tracking-[0.22em] uppercase text-salvia-700 mb-1.5">Cómo pagar</p>
          <p>{PAGO.banco} · {PAGO.tipo} <strong>N.º {PAGO.numero}</strong></p>
          <p>A nombre de {PAGO.titular} · NIT {PAGO.nit}</p>
          <p className="mt-1.5 text-ink-2">Envía el comprobante a {PAGO.comprobante}. Si ya pagaste, ignora este mensaje: puede tardar un día en reflejarse.</p>
        </footer>
      </div>
    </main>
  )
}
