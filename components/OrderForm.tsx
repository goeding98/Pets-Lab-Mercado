"use client"
import { useState, useTransition } from "react"
import type { ExamTemplate, Clinic } from "@prisma/client"
import { PAYMENT_METHODS, formatCOP } from "@/lib/payment"
import { isCorte, termLabel } from "@/lib/creditTerms"

// Formulario de ingreso de una muestra/orden. Lo usan el staff (/muestras/nueva) y las clínicas
// desde el Portal Vet (/portal-vet/nueva), para que ambos pidan exactamente los mismos datos.
// Sin `clinics` no se muestra el selector de clínica (en el portal la clínica es la de la sesión y
// sus sedes llegan en `branches`). Si la clínica tiene sedes, hay que elegir una.
// `paymentOption` (solo staff) agrega la casilla "Ya pagó": las clínicas no marcan su propio pago.

type BranchOption = { id: string; name: string; address: string }

const AREAS = [
  "Promociones",
  "Perfiles",
  "Hematología",
  "Química Sanguínea",
  "Urianálisis",
  "Coproparasitología",
  "Dermatología",
  "Endocrinología",
  "Microbiología",
  "Inmunología / Serología",
  "Histología e Histopatología",
  "PCR",
]

export default function OrderForm({
  templates,
  clinics,
  branches: ownBranches,
  action,
  submitLabel = "Registrar muestra →",
  pendingLabel = "Registrando…",
  paymentOption = false,
  discounts = [],
  creditLines = [],
  debts = [],
  readyCheck = false,
}: {
  templates: (ExamTemplate & { clients?: { id: string }[] })[]
  clinics?: (Clinic & { branches: BranchOption[] })[]
  branches?: BranchOption[]
  action: (fd: FormData) => Promise<void | { error?: string }> // { error }: se muestra sin perder lo digitado
  submitLabel?: string
  pendingLabel?: string
  paymentOption?: boolean
  discounts?: { clinicId: string; percent: number; areas: string[] }[] // vigentes hoy (solo para el total del staff)
  creditLines?: { clinicId: string; termDays: number; limit: number; used: number; inMora: boolean }[] // líneas activas (/credito)
  // Deuda liberada sin pago de cada cliente de contado (ventana de 1 día, lib/payWindow.ts): aviso al elegir la clínica
  debts?: { clinicId: string; total: number; since: string; count: number; blocked: boolean }[]
  readyCheck?: boolean // Portal Vet: casilla "la muestra ya está lista" (recogidas con garantía, lib/pickups.ts)
}) {
  const [payMode, setPayMode] = useState<"" | "paid" | "credit">("")
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState("")
  const [clinicId, setClinicId] = useState("")
  const [selected, setSelected] = useState<string[]>([])
  // Personalizados: en el formulario del staff solo aparecen con su clínica elegida (en el portal ya
  // llegan filtrados por la clínica de la sesión)
  const offered = clinics ? templates.filter(t => !t.isCustom || t.clients?.some(c => c.id === clinicId)) : templates
  // Total con el descuento vigente del cliente (lib/discounts.ts: por área, gana el mayor)
  const clientDiscounts = discounts.filter(d => d.clinicId === clinicId)
  const pctOf = (area: string) => Math.max(0, ...clientDiscounts.filter(d => d.areas.length === 0 || d.areas.includes(area)).map(d => d.percent))
  const listTotal = offered.filter(t => selected.includes(t.id)).reduce((n, t) => n + (t.price ?? 0), 0)
  const total = offered.filter(t => selected.includes(t.id)).reduce((n, t) => n + Math.max((t.price ?? 0) * (1 - pctOf(t.area) / 100), 0), 0)
  const noCharge = clinics?.find(c => c.id === clinicId)?.noCharge ?? false
  const branchOptions = clinics ? clinics.find(c => c.id === clinicId)?.branches ?? [] : ownBranches ?? []
  const creditLine = creditLines.find(l => l.clinicId === clinicId)
  const debt = debts.find(d => d.clinicId === clinicId)
  // En mora (congelado) no hay crédito nuevo; con línea quincenal, lo no pagado queda a crédito solo
  const autoCredit = !!creditLine && isCorte(creditLine.termDays) && !creditLine.inMora
  const mode = payMode === "credit" && (!creditLine || creditLine.inMora) ? "" : payMode === "" && autoCredit ? "credit" : payMode

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    if (fd.getAll("templateIds").length === 0) {
      setError("Selecciona al menos un examen.")
      return
    }
    if (readyCheck && fd.get("sampleReady") !== "1") {
      setError("Marca que la muestra ya está lista: el mensajero no puede esperar.")
      return
    }
    setError("")
    startTransition(async () => {
      try {
        const r = await action(fd)
        if (r && r.error) setError(r.error)
      } catch (err) {
        // La redirección al detalle de la muestra (redirect()) llega como error: se deja pasar
        const digest = (err as { digest?: unknown })?.digest
        if (typeof digest === "string" && digest.startsWith("NEXT_")) throw err
        // Sin señal (celular con datos móviles): antes se caía la página y se perdía lo digitado. Ahora se avisa y
        // el formulario queda lleno para reintentar.
        const offline = err instanceof TypeError || /fetch|network|load failed/i.test(String((err as Error)?.message ?? ""))
        setError(offline
          ? "No hubo conexión con el servidor y la muestra no se guardó. Revisa la señal y vuelve a tocar el botón: tus datos siguen aquí."
          : "No se pudo registrar la muestra. Revisa los datos y vuelve a intentar; si sigue pasando, envía un pantallazo.")
      }
    })
  }

  // Áreas conocidas en su orden; cualquier área nueva del catálogo va al final
  const areas = [
    ...AREAS,
    ...Array.from(new Set(offered.map(t => t.area))).filter(a => !AREAS.includes(a)).sort(),
  ]
  const byArea = areas.map(area => ({
    area,
    // Los personalizados del cliente van primero en su categoría
    items: offered.filter(t => t.area === area).sort((a, b) => Number(b.isCustom) - Number(a.isCustom)),
  })).filter(g => g.items.length > 0)

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Patient data */}
      <fieldset className="border border-black/10 p-5">
        <legend className="font-mono text-[9px] tracking-[0.22em] text-salvia-700 uppercase px-1">Datos del paciente</legend>
        <div className="grid grid-cols-2 gap-4 mt-3">
          <div className="col-span-2 md:col-span-1">
            <Label>Nombre del paciente *</Label>
            <Input name="patientName" required placeholder="Ej. Mango" />
          </div>
          <div>
            <Label>Especie *</Label>
            <select name="species" required className={inputClass}>
              <option value="">Seleccionar…</option>
              <option>Canino</option>
              <option>Felino</option>
              <option>Otro</option>
            </select>
          </div>
          <div>
            <Label>Raza</Label>
            <Input name="breed" placeholder="Ej. Golden Retriever" />
          </div>
          <div>
            <Label>Edad</Label>
            <Input name="age" placeholder="Ej. 3 años" />
          </div>
          <div>
            <Label>Sexo</Label>
            <select name="sex" className={inputClass}>
              <option value="">ND</option>
              <option value="M">Macho</option>
              <option value="H">Hembra</option>
            </select>
          </div>
          <div>
            <Label>Nombre del dueño</Label>
            <Input name="ownerName" placeholder="Nombre del tutor" />
          </div>
        </div>
      </fieldset>

      {/* Clinic / vet */}
      <fieldset className="border border-black/10 p-5">
        <legend className="font-mono text-[9px] tracking-[0.22em] text-salvia-700 uppercase px-1">Procedencia</legend>
        <div className="grid grid-cols-2 gap-4 mt-3">
          {clinics && (
            <div>
              <Label>Clínica</Label>
              <select name="clinicId" value={clinicId} onChange={e => setClinicId(e.target.value)} className={inputClass}>
                <option value="">Sin clínica</option>
                {clinics.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              {debt && (
                <p className={`mt-2 font-sans text-[12px] px-3 py-2 border ${debt.blocked ? "border-red-300 bg-red-50 text-red-900" : "border-amber-300 bg-amber-50 text-amber-900"}`}>
                  <strong>Debe {formatCOP(debt.total)}</strong> de {debt.count} {debt.count === 1 ? "muestra liberada" : "muestras liberadas"} sin pago desde el {debt.since.split("-").reverse().slice(0, 2).join("/")}.{" "}
                  {debt.blocked ? "Sus resultados nuevos quedan retenidos hasta que pague lo anterior y lo nuevo: cóbrale." : "Debe pagarlo hoy."}
                </p>
              )}
            </div>
          )}
          {branchOptions.length > 0 && (
            <div>
              <Label>Sede *</Label>
              {/* key: al cambiar de clínica se reinicia la sede elegida */}
              <select key={clinicId} name="branchId" required defaultValue={branchOptions.length === 1 ? branchOptions[0].id : ""} className={inputClass}>
                {branchOptions.length > 1 && <option value="">Seleccionar sede…</option>}
                {branchOptions.map(b => (
                  <option key={b.id} value={b.id}>{b.name} — {b.address}</option>
                ))}
              </select>
            </div>
          )}
          <div className={clinics ? "" : "col-span-2 md:col-span-1"}>
            <Label>Veterinario solicitante</Label>
            <Input name="requestingVet" placeholder="Nombre del veterinario" />
          </div>
        </div>
      </fieldset>

      {/* Exam selection */}
      <fieldset className="border border-black/10 p-5">
        <legend className="font-mono text-[9px] tracking-[0.22em] text-salvia-700 uppercase px-1">Exámenes solicitados *</legend>
        <div className="mt-3 space-y-4">
          {byArea.map(({ area, items }) => (
            <div key={area}>
              <p className="font-mono text-[8px] tracking-[0.18em] text-ink-2 uppercase mb-2">{area}</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {items.map(t => (
                  <label key={t.id} className="flex items-start gap-2.5 cursor-pointer group">
                    <input
                      type="checkbox"
                      name="templateIds"
                      value={t.id}
                      checked={selected.includes(t.id)}
                      onChange={e => setSelected(s => e.target.checked ? [...s, t.id] : s.filter(id => id !== t.id))}
                      className="mt-0.5 accent-salvia-700"
                    />
                    <span className="font-sans text-sm">
                      {t.name}
                      {t.isCustom && (
                        <span className="ml-1.5 font-mono text-[7px] tracking-[0.15em] uppercase bg-amber-100 text-amber-900 px-1.5 py-px align-middle">
                          Personalizado
                        </span>
                      )}
                      {t.description && (
                        <span className="block font-sans text-[11px] leading-snug text-ink-2 mt-0.5">Incluye: {t.description}</span>
                      )}
                      <span className="block font-mono text-[8px] tracking-[0.1em] text-ink-2">{t.turnaround} · {t.sampleType}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      </fieldset>

      {paymentOption && (
        <fieldset className="border border-black/10 p-5">
          <legend className="font-mono text-[9px] tracking-[0.22em] text-salvia-700 uppercase px-1">Pago</legend>
          {noCharge ? (
            <p className="font-sans text-sm text-ink mt-2">Cliente sin cobro: los resultados se entregan siempre.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-4 mt-2">
              <p className="font-sans text-sm text-ink">
                Total a pagar: <strong>{formatCOP(total)}</strong>
                <span className="block font-sans text-[11px] text-ink-2">
                  {total < listTotal ? <>Con el descuento del cliente (lista {formatCOP(listTotal)}). Otros ajustes, en Caja.</> : "Precios de lista; descuentos se ajustan en Caja."}
                </span>
              </p>
              <div className="w-full flex flex-wrap items-center gap-x-5 gap-y-2">
                {!autoCredit && (
                  <label className="flex items-center gap-2 font-sans text-sm text-ink cursor-pointer">
                    <input type="radio" name="payMode" value="" checked={mode === ""} onChange={() => setPayMode("")} className="w-4 h-4 accent-salvia-700" />
                    Pendiente de pago
                  </label>
                )}
                <label className="flex items-center gap-2 font-sans text-sm text-ink cursor-pointer">
                  <input type="radio" name="payMode" value="paid" checked={mode === "paid"} onChange={() => setPayMode("paid")} className="w-4 h-4 accent-salvia-700" />
                  Ya pagó
                </label>
                {mode === "paid" && (
                  <select name="paymentMethod" defaultValue={PAYMENT_METHODS[0].value} className={`${inputClass} w-auto`}>
                    {PAYMENT_METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                  </select>
                )}
                {creditLine && !creditLine.inMora && (
                  <label className="flex items-center gap-2 font-sans text-sm text-ink cursor-pointer">
                    <input type="radio" name="payMode" value="credit" checked={mode === "credit"} onChange={() => setPayMode("credit")} className="w-4 h-4 accent-salvia-700" />
                    A crédito ({termLabel(creditLine.termDays)})
                  </label>
                )}
              </div>
              {creditLine && (
                <p className="w-full font-sans text-[11px] text-ink-2">
                  Línea de crédito: cupo {formatCOP(creditLine.limit)} · debe {formatCOP(creditLine.used)} · disponible{" "}
                  {formatCOP(Math.max(creditLine.limit - creditLine.used, 0))}
                  {mode === "credit" && creditLine.used + total > creditLine.limit && (
                    <strong className="block text-red-700">Con esta orden queda sobre cupo ({formatCOP(creditLine.used + total)}). Se puede registrar igual.</strong>
                  )}
                  {creditLine.inMora && (
                    <strong className="block text-red-700">Crédito congelado: el cliente tiene facturas vencidas. Esta orden no puede ir a crédito y sus resultados a crédito quedan retenidos hasta que pague.</strong>
                  )}
                </p>
              )}
              <p className="w-full font-sans text-[11px] text-ink-2">
                {mode === "credit"
                  ? "A crédito: la clínica ve el resultado sin pagar mientras esté al día; la deuda queda en Cartera."
                  : "Si no ha pagado, el resultado queda retenido (la clínica no lo ve) hasta marcar el pago en la muestra."}
              </p>
            </div>
          )}
        </fieldset>
      )}

      {/* Notes */}
      <div>
        <Label>Observaciones</Label>
        <textarea
          name="notes"
          rows={3}
          className={`${inputClass} resize-none`}
          placeholder="Notas clínicas, indicaciones especiales…"
        />
      </div>

      {readyCheck && (
        <label className="flex items-start gap-2.5 bg-salvia-50 border border-salvia-700/20 px-4 py-3 font-sans text-sm text-ink cursor-pointer">
          <input type="checkbox" name="sampleReady" value="1" className="mt-0.5 w-4 h-4 accent-salvia-700" />
          <span>
            La muestra ya está tomada y lista para entregar.
            <span className="block text-[12px] text-ink-2">El mensajero no puede esperar: si no está lista cuando llegue, se pierde la garantía de esa recogida.</span>
          </span>
        </label>
      )}

      {error && (
        <p role="alert" className="font-sans text-sm text-red-700 bg-red-50 border border-red-200 px-3 py-2">{error}</p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="bg-salvia-700 text-bone font-mono text-[10px] tracking-[0.22em] uppercase px-6 py-3 hover:bg-salvia-800 transition-colors disabled:opacity-60"
      >
        {pending ? pendingLabel : submitLabel}
      </button>
    </form>
  )
}

const inputClass =
  "w-full border border-black/20 bg-white px-3 py-2 text-sm font-sans focus:outline-2 focus:outline-salvia-700 focus:outline-offset-0"

function Label({ children }: { children: React.ReactNode }) {
  return (
    <label className="block font-mono text-[9px] tracking-[0.18em] uppercase text-salvia-700 mb-1.5">
      {children}
    </label>
  )
}

function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={inputClass} />
}
