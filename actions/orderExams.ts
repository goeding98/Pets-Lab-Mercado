"use server"
import { revalidatePath } from "next/cache"
import { Prisma } from "@prisma/client"
import { getServerSession } from "next-auth"
import { del } from "@vercel/blob"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { can, canChangeExam } from "@/lib/permissions"
import { computeNetPrice } from "@/lib/billing"
import { consumeInventoryForExam, restoreInventoryForExam } from "@/lib/inventory"
import { formatCOP } from "@/lib/payment"
import { assertOrderableTemplates } from "@/lib/catalog"
import { discountsFor, priceFields } from "@/lib/discounts"

// Corregir los exámenes de una muestra (ej. la clínica pidió un perfil y el lab terminó haciendo otro).
// Cambiar o quitar: solo lib/permissions.ts: EXAM_CHANGE_EMAILS, también con el examen ya completado (ver changeOrderExam).
// Agregar: todo el personal que registra muestras.
// El precio pasa a ser el de lista del examen nuevo, con el descuento del cliente vigente en la fecha de la orden
// (lib/discounts.ts; si no hay, descuento en 0); lo ya pagado se conserva y el
// módulo de pago muestra el saldo. Cada cambio queda anotado en las observaciones de la orden.

async function requireStaff() {
  const session = await getServerSession(authOptions)
  if (!session || !can(session.user.role, "muestras.crear")) throw new Error("No autorizado")
  return session
}

async function requireExamChanger() {
  const session = await getServerSession(authOptions)
  if (!session || !canChangeExam(session.user.role, session.user.email)) throw new Error("Solo Michel, Guillermo, la Dra. Steffany y Natalia pueden cambiar o quitar exámenes.")
  return session
}

const today = () => new Date().toLocaleDateString("es-CO", { timeZone: "America/Bogota" })
const withLog = (notes: string | null, line: string) => (notes ? `${notes}\n${line}` : line)

async function listPrice(templateId: string, order: { clinicId: string | null; createdAt: Date }) {
  const t = await prisma.examTemplate.findUniqueOrThrow({ where: { id: templateId }, select: { name: true, price: true } })
  const pct = await discountsFor(order.clinicId, [templateId], order.createdAt)
  return { name: t.name, fields: priceFields(t.price ?? 0, pct.get(templateId)) }
}

// La orden queda completa solo si todos sus exámenes lo están
async function syncOrderStatus(orderId: string) {
  const exams = await prisma.orderExam.findMany({ where: { orderId }, select: { status: true } })
  const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true } })
  const allDone = exams.length > 0 && exams.every(e => e.status === "COMPLETADO")
  if (allDone && order.status !== "COMPLETADA") await prisma.order.update({ where: { id: orderId }, data: { status: "COMPLETADA" } })
  if (!allDone && order.status === "COMPLETADA") await prisma.order.update({ where: { id: orderId }, data: { status: "EN_PROCESO" } })
}

function revalidate(orderId: string) {
  revalidatePath(`/muestras/${orderId}`)
  revalidatePath("/muestras")
  revalidatePath("/caja")
  revalidatePath("/portal-vet/dashboard")
}

