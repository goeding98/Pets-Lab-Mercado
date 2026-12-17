"use server"
import { revalidatePath } from "next/cache"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { can } from "@/lib/permissions"
import { a15ParamOptions, getA15Overrides, normTechName, saveA15Overrides } from "@/lib/a15Map"

export type A15MapInput = { name: string; key: string | null; gPerL: boolean; max: string }

// Guarda (crea o cambia) la homologación de una técnica del A15. key null = el equipo la da pero no se usa.
export async function saveA15Tech(input: A15MapInput): Promise<{ error?: string }> {
  try {
    const session = await getServerSession(authOptions)
    if (!can(session?.user.role, "resultados.editar")) return { error: "No autorizado" }
    const name = normTechName(input.name)
    if (name.replace(/[^A-Z0-9]/g, "").length < 2) return { error: "Escribe el nombre de la técnica como sale en el equipo." }
    let label = "No se usa"
    if (input.key) {
      const opt = (await a15ParamOptions()).find(o => o.key === input.key)
      if (!opt) return { error: "Ese parámetro no existe en los exámenes de Petslab." }
      label = opt.label.split(" — ")[0]
    }
    const max = input.max.trim() ? Number(input.max.replace(",", ".")) : undefined
    if (max !== undefined && !(max > 0)) return { error: "El valor máximo debe ser un número mayor que 0." }
    const list = (await getA15Overrides()).filter(o => normTechName(o.name) !== name)
    list.push({ name, key: input.key, label, gPerL: input.gPerL || undefined, max, by: session?.user.name ?? "—", at: new Date().toISOString() })
    await saveA15Overrides(list)
    revalidatePath("/a15")
    return {}
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." }
  }
}

// Quita el cambio guardado: una técnica de la lista base vuelve a su homologación original; una agregada se borra
export async function resetA15Tech(name: string): Promise<{ error?: string }> {
  try {
    const session = await getServerSession(authOptions)
    if (!can(session?.user.role, "resultados.editar")) return { error: "No autorizado" }
    const n = normTechName(name)
    await saveA15Overrides((await getA15Overrides()).filter(o => normTechName(o.name) !== n))
    revalidatePath("/a15")
    return {}
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." }
  }
}
