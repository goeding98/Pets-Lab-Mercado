// Homologación vigente del A15 (técnica del equipo → ExamField.key de Petslab): la lista base de lib/a15.ts (A15_TECHS)
// más los cambios guardados en LabSetting "a15-map" (página /a15 y "Homologar" en la ventana de carga). Un cambio con el
// mismo nombre de técnica reemplaza al de la lista base; key null = la técnica se ignora.
import type { Prisma } from "@prisma/client"
import { prisma } from "./db"
import { A15_TECHS, type A15Tech } from "./a15"

const KEY = "a15-map"
export type A15Override = A15Tech & { by?: string; at?: string }
export const normTechName = (s: string) => s.trim().replace(/\s+/g, " ").toUpperCase()

export async function getA15Overrides(): Promise<A15Override[]> {
  const row = await prisma.labSetting.findUnique({ where: { key: KEY } })
  return ((row?.value as unknown as A15Override[]) ?? []).filter(o => o && typeof o.name === "string")
}

export async function saveA15Overrides(list: A15Override[]) {
  const value = list as unknown as Prisma.InputJsonValue
  await prisma.labSetting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } })
}

export async function getA15Techs(): Promise<(A15Tech & { custom?: boolean })[]> {
  const overrides = await getA15Overrides()
  const byName = new Map(overrides.map(o => [normTechName(o.name), o]))
  const base = A15_TECHS.map(t => {
    const o = byName.get(normTechName(t.name))
    return o ? { ...t, key: o.key, label: o.label, gPerL: o.gPerL, max: o.max, custom: true } : t
  })
  const extra = overrides
    .filter(o => !A15_TECHS.some(t => normTechName(t.name) === normTechName(o.name)))
    .map(o => ({ name: o.name, key: o.key, label: o.label, gPerL: o.gPerL, max: o.max, custom: true }))
  return [...base, ...extra]
}

// Parámetros de Petslab a los que se puede homologar: los de los exámenes maestros activos (no perfiles, promociones
// ni personalizados), uno por key, con el nombre del parámetro y su examen
export async function a15ParamOptions(): Promise<{ key: string; label: string }[]> {
  const fields = await prisma.examField.findMany({
    where: { key: { not: null }, calcFormula: null, section: { template: { active: true, isPromotion: false, isCustom: false, NOT: { area: "Perfiles" } } } },
    select: { key: true, name: true, section: { select: { template: { select: { name: true } } } } },
    orderBy: { name: "asc" },
  })
  const seen = new Map<string, string>()
  for (const f of fields) if (f.key && !seen.has(f.key)) seen.set(f.key, `${f.name} — ${f.section.template.name}`)
  return Array.from(seen.entries()).map(([key, label]) => ({ key, label })).sort((a, b) => a.label.localeCompare(b.label, "es"))
}
