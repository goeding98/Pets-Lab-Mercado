// Equipo de química A15: equivalencia de sus "técnicas" con los parámetros de Petslab (ExamField.key) y
// lectura de la tabla "Resultados muestra" que el microbiólogo copia como captura de pantalla. La foto se lee
// en el navegador (OCR, muestras/[id]/A15Import.tsx) y los valores se pasan a los formularios pendientes de la
// muestra con el evento A15_EVENT; ahí se revisan/editan y se guardan como siempre.

export type A15Tech = {
  name: string // como lo muestra el equipo
  key: string | null // ExamField.key en Petslab (null = no lo usamos)
  label: string
  gPerL?: boolean // el equipo lo da en g/L; Petslab lo usa en g/dL (÷ 10)
  max?: number // valor máximo creíble en la unidad del equipo: más alto = el OCR leyó mal ("56" por 0,56) → Revisar
}

export const A15_TECHS: A15Tech[] = [
  { name: "ALBUMIN", key: "albumina", label: "Albúmina", gPerL: true, max: 80 },
  { name: "ALP-AMP", key: "fosfatasa_alcalina_alkp", label: "Fosfatasa Alcalina", max: 5000 },
  { name: "ALT", key: "alt_gpt", label: "ALT/GPT", max: 5000 },
  { name: "AST", key: "ast_got", label: "AST/GOT", max: 5000 },
  { name: "BILI DIRECT DPD", key: "bilirrubina_directa", label: "Bilirrubina Directa", max: 40 },
  { name: "BILI TOTAL DPD", key: "bilirrubina_total", label: "Bilirrubina Total", max: 50 },
  { name: "CALCIUM ARSENAZO", key: "calcio", label: "Calcio", max: 25 },
  { name: "CHOLESTEROL", key: "colesterol", label: "Colesterol", max: 1500 },
  { name: "CREATININE", key: "creatinina", label: "Creatinina", max: 20 },
  { name: "g-GT", key: "ggt", label: "GGT", max: 500 },
  { name: "GLUCOSE", key: "glucosa", label: "Glucosa", max: 1000 },
  { name: "LIPASE", key: "lipasa", label: "Lipasa", max: 10000 },
  { name: "PHOSPHORUS", key: "fosforo", label: "Fósforo", max: 30 },
  { name: "PROTEIN TOTAL", key: "proteinas_totales", label: "Proteínas Totales", gPerL: true, max: 150 },
  { name: "TRIGLYCERIDES", key: "trigliceridos", label: "Triglicéridos", max: 5000 },
  { name: "UREA UV", key: "urea", label: "Urea", max: 600 },
  { name: "AMYLASE DIRECT", key: "amilasa", label: "Amilasa", max: 10000 },
  { name: "FRUCTOSAMINE", key: "fructosamina", label: "Fructosamina", max: 1500 },
  { name: "ALBUMIN/GLOBULIN RATIO", key: null, label: "Relación A/G" }, // el equipo la redondea a 0; Petslab la calcula
  { name: "BUN", key: "nitrogeno_ureico_bun", label: "Nitrógeno Ureico (BUN)", max: 300 },
  { name: "BUN/CREATININE", key: null, label: "Relación BUN/Creatinina" },
  { name: "GLOBULIN", key: "globulinas", label: "Globulinas", gPerL: true, max: 150 },
  { name: "INDIRECT BILIRUB DPD", key: "bilirrubina_indirecta", label: "Bilirrubina Indirecta", max: 40 },
  { name: "VLDL 2", key: null, label: "VLDL" },
]

export const A15_KEYS = new Set(A15_TECHS.flatMap(t => (t.key ? [t.key] : [])))

// Exámenes donde un mismo key NO es química de suero (ej. glucosa/albúmina del Citoquímico de Líquido)
export const isA15Excluded = (examOrSection: string) => /citoqu|l[ií]quido|efusi|orina/i.test(examOrSection)

// Clave de un campo para el A15: las promociones renombran los repetidos (key__2)
export const a15KeyOf = (key: string | null) => (key ? key.replace(/__\d+$/, "") : null)

