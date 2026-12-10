import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto"
import { Prisma } from "@prisma/client"
import { prisma } from "./db"

// Integración con Siigo Nube (API v1, https://api.siigo.com). Solo servidor.
// Credenciales de integración (usuario API = correo + access key, se generan en Siigo) y los valores por
// defecto de la factura (tipo de comprobante FV, forma de pago, vendedor, producto, impuesto) viven en
// LabSetting "siigo"; la access key va cifrada con NEXTAUTH_SECRET. Nunca en el código ni en el repo.

const API = "https://api.siigo.com"
const PARTNER_ID = "PetsLab"
const KEY = "siigo"

export type SiigoSettings = {
  username: string
  accessKeyEnc: string // AES-256-GCM (iv.tag.data en base64)
  documentId: number | null // comprobante de factura de venta (FV)
  // Formas de pago de Siigo equivalentes a lo registrado en Petslab (OrderExam.paymentMethod / amountPaid):
  paymentCash: number | null // lo pagado en efectivo
  paymentTransfer: number | null // lo pagado por transferencia
  paymentCredit: number | null // lo que no se ha pagado (cuenta por cobrar / crédito)
  sellerId: number | null // vendedor (usuario de Siigo)
  productCode: string // producto/servicio con el que se factura cada examen
  taxId: number | null // impuesto de los ítems (ej. IVA); null = sin impuesto
  taxPercent: number // para calcular el total del pago
  dueDays: number // plazo de la parte por cobrar (días)
  sendEmail: boolean // Siigo envía la factura al correo de facturación del cliente
}
export const SIIGO_DEFAULTS: Omit<SiigoSettings, "username" | "accessKeyEnc"> = {
  documentId: null, paymentCash: null, paymentTransfer: null, paymentCredit: null, sellerId: null, productCode: "", taxId: null, taxPercent: 0, dueDays: 0, sendEmail: true,
}

const cipherKey = () => createHash("sha256").update(`siigo:${process.env.NEXTAUTH_SECRET ?? ""}`).digest()
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv("aes-256-gcm", cipherKey(), iv)
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()])
  return [iv, c.getAuthTag(), data].map(b => b.toString("base64")).join(".")
}
function decryptSecret(enc: string): string {
  const [iv, tag, data] = enc.split(".").map(s => Buffer.from(s, "base64"))
  const d = createDecipheriv("aes-256-gcm", cipherKey(), iv)
  d.setAuthTag(tag)
  return Buffer.concat([d.update(data), d.final()]).toString("utf8")
}

export async function getSiigoSettings(): Promise<SiigoSettings | null> {
  const row = await prisma.labSetting.findUnique({ where: { key: KEY } })
  const v = row?.value as Partial<SiigoSettings> | null
  if (!v?.username || !v.accessKeyEnc) return null
  return { ...SIIGO_DEFAULTS, ...v } as SiigoSettings
}
export async function saveSiigoSettings(s: SiigoSettings) {
  const value = s as unknown as Prisma.InputJsonValue
  await prisma.labSetting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } })
}
export const siigoReady = (s: SiigoSettings | null): s is SiigoSettings =>
  !!s && !!s.documentId && !!s.productCode && !!s.sellerId && !!s.paymentCash && !!s.paymentTransfer && !!s.paymentCredit

// ── API ────────────────────────────────────────────────────────────────────────────────────────────
export class SiigoError extends Error {}

