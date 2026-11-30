"use server"
import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { getServerSession } from "next-auth"
import bcrypt from "bcryptjs"
import { portalAuthOptions } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { createWithOrderNumber, examsWithListPrice, resolveBranch } from "@/lib/orders"
import { assertOrderableTemplates } from "@/lib/catalog"
import { DEMO_CLINIC_ID, pickupForNewRequest, pickupsEnabled } from "@/lib/pickups"
import { autoCreditDays } from "@/lib/credit"

const onlyDigits = (s: string) => s.replace(/\D/g, "")

// Registro público de una clínica nueva desde el Portal Vet. Crea la Clinic y su usuario CLINIC,
// que luego entra con su correo y contraseña.
export async function registerClinic(formData: FormData): Promise<{ error?: string; success?: boolean }> {
  const get = (k: string) => ((formData.get(k) as string) ?? "").trim()

  const email = get("email").toLowerCase()
  const contactName = get("contactName")
  const nit = get("nit")
  const name = get("name")
  const address = get("address")
  const neighborhood = get("neighborhood")
  const city = get("city")
  const phone = get("phone").slice(0, 30)
  const billingEmail = get("billingEmail").toLowerCase()
  const password = (formData.get("password") as string) ?? ""
  const confirm = (formData.get("confirmPassword") as string) ?? ""

  if (!email || !contactName || !nit || !name || !address || !neighborhood || !city || !phone) {
    return { error: "Completa todos los campos." }
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "El correo no es válido." }
  if (onlyDigits(nit).length < 5) return { error: "El NIT o cédula no es válido." }
  if (onlyDigits(phone).length < 10) return { error: "El WhatsApp no es válido (ej. 310 780 0332)." }
  if (billingEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(billingEmail)) return { error: "El correo de facturación no es válido." }
  if (password.length < 8) return { error: "La contraseña debe tener al menos 8 caracteres." }
  if (password !== confirm) return { error: "Las contraseñas no coinciden." }

  if (await prisma.user.findUnique({ where: { email } })) {
    return { error: "Ya existe una cuenta con ese correo. Inicia sesión." }
  }

  // Evitar duplicar una clínica que ya existe (p. ej. creada por el laboratorio en /clientes)
  const nitDigits = onlyDigits(nit)
  const clinicsWithNit = await prisma.clinic.findMany({ where: { nit: { not: null } }, select: { nit: true } })
  if (clinicsWithNit.some(c => onlyDigits(c.nit!) === nitDigits)) {
    return {
      error:
        "Ya hay una cuenta con ese NIT o cédula. Si es otra sede de la misma clínica, inicia sesión con esa cuenta y agrégala en Mis sedes. Si no tienes el acceso, escríbenos por WhatsApp.",
    }
  }

  // Sede principal (la dirección de la cuenta) + las sedes adicionales del formulario
  const all = (k: string) => formData.getAll(k).map(v => String(v).trim())
  const [extraNames, extraAddresses, extraNeighborhoods, extraCities] = ["extraName", "extraAddress", "extraNeighborhood", "extraCity"].map(all)
  const branches = [
    { name: get("branchName") || "Principal", address, neighborhood, city, phone },
    ...extraNames.map((n, i) => ({ name: n, address: extraAddresses[i] ?? "", neighborhood: extraNeighborhoods[i] || null, city: extraCities[i] || null })),
  ]
  if (branches.some(b => !b.name || !b.address)) return { error: "Cada sede necesita nombre y dirección." }

  const hashed = await bcrypt.hash(password, 10)
  await prisma.clinic.create({
    data: {
      name,
      nit,
      email,
      billingEmail: billingEmail || email,
      phone,
      address,
      contactName,
      neighborhood,
      city,
      users: {
        create: { name, email, password: hashed, role: "CLINIC" },
      },
      branches: { create: branches },
    },
  })

  revalidatePath("/clientes")
  return { success: true }
}

