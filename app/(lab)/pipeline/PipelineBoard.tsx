"use client"
import { useMemo, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { deleteLead, saveLead, type LeadInput } from "@/actions/pipeline"

export type BoardRow = {
  id: string; idx: number; clinicId: string | null
  name: string; city: string | null; address: string | null; contactName: string | null; contactRole: string | null
  phone: string | null; email: string | null; stage: string | null; examsPerMonth: number | null; monthlyValue: number | null
  currentLab: string | null; leadSource: string | null; lastContactDate: string | null; lastContactChannel: string | null
  lastContactDetail: string | null; nextAction: string | null; nextActionDate: string | null; comments: string | null
  updatedByName: string | null; updatedAt: string; createdAt?: undefined
  probability: number | null; weighted: number | null; daysSince: number | null; follow: string
  real: { exams: number; value: number } | null
}

const cop = (n: number | null) => (n == null ? "" : n.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }))
const fmtDay = (d: string | null) => (d ? d.split("-").reverse().join("/") : "")
const STAGE_CLS: Record<string, string> = {
  "1. Prospecto": "bg-black/[0.06] text-ink-2", "2. Contactado": "bg-azul-50 text-azul-800", "3. Visita / Reunión": "bg-azul-100 text-azul-800",
  "4. Prueba / Muestras": "bg-amber-100 text-amber-900", "5. Propuesta enviada": "bg-amber-200 text-amber-900", "6. Negociación": "bg-orange-200 text-orange-900",
  "7. Ganado": "bg-salvia-700 text-bone", "8. Perdido": "bg-red-100 text-red-800",
}
const FOLLOW_CLS: Record<string, string> = {
  "Al día": "text-salvia-700", "Seguimiento (15-30)": "text-amber-800", "Frío (+30 días)": "text-red-700 font-medium", "Sin contacto": "text-ink-2", Cerrado: "text-ink-2",
}
const EMPTY: LeadInput = {
  name: "", city: "Cali", address: "", contactName: "", contactRole: "", phone: "", email: "", stage: "1. Prospecto", examsPerMonth: "", monthlyValue: "",
  currentLab: "", leadSource: "", lastContactDate: "", lastContactChannel: "", lastContactDetail: "", nextAction: "", nextActionDate: "", comments: "",
}
const toInput = (r: BoardRow): LeadInput => ({
  name: r.name, city: r.city ?? "", address: r.address ?? "", contactName: r.contactName ?? "", contactRole: r.contactRole ?? "", phone: r.phone ?? "",
  email: r.email ?? "", stage: r.stage ?? "", examsPerMonth: r.examsPerMonth?.toString() ?? "", monthlyValue: r.monthlyValue?.toString() ?? "",
  currentLab: r.currentLab ?? "", leadSource: r.leadSource ?? "", lastContactDate: r.lastContactDate ?? "", lastContactChannel: r.lastContactChannel ?? "",
  lastContactDetail: r.lastContactDetail ?? "", nextAction: r.nextAction ?? "", nextActionDate: r.nextActionDate ?? "", comments: r.comments ?? "",
})

