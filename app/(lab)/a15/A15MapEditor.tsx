"use client"
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { resetA15Tech, saveA15Tech } from "@/actions/a15Map"

type Row = { name: string; key: string | null; label: string; gPerL: boolean; max: number | null; base: boolean; changed: boolean; by: string | null }
type Param = { key: string; label: string }

export default function A15MapEditor({ rows, params }: { rows: Row[]; params: Param[] }) {
  const [editing, setEditing] = useState<string | null>(null) // nombre de la técnica, "" = nueva
  const [q, setQ] = useState("")
  const list = rows.filter(r => !q || `${r.name} ${r.label}`.toLowerCase().includes(q.toLowerCase()))
  const paramLabel = (key: string | null) => (key ? params.find(p => p.key === key)?.label ?? key : "— No se usa —")

  return (
    <>
      <div className="flex flex-wrap gap-2 mb-3">
        <input value={q} onChange={e => setQ(e.target.value)} type="search" placeholder="Buscar técnica o parámetro…"
          className="flex-1 min-w-[220px] border border-black/20 bg-white px-3 py-2.5 text-base sm:text-sm font-sans" />
        <button type="button" onClick={() => setEditing("")}
          className="bg-salvia-700 text-bone font-mono text-[10px] tracking-[0.18em] uppercase px-5 py-2.5 hover:bg-salvia-800">
          Agregar técnica +
        </button>
      </div>
      {editing === "" && <Editor row={null} params={params} onDone={() => setEditing(null)} />}

      <div className="border border-black/10 bg-white divide-y divide-black/[0.06]">
        <div className="hidden md:grid grid-cols-[1.3fr_1.8fr_0.6fr_0.6fr_0.8fr] gap-3 px-4 py-2 bg-salvia-50 font-mono text-[8px] tracking-[0.18em] uppercase text-salvia-700">
          <span>Nombre en el A15</span><span>Parámetro en Petslab</span><span>g/L → g/dL</span><span>Máx. creíble</span><span></span>
        </div>
        {list.map(r => (
          <div key={r.name}>
            <div className="grid md:grid-cols-[1.3fr_1.8fr_0.6fr_0.6fr_0.8fr] gap-x-3 gap-y-1 px-4 py-2.5 items-center">
              <p className="font-mono text-[12px] text-ink">
                {r.name}
                {!r.base && <span className="ml-2 font-mono text-[7px] tracking-[0.12em] uppercase bg-azul-100 text-azul-800 px-1.5 py-0.5">Agregada</span>}
                {r.base && r.changed && <span className="ml-2 font-mono text-[7px] tracking-[0.12em] uppercase bg-amber-100 text-amber-900 px-1.5 py-0.5">Modificada</span>}
              </p>
              <p className={`font-sans text-[13px] ${r.key ? "text-ink" : "text-ink-2 italic"}`}>{paramLabel(r.key)}</p>
              <p className="font-sans text-[12px] text-ink-2"><span className="md:hidden">g/L → g/dL: </span>{r.gPerL ? "Sí" : "—"}</p>
              <p className="font-sans text-[12px] text-ink-2"><span className="md:hidden">Máximo: </span>{r.max ?? "—"}</p>
              <div className="flex gap-3 md:justify-end">
                <button type="button" onClick={() => setEditing(editing === r.name ? null : r.name)} className="font-mono text-[9px] tracking-[0.15em] uppercase text-salvia-700 hover:underline">
                  {editing === r.name ? "Cerrar" : "Cambiar"}
                </button>
                {r.changed && <ResetButton name={r.name} base={r.base} />}
              </div>
            </div>
            {editing === r.name && <Editor row={r} params={params} onDone={() => setEditing(null)} />}
          </div>
        ))}
      </div>
    </>
  )
}

function ResetButton({ name, base }: { name: string; base: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <button type="button" disabled={pending}
      onClick={() => {
        if (!confirm(base ? `¿Volver ${name} a la homologación original?` : `¿Quitar ${name} de la homologación?`)) return
        start(async () => { const r = await resetA15Tech(name); if (r.error) alert(r.error); router.refresh() })
      }}
      className="font-mono text-[9px] tracking-[0.15em] uppercase text-ink-2 hover:text-red-700 hover:underline">
      {base ? "Original" : "Quitar"}
    </button>
  )
}

function Editor({ row, params, onDone }: { row: Row | null; params: Param[]; onDone: () => void }) {
  const router = useRouter()
  const [name, setName] = useState(row?.name ?? "")
  const [key, setKey] = useState(row?.key ?? "")
  const [gPerL, setGPerL] = useState(row?.gPerL ?? false)
  const [max, setMax] = useState(row?.max?.toString() ?? "")
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const input = "w-full border border-black/20 bg-white px-2.5 py-2 text-base sm:text-sm font-sans"

  return (
    <form
      onSubmit={e => {
        e.preventDefault()
        setError(null)
        start(async () => {
          const r = await saveA15Tech({ name, key: key || null, gPerL, max })
          if (r.error) return setError(r.error)
          router.refresh()
          onDone()
        })
      }}
      className="bg-salvia-50/60 border-t border-black/[0.06] px-4 py-3 grid sm:grid-cols-[1.3fr_1.8fr_auto_0.6fr_auto] gap-3 items-end"
    >
      <label className="block">
        <span className="block font-mono text-[8px] tracking-[0.15em] uppercase text-ink-2 mb-1">Nombre en el A15</span>
        <input value={name} onChange={e => setName(e.target.value)} disabled={!!row} placeholder="Ej. CK NAC" className={`${input} font-mono uppercase disabled:bg-black/[0.03]`} />
      </label>
      <label className="block">
        <span className="block font-mono text-[8px] tracking-[0.15em] uppercase text-ink-2 mb-1">Parámetro en Petslab</span>
        <select value={key} onChange={e => setKey(e.target.value)} className={input}>
          <option value="">— No se usa (se ignora) —</option>
          {params.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-2 font-sans text-[13px] pb-2">
        <input type="checkbox" checked={gPerL} onChange={e => setGPerL(e.target.checked)} className="w-4 h-4 accent-salvia-700" /> g/L → g/dL
      </label>
      <label className="block">
        <span className="block font-mono text-[8px] tracking-[0.15em] uppercase text-ink-2 mb-1">Máx. creíble</span>
        <input value={max} onChange={e => setMax(e.target.value)} inputMode="decimal" placeholder="opcional" className={input} />
      </label>
      <button type="submit" disabled={pending} className="bg-salvia-700 text-bone font-mono text-[10px] tracking-[0.18em] uppercase px-4 py-2.5 disabled:opacity-60">
        {pending ? "Guardando…" : "Guardar"}
      </button>
      {error && <p className="sm:col-span-5 font-sans text-xs text-red-700">{error}</p>}
    </form>
  )
}
