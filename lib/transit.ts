import { prisma } from "@/lib/db"
import { can } from "@/lib/permissions"

// Muestras "en camino" al laboratorio (pedido del Dr. Marcelo): el mensajero ya la tiene pero el lab no la ha recibido.
//  - Registradas por un mensajero (Order.inTransit, lib/createLabOrder.ts) sin arrivedAt.
//  - Pedidos del Portal Vet ya recogidos (Pickup RECOGIDA) que siguen SOLICITADA.
// Sale como alerta roja arriba en el LIMS (components/TransitAlert.tsx); a las 2 h pasa a urgente. Solo Marcelo y
// Steffany marcan "Llegó" (actions/transit.ts); "Marcar muestra recibida" en la muestra también la quita.

export const ARRIVAL_EMAILS = ["marcelovalenciavargas@gmail.com", "barrera8steffany@gmail.com", "natsan2501@gmail.com"]
export const URGENTE_MIN = 120
// Lo que lleva más de esto sin marcarse no se muestra (datos viejos que nunca se marcaron)
const VENTANA_DIAS = 3

export function canMarkArrival(email?: string | null) {
  return !!email && ARRIVAL_EMAILS.includes(email.toLowerCase())
}

// Quién ve la alerta: el personal del laboratorio (no mensajeros ni comercial)
export function canSeeTransit(role?: string | null) {
  return !!role && role !== "DOMICILIARIO" && can(role, "resultados.editar")
}

export type TransitItem = {
  id: string
  orderNumber: string
  patientName: string
  clinic: string | null
  by: string | null      // mensajero
  since: string          // ISO: desde cuándo va en camino
  min: number            // minutos en camino
  urgent: boolean
}

export async function pendingTransit(now = new Date()): Promise<TransitItem[]> {
  const desde = new Date(now.getTime() - VENTANA_DIAS * 86400000)
  const orders = await prisma.order.findMany({
    where: {
      arrivedAt: null,
      OR: [
        { inTransit: true, status: "RECIBIDA", createdAt: { gte: desde } },
        { status: "SOLICITADA", pickup: { status: "RECOGIDA", pickedAt: { gte: desde } } },
      ],
    },
    select: {
      id: true, orderNumber: true, patientName: true, inTransit: true, createdAt: true,
      clinic: { select: { name: true } },
      processedBy: { select: { name: true } },
      pickup: { select: { pickedAt: true, pickedByName: true } },
    },
  })
  return orders
    .map(o => {
      const since = o.inTransit ? o.createdAt : (o.pickup?.pickedAt ?? o.createdAt)
      const min = Math.max(0, Math.floor((now.getTime() - since.getTime()) / 60000))
      return {
        id: o.id,
        orderNumber: o.orderNumber,
        patientName: o.patientName,
        clinic: o.clinic?.name ?? null,
        by: o.inTransit ? (o.processedBy?.name ?? null) : (o.pickup?.pickedByName ?? null),
        since: since.toISOString(),
        min,
        urgent: min >= URGENTE_MIN,
      }
    })
    .sort((a, b) => b.min - a.min)
}

// ¿Esta orden está en camino? (para la muestra y el listado)
export function isInTransit(o: { inTransit: boolean; arrivedAt: Date | null; status: string; pickup?: { status: string } | null }) {
  if (o.arrivedAt) return false
  if (o.inTransit) return o.status === "RECIBIDA"
  return o.status === "SOLICITADA" && o.pickup?.status === "RECOGIDA"
}
