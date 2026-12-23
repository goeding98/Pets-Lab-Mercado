import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { prisma } from "@/lib/db"
import ClinicaForm from "../ClinicaForm"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import BranchManager from "@/components/BranchManager"
import PortalAccess from "./PortalAccess"
import ClinicLogoPicker from "@/components/ClinicLogoPicker"
import PlatformToggle from "./PlatformToggle"
import { can, canManageCredit, canSeeCartera } from "@/lib/permissions"
import CreditSummary from "./CreditSummary"
import ClinicBalancePanel, { type BalanceMoveRow } from "./ClinicBalancePanel"
import { KIND_LABEL } from "@/lib/clinicBalance"
import ApplyBalance from "../../cobros/ApplyBalance"
import { getReceivables } from "@/lib/receivables"
import { isInternalPortalEmail } from "@/lib/portalAccount"

export const metadata: Metadata = { title: "Editar clínica" }

export default async function EditarClinicaPage({ params }: { params: { id: string } }) {
  const clinic = await prisma.clinic.findUnique({
    where: { id: params.id },
    include: {
      branches: { orderBy: { createdAt: "asc" }, include: { _count: { select: { orders: true } } } },
      users: { where: { role: "CLINIC" }, select: { email: true }, take: 1 },
    },
  })
  if (!clinic) notFound()
  const { branches, users, ...clinicData } = clinic
  const session = await getServerSession(authOptions)
  // Cuentas antiguas sin correo entran con el nombre de la clínica
  // Saldo a favor (lib/clinicBalance.ts)
  const balanceMoves = await prisma.clinicBalanceMove.findMany({ where: { clinicId: clinic.id }, orderBy: { createdAt: "desc" }, take: 200 })
  const balance = Math.round(balanceMoves.length === 200
    ? ((await prisma.clinicBalanceMove.aggregate({ where: { clinicId: clinic.id }, _sum: { amount: true } }))._sum.amount ?? 0)
    : balanceMoves.reduce((t, m) => t + m.amount, 0))
  const moveRows: BalanceMoveRow[] = balanceMoves.map(m => ({
    id: m.id, kind: m.kind, label: KIND_LABEL[m.kind] ?? m.kind, amount: m.amount, method: m.method, note: m.note, orderId: m.orderId,
    by: m.createdByName, when: m.createdAt.toLocaleString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }),
  }))
  // Deuda, crédito y saldo a favor: no los ve el rol LABORATORIO
  const money = can(session?.user.role, "clientes.dinero")
  const owed = money && balance > 0 && !clinic.noCharge ? ((await getReceivables([clinic.id]))[0]?.total ?? 0) : 0
  const portalLogin = users[0] ? (isInternalPortalEmail(users[0].email) ? clinic.name : users[0].email) : null

  return (
    <div className="px-4 py-6 md:px-8 md:py-8 max-w-2xl">
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-1">
          <Link href="/clientes" className="font-mono text-[9px] tracking-[0.18em] text-ink-2 hover:text-ink uppercase">
            ← Clientes
          </Link>
        </div>
        <h1 className="font-serif text-[28px] font-medium tracking-[-0.02em] mt-1">{clinic.name}</h1>
        {(clinic.nit || clinic.contactName || clinic.phone) && (
          <p className="font-sans text-xs text-ink-2 mt-1">{[clinic.nit && `NIT ${clinic.nit}`, clinic.contactName, clinic.phone].filter(Boolean).join(" · ")}</p>
        )}
      </div>

      {money && !clinic.noCharge && (
        <section className="mb-8">
          <p className="font-mono text-[9px] tracking-[0.22em] text-salvia-700 uppercase mb-2">Crédito</p>
          <CreditSummary clinicId={clinic.id} clinicName={clinic.name}
            canCartera={canSeeCartera(session?.user.role, session?.user.email)}
            canManage={canManageCredit(session?.user.role, session?.user.email)} />
        </section>
      )}

      {money && !clinic.noCharge && (
        <section className="mb-8">
          <p className="font-mono text-[9px] tracking-[0.22em] text-salvia-700 uppercase mb-2">Saldo a favor</p>
          {can(session?.user.role, "pagos") && <ApplyBalance clinicId={clinic.id} favor={balance} owed={owed} />}
          <ClinicBalancePanel clinicId={clinic.id} balance={balance} moves={moveRows} canEdit={can(session?.user.role, "pagos")} />
        </section>
      )}

      <section className="mb-8">
        <p className="font-mono text-[9px] tracking-[0.22em] text-salvia-700 uppercase mb-2">Acceso al Portal Vet</p>
        <PortalAccess clinicId={clinic.id} login={portalLogin} canReset={can(session?.user.role, "clientes.editar")} />
      </section>

      {can(session?.user.role, "clientes.plataforma") && (
        <section className="mb-8">
          <p className="font-mono text-[9px] tracking-[0.22em] text-salvia-700 uppercase mb-2">Plataforma de promoción</p>
          <PlatformToggle
            clinicId={clinic.id}
            enabled={clinic.pickupsEnabled}
            by={clinic.pickupsEnabledBy}
            since={clinic.pickupsEnabledAt ? clinic.pickupsEnabledAt.toLocaleString("es-CO", { timeZone: "America/Bogota", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" }) : null}
          />
        </section>
      )}

      {can(session?.user.role, "clientes.logo") && (
        <section className="mb-8">
          <p className="font-mono text-[9px] tracking-[0.22em] text-salvia-700 uppercase mb-2">Logo para reportes</p>
          <ClinicLogoPicker
            mode="edit"
            clinicId={clinic.id}
            clinicName={clinic.name}
            initial={{ hasLogo: !!clinic.logoUrl, primary: clinic.brandPrimary, accent: clinic.brandAccent }}
          />
        </section>
      )}

      <section className="mb-8">
        <p className="font-mono text-[9px] tracking-[0.22em] text-salvia-700 uppercase mb-1">Sedes ({branches.length})</p>
        <p className="font-sans text-xs text-ink-2 mb-3">
          Misma cuenta y NIT, distinta dirección. Al registrar una muestra de esta clínica se elige la sede.
        </p>
        <BranchManager
          clinicId={clinic.id}
          branches={branches.map(b => ({
            id: b.id, name: b.name, address: b.address, neighborhood: b.neighborhood, city: b.city, phone: b.phone, orders: b._count.orders,
          }))}
        />
      </section>

      <p className="font-mono text-[9px] tracking-[0.22em] text-salvia-700 uppercase mb-3">Datos de la cuenta</p>
      <ClinicaForm clinic={clinicData} canSetNoCharge={session?.user.role === "ADMIN"} />
    </div>
  )
}