// Cambia el examen por otro en el mismo registro (conserva comentarios, fotos y PDF subido):
// - Precio = el de lista del nuevo con el descuento del cliente vigente en la fecha de la orden. Lo pagado se conserva; si
//   queda pagado de más (el nuevo es más barato), lo que sobra pasa al saldo a favor del cliente (lib/clinicBalance.ts).
// - Resultados capturados: se pasan a los campos del nuevo examen con el mismo key (ej. hemograma completo → simple); los
//   demás se descartan. Lo estructurado (coprológico, orina) se conserva.
// - Si estaba completado con resultados capturados vuelve a PENDIENTE (lo pasado queda como borrador para revisar y
//   Guardar) y se devuelve el inventario del examen anterior. Si estaba resuelto con un PDF subido sigue completado y el
//   inventario se cambia por la receta del nuevo.
export async function changeOrderExam(orderExamId: string, templateId: string): Promise<{ error?: string; warning?: string }> {
  try {
    const session = await requireExamChanger()
    const exam = await prisma.orderExam.findUnique({
      where: { id: orderExamId },
      include: {
        template: { select: { name: true } },
        results: { include: { field: { select: { key: true } } } },
        order: { select: { id: true, clinicId: true, notes: true, createdAt: true, invoiceNumber: true, orderNumber: true } },
      },
    })
    if (!exam) return { error: "Examen no encontrado" }
    if (exam.templateId === templateId) return {}
    await assertOrderableTemplates([templateId], exam.order.clinicId)
    const next = await listPrice(templateId, exam.order)
    const newFields = await prisma.examField.findMany({ where: { section: { templateId } }, select: { id: true, key: true } })
    const byKey = new Map(newFields.filter(f => f.key).map(f => [f.key!, f.id]))
    const carried = exam.results.flatMap(r => {
      const fieldId = r.field.key ? byKey.get(r.field.key) : undefined
      return fieldId ? [{ orderExamId, fieldId, value: r.value, flagged: r.flagged }] : []
    })
    const done = exam.status === "COMPLETADO"
    const byPdf = done && !!exam.uploadedPdfPath
    const net = computeNetPrice(next.fields.price, next.fields.discountType, next.fields.discountValue)
    const extra = Math.round(exam.amountPaid - net)
    const toBalance = extra > 0 && exam.order.clinicId ? extra : 0
    const by = session.user.name ?? "—"
    const log = [
      `[${today()}] Examen cambiado: ${exam.template.name} → ${next.name} (por ${by}). Precio ${formatCOP(exam.price)} → ${formatCOP(next.fields.price)}.`,
      done && !byPdf ? ` Tenía resultado: vuelve a pendiente para revisar y guardar.` : "",
      toBalance ? ` Pagado de más ${formatCOP(toBalance)}: pasa al saldo a favor del cliente.` : "",
    ].join("")

    await prisma.$transaction(async tx => {
      if (done) await restoreInventoryForExam(tx, orderExamId)
      await tx.examResult.deleteMany({ where: { orderExamId } })
      if (carried.length) await tx.examResult.createMany({ data: carried })
      await tx.orderExam.update({
        where: { id: orderExamId },
        data: {
          templateId, ...next.fields,
          ...(toBalance ? { amountPaid: exam.amountPaid - toBalance } : {}),
          ...(done && !byPdf ? { status: "PENDIENTE", completedAt: null } : {}),
        },
      })
      if (byPdf) await consumeInventoryForExam(tx, orderExamId, templateId)
      if (toBalance) {
        await tx.clinicBalanceMove.create({
          data: { clinicId: exam.order.clinicId!, amount: toBalance, kind: "ABONO", method: exam.paymentMethod, createdByName: by,
            note: `Muestra ${exam.order.orderNumber}: pagado de más al cambiar ${exam.template.name} por ${next.name}` },
        })
      }
      await tx.order.update({ where: { id: exam.order.id }, data: { notes: withLog(exam.order.notes, log) } })
    })
    await syncOrderStatus(exam.order.id)
    revalidate(exam.order.id)
    if (exam.order.clinicId) revalidatePath(`/clientes/${exam.order.clinicId}`)
    revalidatePath("/cobros")
    const warnings = [
      done && !byPdf ? "El examen volvió a pendiente: revisa los resultados y dale Guardar." : "",
      toBalance ? `Quedaron ${formatCOP(toBalance)} pagados de más: pasaron al saldo a favor del cliente.` : "",
      exam.order.invoiceNumber ? `Ojo: la muestra ya está facturada (${exam.order.invoiceNumber}); el cambio de precio hay que ajustarlo en Siigo.` : "",
    ].filter(Boolean)
    return warnings.length ? { warning: warnings.join(" ") } : {}
  } catch (e) {
    return { error: (e as Error).message }
  }
}

export async function addOrderExam(orderId: string, templateId: string): Promise<{ error?: string }> {
  const session = await requireStaff()
  try {
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, select: { clinicId: true, notes: true, createdAt: true } })
    await assertOrderableTemplates([templateId], order.clinicId)
    const next = await listPrice(templateId, order)
    await prisma.$transaction([
      prisma.orderExam.create({ data: { orderId, templateId, ...next.fields } }),
      prisma.order.update({
        where: { id: orderId },
        data: { notes: withLog(order.notes, `[${today()}] Examen agregado: ${next.name} (por ${session.user.name})`) },
      }),
    ])
    await syncOrderStatus(orderId)
    revalidate(orderId)
    return {}
  } catch (e) {
    return { error: (e as Error).message }
  }
}

