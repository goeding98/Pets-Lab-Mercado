"use client"
import { useMemo, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { setExamPrices } from "@/actions/prices"

export type PriceRow = { id: string; name: string; area: string; price: number | null; kind: string; clients: string[]; last: string | null }

const cop = (n: number | null) => (n == null ? "" : n.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }))
const parse = (s: string): number | null => {
  const d = s.replace(/[^\d]/g, "")
  return d ? Number(d) : null
}

export default function PriceTable({ rows }: { rows: PriceRow[] }) {
  const router = useRouter()
  const [draft, setDraft] = useState<Record<string, string>>({}) // id → texto digitado (solo los cambiados)
  const [q, setQ] = useState("")
  const [area, setArea] = useState("")
  const [kind, setKind] = useState("")
  const [onlyEmpty, setOnlyEmpty] = useState(false)
  const [pct, setPct] = useState("")
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()

  const areas = useMemo(() => Array.from(new Set(rows.map(r => r.area))).sort(), [rows])
  const list = rows.filter(r =>
    (!q || `${r.name} ${r.clients.join(" ")}`.toLowerCase().includes(q.toLowerCase())) &&
    (!area || r.area === area) && (!kind || r.kind === kind) && (!onlyEmpty || r.price == null))
  const dirty = Object.entries(draft).filter(([id, v]) => parse(v) !== (rows.find(r => r.id === id)?.price ?? null))

  function save(ids?: string[]) {
    const changes = (ids ? dirty.filter(([id]) => ids.includes(id)) : dirty).map(([id, v]) => ({ id, price: parse(v) }))
    if (changes.length === 0) return
    setMsg(null)
    start(async () => {
      const r = await setExamPrices(changes)
      if (r.error) return setMsg({ ok: false, text: r.error })
      setDraft(d => { const n = { ...d }; for (const c of changes) delete n[c.id]; return n })
      setMsg({ ok: true, text: `Listo: ${r.changed} ${r.changed === 1 ? "precio actualizado" : "precios actualizados"}.` })
      router.refresh()
    })
  }

  // Ajuste por porcentaje a los exámenes filtrados con precio (redondea a la centena): queda como borrador para revisar
  function applyPct() {
    const p = Number(pct.replace(",", "."))
    if (!Number.isFinite(p) || p === 0) return setMsg({ ok: false, text: "Escribe un porcentaje (ej. 5 o -10)." })
    const next = { ...draft }
    let n = 0
    for (const r of list) {
      const base = parse(draft[r.id] ?? "") ?? r.price
      if (base == null) continue
      next[r.id] = String(Math.round((base * (1 + p / 100)) / 100) * 100)
      n++
    }
    setDraft(next)
    setMsg({ ok: true, text: `${n} precios ajustados ${p > 0 ? "+" : ""}${p}% como borrador. Revísalos y dale "Guardar cambios".` })
  }

  const sel = "border border-black/20 bg-white px-3 py-2.5 text-base sm:text-sm font-sans"
  return (
    <>
      <div className="flex flex-wrap gap-2 mb-3">
        <input value={q} onChange={e => setQ(e.target.value)} type="search" placeholder="Buscar examen o cliente…" className={`${sel} flex-1 min-w-[220px]`} />
        <select value={area} onChange={e => setArea(e.target.value)} className={sel}>
          <option value="">Todas las áreas</option>
          {areas.map(a => <option key={a}>{a}</option>)}
        </select>
        <select value={kind} onChange={e => setKind(e.target.value)} className={sel}>
          <option value="">Todos los tipos</option>
          {["Catálogo", "Perfil", "Promoción", "Personalizado"].map(k => <option key={k}>{k}</option>)}
        </select>
        <label className="flex items-center gap-2 font-sans text-sm px-2">
          <input type="checkbox" checked={onlyEmpty} onChange={e => setOnlyEmpty(e.target.checked)} className="w-4 h-4 accent-salvia-700" /> Sin precio
        </label>
      </div>

      <div className="sticky top-14 md:top-0 z-10 flex flex-wrap items-center gap-2 mb-3 px-3 py-2 border border-black/10 bg-bone/95 backdrop-blur">
        <span className="font-sans text-xs text-ink-2">{list.length} de {rows.length} exámenes</span>
        <span className="font-sans text-xs text-ink-2 ml-2">Ajustar filtrados:</span>
        <input value={pct} onChange={e => setPct(e.target.value)} inputMode="decimal" placeholder="%" className="w-16 border border-black/20 bg-white px-2 py-1.5 text-base sm:text-xs" />
        <button type="button" onClick={applyPct} className="font-mono text-[9px] tracking-[0.15em] uppercase border border-black/20 bg-white px-3 py-2 hover:border-salvia-700">Aplicar %</button>
        <span className="flex-1" />
        {dirty.length > 0 && (
          <>
            <button type="button" onClick={() => setDraft({})} disabled={pending} className="font-mono text-[9px] tracking-[0.15em] uppercase text-ink-2 px-2 py-2">Descartar</button>
            <button type="button" onClick={() => save()} disabled={pending}
              className="bg-salvia-700 text-bone font-mono text-[10px] tracking-[0.18em] uppercase px-4 py-2 disabled:opacity-60">
              {pending ? "Guardando…" : `Guardar cambios (${dirty.length})`}
            </button>
          </>
        )}
      </div>
      {msg && <p className={`font-sans text-xs mb-3 ${msg.ok ? "text-salvia-700" : "text-red-700"}`}>{msg.text}</p>}

      <div className="border border-black/10 bg-white divide-y divide-black/[0.06]">
        <div className="hidden md:grid grid-cols-[2.4fr_1.2fr_0.8fr_1.1fr_1.3fr] gap-3 px-4 py-2 bg-salvia-50 font-mono text-[8px] tracking-[0.18em] uppercase text-salvia-700">
          <span>Examen</span><span>Área</span><span>Tipo</span><span>Precio</span><span>Último cambio</span>
        </div>
        {list.map(r => {
          const v = draft[r.id] ?? (r.price == null ? "" : String(r.price))
          const changed = r.id in draft && parse(draft[r.id]) !== r.price
          return (
            <div key={r.id} className={`grid grid-cols-[1fr_auto] md:grid-cols-[2.4fr_1.2fr_0.8fr_1.1fr_1.3fr] gap-x-3 gap-y-1 px-4 py-2 items-center ${changed ? "bg-amber-50" : ""}`}>
              <div className="min-w-0">
                <p className="font-sans text-[13px] text-ink">{r.name}</p>
                {r.clients.length > 0 && <p className="font-sans text-[11px] text-ink-2 truncate">Para: {r.clients.join(", ")}</p>}
              </div>
              <p className="hidden md:block font-sans text-[12px] text-ink-2">{r.area}</p>
              <p className="hidden md:block font-sans text-[12px] text-ink-2">{r.kind}</p>
              <div className="flex items-center gap-1.5 row-span-2 md:row-span-1">
                <span className="font-sans text-xs text-ink-2">$</span>
                <input
                  value={v === "" ? "" : Number(v.replace(/[^\d]/g, "") || 0).toLocaleString("es-CO")}
                  onChange={e => setDraft(d => ({ ...d, [r.id]: e.target.value }))}
                  onKeyDown={e => { if (e.key === "Enter") save([r.id]) }}
                  inputMode="numeric" placeholder="Sin precio"
                  className={`w-28 border px-2 py-1.5 text-right text-base sm:text-sm font-sans ${changed ? "border-amber-500 bg-white" : "border-black/20 bg-white"}`}
                />
                {changed && <span className="font-sans text-[10px] text-ink-2 line-through">{cop(r.price)}</span>}
              </div>
              <p className="font-sans text-[11px] text-ink-2 md:col-auto">
                <span className="md:hidden">{r.area} · {r.kind} · </span>{r.last ?? "—"}
              </p>
            </div>
          )
        })}
        {list.length === 0 && <p className="px-4 py-6 text-center font-sans text-sm text-ink-2">Ningún examen con este filtro.</p>}
      </div>
    </>
  )
}
