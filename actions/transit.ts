"use server"
import { revalidatePath } from "next/cache"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { markPickedUp } from "@/lib/pickups"
import { canMarkArrival } from "@/lib/transit"

// "Llegó": la muestra en camino ya está en el laboratorio (solo Dr. Marcelo y Dra. Steffany, lib/transit.ts).
// Si es un pedido del Portal Vet que seguía SOLICITADA, queda RECIBIDA (igual que "Marcar muestra recibida").
export async function markArrived(orderId: string): Promise<{ error?: string }> {
  const session = await getServerSession(authOptions)
  if (!session || !canMarkArrival(session.user.email)) return { error: "Solo el Dr. Marcelo, la Dra. Steffany o Natalia marcan la llegada." }
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { status: true, arrivedAt: true, pickup: { select: { id: true, status: true } } },
  })
  if (!order) return { error: "La muestra no existe." }
  if (order.arrivedAt) return {}
  const name = session.user.name ?? "Laboratorio"
  await prisma.order.update({
    where: { id: orderId },
    data: { arrivedAt: new Date(), arrivedByName: name, ...(order.status === "SOLICITADA" ? { status: "RECIBIDA" } : {}) },
  })
  if (order.status === "SOLICITADA" && order.pickup?.status === "PENDIENTE") await markPickedUp(order.pickup.id, name)
  revalidatePath(`/muestras/${orderId}`)
  revalidatePath("/muestras")
  revalidatePath("/dashboard")
  return {}
}
