import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { can } from "@/lib/permissions"
import { A15_TECHS } from "@/lib/a15"
import { a15ParamOptions, getA15Overrides, getA15Techs, normTechName } from "@/lib/a15Map"
import A15MapEditor from "./A15MapEditor"

export const metadata: Metadata = { title: "Homologación A15" }
export const dynamic = "force-dynamic"

// Homologación de nombres del equipo de química A15 → parámetros de Petslab (lib/a15Map.ts). Laboratorio (resultados.editar).
export default async function A15MapPage() {
  const session = await getServerSession(authOptions)
  if (!can(session?.user.role, "resultados.editar")) redirect("/dashboard")
  const [techs, overrides, params] = await Promise.all([getA15Techs(), getA15Overrides(), a15ParamOptions()])
  const info = new Map(overrides.map(o => [normTechName(o.name), o]))
  const rows = techs.map(t => {
    const o = info.get(normTechName(t.name))
    return {
      name: t.name, key: t.key, label: t.label, gPerL: !!t.gPerL, max: t.max ?? null,
      base: A15_TECHS.some(b => normTechName(b.name) === normTechName(t.name)),
      changed: !!o, by: o?.by ?? null,
    }
  })

  return (
    <div className="px-4 py-5 md:px-8 md:py-8 max-w-5xl">
      <p className="font-mono text-[9px] tracking-[0.22em] text-salvia-700 uppercase">Equipo de química</p>
      <h1 className="font-serif text-[24px] md:text-[28px] font-medium tracking-[-0.02em] mt-1">Homologación A15</h1>
      <p className="font-sans text-[13px] text-ink-2 mt-1 mb-6 max-w-3xl">
        Cómo se llama cada técnica en el A15 y a qué parámetro de Petslab pasa su resultado cuando se carga una captura en la
        muestra. El lector tolera errores de lectura en el nombre. Las que el equipo mida en g/L se pasan a g/dL. El &quot;máximo
        creíble&quot; marca en amarillo un valor más alto (suele ser un error de lectura). Una técnica nueva también se puede
        homologar desde la ventana de carga cuando aparezca como &quot;Sin homologar&quot;.
      </p>
      <A15MapEditor rows={rows} params={params} />
    </div>
  )
}
