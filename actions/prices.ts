"use server"
import { revalidatePath } from "next/cache"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { canEditPrices } from "@/lib/permissions"

// Cambia el precio de lista (ExamTemplate.price) de uno o varios exámenes y deja cada cambio en ExamPriceChange.
// Solo afecta órdenes NUEVAS (lib/orders.ts: examsWithListPrice copia el precio al crear); las registradas no cambian.
export async function setExamPrices(changes: { id: string; price: number | null }[]): Promise<{ error?: string; changed?: number }> {
  try {
    const session = await getServerSession(authOptions)
    if (!canEditPrices(session?.user.role, session?.user.email)) return { error: "No autorizado" }
    if (changes.length === 0) return { changed: 0 }
    for (const c of changes) {
      if (c.price !== null && (!Number.isFinite(c.price) || c.price < 0 || c.price > 100_000_000)) return { error: "Revisa los precios: deben ser números entre 0 y 100.000.000." }
    }
    const current = await prisma.examTemplate.findMany({ where: { id: { in: changes.map(c => c.id) } }, select: { id: true, name: true, price: true } })
    const by = session!.user.name ?? session!.user.email ?? "—"
    const real = changes
      .map(c => ({ ...c, price: c.price === null ? null : Math.round(c.price), t: current.find(x => x.id === c.id) }))
      .filter(c => c.t && c.t.price !== c.price)
    if (real.length === 0) return { changed: 0 }
    await prisma.$transaction([
      ...real.map(c => prisma.examTemplate.update({ where: { id: c.id }, data: { price: c.price } })),
      prisma.examPriceChange.createMany({
        data: real.map(c => ({ templateId: c.id, templateName: c.t!.name, oldPrice: c.t!.price, newPrice: c.price, byName: by })),
      }),
    ])
    for (const p of ["/precios", "/servicios", "/muestras/nueva", "/promociones", "/personalizados", "/portal-vet/nueva"]) revalidatePath(p)
    return { changed: real.length }
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." }
  }
}