// Evento que la ventana de importación lanza y cada ExamResultForm escucha. Los formularios anotan en
// `report` qué llenaron (el evento se despacha síncrono, así la ventana muestra el resultado enseguida).
export const A15_EVENT = "petslab:a15"
export type A15FillReport = { key: string; exam: string; status: "llenado" | "calculado" | "bloqueado" }
export type A15EventDetail = { values: Record<string, string>; report: A15FillReport[] }

// ── Lectura de la tabla ───────────────────────────────────────────────────────────────────────────
const compact = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "")

function lev(a: string, b: string) {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]
    d[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j]
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = tmp
    }
  }
  return d[b.length]
}

// Técnica del A15 que corresponde a un nombre leído (tolera errores del OCR y nombres cortados "ALBUMIN/GLOBULIN R...")
export function matchTech(raw: string): A15Tech | null {
  const name = compact(raw)
  if (name.length < 2) return null
  const truncated = /\.\.\.|…/.test(raw)
  let best: { t: A15Tech; d: number } | null = null
  for (const t of A15_TECHS) {
    const full = compact(t.name)
    let d = lev(name, full)
    if ((truncated || name.length >= 8) && full.length > name.length) d = Math.min(d, lev(name, full.slice(0, name.length)) + (truncated ? 0 : 1))
    if (!best || d < best.d || (d === best.d && full.length > compact(best.t.name).length)) best = { t, d }
  }
  if (!best) return null
  const allowed = name.length <= 4 ? 0 : Math.max(1, Math.floor(name.length * 0.3))
  return best.d <= allowed ? best.t : null
}

// "13,95" → "13.95"; null si no es un número
export function cleanNumber(raw: string): string | null {
  const s = raw.trim().replace(",", ".").replace(/[^0-9.\-]/g, "")
  return /^-?\d+(\.\d+)?$/.test(s) ? String(Number(s)) : null
}

// Columna "TIPO" de la tabla (SER = suero; el OCR a veces lee SFR, 5ER…)
export const isTypeToken = (w: string) => /^([S5][EF][RP]|PLA|URI|CSF|SAN)$/i.test(w.trim())

// Valor en la unidad de Petslab: g/L → g/dL para albúmina, proteínas y globulinas
export function toPetslab(t: A15Tech, value: string, unitRead: string): string {
  const u = unitRead.toLowerCase().replace(/\s/g, "")
  const inGPerL = t.gPerL && !u.includes("dl") // si el equipo se configura en g/dL no se convierte
  if (!inGPerL) return value
  return String(Math.round((Number(value) / 10) * 100) / 100)
}

// Prepara la captura para el OCR (sobre los píxeles RGBA, en el lugar): la pasa a gris y borra las líneas de la
// cuadrícula de la tabla (filas/columnas casi enteras oscuras), que el OCR lee como "|", "[" o "1" pegados a los
// valores ("[SER", "|39", "118.10").
export function cleanForOcr(px: Uint8ClampedArray | Uint8Array, w: number, h: number) {
  const dark = new Uint8Array(w * h)
  const gray = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) gray[i] = Math.round(0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2])
  // Filas SELECCIONADAS en el equipo: fondo azul oscuro con letra blanca. Cada línea de píxeles se lleva a "letra oscura
  // sobre fondo claro": si su fondo (la mediana) es oscuro se invierte, y se estira el contraste para que el fondo quede
  // blanco. Sin esto, la regla de abajo (línea >50 % oscura = borde de la tabla) borraba las filas azules enteras.
  const hist = new Uint32Array(256)
  for (let y = 0; y < h; y++) {
    hist.fill(0)
    for (let x = 0; x < w; x++) hist[gray[y * w + x]]++
    let acc = 0, median = 255
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc * 2 >= w) { median = v; break } }
    const inverted = median < 128
    const bg = inverted ? 255 - median : median
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const g = inverted ? 255 - gray[i] : gray[i]
      gray[i] = bg > 0 ? Math.min(255, Math.round((g * 255) / bg)) : g
    }
  }
  for (let i = 0; i < w * h; i++) {
    const g = gray[i]
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = g
    dark[i] = g < 140 ? 1 : 0
  }
  const white = (i: number) => { px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = 255 }
  for (let y = 0; y < h; y++) {
    let n = 0
    for (let x = 0; x < w; x++) n += dark[y * w + x]
    if (n > w * 0.5) for (let x = 0; x < w; x++) white(y * w + x)
  }
  for (let x = 0; x < w; x++) {
    // Línea vertical: un tramo oscuro continuo largo (las letras nunca lo forman)
    let run = 0, start = 0
    for (let y = 0; y <= h; y++) {
      if (y < h && dark[y * w + x]) { if (run === 0) start = y; run++ }
      else {
        if (run > Math.max(25, h * 0.3)) for (let k = start; k < start + run; k++) white(k * w + x)
        run = 0
      }
    }
  }
}

