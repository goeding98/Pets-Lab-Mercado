import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { canSeeBonos } from "@/lib/permissions"
import { jornadasCompletas } from "@/lib/jornada"
import { resolveRange } from "@/lib/jornadaRange"
import { jornadaXlsx } from "@/lib/jornadaExcel"

export const runtime = "nodejs"


// Jornadas de los mensajeros en Excel (.xlsx), con el mismo filtro de la página: hoja Resumen (por mensajero) y hoja
// Detalle (una fila por mensajero y día)
export async function GET(req: Request) {
  const session = await getServerSession(authOptions)
  if (!canSeeBonos(session?.user.role, session?.user.email)) return new NextResponse("No autorizado", { status: 403 })

  const q = new URL(req.url).searchParams
  const r = resolveRange({ rango: q.get("rango"), desde: q.get("desde"), hasta: q.get("hasta") })
  const m = q.get("m")
  const rows = await jornadasCompletas(r.from, r.to, r.today, m)

  const buf = await jornadaXlsx(rows, r)
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="jornada-mensajeros-${r.from}-a-${r.to}.xlsx"`,
      "Cache-Control": "no-store",
    },
  })
}
