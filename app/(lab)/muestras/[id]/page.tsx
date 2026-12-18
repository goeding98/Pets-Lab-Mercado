import type { Metadata } from "next"
import { notFound } from "next/navigation"
import Link from "next/link"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { can, canChangeExam } from "@/lib/permissions"
import ExamResultForm from "./ExamResultForm"
import { isOrinaSection } from "@/lib/orina"
import { getOrinaConfig } from "@/lib/settings"
import UpdateStatusButton from "./UpdateStatusButton"
import PaymentModule from "./PaymentModule"
import { clinicBalance } from "@/lib/clinicBalance"
import { orderPayment } from "@/lib/payment"
import { catalogWhere } from "@/lib/catalog"
import { isCoproPhotoRole } from "@/lib/coprologico"
import { applyAgeRanges } from "@/lib/ageRanges"
import { AddExam, ExamChanger } from "./ExamChanger"
import OrderInfoEditor from "./OrderInfoEditor"
import WhatsAppButton from "./WhatsAppButton"
import ExamTabs from "./ExamTabs"
import A15Import from "./A15Import"
import PartsReport from "./PartsReport"
import { examParts, sectionPart } from "@/lib/reportParts"
import { a15KeyOf, isA15Excluded } from "@/lib/a15"
import { a15ParamOptions, getA15Techs } from "@/lib/a15Map"
import DeleteOrderButton from "./DeleteOrderButton"
import ArrivedButton from "./ArrivedButton"
import DebtBanner from "@/components/DebtBanner"
import { canReleaseUnpaid, clinicDebt } from "@/lib/payWindow"
import { dayKey } from "@/lib/credit"
import { canMarkArrival, isInTransit, URGENTE_MIN } from "@/lib/transit"
import { TrackOpenSample } from "@/components/OpenSamplesBar"
import { headers } from "next/headers"
import { makeShareToken } from "@/lib/shareLink"
import { formatCOP } from "@/lib/payment"
import { formatDateTime } from "@/lib/dates"
import { dueDateOf, getClinicCredit } from "@/lib/credit"

export const metadata: Metadata = { title: "Detalle de muestra" }

