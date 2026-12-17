"use client"
import { useState } from "react"

// Reenviar el estado de cuenta: WhatsApp con el mensaje ya escrito (número editable), copiar el mensaje o abrir el enlace
export default function SendStatement({ phone, message, link }: { phone: string | null; message: string; link: string }) {
  const [num, setNum] = useState(phone ?? "")
  const [copied, setCopied] = useState(false)
  const digits = num.replace(/\D/g, "")
  const wa = digits ? (digits.length === 10 ? `57${digits}` : digits) : ""

  async function copy() {
    try {
      await navigator.clipboard.writeText(message)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      prompt("Copia el mensaje:", message)
    }
  }

  const btn = "font-mono text-[9px] tracking-[0.15em] uppercase px-3 py-2 text-center"
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input value={num} onChange={e => setNum(e.target.value)} inputMode="tel" placeholder="WhatsApp del cliente"
        className="w-40 border border-black/20 bg-white px-2.5 py-2 text-base sm:text-xs font-sans" />
      <a href={wa ? `https://wa.me/${wa}?text=${encodeURIComponent(message)}` : undefined} target="_blank" rel="noopener noreferrer"
        aria-disabled={!wa} onClick={e => { if (!wa) { e.preventDefault(); alert("Escribe el número de WhatsApp del cliente.") } }}
        className={`${btn} bg-[#1f8f4e] text-white ${wa ? "hover:bg-[#187a42]" : "opacity-50"}`}>
        Enviar por WhatsApp
      </a>
      <button type="button" onClick={copy} className={`${btn} border border-black/20 bg-white text-ink hover:border-salvia-700`}>
        {copied ? "¡Copiado!" : "Copiar mensaje"}
      </button>
      <a href={link} target="_blank" rel="noopener noreferrer" className={`${btn} border border-salvia-700 text-salvia-700 hover:bg-salvia-50`}>
        Ver estado de cuenta
      </a>
    </div>
  )
}