export default function PipelineBoard({ rows, today, stages, channels, sources }: { rows: BoardRow[]; today: string; stages: string[]; channels: string[]; sources: string[] }) {
  const [q, setQ] = useState("")
  const [stage, setStage] = useState("")
  const [follow, setFollow] = useState("")
  const [kind, setKind] = useState("")
  const [editing, setEditing] = useState<{ id: string | null; row?: BoardRow } | null>(null)

  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return rows.filter(r =>
      (!s || [r.name, r.contactName, r.address, r.city].some(v => v?.toLowerCase().includes(s))) &&
      (!stage || (stage === "-" ? !r.stage : r.stage === stage)) &&
      (!follow || r.follow === follow) &&
      (!kind || (kind === "clientes" ? !!r.clinicId : !r.clinicId)))
  }, [rows, q, stage, follow, kind])

  const sel = "border border-black/20 bg-white px-3 py-2.5 text-base sm:text-sm font-sans"
  return (
    <>
      <div className="flex flex-wrap gap-2 mb-3">
        <input value={q} onChange={e => setQ(e.target.value)} type="search" placeholder="Buscar clínica, contacto, dirección…" className={`${sel} flex-1 min-w-[220px]`} />
        <select value={stage} onChange={e => setStage(e.target.value)} className={sel}>
          <option value="">Todas las etapas</option>
          {stages.map(s => <option key={s}>{s}</option>)}
          <option value="-">Sin etapa</option>
        </select>
        <select value={follow} onChange={e => setFollow(e.target.value)} className={sel}>
          <option value="">Todo seguimiento</option>
          {["Al día", "Seguimiento (15-30)", "Frío (+30 días)", "Sin contacto", "Cerrado"].map(s => <option key={s}>{s}</option>)}
        </select>
        <select value={kind} onChange={e => setKind(e.target.value)} className={sel}>
          <option value="">Clientes y prospectos</option>
          <option value="clientes">Solo clientes actuales</option>
          <option value="prospectos">Solo prospectos</option>
        </select>
        <button type="button" onClick={() => setEditing({ id: null })}
          className="bg-salvia-700 text-bone font-mono text-[10px] tracking-[0.18em] uppercase px-5 py-2.5 hover:bg-salvia-800">
          Nueva clínica +
        </button>
      </div>
      <p className="font-sans text-xs text-ink-2 mb-2">{list.length} de {rows.length} clínicas · toca una fila para editarla</p>

      {/* Celular: tarjetas */}
      <div className="md:hidden space-y-2">
        {list.map(r => (
          <button key={r.id} type="button" onClick={() => setEditing({ id: r.id, row: r })} className="w-full text-left block bg-white border border-black/10 px-4 py-3">
            <div className="flex items-start justify-between gap-2">
              <p className="font-sans text-[15px] font-medium text-ink">{r.name}</p>
              {r.stage && <span className={`font-mono text-[8px] tracking-[0.12em] uppercase px-2 py-0.5 shrink-0 ${STAGE_CLS[r.stage] ?? ""}`}>{r.stage}</span>}
            </div>
            <p className="font-sans text-xs text-ink-2">{[r.contactName, r.contactRole, r.phone].filter(Boolean).join(" · ") || "Sin contacto registrado"}</p>
            <p className={`font-sans text-xs mt-1 ${FOLLOW_CLS[r.follow]}`}>
              {r.follow}{r.daysSince != null ? ` · ${r.daysSince} d sin contacto` : ""}{r.nextAction ? ` · Próx: ${r.nextAction}${r.nextActionDate ? ` (${fmtDay(r.nextActionDate)})` : ""}` : ""}
            </p>
            {r.clinicId && <p className="font-sans text-[11px] text-salvia-700 mt-0.5">Cliente actual · últimos 30 d: {r.real?.exams ?? 0} exámenes, {cop(r.real?.value ?? 0)}</p>}
          </button>
        ))}
      </div>

      {/* Computador: hoja como el Excel */}
      <div className="hidden md:block border border-black/10 bg-white overflow-auto max-h-[75vh]">
        <table className="text-[12px] font-sans border-collapse min-w-max">
          <thead className="sticky top-0 z-10">
            <tr className="text-left text-bone">
              <th colSpan={8} className="bg-salvia-800 px-2 py-1 font-mono text-[8px] tracking-[0.18em] uppercase font-normal sticky left-0">Datos de la clínica</th>
              <th colSpan={7} className="bg-azul-800 px-2 py-1 font-mono text-[8px] tracking-[0.18em] uppercase font-normal">Oportunidad</th>
              <th colSpan={7} className="bg-[#7a5a2b] px-2 py-1 font-mono text-[8px] tracking-[0.18em] uppercase font-normal">Seguimiento</th>
              <th colSpan={2} className="bg-ink px-2 py-1 font-mono text-[8px] tracking-[0.18em] uppercase font-normal">Notas</th>
            </tr>
            <tr className="text-left bg-salvia-50">
              {["ID", "Nombre de la clínica", "Ciudad", "Dirección", "Persona de contacto", "Cargo", "Teléfono", "Email",
                "Etapa", "Prob.", "Exámenes / mes est.", "Valor mensual est.", "Valor ponderado", "Laboratorio actual", "Origen del lead",
                "Fecha últ. contacto", "Canal", "Detalle últ. contacto", "Días sin contacto", "Estado seguimiento", "Próxima acción", "Fecha próx. acción",
                "Comentarios", "Real últ. 30 d"].map((h, i) => (
                <th key={h} className={`px-2 py-2 font-mono text-[8px] tracking-[0.12em] uppercase text-salvia-700 font-normal whitespace-nowrap border-b border-black/10 ${i === 1 ? "sticky left-0 bg-salvia-50" : ""} ${[9, 12, 18, 19].includes(i) ? "bg-black/[0.04]" : ""}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map(r => {
              const late = r.nextActionDate && r.nextActionDate < today && r.follow !== "Cerrado"
              const gray = "bg-black/[0.03] text-ink-2"
              return (
                <tr key={r.id} onClick={() => setEditing({ id: r.id, row: r })} className="border-b border-black/[0.05] hover:bg-salvia-50/60 cursor-pointer align-top">
                  <td className="px-2 py-1.5 text-ink-2">{r.idx}</td>
                  <td className="px-2 py-1.5 font-medium text-ink sticky left-0 bg-white max-w-[220px]">
                    {r.name}{r.clinicId && <span className="block font-mono text-[7px] tracking-[0.12em] uppercase text-salvia-700">Cliente actual</span>}
                  </td>
                  <td className="px-2 py-1.5">{r.city}</td>
                  <td className="px-2 py-1.5 max-w-[180px] truncate" title={r.address ?? ""}>{r.address}</td>
                  <td className="px-2 py-1.5 max-w-[160px] truncate">{r.contactName}</td>
                  <td className="px-2 py-1.5">{r.contactRole}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap">{r.phone}</td>
                  <td className="px-2 py-1.5 max-w-[170px] truncate" title={r.email ?? ""}>{r.email}</td>
                  <td className="px-2 py-1.5">{r.stage && <span className={`font-mono text-[8px] tracking-[0.1em] uppercase px-1.5 py-0.5 whitespace-nowrap ${STAGE_CLS[r.stage] ?? ""}`}>{r.stage}</span>}</td>
                  <td className={`px-2 py-1.5 ${gray}`}>{r.probability != null ? `${Math.round(r.probability * 100)}%` : ""}</td>
                  <td className="px-2 py-1.5 text-right">{r.examsPerMonth ?? ""}</td>
                  <td className="px-2 py-1.5 text-right whitespace-nowrap">{cop(r.monthlyValue)}</td>
                  <td className={`px-2 py-1.5 text-right whitespace-nowrap ${gray}`}>{cop(r.weighted)}</td>
                  <td className="px-2 py-1.5">{r.currentLab}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap">{r.leadSource}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap">{fmtDay(r.lastContactDate)}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap">{r.lastContactChannel}</td>
                  <td className="px-2 py-1.5 max-w-[200px] truncate" title={r.lastContactDetail ?? ""}>{r.lastContactDetail}</td>
                  <td className={`px-2 py-1.5 text-right ${gray}`}>{r.daysSince ?? ""}</td>
                  <td className={`px-2 py-1.5 whitespace-nowrap bg-black/[0.03] ${FOLLOW_CLS[r.follow]}`}>{r.follow}</td>
                  <td className="px-2 py-1.5 max-w-[180px] truncate" title={r.nextAction ?? ""}>{r.nextAction}</td>
                  <td className={`px-2 py-1.5 whitespace-nowrap ${late ? "text-red-700 font-medium" : ""}`}>{fmtDay(r.nextActionDate)}</td>
                  <td className="px-2 py-1.5 max-w-[220px] truncate" title={r.comments ?? ""}>{r.comments}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap text-salvia-700">{r.real ? `${r.real.exams} ex · ${cop(r.real.value)}` : ""}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {editing && (
        <LeadEditor
          id={editing.id} row={editing.row} today={today} stages={stages} channels={channels} sources={sources}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}

function LeadEditor({ id, row, today, stages, channels, sources, onClose }: {
  id: string | null; row?: BoardRow; today: string; stages: string[]; channels: string[]; sources: string[]; onClose: () => void
}) {
  const router = useRouter()
  const [f, setF] = useState<LeadInput>(row ? toInput(row) : EMPTY)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const set = (k: keyof LeadInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF(p => ({ ...p, [k]: e.target.value }))
  const input = "w-full border border-black/20 bg-white px-2.5 py-2 text-base sm:text-sm font-sans focus:outline-2 focus:outline-salvia-700"

  function save(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    startTransition(async () => {
      const r = await saveLead(id, f)
      if (r.error) return setError(r.error)
      router.refresh()
      onClose()
    })
  }
  function remove() {
    if (!id || !confirm(`¿Eliminar ${f.name} del pipeline?`)) return
    startTransition(async () => {
      const r = await deleteLead(id)
      if (r.error) return setError(r.error)
      router.refresh()
      onClose()
    })
  }

  const F = ({ k, label, type = "text", full = false }: { k: keyof LeadInput; label: string; type?: string; full?: boolean }) => (
    <label className={`block ${full ? "sm:col-span-2" : ""}`}>
      <span className="block font-mono text-[8px] tracking-[0.15em] uppercase text-ink-2 mb-1">{label}</span>
      <input type={type} value={f[k]} onChange={set(k)} className={input} inputMode={type === "number" ? "numeric" : undefined} />
    </label>
  )
  const S = ({ k, label, options }: { k: keyof LeadInput; label: string; options: string[] }) => (
    <label className="block">
      <span className="block font-mono text-[8px] tracking-[0.15em] uppercase text-ink-2 mb-1">{label}</span>
      <select value={f[k]} onChange={set(k)} className={input}>
        <option value="">—</option>
        {options.map(o => <option key={o}>{o}</option>)}
      </select>
    </label>
  )
  const H = (children: string) => (
    <p className="sm:col-span-2 font-mono text-[9px] tracking-[0.22em] uppercase text-salvia-700 mt-3 border-b border-black/10 pb-1">{children}</p>
  )

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4" onClick={onClose}>
      <form onSubmit={save} onClick={e => e.stopPropagation()} className="bg-bone w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[9px] tracking-[0.22em] uppercase text-salvia-700">{id ? (row?.clinicId ? "Cliente actual" : "Prospecto") : "Nueva clínica"}</p>
            <h2 className="font-serif text-[22px] font-medium">{f.name || "Sin nombre"}</h2>
            {row && <p className="font-sans text-[11px] text-ink-2">Última edición: {row.updatedByName ?? "—"}</p>}
          </div>
          <button type="button" onClick={onClose} className="font-mono text-[10px] uppercase text-ink-2 px-2 py-1">Cerrar ✕</button>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          {H("Datos de la clínica")}
          {F({ k: "name", label: "Nombre de la clínica", full: true })}
          {F({ k: "city", label: "Ciudad" })}
          {F({ k: "address", label: "Dirección" })}
          {F({ k: "contactName", label: "Persona de contacto" })}
          {F({ k: "contactRole", label: "Cargo" })}
          {F({ k: "phone", label: "Teléfono", type: "tel" })}
          {F({ k: "email", label: "Email", type: "email" })}

          {H("Oportunidad")}
          {S({ k: "stage", label: "Etapa", options: stages })}
          {F({ k: "examsPerMonth", label: "Exámenes / mes estimados", type: "number" })}
          {F({ k: "monthlyValue", label: "Valor mensual estimado (COP)", type: "number" })}
          {F({ k: "currentLab", label: "Laboratorio actual" })}
          {S({ k: "leadSource", label: "Origen del lead", options: sources })}

          {H("Seguimiento")}
          <div className="sm:col-span-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => setF(p => ({ ...p, lastContactDate: today }))}
              className="font-mono text-[9px] tracking-[0.15em] uppercase border border-salvia-700 text-salvia-700 px-3 py-1.5">
              Contacté hoy
            </button>
          </div>
          {F({ k: "lastContactDate", label: "Fecha último contacto", type: "date" })}
          {S({ k: "lastContactChannel", label: "Último punto de contacto (canal)", options: channels })}
          <label className="block sm:col-span-2">
            <span className="block font-mono text-[8px] tracking-[0.15em] uppercase text-ink-2 mb-1">Detalle último contacto</span>
            <textarea value={f.lastContactDetail} onChange={set("lastContactDetail")} rows={2} className={input} />
          </label>
          {F({ k: "nextAction", label: "Próxima acción" })}
          {F({ k: "nextActionDate", label: "Fecha próxima acción", type: "date" })}

          {H("Notas")}
          <label className="block sm:col-span-2">
            <span className="block font-mono text-[8px] tracking-[0.15em] uppercase text-ink-2 mb-1">Comentarios</span>
            <textarea value={f.comments} onChange={set("comments")} rows={3} className={input} />
          </label>
        </div>

        {error && <p className="font-sans text-xs text-red-600 mt-3">{error}</p>}
        <div className="flex flex-wrap items-center gap-2 mt-5 sticky bottom-0 bg-bone pt-2">
          <button type="submit" disabled={pending} className="bg-salvia-700 text-bone font-mono text-[10px] tracking-[0.2em] uppercase px-6 py-3 disabled:opacity-60">
            {pending ? "Guardando…" : "Guardar"}
          </button>
          <button type="button" onClick={onClose} className="font-mono text-[10px] tracking-[0.18em] uppercase text-ink-2 px-4 py-3">Cancelar</button>
          {id && !row?.clinicId && (
            <button type="button" onClick={remove} disabled={pending} className="ml-auto font-mono text-[9px] tracking-[0.15em] uppercase text-red-700 hover:underline px-2 py-3">
              Eliminar prospecto
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