// El token de Siigo dura 24 h y pedir muchos seguidos hace que Siigo los rechace: se reutiliza 30 min por instancia
let cached: { key: string; tok: string; until: number } | null = null
async function token(s: Pick<SiigoSettings, "username" | "accessKeyEnc">): Promise<string> {
  const key = `${s.username}|${s.accessKeyEnc}`
  if (cached && cached.key === key && cached.until > Date.now()) return cached.tok
  const tok = await freshToken(s)
  cached = { key, tok, until: Date.now() + 30 * 60000 }
  return tok
}
async function freshToken(s: Pick<SiigoSettings, "username" | "accessKeyEnc">, tries = 0): Promise<string> {
  const r = await fetch(`${API}/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Partner-Id": PARTNER_ID },
    body: JSON.stringify({ username: s.username, access_key: decryptSecret(s.accessKeyEnc) }),
    cache: "no-store",
  })
  if (r.status === 429 && tries < 4) {
    await new Promise(res => setTimeout(res, 2500 * (tries + 1)))
    return freshToken(s, tries + 1)
  }
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.access_token) throw new SiigoError("Siigo no aceptó las credenciales (usuario API o access key).")
  return j.access_token as string
}

async function api<T>(tok: string, path: string, init?: { method?: string; body?: unknown }, tries = 0): Promise<T> {
  const r = await fetch(`${API}${path}`, {
    method: init?.method ?? "GET",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok}`, "Partner-Id": PARTNER_ID },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  })
  // Límite de consultas de Siigo (lo comparte el mismo usuario API con otras integraciones): espera y reintenta
  if (r.status === 429 && tries < 4) {
    await new Promise(res => setTimeout(res, 2500 * (tries + 1)))
    return api<T>(tok, path, init, tries + 1)
  }
  const j = await r.json().catch(() => ({}))
  if (!r.ok) {
    const msgs = (j?.Errors ?? j?.errors ?? []) as { Message?: string; message?: string; Params?: string[] }[]
    const text = msgs.map(m => m.Message ?? m.message).filter(Boolean).join(" · ")
    throw new SiigoError(text || `Siigo respondió ${r.status}`)
  }
  return j as T
}

// Probar credenciales (sin guardar)
export async function testSiigoCredentials(username: string, accessKey: string) {
  await freshToken({ username, accessKeyEnc: encryptSecret(accessKey) })
}

// Listas paginadas de Siigo (máx. 100 por página): trae todas, de a 5 páginas en paralelo
type Paged<T> = { results?: T[]; pagination?: { page: number; page_size: number; total_results: number } }
async function allPages<T>(tok: string, path: string): Promise<T[]> {
  const sep = path.includes("?") ? "&" : "?"
  const first = await api<Paged<T>>(tok, `${path}${sep}page_size=100&page=1`)
  const out = [...(first.results ?? [])]
  const pages = Math.ceil((first.pagination?.total_results ?? out.length) / 100)
  for (let p = 2; p <= pages; p += 5) {
    const batch = await Promise.all(Array.from({ length: Math.min(5, pages - p + 1) }, (_, i) => api<Paged<T>>(tok, `${path}${sep}page_size=100&page=${p + i}`)))
    for (const b of batch) out.push(...(b.results ?? []))
  }
  return out
}

// Listas para elegir los valores por defecto en la pantalla de configuración
export async function siigoCatalogs(s: SiigoSettings) {
  const t = await token(s)
  const [documents, payments, users, taxes, products] = await Promise.all([
    api<{ id: number; name: string; code?: number; active?: boolean; electronic_type?: string }[]>(t, "/v1/document-types?type=FV"),
    api<{ id: number; name: string; type?: string; active?: boolean }[]>(t, "/v1/payment-types?document_type=FV"),
    allPages<{ id: number; first_name: string; last_name: string; active?: boolean }>(t, "/v1/users"),
    api<{ id: number; name: string; type?: string; percentage?: number; active?: boolean }[]>(t, "/v1/taxes"),
    allPages<{ code: string; name: string; active?: boolean; type?: string }>(t, "/v1/products"),
  ])
  return {
    documents: documents.filter(d => d.active !== false).map(d => ({ id: d.id, name: `${d.name}${d.code ? ` (FV-${d.code})` : ""}${d.electronic_type && d.electronic_type !== "NoElectronic" ? " · electrónica" : ""}` })),
    payments: payments.filter(p => p.active !== false).map(p => ({ id: p.id, name: p.name })),
    users: users.filter(u => u.active !== false).map(u => ({ id: u.id, name: `${u.first_name} ${u.last_name}`.trim() })),
    taxes: taxes.filter(x => x.active !== false).map(x => ({ id: x.id, name: x.name, percent: x.percentage ?? 0 })),
    products: products.filter(p => p.active !== false).map(p => ({ code: p.code, name: p.name.trim() })).sort((a, b) => a.name.localeCompare(b.name, "es")),
  }
}

