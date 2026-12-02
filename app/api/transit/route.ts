import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { canMarkArrival, canSeeTransit, pendingTransit } from "@/lib/transit"

export const dynamic = "force-dynamic"

// Muestras en camino para la alerta del LIMS (components/TransitAlert.tsx)
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session || !canSeeTransit(session.user.role)) return NextResponse.json({ items: [], canMark: false })
  return NextResponse.json({ items: await pendingTransit(), canMark: canMarkArrival(session.user.email) })
}
