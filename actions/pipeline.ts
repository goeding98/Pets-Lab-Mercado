"use server"
import { revalidatePath } from "next/cache"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { canSeePipeline } from "@/lib/permissions"
import { CHANNELS, SOURCES, STAGES } from "@/lib/pipeline"

export type LeadInput = {
  name: string; city: string; address: string; contactName: string; contactRole: string; phone: string; email: string
  stage: string; examsPerMonth: string; monthlyValue: string; currentLab: string; leadSource: string
  lastContactDate: string; lastContactChannel: string; lastContactDetail: string; nextAction: string; nextActionDate: string; comments: string
}

const t = (s: string) => s.trim() || null
const num = (s: string) => {
  const n = Number(s.replace(/[^\d]/g, ""))
  return s.trim() && Number.isFinite(n) ? n : null
}
const date = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null)

async function guard() {
  const session = await getServerSession(authOptions)
  if (!canSeePipeline(session?.user.role)) throw new Error("No autorizado")
  return session!
}

// Crea (id null) o actualiza una fila del pipeline. Devuelve { error } en vez de lanzar.
export async function saveLead(id: string | null, input: LeadInput): Promise<{ error?: string; id?: string }> {
  try {
    const session = await guard()
    if (!input.name.trim()) return { error: "Escribe el nombre de la clínica." }
    if (input.stage && !STAGES.some(s => s.name === input.stage)) return { error: "Etapa inválida." }
    if (input.leadSource && !(SOURCES as readonly string[]).includes(input.leadSource)) return { error: "Origen inválido." }
    if (input.lastContactChannel && !(CHANNELS as readonly string[]).includes(input.lastContactChannel)) return { error: "Canal inválido." }
    const data = {
      name: input.name.trim(), city: t(input.city), address: t(input.address), contactName: t(input.contactName), contactRole: t(input.contactRole),
      phone: t(input.phone), email: t(input.email), stage: t(input.stage), examsPerMonth: num(input.examsPerMonth), monthlyValue: num(input.monthlyValue),
      currentLab: t(input.currentLab), leadSource: t(input.leadSource), lastContactDate: date(input.lastContactDate),
      lastContactChannel: t(input.lastContactChannel), lastContactDetail: t(input.lastContactDetail), nextAction: t(input.nextAction),
      nextActionDate: date(input.nextActionDate), comments: t(input.comments), updatedByName: session.user.name ?? "—",
    }
    const row = id ? await prisma.pipelineLead.update({ where: { id }, data }) : await prisma.pipelineLead.create({ data })
    revalidatePath("/pipeline")
    return { id: row.id }
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." }
  }
}

// Solo prospectos: la fila de un cliente actual (con clínica) no se borra, se marca la etapa
export async function deleteLead(id: string): Promise<{ error?: string }> {
  try {
    await guard()
    const lead = await prisma.pipelineLead.findUnique({ where: { id }, select: { clinicId: true } })
    if (!lead) return {}
    if (lead.clinicId) return { error: "Es un cliente actual: no se borra. Cambia su etapa (ej. 8. Perdido)." }
    await prisma.pipelineLead.delete({ where: { id } })
    revalidatePath("/pipeline")
    return {}
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo eliminar." }
  }
}
