"use client"
import { useEffect, useRef, useState } from "react"
import { saveA15Tech } from "@/actions/a15Map"
import {
  A15_DERIVED, A15_EVENT, a15CellsByColumns, a15Columns, cleanForOcr, cleanNumber, glyphSpans, inferA15Columns, isTypeToken, matchTech, pickReading, stripBorders, toPetslab,
  type A15EventDetail, type A15FillReport, type A15Tech, type OcrBox, type OcrLine,
} from "@/lib/a15"

// "Cargar desde el A15": se pegan o suben capturas de la ventana "Resultados muestra" del equipo de química,
// se leen en el navegador (OCR con tesseract.js, sin enviar la imagen a ningún lado), se revisan/editan en una
// tabla y "Pasar a los exámenes" llena los formularios pendientes de la muestra (lib/a15.ts: A15_EVENT).
// No guarda nada: el microbiólogo revisa y da Guardar en cada examen como siempre.

type Row = {
  tech: A15Tech
  device: string // valor como lo da el equipo
  unit: string
  value: string // en la unidad de Petslab (editable)
  sure: boolean // las lecturas del OCR coinciden
  unknown?: boolean // técnica que no está en la homologación (se puede homologar ahí mismo)
}
type Img = { id: number; url: string; name: string; status: "leyendo" | "listo" | "error"; sample?: string; count?: number }

type Tess = typeof import("tesseract.js")
type Worker = Awaited<ReturnType<Tess["createWorker"]>>
let workers: Promise<{ text: Worker; digits: Worker; glyph: Worker; cellText: Worker }> | null = null
function getWorkers() {
  if (!workers) {
    workers = (async () => {
      const { createWorker } = await import("tesseract.js")
      const [text, digits, glyph, cellText] = await Promise.all([createWorker("eng"), createWorker("eng"), createWorker("eng"), createWorker("eng")])
      await text.setParameters({ preserve_interword_spaces: "1" })
      // Segunda lectura solo de la celda del resultado, restringida a números (corrige "a1" → "41")
      await digits.setParameters({ tessedit_char_whitelist: "0123456789.,-", tessedit_pageseg_mode: "7" as never })
      // Un solo carácter (lectura dígito por dígito) y el nombre de la técnica en su celda (puede ir en dos renglones)
      await glyph.setParameters({ tessedit_char_whitelist: "0123456789", tessedit_pageseg_mode: "10" as never })
      await cellText.setParameters({ tessedit_pageseg_mode: "6" as never })
      return { text, digits, glyph, cellText }
    })()
    workers.catch(() => { workers = null })
  }
  return workers
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = URL.createObjectURL(file)
  })
}

// La captura se limpia (gris, sin líneas de la tabla) y se agranda: el OCR lee mucho mejor los números así
function cleaned(img: HTMLImageElement) {
  const c = document.createElement("canvas")
  c.width = img.naturalWidth
  c.height = img.naturalHeight
  const ctx = c.getContext("2d")!
  ctx.drawImage(img, 0, 0)
  const data = ctx.getImageData(0, 0, c.width, c.height)
  cleanForOcr(data.data, c.width, c.height)
  ctx.putImageData(data, 0, 0)
  return c
}
function scaled(src: HTMLCanvasElement, s: number) {
  const c = document.createElement("canvas")
  c.width = Math.round(src.width * s)
  c.height = Math.round(src.height * s)
  const ctx = c.getContext("2d")!
  ctx.imageSmoothingQuality = "high"
  ctx.drawImage(src, 0, 0, c.width, c.height)
  return c
}

// Un dígito suelto, agrandado con suavizado y margen blanco (lectura dígito por dígito)
function glyphCanvas(base: HTMLCanvasElement, x0: number, y0: number, w: number, h: number) {
  const s = 6, pad = 4
  const c = document.createElement("canvas")
  c.width = (w + 2 * pad) * s
  c.height = (h + 2 * pad) * s
  const ctx = c.getContext("2d")!
  ctx.fillStyle = "#fff"
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.imageSmoothingQuality = "high"
  ctx.drawImage(base, x0, y0, w, h, pad * s, pad * s, w * s, h * s)
  return c
}