// ── Cliente ────────────────────────────────────────────────────────────────────────────────────────
// NIT sin puntos ni dígito de verificación ("901.234.567-7" → "901234567")
export const nitDigits = (nit: string) => nit.split("-")[0].replace(/\D/g, "")

// Dígito de verificación del NIT (DIAN)
export function nitCheckDigit(nit: string): number {
  const w = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71]
  const d = nit.replace(/\D/g, "").split("").reverse()
  const sum = d.reduce((n, c, i) => n + Number(c) * w[i], 0)
  const r = sum % 11
  return r > 1 ? 11 - r : r
}

// Ciudad → códigos DANE que pide Siigo (Valle del Cauca y principales); por defecto Cali
const CITIES: Record<string, [string, string]> = {
  cali: ["76", "76001"], palmira: ["76", "76520"], jamundi: ["76", "76364"], yumbo: ["76", "76892"],
  candelaria: ["76", "76130"], tulua: ["76", "76834"], buga: ["76", "76111"], cartago: ["76", "76147"],
  buenaventura: ["76", "76109"], bogota: ["11", "11001"], medellin: ["05", "05001"], pereira: ["66", "66001"],
  popayan: ["19", "19001"], barranquilla: ["08", "08001"], cartagena: ["13", "13001"], bucaramanga: ["68", "68001"],
}
const cityCodes = (city: string | null) => {
  const k = (city ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "")
  const [state_code, city_code] = CITIES[k] ?? CITIES.cali
  return { country_code: "Co", state_code, city_code }
}

export type SiigoClient = { name: string; nit: string | null; phone: string | null; billingEmail: string | null; address: string | null; city: string | null; contactName: string | null }

// Lo que le falta a un cliente para poder facturarle en Siigo a su nombre (sin correo sí se factura, solo no se envía)
export function missingForSiigo(c: SiigoClient): string[] {
  return [
    !(c.nit && nitDigits(c.nit)) && "NIT o cédula",
    !c.address && "dirección",
  ].filter((x): x is string => !!x)
}

// Busca un cliente en Siigo por identificación (para revisar, p. ej., el consumidor final)
export async function findSiigoCustomer(s: SiigoSettings, identification: string) {
  const t = await token(s)
  const r = await api<{ results?: { id: string; identification: string; name: string[]; id_type?: { code: string }; person_type?: string }[] }>(t, `/v1/customers?identification=${identification}`)
  return r.results?.[0] ?? null
}

async function ensureCustomer(t: string, c: SiigoClient): Promise<string> {
  const id = nitDigits(c.nit!)
  const found = await api<{ results?: { identification: string }[] }>(t, `/v1/customers?identification=${id}`)
  if (found.results?.length) return id
  // NIT de empresa (9 dígitos que empiezan por 8 o 9) → persona jurídica; si no, cédula de persona natural
  const company = id.length === 9 && /^[89]/.test(id)
  // Siigo rechaza ("Invalid name") nombres con apóstrofos y otros signos (ej. "DOGTOR'S CAT"): solo letras, números,
  // espacios y . , -; el "&" pasa a "Y"
  const clean = (s: string) => s.replace(/&/g, " Y ").replace(/[^\p{L}\p{N} .,-]/gu, "").replace(/\s+/g, " ").trim()
  c = { ...c, name: clean(c.name), contactName: c.contactName ? clean(c.contactName) || null : null }
  const words = c.name.replace(/^(dra?|doctora?)\.?\s+/i, "").split(/\s+/) // sin "Dr." / "Dra." en el nombre de la persona
  await api(t, "/v1/customers", {
    method: "POST",
    body: {
      type: "Customer",
      person_type: company ? "Company" : "Person",
      id_type: company ? "31" : "13",
      identification: id,
      ...(company ? { check_digit: String(nitCheckDigit(id)) } : {}),
      name: company ? [c.name.trim()] : [words.slice(0, Math.ceil(words.length / 2)).join(" "), words.slice(Math.ceil(words.length / 2)).join(" ") || "."],
      address: { address: c.address, city: cityCodes(c.city) },
      phones: c.phone ? [{ number: c.phone.replace(/\D/g, "").slice(-10) }] : [],
      contacts: [{ first_name: (c.contactName ?? c.name).split(" ")[0], last_name: (c.contactName ?? c.name).split(" ").slice(1).join(" ") || ".", ...(c.billingEmail ? { email: c.billingEmail } : {}) }],
    },
  })
  return id
}

