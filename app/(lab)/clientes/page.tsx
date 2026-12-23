import type { Metadata } from "next"
import Link from "next/link"
import { prisma } from "@/lib/db"
import { getClinicCredits, termLabel } from "@/lib/credit"
import { formatCOP } from "@/lib/payment"
import { clinicDebts, type ClinicDebt } from "@/lib/payWindow"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { can } from "@/lib/permissions"

// Busca sin tildes ni mayúsculas, y en el NIT sin puntos ni guiones
const norm = (v: string | null | undefined) => (v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
const digits = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "")

export const metadata: Metadata = { title: "Clientes" }

export default async function ClientesPage({ searchParams }: { searchParams: { q?: string } }) {
  const q = (searchParams.q ?? "").trim()
  const all = await prisma.clinic.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { orders: true } } },
  })
  const nq = norm(q), dq = digits(q)
  const clinics = q
    ? all.filter(c => [c.name, c.contactName, c.email].some(v => norm(v).includes(nq)) || (dq.length >= 3 && digits(c.nit).includes(dq)))
    : all
  // Deuda y crédito: no los ve el rol LABORATORIO (permiso clientes.dinero)
  const session = await getServerSession(authOptions)
  const money = can(session?.user.role, "clientes.dinero")
  // Crédito de cada cliente (lib/credit.ts): plazo, deuda y si está congelado
  const credits = money ? await getClinicCredits(clinics.map(c => c.id)) : new Map()
  // Contado: lo liberado sin pago que aún deben (ventana de 1 día, lib/payWindow.ts)
  const debts = money ? await clinicDebts(clinics.map(c => c.id)) : new Map()

  return (
    <div className="px-4 py-6 md:px-8 md:py-8 max-w-6xl">
      <div className="flex items-start justify-between mb-6">
        <div>
          <p className="font-mono text-[9px] tracking-[0.22em] text-salvia-700 uppercase">Administración</p>
          <h1 className="font-serif text-[28px] font-medium tracking-[-0.02em] mt-1">Clientes</h1>
        </div>
        <div className="flex items-center gap-3">
        <Link
          href="/clientes/mapa"
          className="border border-salvia-700 text-salvia-700 font-mono text-[10px] tracking-[0.22em] uppercase px-5 py-3 hover:bg-salvia-700 hover:text-bone transition-colors"
        >
          Mapa
        </Link>
        <Link
          href="/clientes/nueva"
          className="bg-salvia-700 text-bone font-mono text-[10px] tracking-[0.22em] uppercase px-5 py-3 hover:bg-salvia-800 transition-colors"
        >
          Nueva clínica +
        </Link>
        </div>
      </div>

      <form className="flex gap-2 mb-4" action="/clientes">
        <input name="q" defaultValue={q} autoFocus placeholder="Buscar por nombre, NIT, contacto o email…"
          className="flex-1 border border-black/20 bg-white px-3 py-2.5 font-sans text-sm focus:outline-none focus:border-salvia-700" />
        <button className="bg-salvia-700 text-bone font-mono text-[10px] tracking-[0.2em] uppercase px-5 hover:bg-salvia-800">Buscar</button>
        {q && <Link href="/clientes" className="self-center font-mono text-[9px] tracking-[0.15em] uppercase text-ink-2 hover:underline">Limpiar</Link>}
      </form>
      {q && <p className="font-sans text-xs text-ink-2 mb-2">{clinics.length} {clinics.length === 1 ? "cliente" : "clientes"} para “{q}”</p>}

      <div className="border border-black/10 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-salvia-50 border-b border-black/10">
              {["Nombre", "NIT", ...(money ? ["Crédito"] : []), "Contacto", "Email", "Dirección", "Órdenes", ""].map(h => (
                <th key={h} className="text-left px-4 py-2.5 font-mono text-[8px] tracking-[0.18em] uppercase text-salvia-700">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {clinics.map((clinic, i) => (
              <tr key={clinic.id} className={`border-b border-black/[0.06] ${i % 2 !== 0 ? "bg-black/[0.015]" : ""}`}>
                <td className="px-4 py-3 font-sans text-sm font-medium">
                  <Link href={`/clientes/${clinic.id}`} className="hover:text-salvia-700 hover:underline">{clinic.name}</Link>
                  {clinic.pickupsEnabled && (
                    <span className="block w-fit mt-1 font-mono text-[7px] tracking-[0.15em] uppercase bg-salvia-700 text-bone px-1.5 py-0.5">Plataforma activa</span>
                  )}
                </td>
                <td className="px-4 py-3 font-mono text-[11px] text-ink-2">{clinic.nit ?? "—"}</td>
                {money && <td className="px-4 py-3"><CreditBadge c={credits.get(clinic.id)} debt={debts.get(clinic.id)} /></td>}
                <td className="px-4 py-3 font-sans text-xs text-ink-2">
                  {clinic.contactName ?? "—"}
                  {clinic.phone && <span className="block">{clinic.phone}</span>}
                </td>
                <td className="px-4 py-3 font-mono text-[11px] text-ink-2">{clinic.email ?? "—"}</td>
                <td className="px-4 py-3 font-sans text-xs text-ink-2">
                  {clinic.address ?? "—"}
                  {(clinic.neighborhood || clinic.city) && (
                    <span className="block">{[clinic.neighborhood, clinic.city].filter(Boolean).join(", ")}</span>
                  )}
                </td>
                <td className="px-4 py-3 font-mono text-[11px] text-ink-2">{clinic._count.orders}</td>
                <td className="px-4 py-3">
                  <Link
                    href={`/clientes/${clinic.id}`}
                    className="font-mono text-[9px] tracking-[0.15em] text-salvia-700 hover:underline uppercase"
                  >
                    Ver ficha →
                  </Link>
                </td>
              </tr>
            ))}
            {clinics.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center font-sans text-xs text-ink-2">
                  {q ? `Ningún cliente coincide con “${q}”.` : "No hay clientes registrados."}{" "}
                  <Link href="/clientes/nueva" className="text-salvia-700 hover:underline">
                    Agregar el primero →
                  </Link>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

type Credit = Awaited<ReturnType<typeof getClinicCredits>> extends Map<string, infer C> ? C : never
// Estado del crédito en el listado: sin línea, al día (con lo que debe) o congelado por mora
function CreditBadge({ c, debt }: { c?: Credit; debt?: ClinicDebt }) {
  if (!c?.line?.active) {
    if (!debt) return <span className="font-mono text-[9px] text-ink-2">Contado</span>
    return (
      <span className="block min-w-[120px]">
        <span className={`inline-block font-mono text-[7px] tracking-[0.15em] uppercase px-1.5 py-0.5 ${debt.blocked ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-900"}`}>
          {debt.blocked ? "Retenido · debe" : "Debe de hoy"}
        </span>
        <span className="block font-sans text-[11px] text-ink-2 mt-0.5">{formatCOP(debt.total)} sin pagar</span>
      </span>
    )
  }
  const cls = c.inMora ? "bg-red-100 text-red-800" : "bg-azul-100 text-azul-800"
  return (
    <span className="block min-w-[120px]">
      <span className={`inline-block font-mono text-[7px] tracking-[0.15em] uppercase px-1.5 py-0.5 ${cls}`}>
        {c.inMora ? "Congelado · en mora" : `Crédito ${termLabel(c.line.termDays)}`}
      </span>
      <span className="block font-sans text-[11px] text-ink-2 mt-0.5">Debe {formatCOP(c.used)} de {formatCOP(c.line.limit)}</span>
    </span>
  )
}