async function readScreenshot(file: Blob, techs: A15Tech[]): Promise<{ rows: Row[]; sample?: string }> {
  const { text, digits, glyph, cellText } = await getWorkers()
  const img = await loadImage(file)
  const base = cleaned(img)
  const px = base.getContext("2d")!.getImageData(0, 0, base.width, base.height).data
  const gray = (x: number, y: number) => (x < 0 || y < 0 || x >= base.width || y >= base.height ? 255 : px[(y * base.width + x) * 4])
  // Capturas pequeñas o medianas (letra de ~9 px) se agrandan más: el OCR pierde dígitos finos ("1") a x2
  const s1 = base.width < 1100 ? 3 : 2
  const c1 = scaled(base, s1)
  const c2 = scaled(base, s1 * 1.5)
  const { data } = await text.recognize(c1)
  const lines = (data.lines ?? []) as unknown as OcrLine[]
  const rows: Row[] = []
  let sample: string | undefined
  // Una técnica reconocida siempre sale (si no se leyó el número, vacía y en amarillo para digitarla)
  // raw = lo que dice la pantalla cuando no es un número ("Low", "Out", "High"): se muestra para que se entienda el vacío
  const push = (tech: A15Tech, value: string | null, sure: boolean, unit: string, raw = "") =>
    rows.push({ tech, device: value ?? (/^[a-z*<>]{2,6}$/i.test(raw) ? raw : ""), unit, value: value === null ? "" : toPetslab(tech, value, unit), sure: value !== null && sure && !(tech.max && Number(value) > tech.max) })

  // Valor de una celda: lectura de la línea + solo-números a 2 escalas + dígito por dígito, validadas con el conteo de
  // caracteres de la celda (lib/a15.ts: glyphSpans / pickReading)
  async function readValue(wordText: string, b: OcrBox) {
    const pad = 8
    const cell = async (canvas: HTMLCanvasElement, k: number) => {
      const r = await digits.recognize(canvas, {
        rectangle: { left: Math.max(0, (b.x0 - pad) * k), top: Math.max(0, (b.y0 - pad) * k), width: (b.x1 - b.x0 + 2 * pad) * k, height: (b.y1 - b.y0 + 2 * pad) * k },
      })
      return r.data.text.trim()
    }
    const g = glyphSpans(gray, { x0: b.x0 / s1 - 2, y0: b.y0 / s1 - 2, x1: b.x1 / s1 + 2, y1: b.y1 / s1 + 2 })
    let perGlyph: string | null = null
    if (g && g.spans.length <= 8) {
      let out = ""
      for (let i = 0; i < g.spans.length; i++) {
        const [a, z] = g.spans[i]
        if (g.dots[i]) { out += "."; continue }
        const r = await glyph.recognize(glyphCanvas(base, a, g.top, z - a + 1, g.bottom - g.top + 1))
        const d = r.data.text.trim()
        if (!/^\d$/.test(d)) { out = ""; break }
        out += d
      }
      perGlyph = out || null
    }
    const raws = [wordText, await cell(c1, 1), await cell(c2, 1.5), perGlyph]
    return pickReading(raws, g ? g.spans.length : null)
  }

  // Columnas: por el encabezado (Técnica … Conc.) o, si la captura no lo trae, deducidas de las filas
  const cols = a15Columns(lines) ?? inferA15Columns(lines, techs)
  // Código de la muestra (ej. PIKIHUERTAS26): una sola palabra antes de la tabla
  for (const l of lines) {
    if (cols && l.bbox.y0 >= cols.headerY - 2) break
    const ws = l.words.map(w => stripBorders(w.text)).filter(Boolean)
    if (ws.length === 1 && /^[A-Z0-9_-]{4,}$/i.test(ws[0]) && /\d/.test(ws[0]) && !/^T[EÉ]CNICAS$/i.test(ws[0])) { sample = ws[0]; break }
  }
  if (cols) {
    // El resultado es la columna "Conc." (puede haber una columna "Abs" antes) y la unidad la de "Unidades"
    for (const c of a15CellsByColumns(lines, cols, c1.height)) {
      let tech = matchTech(c.techText, techs)
      let cellName = ""
      if (!tech) {
        const r = c.techRect
        const left = Math.max(0, r.x0), top = Math.max(0, r.y0)
        const t = await cellText.recognize(c1, { rectangle: { left, top, width: Math.min(c1.width, r.x1) - left, height: Math.min(c1.height, r.y1) - top } })
        cellName = t.data.text.replace(/\s+/g, " ").trim()
        tech = matchTech(cellName, techs)
      }
      const { value, sure } = await readValue(c.value.text, c.value.bbox)
      if (tech) push(tech, value, sure, c.unit, c.value.text)
      else {
        // No está en la homologación: sale para homologarla (nombre como lo leyó el OCR)
        const name = (cellName || c.techText).replace(/[^A-Za-z0-9 /().-]/g, "").replace(/\s+/g, " ").trim().toUpperCase()
        if (value !== null && name.replace(/[^A-Z]/g, "").length >= 2 && !rows.some(r => r.tech.name === name)) {
          rows.push({ tech: { name, key: null, label: "Sin homologar" }, device: value ?? "", unit: c.unit, value: value ?? "", sure: false, unknown: true })
        }
      }
    }
  } else {
    for (const line of lines) {
      const words = line.words.map(w => ({ ...w, text: stripBorders(w.text) })).filter(w => w.text.trim())
      const ti = words.findIndex((w, i) => i > 0 && isTypeToken(w.text))
      // Sin columna TIPO: el valor es la primera palabra numérica después del nombre
      const vi = ti > 0 ? ti + 1 : words.findIndex((w, i) => i > 0 && cleanNumber(w.text) !== null)
      if (vi <= 0 || !words[vi]) continue
      const tech = matchTech(words.slice(0, ti > 0 ? ti : vi).map(w => w.text).join(" "), techs)
      if (!tech) continue
      const { value, sure } = await readValue(words[vi].text, words[vi].bbox)
      push(tech, value, sure, words[vi + 1]?.text ?? "")
    }
  }
  URL.revokeObjectURL(img.src)
  return { rows, sample }
}