// ── Factura ────────────────────────────────────────────────────────────────────────────────────────
// Cliente genérico de la DIAN para quien no tiene datos (ya existe en Siigo: cédula 222222222222, "Consumidor Final")
export const CONSUMIDOR_FINAL = "222222222222"

export type SiigoLine = { description: string; price: number }
// Cómo se pagó lo que se factura, según Petslab (la suma es el total neto de los ítems)
export type SiigoPaymentSplit = { cash: number; transfer: number; credit: number }

// client = null → se factura a consumidor final
// dueDays: plazo de la parte por cobrar (las órdenes a crédito traen el suyo, lib/credit.ts); si no, el de la configuración
export async function createSiigoInvoice(s: SiigoSettings, client: SiigoClient | null, lines: SiigoLine[], split: SiigoPaymentSplit, observations: string, dueDays?: number) {
  if (!siigoReady(s)) throw new SiigoError("Falta configurar Siigo (comprobante, producto, vendedor y las formas de pago de efectivo, transferencia y por cobrar).")
  const missing = client ? missingForSiigo(client) : []
  if (missing.length) throw new SiigoError(`Al cliente le falta: ${missing.join(", ")}.`)
  const t = await token(s)
  const identification = client ? await ensureCustomer(t, client) : CONSUMIDOR_FINAL
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" })
  const due = new Date(Date.now() + (dueDays ?? s.dueDays) * 86400000).toLocaleDateString("en-CA", { timeZone: "America/Bogota" })
  const items = lines.map(l => ({
    code: s.productCode,
    description: l.description.slice(0, 200),
    quantity: 1,
    price: Math.round(l.price),
    ...(s.taxId ? { taxes: [{ id: s.taxId }] } : {}),
  }))
  const total = Math.round(items.reduce((n, i) => n + i.price * (1 + (s.taxId ? s.taxPercent / 100 : 0)), 0) * 100) / 100
  // Pagos: cada parte con su forma de pago de Siigo; si hay impuesto se reparte en proporción. El último
  // pago absorbe el redondeo para que la suma sea exactamente el total de la factura.
  const base = split.cash + split.transfer + split.credit
  const parts = ([[s.paymentCash, split.cash, today], [s.paymentTransfer, split.transfer, today], [s.paymentCredit, split.credit, due]] as const)
    .filter(([, v]) => v > 0)
  if (parts.length === 0 || base <= 0) throw new SiigoError("La factura no tiene valor.")
  let assigned = 0
  const payments = parts.map(([id, v, date], i) => {
    const value = i === parts.length - 1 ? Math.round((total - assigned) * 100) / 100 : Math.round((v / base) * total * 100) / 100
    assigned += value
    return { id, value, due_date: date }
  })
  const inv = await api<{ id: string; name: string; number?: number }>(t, "/v1/invoices", {
    method: "POST",
    body: {
      document: { id: s.documentId },
      date: today,
      customer: { identification, branch_office: 0 },
      ...(s.sellerId ? { seller: s.sellerId } : {}),
      observations: observations.slice(0, 4000),
      items,
      payments,
      stamp: { send: true }, // factura electrónica a la DIAN
      mail: { send: s.sendEmail && !!client?.billingEmail }, // Siigo la envía al correo del cliente
    },
  })
  // Con mail.send Siigo envía el correo solo, unos minutos después de que la DIAN la acepta (antes sale "not_sent")
  return { id: inv.id, name: inv.name, total }
}

