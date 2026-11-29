"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { AlertCircle, CheckCircle, DollarSign, Download, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { Booking, Service, ScooterModel } from "@/types"

interface Props {
  bookings: Booking[]
  unclosedBookings: Booking[]
  services: Record<string, Service>
  models: Record<string, ScooterModel>
  totalEarnings: number
}

function formatPrice(n: number) {
  return new Intl.NumberFormat("es-UY", {
    style: "currency",
    currency: "UYU",
    maximumFractionDigits: 0,
  }).format(n)
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("es-UY", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

async function completeBooking(bookingId: string) {
  try {
    const res = await fetch(`/api/bookings/${bookingId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "completed" }),
    })
    return res.ok
  } catch {
    return false
  }
}

export function EarningsClient({
  bookings,
  unclosedBookings,
  services,
  models,
  totalEarnings,
}: Props) {
  const router = useRouter()
  const [closing, setClosing] = useState<Set<string>>(new Set())
  const [bulkRunning, setBulkRunning] = useState(false)

  function exportCSV() {
    const header = "Fecha,Servicio,Scooter,Precio base (UYU)"
    const rows = bookings.map((b) => {
      const date = formatDate(b.scheduledDate)
      const service = services[b.serviceId]?.name ?? b.serviceId
      const model = models[b.scooterModelId]?.name ?? b.scooterModelId
      return `"${date}","${service}","${model}",${b.basePrice}`
    })
    const csv = [header, ...rows].join("\n")
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `ganancias-scooterbooster-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  async function handleCompleteOne(bookingId: string) {
    setClosing((prev) => new Set(prev).add(bookingId))
    const ok = await completeBooking(bookingId)
    setClosing((prev) => {
      const next = new Set(prev)
      next.delete(bookingId)
      return next
    })
    if (ok) {
      toast.success("Servicio marcado como completado")
      router.refresh()
    } else {
      toast.error("No se pudo marcar el servicio como completado.")
    }
  }

  async function handleCompleteAll() {
    if (bulkRunning || unclosedBookings.length === 0) return
    setBulkRunning(true)

    let completedCount = 0
    let failedCount = 0
    for (const booking of unclosedBookings) {
      const ok = await completeBooking(booking.id)
      if (ok) completedCount += 1
      else failedCount += 1
    }

    setBulkRunning(false)

    if (completedCount > 0) {
      const label = `${completedCount} servicio${completedCount === 1 ? "" : "s"}`
      if (failedCount > 0) {
        toast.warning(`${label} cerrado${completedCount === 1 ? "" : "s"}. ${failedCount} no se pudo${failedCount === 1 ? "" : "n"} cerrar.`)
      } else {
        toast.success(`${label} marcado${completedCount === 1 ? "" : "s"} como completado${completedCount === 1 ? "" : "s"}`)
      }
      router.refresh()
    } else {
      toast.error("No se pudo cerrar ningún servicio.")
    }
  }

  return (
    <section>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#111827]">Ganancias</h1>
          <p className="mt-1 text-sm text-[#6b7280]">
            Historial de servicios completados. Estos son tus ingresos antes de impuestos.
          </p>
        </div>
        {bookings.length > 0 && (
          <Button variant="outline" size="sm" onClick={exportCSV}>
            <Download className="mr-1.5 h-4 w-4" />
            Exportar CSV
          </Button>
        )}
      </div>

      {unclosedBookings.length > 0 && (
        <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div>
                <p className="font-semibold text-amber-900">
                  Tenés {unclosedBookings.length} servicio
                  {unclosedBookings.length === 1 ? "" : "s"} pasado
                  {unclosedBookings.length === 1 ? "" : "s"} sin cerrar
                </p>
                <p className="mt-1 text-sm text-amber-800">
                  No se suman al total hasta que los marques como completados. Se notificará a cada
                  cliente.
                </p>
              </div>
            </div>
            <Button
              size="sm"
              onClick={() => void handleCompleteAll()}
              disabled={bulkRunning}
              className="bg-amber-600 hover:bg-amber-700"
            >
              {bulkRunning ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle className="mr-1.5 h-4 w-4" />
              )}
              {bulkRunning ? "Cerrando servicios…" : "Marcar todos como completados"}
            </Button>
          </div>
        </div>
      )}

      {/* Summary card */}
      <div className="mb-6 rounded-2xl border border-[#e5e7eb] bg-white p-6 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#d1fae5]">
            <DollarSign className="h-6 w-6 text-[#059669]" />
          </div>
          <div>
            <p className="text-3xl font-bold text-[#111827]">{formatPrice(totalEarnings)}</p>
            <p className="text-sm text-[#6b7280]">
              Total acumulado · {bookings.length} servicio{bookings.length !== 1 ? "s" : ""}{" "}
              completado{bookings.length !== 1 ? "s" : ""}
            </p>
          </div>
        </div>
      </div>

      {/* Table */}
      {bookings.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#e5e7eb] bg-white py-16 text-center">
          <DollarSign className="mb-4 h-10 w-10 text-[#d1d5db]" />
          <p className="text-sm text-[#9ca3af]">
            Aún no tenés servicios completados. ¡Acá verás tus ganancias!
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#e5e7eb] bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead className="border-b border-[#f3f4f6] bg-[#fafafa]">
              <tr>
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-[#6b7280]">
                  Fecha
                </th>
                <th className="hidden px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-[#6b7280] sm:table-cell">
                  Servicio
                </th>
                <th className="hidden px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-[#6b7280] md:table-cell">
                  Scooter
                </th>
                <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-[#6b7280]">
                  Ganancia
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f3f4f6]">
              {bookings.map((b) => (
                <tr key={b.id} className="hover:bg-[#fafafa]">
                  <td className="px-5 py-3 text-[#374151]">{formatDate(b.scheduledDate)}</td>
                  <td className="hidden px-5 py-3 text-[#374151] sm:table-cell">
                    {services[b.serviceId]?.name ?? "—"}
                  </td>
                  <td className="hidden px-5 py-3 text-[#374151] md:table-cell">
                    {models[b.scooterModelId]?.name ?? "—"}
                  </td>
                  <td className="px-5 py-3 text-right font-semibold text-[#059669]">
                    {formatPrice(b.basePrice)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-[#e5e7eb] bg-[#fafafa]">
              <tr>
                <td
                  colSpan={3}
                  className="px-5 py-3 text-sm font-semibold text-[#374151]"
                >
                  Total
                </td>
                <td className="px-5 py-3 text-right text-base font-bold text-[#059669]">
                  {formatPrice(totalEarnings)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {/* Past bookings still open */}
      {unclosedBookings.length > 0 && (
        <div className="mt-8">
          <div className="mb-3 flex items-end justify-between gap-3">
            <div>
              <h2 className="font-semibold text-[#111827]">Pendientes de cierre</h2>
              <p className="mt-0.5 text-sm text-[#6b7280]">
                Reservas pasadas que todavía no se suman a tus ganancias.
              </p>
            </div>
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">
              {unclosedBookings.length} sin cerrar
            </span>
          </div>
          <div className="overflow-hidden rounded-2xl border border-[#e5e7eb] bg-white shadow-sm">
            <table className="w-full text-sm">
              <thead className="border-b border-[#f3f4f6] bg-[#fafafa]">
                <tr>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-[#6b7280]">
                    Fecha
                  </th>
                  <th className="hidden px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-[#6b7280] sm:table-cell">
                    Servicio
                  </th>
                  <th className="hidden px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-[#6b7280] md:table-cell">
                    Scooter
                  </th>
                  <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-[#6b7280]">
                    Ganancia estimada
                  </th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f3f4f6]">
                {unclosedBookings.map((b) => {
                  const isClosing = closing.has(b.id)
                  return (
                    <tr key={b.id} className="hover:bg-[#fafafa]">
                      <td className="px-5 py-3 text-[#374151]">{formatDate(b.scheduledDate)}</td>
                      <td className="hidden px-5 py-3 text-[#374151] sm:table-cell">
                        {services[b.serviceId]?.name ?? "—"}
                      </td>
                      <td className="hidden px-5 py-3 text-[#374151] md:table-cell">
                        {models[b.scooterModelId]?.name ?? "—"}
                      </td>
                      <td className="px-5 py-3 text-right font-semibold text-[#6b7280]">
                        {formatPrice(b.basePrice)}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isClosing || bulkRunning}
                          onClick={() => void handleCompleteOne(b.id)}
                        >
                          {isClosing ? (
                            <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                          ) : (
                            <CheckCircle className="mr-1.5 h-4 w-4 text-[#059669]" />
                          )}
                          Marcar completado
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  )
}