// Quitar un examen de la muestra (solo EXAM_CHANGE_EMAILS), también ya completado: se borran sus resultados, fotos y PDF,
// se devuelve su inventario y, si estaba pagado, lo pagado pasa al saldo a favor del cliente. Debe quedar otro examen
// (para quitar todo se elimina la muestra).
export async function removeOrderExam(orderExamId: string): Promise<{ error?: string; warning?: string }> {
  try {
    const session = await requireExamChanger()
    const exam = await prisma.orderExam.findUnique({
      where: { id: orderExamId },
      include: {
        template: { select: { name: true } },
        order: { select: { id: true, clinicId: true, notes: true, orderNumber: true, invoiceNumber: true } },
      },
    })
    if (!exam) return { error: "Examen no encontrado" }
    const count = await prisma.orderExam.count({ where: { orderId: exam.order.id } })
    if (count <= 1) return { error: "Es el único examen de la muestra: cámbialo por otro o elimina la muestra." }
    const photos = await prisma.examPhoto.findMany({ where: { orderExamId }, select: { url: true } })
    const paid = Math.round(exam.amountPaid)
    const toBalance = paid > 0 && exam.order.clinicId ? paid : 0
    const by = session.user.name ?? "—"
    await prisma.$transaction(async tx => {
      if (exam.status === "COMPLETADO") await restoreInventoryForExam(tx, orderExamId)
      await tx.orderExam.delete({ where: { id: orderExamId } })
      // Lo que se pagó con saldo a favor en este examen vuelve achicando ese USO (así no se devuelve dos veces si luego
      // se quita el pago de la muestra); el resto de lo pagado entra como abono nuevo
      let fromUses = 0
      const uses = await tx.clinicBalanceMove.findMany({ where: { orderId: exam.order.id, kind: "USO" } })
      for (const u of uses) {
        const allocs = (u.allocations as { examId: string; amount: number }[] | null) ?? []
        const mine = allocs.filter(x => x.examId === orderExamId).reduce((t, x) => t + x.amount, 0)
        if (!mine) continue
        fromUses += mine
        const rest = allocs.filter(x => x.examId !== orderExamId)
        if (rest.length === 0) await tx.clinicBalanceMove.delete({ where: { id: u.id } })
        else await tx.clinicBalanceMove.update({ where: { id: u.id }, data: { amount: u.amount + mine, allocations: rest } })
      }
      const newAbono = toBalance - Math.min(fromUses, toBalance)
      if (newAbono > 0) {
        await tx.clinicBalanceMove.create({
          data: { clinicId: exam.order.clinicId!, amount: newAbono, kind: "ABONO", method: exam.paymentMethod, createdByName: by,
            note: `Muestra ${exam.order.orderNumber}: pagado de ${exam.template.name}, que se quitó de la muestra` },
        })
      }
      await tx.order.update({
        where: { id: exam.order.id },
        data: { notes: withLog(exam.order.notes, `[${today()}] Examen quitado: ${exam.template.name}${exam.status === "COMPLETADO" ? " (ya tenía resultado)" : ""} (por ${by})${toBalance ? `. Lo pagado (${formatCOP(toBalance)}) pasa al saldo a favor.` : ""}`) },
      })
    })
    await Promise.all([
      ...photos.map(p => del(p.url).catch(() => {})),
      ...(exam.uploadedPdfPath?.startsWith("http") ? [del(exam.uploadedPdfPath).catch(() => {})] : []),
    ])
    await syncOrderStatus(exam.order.id)
    revalidate(exam.order.id)
    if (exam.order.clinicId) revalidatePath(`/clientes/${exam.order.clinicId}`)
    const warnings = [
      toBalance ? `Lo pagado de ese examen (${formatCOP(toBalance)}) pasó al saldo a favor del cliente.` : "",
      exam.order.invoiceNumber ? `Ojo: la muestra ya está facturada (${exam.order.invoiceNumber}); hay que ajustar la factura en Siigo.` : "",
    ].filter(Boolean)
    return warnings.length ? { warning: warnings.join(" ") } : {}
  } catch (e) {
    return { error: (e as Error).message }
  }
}