let nextId = 1

// techs = homologación vigente (lib/a15Map.ts); params = parámetros de Petslab para homologar una técnica nueva
export default function A15Import({ techs, params }: { techs: A15Tech[]; params: { key: string; label: string }[] }) {
  const [open, setOpen] = useState(false)
  const techList = useRef(techs)
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [mapMsg, setMapMsg] = useState<string | null>(null)
  const [images, setImages] = useState<Img[]>([])
  const [rows, setRows] = useState<Row[]>([])
  const [report, setReport] = useState<A15FillReport[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const queue = useRef(Promise.resolve())

  function addFiles(files: File[]) {
    const imgs = files.filter(f => f.type.startsWith("image/"))
    if (imgs.length === 0) return setError("Pega o elige una imagen (captura de pantalla).")
    setError(null)
    setReport(null)
    for (const f of imgs) {
      const id = nextId++
      setImages(list => [...list, { id, url: URL.createObjectURL(f), name: f.name || "captura", status: "leyendo" }])
      // Una imagen a la vez (los lectores del OCR son compartidos)
      queue.current = queue.current.then(async () => {
        try {
          const r = await readScreenshot(f, techList.current)
          setRows(prev => {
            const out = [...prev]
            for (const row of r.rows) {
              const i = out.findIndex(o => o.tech.name === row.tech.name)
              if (i < 0) out.push(row)
              // La misma técnica en dos fotos con valores distintos: queda el último y se marca para revisar
              else out[i] = { ...row, sure: row.sure && out[i].device === row.device }
            }
            return out
          })
          setImages(list => list.map(m => (m.id === id ? { ...m, status: "listo", sample: r.sample, count: r.rows.length } : m)))
        } catch (e) {
          console.error(e)
          setImages(list => list.map(m => (m.id === id ? { ...m, status: "error" } : m)))
        }
      })
    }
  }

  // Ctrl+V con la ventana abierta pega la captura
  useEffect(() => {
    if (!open) return
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? [])
      if (files.some(f => f.type.startsWith("image/"))) {
        e.preventDefault()
        addFiles(files)
      }
    }
    window.addEventListener("paste", onPaste)
    return () => window.removeEventListener("paste", onPaste)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  function fill() {
    const values: Record<string, string> = {}
    for (const r of rows) if (r.tech.key && cleanNumber(r.value) !== null) values[r.tech.key] = cleanNumber(r.value)!
    // El equipo dio un parámetro que Petslab calcula (urea) y no el de origen (BUN): se pasa el de origen despejado
    for (const d of A15_DERIVED) if (values[d.from] !== undefined && values[d.to] === undefined) values[d.to] = String(d.calc(Number(values[d.from])))
    const detail: A15EventDetail = { values, report: [] }
    window.dispatchEvent(new CustomEvent(A15_EVENT, { detail }))
    setReport(detail.report)
  }

  // Homologar una técnica que no estaba en la lista: se guarda para la próxima vez y la fila pasa a ese parámetro
  async function homologate(name: string) {
    const key = mapping[name]
    if (!key) return setMapMsg("Elige el parámetro de Petslab.")
    setMapMsg(null)
    const res = await saveA15Tech({ name, key, gPerL: false, max: "" })
    if (res.error) return setMapMsg(res.error)
    const label = params.find(x => x.key === key)?.label.split(" — ")[0] ?? key
    const tech: A15Tech = { name, key, label }
    techList.current = [...techList.current.filter(t => t.name !== name), tech]
    setRows(list => list.map(r => (r.tech.name === name ? { ...r, tech, unknown: false, sure: false } : r)))
    setMapMsg(`Listo: ${name} queda homologada a ${label}. Revisa el valor y la unidad.`)
  }

  function clear() {
    images.forEach(m => URL.revokeObjectURL(m.url))
    setImages([])
    setRows([])
    setReport(null)
    setError(null)
  }

  const reading = images.some(m => m.status === "leyendo")
  const samples = Array.from(new Set(images.map(m => m.sample).filter(Boolean)))
  const doneFor = (key: string | null) => (report && key ? report.filter(r => r.key === key) : [])

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="border border-salvia-700 text-salvia-700 font-mono text-[9px] tracking-[0.18em] uppercase px-4 py-2 hover:bg-salvia-700 hover:text-bone transition-colors"
      >
        Cargar resultados del A15
      </button>
    )
  }

  return (
    <div className="border border-salvia-700/40 bg-white">
      <div className="bg-salvia-50 border-b border-black/10 px-5 py-3 flex items-center justify-between gap-3">
        <div>
          <p className="font-serif text-[17px] font-medium tracking-[-0.01em]">Resultados del A15</p>
          <p className="font-sans text-xs text-ink-2 mt-0.5">
            Pega (Ctrl+V) o sube las capturas de &quot;Resultados muestra&quot;. Si la lista no cabe en una, toma varias bajando la barra.{" "}
            <a href="/a15" target="_blank" className="text-salvia-700 underline">Ver homologación de nombres</a>
          </p>
        </div>
        <button type="button" onClick={() => { clear(); setOpen(false) }} className="font-mono text-[9px] tracking-[0.15em] uppercase px-3 py-1 border border-black/20 hover:bg-black/5">
          Cerrar
        </button>
      </div>

      <div className="px-5 py-4 space-y-4">
        <div
          onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); addFiles(Array.from(e.dataTransfer.files)) }}
          className="border border-dashed border-black/25 bg-bone/50 px-4 py-5 text-center"
        >
          <p className="font-sans text-sm text-ink">Pega aquí la captura con <strong>Ctrl+V</strong>, arrástrala, o</p>
          <button type="button" onClick={() => fileRef.current?.click()} className="mt-2 bg-ink text-bone font-mono text-[9px] tracking-[0.18em] uppercase px-4 py-2 hover:bg-ink/80">
            Elegir imágenes
          </button>
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={e => { addFiles(Array.from(e.target.files ?? [])); e.target.value = "" }} />
        </div>
        {error && <p className="font-sans text-xs text-red-700">{error}</p>}

        {images.length > 0 && (
          <div className="flex flex-wrap gap-3">
            {images.map(m => (
              <div key={m.id} className="w-36">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={m.url} alt={m.name} className="w-36 h-24 object-cover object-left-top border border-black/10" />
                <p className="font-mono text-[8px] tracking-[0.12em] uppercase mt-1 text-ink-2">
                  {m.status === "leyendo" ? "Leyendo…" : m.status === "error" ? <span className="text-red-700">No se pudo leer</span> : m.count ? `${m.count} valores` : <span className="text-red-700">No encontré valores: usa una captura más grande y nítida</span>}
                </p>
              </div>
            ))}
          </div>
        )}
        {reading && <p className="font-sans text-xs text-ink-2">Leyendo la imagen… la primera vez tarda un poco más (descarga el lector).</p>}
        {samples.length > 0 && (
          <p className="font-sans text-xs text-ink">
            Muestra en el equipo: <strong>{samples.join(", ")}</strong>
            {samples.length > 1 && <span className="text-red-700"> — ¡las fotos son de muestras distintas! Revisa.</span>}
          </p>
        )}

        {rows.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left">
                    {["Técnica A15", "Equipo", "Parámetro Petslab", "Valor", ""].map(h => (
                      <th key={h} className="font-mono text-[8px] tracking-[0.15em] text-salvia-700 uppercase pb-2 pr-3">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => {
                    const done = doneFor(r.tech.key)
                    return (
                      <tr key={r.tech.name} className={`border-t border-black/[0.05] ${r.tech.key || r.unknown ? "" : "opacity-50"}`}>
                        <td className="py-1.5 pr-3 font-mono text-[10px]">{r.tech.name}</td>
                        <td className="py-1.5 pr-3 text-ink-2 whitespace-nowrap">{r.device} {r.unit}</td>
                        <td className="py-1.5 pr-3">
                          {r.unknown ? (
                            <span className="flex flex-wrap items-center gap-1.5">
                              <select value={mapping[r.tech.name] ?? ""} onChange={e => setMapping(m => ({ ...m, [r.tech.name]: e.target.value }))}
                                className="max-w-[220px] border border-amber-500 bg-amber-50 px-1.5 py-1 font-sans text-xs">
                                <option value="">Sin homologar: elige…</option>
                                {params.map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
                              </select>
                              <button type="button" onClick={() => homologate(r.tech.name)}
                                className="font-mono text-[8px] tracking-[0.12em] uppercase bg-salvia-700 text-bone px-2 py-1">Homologar</button>
                            </span>
                          ) : r.tech.key ? r.tech.label : `${r.tech.label} (no se usa)`}
                          {r.tech.key && A15_DERIVED.some(d => d.from === r.tech.key) && !rows.some(o => o.tech.key === A15_DERIVED.find(d => d.from === r.tech.key)!.to) && (
                            <span className="block text-[10px] text-ink-2">{A15_DERIVED.find(d => d.from === r.tech.key)!.note}</span>
                          )}
                        </td>
                        <td className="py-1.5 pr-3">
                          {r.tech.key && (
                            <input
                              value={r.value}
                              onChange={e => setRows(list => list.map((x, j) => (j === i ? { ...x, value: e.target.value, sure: true } : x)))}
                              title={r.sure ? undefined : "Revisa este valor contra la pantalla del equipo"}
                              className={`w-24 border px-2 py-1 font-sans text-xs ${r.sure ? "border-black/20 bg-white" : "border-amber-500 bg-amber-50"}`}
                            />
                          )}
                          {r.tech.gPerL && r.value !== r.device && <span className="ml-2 text-ink-2">g/dL</span>}
                        </td>
                        <td className="py-1.5 font-sans text-[11px] text-ink-2">
                          {!r.sure && r.tech.key && <span className="text-amber-700">Revisar · </span>}
                          {report && r.tech.key && (done.length === 0
                            ? "No está en esta muestra"
                            : done.map(d => `${d.status === "llenado" ? "✓" : d.status === "calculado" ? "Se calcula en" : "Completado (pulsa Editar):"} ${d.exam}`).join(" · "))}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {mapMsg && <p className="font-sans text-xs text-salvia-700">{mapMsg}</p>}
            {rows.some(r => !r.sure && r.tech.key) && (
              <p className="font-sans text-xs text-amber-800">Los valores en amarillo no se leyeron con certeza (o faltan): compáralos con la pantalla del equipo antes de pasarlos.</p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={fill}
                disabled={reading}
                className="bg-salvia-700 text-bone font-mono text-[9px] tracking-[0.18em] uppercase px-4 py-2 hover:bg-salvia-700/90 disabled:opacity-50"
              >
                Pasar a los exámenes
              </button>
              <button type="button" onClick={clear} className="font-mono text-[9px] tracking-[0.15em] uppercase px-3 py-2 border border-black/20 hover:bg-black/5">
                Empezar de nuevo
              </button>
              {report && (
                <p className="font-sans text-xs text-ink">
                  Listo: {report.filter(r => r.status === "llenado").length} valores pasados. Revisa cada examen y dale <strong>Guardar</strong> (o Guardar borrador).
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
