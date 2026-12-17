"use client"

export default function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()}
      className="font-mono text-[9px] tracking-[0.18em] uppercase border border-salvia-700 text-salvia-700 px-3 py-1.5 hover:bg-salvia-50">
      Descargar / imprimir
    </button>
  )
}