export default async function MuestraDetailPage({ params }: { params: { id: string } }) {
  const order = await prisma.order.findUnique({
    where: { id: params.id },
    include: {
      clinic: true,
      branch: true,
      processedBy: true,
      pickup: { select: { status: true, pickedAt: true, pickedByName: true } },
      exams: {
        // Orden fijo: sin esto Postgres devuelve primero o al final el examen recién actualizado
        // y las tarjetas cambian de lugar al guardar (parece que "se borra" lo digitado).
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        include: {
          template: {
            include: {
              sections: {
                orderBy: { order: "asc" },
                include: {
                  fields: { orderBy: { order: "asc" } },
                },
              },
            },
          },
          results: true,
          photos: { orderBy: { createdAt: "asc" }, select: { id: true, name: true, role: true } },
        },
      },
    },
  })

  if (!order) notFound()
  // Cachorros: el hemograma (también el de los perfiles) usa los rangos de su edad (lib/ageRanges.ts)
  const age = await applyAgeRanges(order.exams, order.age)
  order.exams = age.exams

  const session = await getServerSession(authOptions)
  const canEdit = can(session?.user.role, "resultados.editar")
  // Línea de crédito del cliente (/credito) y si está en mora: una orden a crédito se libera sin pago si está al día
  const credit = order.clinicId && !order.clinic?.noCharge ? await getClinicCredit(order.clinicId) : null
  const payment = orderPayment(order.exams, order.clinic?.noCharge ?? false, { onCredit: order.creditDays != null, inMora: !!credit?.inMora, releasedUnpaid: !!order.releasedUnpaidAt })
  const creditInfo = {
    line: credit?.line?.active ? { termDays: credit.line.termDays, limit: credit.line.limit, used: credit.used } : null,
    inMora: !!credit?.inMora,
    days: order.creditDays,
    due: dueDateOf(order),
  }
  // Corregir exámenes de la muestra (personal): catálogo disponible para la clínica de la orden
  const canChangeExams = can(session?.user.role, "muestras.crear")
  // Cambiar/quitar un examen (también ya completado) con su precio: solo EXAM_CHANGE_EMAILS
  const canSwapExams = canChangeExam(session?.user.role, session?.user.email)
  // Botón del equipo de química A15: si algún examen tiene parámetros que mide el equipo
  // Homologación vigente del A15 (lib/a15Map.ts: lista base + cambios guardados en /a15)
  const a15Techs = canEdit ? await getA15Techs() : []
  const a15Keys = new Set(a15Techs.flatMap(t => (t.key ? [t.key] : [])))
  const hasA15 = canEdit && order.exams.some(e => !isA15Excluded(e.template.name) && e.template.sections.some(s => !isA15Excluded(s.name) && s.fields.some(f => a15Keys.has(a15KeyOf(f.key) ?? ""))))
  const a15Params = hasA15 ? await a15ParamOptions() : []
  const catalog = canChangeExams || canSwapExams
    ? await prisma.examTemplate.findMany({
        where: catalogWhere(order.clinicId),
        orderBy: [{ area: "asc" }, { name: "asc" }],
        select: { id: true, name: true, area: true, price: true, isCustom: true },
      })
    : []
  // Enviar por WhatsApp: enlace firmado al PDF (sin sesión) + número de la sede o de la clínica
  const host = headers().get("host") ?? "www.petslab.com.co"
  const base = `${host.startsWith("localhost") ? "http" : "https"}://${host}`
  const wa = {
    phone: order.branch?.phone || order.clinic?.phone || null,
    clinicId: order.clinicId,
    branchId: order.branchId,
    canSavePhone: can(session?.user.role, "clientes.editar"),
    greetingName: order.requestingVet || order.clinic?.contactName || order.clinic?.name || null,
    patientName: order.patientName,
    orderNumber: order.orderNumber,
    blockedReason: payment.released ? undefined : `Resultado retenido: pendiente de pago (${formatCOP(payment.balance)})`,
  }
  const clinicOptions = canChangeExams
    ? await prisma.clinic.findMany({
        orderBy: { name: "asc" },
        select: { id: true, name: true, branches: { orderBy: { createdAt: "asc" }, select: { id: true, name: true, address: true } } },
      })
    : []

  // Parcial de Orina: valores de referencia (configurables) y reactivos con lote del inventario
  const hasOrina = order.exams.some(e => e.template.sections.some(s => isOrinaSection(s.name)))
  const [orinaConfig, reagentItems] = hasOrina
    ? await Promise.all([
        getOrinaConfig(),
        prisma.inventoryItem.findMany({ where: { lot: { not: null }, expiresAt: { not: null } }, orderBy: { name: "asc" } }),
      ])
    : [undefined, []]
  const reagents = reagentItems.map(r => ({
    id: r.id, nombre: r.name, marca: r.brand ?? "", lote: r.lot ?? "", vence: r.expiresAt!.toISOString().slice(0, 10),
  }))

  // Deuda del cliente liberada sin pago (ventana de 1 día, lib/payWindow.ts)
  const debt = order.creditDays == null && !order.clinic?.noCharge ? await clinicDebt(order.clinicId) : null
  // Saldo a favor del cliente y lo que ya se usó en esta muestra (lib/clinicBalance.ts)
  const [balanceAvailable, balanceUsed] = order.clinicId && !order.clinic?.noCharge
    ? await Promise.all([
        clinicBalance(order.clinicId),
        prisma.clinicBalanceMove.aggregate({ where: { orderId: order.id, kind: "USO" }, _sum: { amount: true } }).then(r => -Math.round(r._sum.amount ?? 0)),
      ])
    : [0, 0]

  // En camino: el mensajero la tiene y no ha llegado al lab (lib/transit.ts)
  const camino = isInTransit(order)
  const caminoDesde = order.inTransit ? order.createdAt : (order.pickup?.pickedAt ?? order.createdAt)
  const caminoMin = Math.floor((Date.now() - caminoDesde.getTime()) / 60000)
  const caminoPor = order.inTransit ? order.processedBy?.name : order.pickup?.pickedByName

  return (
    <div className="px-4 py-6 md:px-8 md:py-8 max-w-4xl">
      {debt && <div className="mb-5"><DebtBanner debt={debt} clinicName={order.clinic?.name ?? "El cliente"} excludeId={order.id} /></div>}
      {camino && (
        <div className={`mb-5 flex flex-wrap items-center gap-3 px-4 py-3 text-white ${caminoMin >= URGENTE_MIN ? "bg-red-700" : "bg-red-600"}`}>
          <p className="flex-1 font-sans text-[13px]">
            <strong>{caminoMin >= URGENTE_MIN ? "URGENTE · " : ""}Muestra en camino</strong>
            {caminoPor ? ` · la lleva ${caminoPor}` : ""} · desde las {formatDateTime(caminoDesde)}
            {" "}({caminoMin < 60 ? `${caminoMin} min` : `${Math.floor(caminoMin / 60)} h ${caminoMin % 60} min`}). Aún no ha llegado al laboratorio.
          </p>
          {canMarkArrival(session?.user.email) && <ArrivedButton orderId={order.id} />}
        </div>
      )}
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between mb-6 gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <Link href="/muestras" className="font-mono text-[9px] tracking-[0.18em] text-ink-2 hover:text-ink uppercase">
              ← Muestras
            </Link>
            <span className="text-black/20">/</span>
            <span className="font-mono text-[9px] tracking-[0.18em] text-salvia-700 uppercase">{order.orderNumber}</span>
            {order.source === "PORTAL" && (
              <span className="font-mono text-[8px] tracking-[0.18em] uppercase bg-amber-100 text-amber-900 px-2 py-0.5">
                {order.status === "SOLICITADA" ? "Solicitada por la clínica · muestra sin recibir" : "Solicitada desde Portal Vet"}
              </span>
            )}
          </div>
          <h1 className="font-serif text-[28px] font-medium tracking-[-0.02em]">
            {order.patientName}
            <span className="font-sans text-base font-normal text-ink-2 ml-2">({order.species})</span>
          </h1>
          <div className="flex gap-4 mt-1 font-mono text-[9px] tracking-[0.15em] text-ink-2 uppercase">
            {order.breed && <span>{order.breed}</span>}
            {order.age && <span>{order.age}</span>}
            {order.sex && <span>{order.sex === "M" ? "Macho" : "Hembra"}</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          {canChangeExams && (
            <OrderInfoEditor
              orderId={order.id}
              clinics={clinicOptions}
              initial={{
                patientName: order.patientName, species: order.species, breed: order.breed ?? "", age: order.age ?? "",
                sex: order.sex ?? "", ownerName: order.ownerName ?? "", requestingVet: order.requestingVet ?? "",
                clinicId: order.clinicId ?? "", branchId: order.branchId ?? "",
              }}
            />
          )}
          {can(session?.user.role, "muestras.eliminar") && (
            <DeleteOrderButton
              orderId={order.id}
              orderNumber={order.orderNumber}
              patientName={order.patientName}
              summary={`${order.exams.length} ${order.exams.length === 1 ? "examen" : "exámenes"}: ${order.exams.map(e => e.template.name).join(", ")} · ${order.exams.filter(e => e.status === "COMPLETADO").length} completados · Total ${formatCOP(payment.total)}, pagado ${formatCOP(payment.paid)}`}
            />
          )}
          {canEdit && <UpdateStatusButton orderId={order.id} currentStatus={order.status} />}
          {order.status === "COMPLETADA" && (
            <a
              href={`/api/pdf/${order.id}`}
              target="_blank"
              className="bg-ink text-bone font-mono text-[10px] tracking-[0.18em] uppercase px-4 py-2.5 hover:bg-ink/80 transition-colors"
            >
              PDF →
            </a>
          )}
          {order.status === "COMPLETADA" && (
            <WhatsAppButton {...wa} shareUrl={`${base}/r/${makeShareToken({ kind: "o", id: order.id })}`} what="los resultados" />
          )}
        </div>
      </div>

      {age.note && (
        <p className="font-sans text-xs text-azul-800 bg-azul-50 border border-azul-200 px-3 py-2 mb-4">
          <strong>Rangos ajustados a la edad:</strong> {age.note}. Se aplican al hemograma de esta muestra (también dentro de perfiles) y al PDF.
        </p>
      )}

      {/* Info cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8">
        {[
          { label: "Clínica", value: order.clinic ? (order.branch ? `${order.clinic.name} · Sede ${order.branch.name}` : order.clinic.name) : "—" },
          { label: "Veterinario", value: order.requestingVet ?? "—" },
          { label: "Dueño", value: order.ownerName ?? "—" },
          { label: "Fecha y hora", value: formatDateTime(order.createdAt) },
        ].map(({ label, value }) => (
          <div key={label} className="bg-salvia-50 border border-black/[0.06] p-4">
            <p className="font-mono text-[8px] tracking-[0.2em] text-salvia-700 uppercase mb-1">{label}</p>
            <p className="font-sans text-sm text-ink">{value}</p>
          </div>
        ))}
      </div>

      <PaymentModule
        orderId={order.id}
        payment={payment}
        hasResults={order.exams.some(e => e.status === "COMPLETADO")}
        canMark={can(session?.user.role, "pagos")}
        clinicName={order.clinic?.name ?? null}
        credit={creditInfo}
        balance={{ available: balanceAvailable, usedHere: balanceUsed, clinicId: order.clinicId }}
        window={{
          canRelease: canReleaseUnpaid(session?.user.role),
          released: order.releasedUnpaidAt ? { by: order.releasedUnpaidBy ?? "—", day: dayKey(order.releasedUnpaidAt) } : null,
          debt: debt ? { total: debt.total, since: debt.since, blocked: debt.blocked, count: debt.orders.length } : null,
        }}
      />

      {order.notes && (
        <div className="bg-azul-50 border border-azul-200 px-4 py-3 mb-8">
          <p className="font-mono text-[8px] tracking-[0.2em] text-azul-700 uppercase mb-1">Observaciones</p>
          <p className="font-sans text-sm text-ink whitespace-pre-line">{order.notes}</p>
        </div>
      )}

      {/* Exams */}
      <div className="space-y-6">
        <TrackOpenSample id={order.id} orderNumber={order.orderNumber} patientName={order.patientName} />
        {hasA15 && <A15Import techs={a15Techs.map(({ name, key, label, gPerL, max }) => ({ name, key, label, gPerL, max }))} params={a15Params} />}
        <ExamTabs
          orderId={order.id}
          tabs={order.exams.map(e => ({
            id: e.id,
            name: e.template.name,
            status: e.status,
            hasDraft: e.status !== "COMPLETADO" && (e.results.length > 0 || e.structured != null),
          }))}
        >
        {order.exams.map(exam => (
          <div key={`${exam.id}-${exam.templateId}`}>
            {canSwapExams && (
              <ExamChanger
                completed={exam.status === "COMPLETADO"}
                byPdf={!!exam.uploadedPdfPath}
                examId={exam.id}
                templateId={exam.templateId}
                templateName={exam.template.name}
                currentPrice={exam.price}
                options={catalog}
                canRemove={order.exams.length > 1 && exam.status === "PENDIENTE" && !exam.uploadedPdfPath}
              />
            )}
            {/* PDF y WhatsApp solo de este examen (ej. enviar el hemograma aunque el coprológico siga pendiente) */}
            {exam.status === "COMPLETADO" && (
              <div className="flex flex-wrap items-center justify-end gap-2 mb-1.5">
                <span className="font-mono text-[8px] tracking-[0.15em] uppercase text-ink-2 mr-1">Solo este examen:</span>
                <a
                  href={`/api/pdf/exam/${exam.id}`}
                  target="_blank"
                  className="bg-ink text-bone font-mono text-[9px] tracking-[0.18em] uppercase px-3 py-1.5 hover:bg-ink/80 transition-colors"
                >
                  {exam.uploadedPdfPath ? "PDF adjunto →" : "PDF →"}
                </a>
                <WhatsAppButton
                  {...wa}
                  small
                  shareUrl={`${base}/r/${makeShareToken({ kind: "e", id: exam.id })}`}
                  what={`el resultado de ${exam.template.name}`}
                />
              </div>
            )}
            {/* Perfiles: PDF / WhatsApp solo de algunas partes (Hemograma, Coprológico…) con lo guardado */}
            {(() => {
              const parts = examParts(exam.template)
              if (parts.length === 0) return null
              const partOfField = new Map(exam.template.sections.flatMap(s => s.fields.map(f => [f.id, sectionPart(s.name)] as const)))
              const withData = new Set(exam.results.filter(r => r.value.trim()).map(r => partOfField.get(r.fieldId)).filter((p): p is string => !!p))
              const st = (exam.structured ?? {}) as Record<string, unknown>
              if (st.copro || st.coproscopico) withData.add("Coprológico")
              if (st.orina) withData.add("Orina")
              return <PartsReport examId={exam.id} parts={parts} withData={parts.filter(p => withData.has(p))} wa={wa} />
            })()}
            <ExamResultForm
              exam={{
                ...exam,
                photos: exam.photos.filter(p => !p.role),
                macroPhotos: Object.fromEntries(exam.photos.filter(p => isCoproPhotoRole(p.role)).map(p => [p.role!, { id: p.id }])),
              }}
              species={order.species}
              readOnly={!canEdit}
              released={payment.released}
              balance={payment.balance}
              orinaConfig={orinaConfig}
              reagents={reagents}
            />
          </div>
        ))}
        </ExamTabs>
        {canChangeExams && <AddExam orderId={order.id} options={catalog} />}
      </div>
    </div>
  )
}
