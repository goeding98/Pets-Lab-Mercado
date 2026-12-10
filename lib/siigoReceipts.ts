// Recibos de caja automáticos en Siigo. Cuando en Petslab se registra (o se quita) un pago de órdenes que YA están
// facturadas con saldo por cobrar, se cuadra cada factura contra Siigo:
//   saldo en Siigo (lo que Siigo cree que falta) vs. lo que Petslab dice que falta de las órdenes de esa factura.
//   - Siigo debe más → se crea un recibo de caja por la diferencia (Efectivo Petslab o Transferencia Petslab).
//   - Petslab debe más (se quitó un pago) → se borran en Siigo los recibos que creó Petslab, hasta cubrir la diferencia.
// Como compara contra el saldo real de Siigo, un recibo hecho a mano por la contadora no se duplica. Si Siigo falla, el
// pago en Petslab queda igual y la corrida de la noche (cron de facturación) vuelve a cuadrar esa factura.
// Órdenes sin facturar no generan recibo: su factura saldrá ya con el pago (efectivo/transferencia).
import { prisma } from "./db"
import { orderPayment } from "./payment"
import { createSiigoReceipt, deleteSiigoVoucher, findSiigoInvoiceByName, getSiigoSettings, siigoReady } from "./siigo"

type Method = "EFECTIVO" | "TRANSFERENCIA"
const realInvoice = (n: string | null | undefined): n is string => !!n && !n.startsWith("EMITIENDO")

export async function syncInvoiceReceipts(invoiceName: string, method: Method, by: string): Promise<{ warning?: string }> {
  const s = await getSiigoSettings()
  if (!siigoReady(s)) return {}
  try {
    const inv = await findSiigoInvoiceByName(s, invoiceName)
    if (!inv) return {}
    const orders = await prisma.order.findMany({
      where: { invoiceNumber: invoiceName },
      select: { orderNumber: true, exams: { select: { price: true, discountType: true, discountValue: true, amountPaid: true } } },
    })
    const owedPetslab = Math.round(orders.reduce((n, o) => n + orderPayment(o.exams).balance, 0))
    const diff = Math.round(inv.balance) - owedPetslab
    const nums = orders.map(o => o.orderNumber).join(", ")

    if (diff >= 1) {
      const rc = await createSiigoReceipt(s, inv, diff, method, `Petslab · pago de órdenes ${nums} · registrado por ${by}`)
      await prisma.siigoReceipt.create({ data: { invoiceName, amount: diff, method, status: "EMITIDO", siigoId: rc.id, siigoName: rc.name, byName: by } })
    } else if (diff <= -1) {
      // Se quitó un pago: se borran los recibos de Petslab de esta factura, del más nuevo al más viejo
      let left = -diff
      const mine = await prisma.siigoReceipt.findMany({ where: { invoiceName, status: "EMITIDO" }, orderBy: { createdAt: "desc" } })
      for (const r of mine) {
        if (left < 1) break
        await deleteSiigoVoucher(s, r.siigoId!)
        await prisma.siigoReceipt.update({ where: { id: r.id }, data: { status: "ANULADO" } })
        left -= r.amount
      }
      // Si se borró de más (un recibo cubría también otro pago que sigue vigente), se vuelve a cuadrar con uno nuevo
      if (left <= -1) return syncInvoiceReceipts(invoiceName, method, by)
      if (left >= 1) {
        await prisma.siigoReceipt.create({ data: { invoiceName, amount: left, method, status: "ANULAR", byName: by, error: "Se quitó un pago que en Siigo no tiene recibo de Petslab" } })
        return { warning: `Ojo: en Siigo la factura ${invoiceName} tiene pagos que Petslab no hizo. La contadora debe revisarla.` }
      }
    }
    // Esta factura quedó cuadrada: lo que estaba pendiente de reintentar ya no hace falta
    await prisma.siigoReceipt.updateMany({ where: { invoiceName, status: "ERROR" }, data: { status: "RESUELTO" } })
    return {}
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e)
    const prev = await prisma.siigoReceipt.findFirst({ where: { invoiceName, status: "ERROR" } })
    if (prev) await prisma.siigoReceipt.update({ where: { id: prev.id }, data: { error, method, byName: by } })
    else await prisma.siigoReceipt.create({ data: { invoiceName, amount: 0, method, status: "ERROR", error, byName: by } })
    return { warning: "El pago quedó registrado. No se pudo pasar a contabilidad ahora; se reintenta esta noche." }
  }
}

// Cuadra las facturas de estas órdenes (las que ya están facturadas)
export async function syncOrdersReceipts(orderIds: string[], method: Method, by: string): Promise<{ warning?: string }> {
  const invs = await prisma.order.findMany({ where: { id: { in: orderIds } }, select: { invoiceNumber: true } })
  const names = Array.from(new Set(invs.map(o => o.invoiceNumber).filter(realInvoice)))
  const warnings: string[] = []
  for (const n of names) {
    const r = await syncInvoiceReceipts(n, method, by)
    if (r.warning && !warnings.includes(r.warning)) warnings.push(r.warning)
  }
  return warnings.length ? { warning: warnings.join(" ") } : {}
}

// Corrida de la noche: vuelve a cuadrar las facturas donde Siigo falló
export async function retryFailedReceipts() {
  const failed = await prisma.siigoReceipt.findMany({ where: { status: "ERROR" }, select: { invoiceName: true, method: true, byName: true } })
  const seen = new Set<string>()
  for (const f of failed) {
    if (seen.has(f.invoiceName)) continue
    seen.add(f.invoiceName)
    await syncInvoiceReceipts(f.invoiceName, f.method as Method, f.byName ?? "Petslab")
  }
  return seen.size
}
