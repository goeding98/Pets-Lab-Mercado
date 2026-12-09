// Dónde pagan los clientes a crédito. Sale en las observaciones de la factura de Siigo (llega al correo del cliente con
// la factura) y en el estado de cuenta del Portal Vet. Sin base de datos: se usa también en componentes.
// El comprobante va a Germán (comercial), que registra el pago en /cartera: ahí se libera el cupo y se descongela.
export const PAGO = {
  banco: "Bancolombia",
  tipo: "cuenta de ahorros",
  numero: "829000228-68",
  titular: "EMERGENCIAS VETERINARIAS DOGSPITAL SAS",
  nit: "901.489.576-1",
  comprobante: "Germán Tapia (comercial de Pets & Lab)",
}

export const pagoTexto = () =>
  `${PAGO.banco} ${PAGO.tipo} N.º ${PAGO.numero} a nombre de ${PAGO.titular}, NIT ${PAGO.nit}. Envía el comprobante a ${PAGO.comprobante}`
