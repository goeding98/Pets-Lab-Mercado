// Dónde pagan los clientes a crédito. Sale en las observaciones de la factura de Siigo (llega al correo del cliente con
// la factura) y en el estado de cuenta del Portal Vet. Sin base de datos: se usa también en componentes.
export const PAGO = {
  banco: "Bancolombia",
  tipo: "cuenta de ahorros",
  numero: "829000228-68",
}

export const pagoTexto = () => `${PAGO.banco} ${PAGO.tipo} N.º ${PAGO.numero}`