// ── Lectura por columnas (con encabezado) ─────────────────────────────────────────────────────────
// La pantalla "Resultados muestra" puede traer las columnas Abs y Conc.: el resultado es Conc., no el primer número.
// Si el OCR encuentra la fila de encabezado (Técnica … Conc.), cada palabra se asigna a su columna por posición.
export type OcrBox = { x0: number; y0: number; x1: number; y1: number }
export type OcrWord = { text: string; bbox: OcrBox }
export type OcrLine = { words: OcrWord[]; bbox: OcrBox }
export type A15Columns = { headerY: number; tech: [number, number]; conc: [number, number]; unit: [number, number] }
export type A15Cell = { techText: string; techRect: OcrBox; value: OcrWord; unit: string }

const cx = (b: OcrBox) => (b.x0 + b.x1) / 2
export function a15Columns(lines: OcrLine[]): A15Columns | null {
  for (const l of lines) {
    const hs = l.words.filter(w => /[a-zñáéíóú]{2,}/i.test(w.text))
    const ti = hs.findIndex(w => /^t[eé]cnica/i.test(w.text))
    const ci = hs.findIndex(w => /^conc/i.test(w.text))
    if (ti < 0 || ci < 0 || ci < ti) continue
    // Límites de cada columna: a mitad de camino entre el centro de su encabezado y el del vecino
    const range = (i: number): [number, number] => [
      i > 0 ? (cx(hs[i - 1].bbox) + cx(hs[i].bbox)) / 2 : 0,
      i < hs.length - 1 ? (cx(hs[i].bbox) + cx(hs[i + 1].bbox)) / 2 : Infinity,
    ]
    const ui = hs.findIndex((w, i) => i > ci && /^unid/i.test(w.text))
    const conc = range(ci)
    return { headerY: l.bbox.y1, tech: range(ti), conc, unit: ui > 0 ? range(ui) : [conc[1], conc[1] + (conc[1] - conc[0]) * 1.5] }
  }
  return null
}

// Filas de datos debajo del encabezado: la que tenga un número en la columna Conc. Devuelve también el rectángulo de la
// celda "Técnica" de esa fila (hasta la mitad del espacio con las filas vecinas) para leer el nombre aparte: hay nombres en
// dos renglones (CALCIUM / ARSENAZO) que el OCR de la línea completa revuelve.
export function a15CellsByColumns(lines: OcrLine[], cols: A15Columns, imgHeight: number): A15Cell[] {
  const inside = (w: OcrWord, [a, b]: [number, number]) => cx(w.bbox) >= a && cx(w.bbox) < b
  const data = lines
    .filter(l => l.bbox.y0 >= cols.headerY - 2)
    .map(l => ({ l, value: l.words.find(w => inside(w, cols.conc) && cleanNumber(stripBorders(w.text)) !== null) }))
    .filter((r): r is { l: OcrLine; value: OcrWord } => !!r.value)
  return data.map(({ l, value }, i) => {
    const prev = data[i - 1]?.l.bbox, next = data[i + 1]?.l.bbox
    const top = prev ? (prev.y1 + l.bbox.y0) / 2 : Math.max(cols.headerY, l.bbox.y0 - (l.bbox.y1 - l.bbox.y0))
    const bottom = next ? (l.bbox.y1 + next.y0) / 2 :Math.min(imgHeight, l.bbox.y1 + (l.bbox.y1 - l.bbox.y0))
    return {
      techText: l.words.filter(w => inside(w, cols.tech)).map(w => stripBorders(w.text)).join(" "),
      techRect: { x0: cols.tech[0], y0: top, x1: cols.tech[1], y1: bottom },
      value: { ...value, text: stripBorders(value.text) },
      unit: l.words.filter(w => inside(w, cols.unit)).map(w => stripBorders(w.text)).join(" "),
    }
  })
}