// Solicitud de exámenes creada por la clínica: pide la recogida (lib/pickups.ts). Queda como SOLICITADA hasta que el
// laboratorio recibe la muestra y la marca como RECIBIDA en /muestras. Si ya hay una recogida pendiente de esa sede, se
// suma a ella; si no, crea una nueva (solo 1 h después de la anterior). Errores de la clínica vuelven como { error }.
export async function createPortalOrder(formData: FormData): Promise<{ error?: string }> {
  const session = await getServerSession(portalAuthOptions)
  if (!session || session.user.role !== "CLINIC" || !session.user.clinicId) return { error: "Tu sesión se cerró. Vuelve a entrar al Portal Vet." }
  const clinicId = session.user.clinicId

  const templateIds = formData.getAll("templateIds") as string[]
  const get = (k: string) => ((formData.get(k) as string) ?? "").trim() || null
  const patientName = get("patientName")
  const species = get("species")
  if (!patientName || !species) return { error: "Escribe el nombre y la especie de la mascota." }
  if (templateIds.length === 0) return { error: "Elige al menos un examen." }
  const withPickup = await pickupsEnabled(clinicId)
  if (withPickup && formData.get("sampleReady") !== "1") return { error: "Marca que la muestra ya está lista: el mensajero no puede esperar." }

  let branchId: string | null
  try {
    await assertOrderableTemplates(templateIds, clinicId)
    branchId = await resolveBranch(clinicId, formData.get("branchId"))
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Revisa los datos de la solicitud." }
  }

  // Sin recogidas para esta clínica (interruptor en lib/pickups.ts): la solicitud de siempre, sin recogida
  const pickup = withPickup
    ? await prisma.$transaction(tx => pickupForNewRequest(tx, clinicId, branchId))
    : { pickupId: null as string | null, added: false, deadline: null }
  if ("error" in pickup) return { error: pickup.error }

  const listed = await examsWithListPrice(templateIds, clinicId)
  // Línea de crédito quincenal: la solicitud queda a crédito sola (lib/credit.ts)
  const creditDays = await autoCreditDays(clinicId)
  const exams = creditDays != null ? listed.map(e => ({ ...e, paymentTerm: "CREDITO" })) : listed
  try {
    await createWithOrderNumber(orderNumber => prisma.order.create({
      data: {
        orderNumber,
        patientName,
        species,
        breed: get("breed"),
        age: get("age"),
        sex: get("sex"),
        ownerName: get("ownerName"),
        requestingVet: get("requestingVet"),
        clinicId,
        branchId,
        status: "SOLICITADA",
        source: "PORTAL",
        notes: get("notes"),
        pickupId: pickup.pickupId,
        creditDays,
        exams: {
          create: exams,
        },
      },
    }))
  } catch {
    // Si la orden no se pudo crear, la recogida recién creada no debe bloquear la espera de 1 hora
    if (pickup.pickupId && !pickup.added) await prisma.pickup.deleteMany({ where: { id: pickup.pickupId, orders: { none: {} } } })
    return { error: "No se pudo enviar la solicitud. Intenta de nuevo." }
  }

  revalidatePath("/portal-vet/dashboard")
  revalidatePath("/muestras")
  revalidatePath("/dashboard")
  redirect(`/portal-vet/dashboard?enviada=${!withPickup ? "si" : pickup.added ? "sumada" : "1"}`)
}

// "Eliminar prueba" (solo la clínica de demostración): borra sus muestras, recogidas y lo que los mensajeros
// registraron de ella en el Día a día, para dejarla limpia para la siguiente demo
export async function resetDemo(): Promise<{ error?: string; removed?: number }> {
  const session = await getServerSession(portalAuthOptions)
  const clinicId = session?.user.clinicId
  if (!session || session.user.role !== "CLINIC" || clinicId !== DEMO_CLINIC_ID) return { error: "Esta opción es solo para la clínica de prueba." }
  try {
    const [visits, orders] = await prisma.$transaction([
      prisma.routeVisit.deleteMany({ where: { clinicId } }),
      prisma.order.deleteMany({ where: { clinicId } }),
      prisma.pickup.deleteMany({ where: { clinicId } }),
    ])
    revalidatePath("/portal-vet/dashboard")
    revalidatePath("/muestras")
    revalidatePath("/dia-a-dia")
    return { removed: orders.count + visits.count }
  } catch {
    return { error: "No se pudo borrar. Intenta de nuevo." }
  }
}

// "Ya está lista": la clínica vuelve a pedir la recogida de muestras que no estaban listas cuando pasó el mensajero
export async function requestPickupAgain(branchId: string | null): Promise<{ error?: string }> {
  const session = await getServerSession(portalAuthOptions)
  if (!session || session.user.role !== "CLINIC" || !session.user.clinicId) return { error: "Tu sesión se cerró. Vuelve a entrar al Portal Vet." }
  const clinicId = session.user.clinicId
  if (!(await pickupsEnabled(clinicId))) return { error: "Las recogidas por el portal todavía no están activas." }
  const waiting = await prisma.order.count({ where: { clinicId, branchId, status: "SOLICITADA", pickup: { status: "NO_LISTA" } } })
  if (!waiting) return { error: "No hay muestras pendientes de recoger." }
  const r = await prisma.$transaction(tx => pickupForNewRequest(tx, clinicId, branchId))
  if ("error" in r) return { error: r.error }
  revalidatePath("/portal-vet/dashboard")
  revalidatePath("/muestras")
  return {}
}

// La clínica cambia su correo de facturación (a donde le llegan las facturas) desde su Portal Vet
export async function updateMyBillingEmail(value: string): Promise<{ error?: string }> {
  const session = await getServerSession(portalAuthOptions)
  if (!session || session.user.role !== "CLINIC" || !session.user.clinicId) return { error: "No autorizado" }
  const email = value.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Escribe un correo válido." }
  await prisma.clinic.update({ where: { id: session.user.clinicId }, data: { billingEmail: email } })
  revalidatePath("/portal-vet/dashboard")
  revalidatePath("/facturacion")
  return {}
}