// Consulta una factura emitida (estado ante la DIAN, totales)
export async function getSiigoInvoice(s: SiigoSettings, id: string) {
  const t = await token(s)
  return api<{ name: string; date: string; total: number; customer?: { identification: string }; stamp?: { status?: string; cufe?: string; observations?: string; errors?: string }; mail?: { status?: string; observations?: string }; public_url?: string }>(t, `/v1/invoices/${id}`)
}

// Reenvía por correo una factura ya emitida (Siigo adjunta el PDF y el XML de la DIAN)
export async function sendSiigoInvoiceMail(s: SiigoSettings, id: string, email: string) {
  const t = await token(s)
  return api<unknown>(t, `/v1/invoices/${id}/mail`, { method: "POST", body: { mail_to: email } })
}

// Facturas emitidas desde una fecha (AAAA-MM-DD), con su estado ante la DIAN
export async function listSiigoInvoices(s: SiigoSettings, dateStart: string) {
  const t = await token(s)
  return allPages<{ id: string; name: string; date: string; total: number; stamp?: { status?: string; observations?: string }; mail?: { status?: string } }>(t, `/v1/invoices?date_start=${dateStart}`)
}

// Consulta GET genérica (diagnóstico desde scripts del servidor)
export async function siigoGet<T>(s: SiigoSettings, path: string) {
  return api<T>(await token(s), path)
}

// ── Recibos de caja (pagos de facturas ya emitidas por cobrar, lib/siigoReceipts.ts) ─────────────────────
// Comprobante "Recibo de caja" (RC-1) y centro de costo PETSLAB en Siigo. Las formas de pago son las mismas de la
// factura: paymentCash = "Efectivo Petslab", paymentTransfer = "Transferencia Petslab" (cada una con su cuenta contable).
export const SIIGO_RC_DOCUMENT = 16957
export const SIIGO_COST_CENTER = 1002

export type SiigoInvoiceRef = {
  id: string; name: string; date: string; total: number; balance: number
  customer?: { identification: string; branch_office?: number }
  payments?: { id: number; name: string; value: number; due_date?: string }[]
}
export async function findSiigoInvoiceByName(s: SiigoSettings, name: string): Promise<SiigoInvoiceRef | null> {
  const r = await api<{ results?: SiigoInvoiceRef[] }>(await token(s), `/v1/invoices?name=${encodeURIComponent(name)}`)
  return r.results?.find(i => i.name === name) ?? null
}

// Recibo de caja que abona a la factura (DebtPayment) por `value`
export async function createSiigoReceipt(s: SiigoSettings, inv: SiigoInvoiceRef, value: number, method: "EFECTIVO" | "TRANSFERENCIA", observations: string) {
  const m = inv.name.match(/^(.*)-(\d+)$/)
  if (!m) throw new SiigoError(`No se reconoce el número de factura ${inv.name}.`)
  const paymentId = method === "TRANSFERENCIA" ? s.paymentTransfer : s.paymentCash
  if (!paymentId || !inv.customer?.identification) throw new SiigoError("Falta la forma de pago o el cliente de la factura.")
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" })
  const due = inv.payments?.find(p => p.due_date)?.due_date ?? inv.date
  return api<{ id: string; name: string }>(await token(s), "/v1/vouchers", {
    method: "POST",
    body: {
      document: { id: SIIGO_RC_DOCUMENT },
      date: today,
      type: "DebtPayment",
      cost_center: SIIGO_COST_CENTER,
      customer: { identification: inv.customer.identification, branch_office: inv.customer.branch_office ?? 0 },
      items: [{ due: { prefix: m[1], consecutive: Number(m[2]), quote: 1, date: due }, value: Math.round(value) }],
      payment: { id: paymentId, value: Math.round(value) },
      observations: observations.slice(0, 4000),
    },
  })
}

export async function deleteSiigoVoucher(s: SiigoSettings, id: string) {
  await api<unknown>(await token(s), `/v1/vouchers/${id}`, { method: "DELETE" })
}