// ── Conteo de caracteres de una celda ──────────────────────────────────────────────────────────────
// La letra del A15 es tan pequeña que el OCR a veces pierde un dígito ("31" → "3": el "1" mide 1 píxel de ancho). En la
// imagen limpia los caracteres no se tocan: separando por columnas en blanco se sabe cuántos hay (la coma/punto también
// cuenta) y dónde está cada uno. Con eso se valida cuál lectura es la correcta y se puede leer dígito por dígito.
export type Glyphs = { top: number; bottom: number; spans: [number, number][]; dots: boolean[] }
export function glyphSpans(gray: (x: number, y: number) => number, box: OcrBox): Glyphs | null {
  const x0 = Math.max(0, Math.floor(box.x0)), x1 = Math.ceil(box.x1), y0 = Math.max(0, Math.floor(box.y0)), y1 = Math.ceil(box.y1)
  const ink = (x: number, y: number) => gray(x, y) < 160
  let top = Infinity, bottom = -1
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (ink(x, y)) { top = Math.min(top, y); bottom = Math.max(bottom, y) }
  if (bottom < 0 || bottom - top < 4) return null
  const spans: [number, number][] = []
  for (let x = x0; x < x1; x++) {
    let has = false
    for (let y = top; y <= bottom && !has; y++) has = ink(x, y)
    if (!has) continue
    const s = x
    while (x + 1 < x1 && (() => { for (let y = top; y <= bottom; y++) if (ink(x + 1, y)) return true; return false })()) x++
    spans.push([s, x])
  }
  // Separador decimal: solo tiene tinta en la parte baja
  const dots = spans.map(([a, b]) => {
    for (let y = top; y < bottom - 2; y++) for (let x = a; x <= b; x++) if (ink(x, y)) return false
    return true
  })
  return spans.length ? { top, bottom, spans, dots } : null
}
// Caracteres (dígitos y separadores) de una lectura cruda del OCR
export const charCount = (raw: string | null) => (raw ?? "").replace(/[^0-9.,-]/g, "").length

// Elige el valor entre varias lecturas crudas. Con el conteo de caracteres: gana la más repetida de las que tienen esa
// cantidad. Devuelve también si es seguro.
export function pickReading(raws: (string | null)[], count: number | null): { value: string | null; sure: boolean } {
  const reads = raws.map(r => ({ raw: r, val: r == null ? null : cleanNumber(r) })).filter((r): r is { raw: string; val: string } => r.val !== null)
  if (reads.length === 0) return { value: null, sure: false }
  const pool = count ? reads.filter(r => charCount(r.raw) === count) : reads
  const use = pool.length ? pool : reads
  const counts = new Map<string, number>()
  for (const r of use) counts.set(r.val, (counts.get(r.val) ?? 0) + 1)
  const [top, n] = Array.from(counts.entries()).sort((a, z) => z[1] - a[1])[0]
  // Seguro: el conteo de caracteres se conoce y al menos dos lecturas válidas coinciden y son mayoría
  return { value: top, sure: !!count && pool.length > 0 && n >= 2 && n * 2 > use.length }
}

// Quita restos de bordes pegados a una palabra leída: "[SER" → "SER", "|39" → "39"
export const stripBorders = (s: string) => s.replace(/^[\[\]|(){}_!]+|[\[\]|(){}_!]+$/g, "")
