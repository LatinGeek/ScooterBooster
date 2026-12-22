"use client"

import { ClipboardCheck, Info } from "lucide-react"
import {
  DEFAULT_INSPECTION_MARKUP,
  getInspectionTotalPrice,
  INSPECTION_PRICE,
  INSPECTION_SERVICE,
  INSPECTION_SERVICE_ID,
  UNLISTED_MODEL_ID,
} from "@/lib/inspection-service"
import type { Technician } from "@/types"

interface Props {
  matrix: Technician["pricingMatrix"]
  onChange: (next: Technician["pricingMatrix"]) => void
}

function formatPrice(amount: number) {
  return new Intl.NumberFormat("es-UY", {
    style: "currency",
    currency: "UYU",
    maximumFractionDigits: 0,
  }).format(amount)
}

export function InspectionPricingCard({ matrix, onChange }: Props) {
  const entry = matrix?.[INSPECTION_SERVICE_ID]?.[UNLISTED_MODEL_ID]
  const isEnabled = entry ? entry.isAvailable === true : true
  const markup =
    typeof entry?.price === "number" && Number.isFinite(entry.price)
      ? Math.max(0, entry.price)
      : DEFAULT_INSPECTION_MARKUP
  const total = getInspectionTotalPrice(markup)

  function setEntry(next: { isAvailable: boolean; price: number }) {
    const currentMatrix = matrix ?? {}
    onChange({
      ...currentMatrix,
      [INSPECTION_SERVICE_ID]: {
        ...(currentMatrix[INSPECTION_SERVICE_ID] ?? {}),
        [UNLISTED_MODEL_ID]: {
          price: next.price,
          currency: "UYU",
          isAvailable: next.isAvailable,
        },
      },
    })
  }

  return (
    <section className="rounded-2xl border border-[#e5e7eb] bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#f0fdf4]">
            <ClipboardCheck className="h-5 w-5 text-[#10b981]" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-[#111827]">{INSPECTION_SERVICE.name}</h3>
              <span className="rounded-full bg-[#eef2f7] px-2 py-0.5 text-[11px] font-medium text-[#6b7280]">
                Modelo no listado
              </span>
            </div>
            <p className="mt-1 max-w-2xl text-sm text-[#6b7280]">
              Servicio para equipos que no están en el catálogo. Incluye la evaluación del scooter y
              un presupuesto personalizado.
            </p>
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2 rounded-full border border-[#e5e7eb] px-3 py-2 text-sm font-medium text-[#374151] transition-colors hover:border-[#10b981]">
          <input
            type="checkbox"
            checked={isEnabled}
            onChange={(event) => setEntry({ isAvailable: event.target.checked, price: markup })}
            className="h-4 w-4 rounded border-[#d1d5db] text-[#10b981] focus:ring-[#10b981]"
          />
          Ofrezco este servicio
        </label>
      </div>

      <div className="mt-4 flex items-start gap-2 rounded-xl bg-[#f0fdf4] px-3 py-2.5 text-xs leading-5 text-[#065f46]">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          El cliente paga {formatPrice(INSPECTION_PRICE)} online al reservar. Tu mark-up se suma al
          total y lo cobrás directamente al cliente, como el precio base de cualquier otro servicio.
        </span>
      </div>

      {isEnabled ? (
        <div className="mt-4 flex flex-wrap items-end gap-4">
          <div>
            <label htmlFor="inspection-markup" className="block text-sm font-medium text-[#374151]">
              Mark-up (UYU)
            </label>
            <div className="relative mt-1.5">
              <span className="absolute top-1/2 left-3 -translate-y-1/2 text-sm text-[#9ca3af]">
                $
              </span>
              <input
                id="inspection-markup"
                type="number"
                min={0}
                step={50}
                value={markup}
                onChange={(event) =>
                  setEntry({
                    isAvailable: true,
                    price: Math.max(0, Number(event.target.value) || 0),
                  })
                }
                className="h-10 w-36 rounded-lg border border-[#e5e7eb] bg-white pr-3 pl-7 text-sm text-[#111827] focus:border-[#10b981] focus:ring-2 focus:ring-[#bbf7d0] focus:outline-none"
              />
            </div>
          </div>
          <p className="pb-1 text-sm text-[#6b7280]">
            Total para el cliente: <strong className="text-[#111827]">{formatPrice(total)}</strong>{" "}
            <span className="text-xs">
              ({formatPrice(INSPECTION_PRICE)} de inspección + {formatPrice(markup)} de mark-up)
            </span>
          </p>
        </div>
      ) : (
        <p className="mt-3 text-sm text-[#6b7280]">
          Cuando lo habilites, el mark-up por defecto es {formatPrice(DEFAULT_INSPECTION_MARKUP)}.
        </p>
      )}
    </section>
  )
}
