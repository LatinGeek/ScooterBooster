import type { Booking, ScooterModel, Service } from "@/types"

/**
 * Platform-managed inspection booking for scooters that are not in the catalog.
 *
 * "Modelo no listado" is a virtual scooter model and the inspection service is a
 * virtual service: neither is stored in Firestore, so the flow works without a
 * catalog migration. The booking still stores concrete IDs so every downstream
 * view can resolve it through the regular `getModelById` / `getServiceById`
 * helpers, which return these records for the reserved IDs.
 *
 * The platform fee for the inspection ($350) is charged online at booking time.
 * Technicians opt in/out and may add their own markup on top; that markup is
 * stored as the technician's price in the regular pricing matrix under
 * `inspection -> modelo-no-listado` and is paid directly to the technician, like
 * the base price of any other service (default markup: $0).
 */
export const INSPECTION_SERVICE_ID = "inspection"
export const UNLISTED_MODEL_ID = "modelo-no-listado"
export const UNLISTED_MODEL_BRAND_ID = "unlisted-brand"
export const INSPECTION_PRICE = 350
export const DEFAULT_INSPECTION_MARKUP = 0

export const INSPECTION_SERVICE: Service = {
  id: INSPECTION_SERVICE_ID,
  name: "Inspección y Presupuesto",
  slug: "inspeccion-y-presupuesto",
  description:
    "Evaluamos tu scooter, revisamos su estado y armamos un presupuesto personalizado según el trabajo que necesites. Ideal si tu modelo no aparece en el catálogo.",
  category: "inspection",
  estimatedDuration: 60,
  requiresDisclaimer: false,
  isActive: true,
  searchTokens: [],
  createdAt: "",
}

export const UNLISTED_SCOOTER_MODEL: ScooterModel = {
  id: UNLISTED_MODEL_ID,
  brandId: UNLISTED_MODEL_BRAND_ID,
  name: "Modelo no listado",
  slug: "modelo-no-listado",
  imageURL: null,
  specs: {
    maxSpeed: 0,
    range: 0,
    battery: "A evaluar",
    motor: "A evaluar",
    weight: 0,
  },
  compatibleServices: [INSPECTION_SERVICE_ID],
  bookingFeeAmount: INSPECTION_PRICE,
  isActive: true,
  searchTokens: [],
  createdAt: "",
}

export function isInspectionServiceId(serviceId: string | null | undefined): boolean {
  return serviceId === INSPECTION_SERVICE_ID
}

export function isUnlistedModelId(modelId: string | null | undefined): boolean {
  return modelId === UNLISTED_MODEL_ID
}

/** True only for the valid unlisted-model + inspection-service pair. */
export function isInspectionBooking(
  serviceId: string | null | undefined,
  scooterModelId: string | null | undefined
): boolean {
  return isInspectionServiceId(serviceId) && isUnlistedModelId(scooterModelId)
}

export function isInspectionServiceBooking(booking: Pick<Booking, "serviceId">): boolean {
  return isInspectionServiceId(booking.serviceId)
}

function normalizeMarkup(markup: number | null | undefined): number {
  return typeof markup === "number" && Number.isFinite(markup) ? Math.max(0, markup) : 0
}

/** Technician markup added on top of the fixed $350 inspection fee. */
export function getInspectionTotalPrice(markup: number | null | undefined = 0): number {
  return INSPECTION_PRICE + normalizeMarkup(markup)
}

/**
 * The $350 inspection fee is always paid online at booking time. The technician
 * markup (basePrice) is collected directly by the technician, like any other
 * service's base price.
 */
export function getInspectionPricing(markup: number | null | undefined = 0) {
  const basePrice = normalizeMarkup(markup)
  return {
    basePrice,
    serviceFee: INSPECTION_PRICE,
    totalPrice: basePrice + INSPECTION_PRICE,
    feeAmount: INSPECTION_PRICE,
  }
}
