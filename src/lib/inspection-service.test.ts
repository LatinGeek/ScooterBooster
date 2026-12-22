import { describe, expect, it } from "vitest"
import {
  getInspectionPricing,
  getInspectionTotalPrice,
  INSPECTION_PRICE,
  INSPECTION_SERVICE,
  INSPECTION_SERVICE_ID,
  isInspectionBooking,
  isInspectionServiceBooking,
  isInspectionServiceId,
  isUnlistedModelId,
  UNLISTED_MODEL_ID,
  UNLISTED_SCOOTER_MODEL,
} from "@/lib/inspection-service"

describe("inspection-service", () => {
  it("defines the virtual unlisted model and inspection service", () => {
    expect(INSPECTION_PRICE).toBe(350)
    expect(INSPECTION_SERVICE).toMatchObject({
      id: INSPECTION_SERVICE_ID,
      name: "Inspección y Presupuesto",
      category: "inspection",
      isActive: true,
      requiresDisclaimer: false,
    })
    expect(UNLISTED_SCOOTER_MODEL).toMatchObject({
      id: UNLISTED_MODEL_ID,
      name: "Modelo no listado",
      bookingFeeAmount: INSPECTION_PRICE,
      compatibleServices: [INSPECTION_SERVICE_ID],
      isActive: true,
    })
  })

  it("prices the inspection fee online and adds the technician markup separately", () => {
    expect(getInspectionPricing()).toEqual({
      basePrice: 0,
      serviceFee: 350,
      totalPrice: 350,
      feeAmount: 350,
    })
    expect(getInspectionPricing(150)).toEqual({
      basePrice: 150,
      serviceFee: 350,
      totalPrice: 500,
      feeAmount: 350,
    })
    expect(getInspectionTotalPrice(150)).toBe(500)
    expect(getInspectionTotalPrice(-50)).toBe(350)
  })

  it("only accepts the inspection service paired with the unlisted model", () => {
    expect(isInspectionBooking(INSPECTION_SERVICE_ID, UNLISTED_MODEL_ID)).toBe(true)
    expect(isInspectionBooking(INSPECTION_SERVICE_ID, "xiaomi-1s")).toBe(false)
    expect(isInspectionBooking("maintenance", UNLISTED_MODEL_ID)).toBe(false)
    expect(isInspectionServiceId(INSPECTION_SERVICE_ID)).toBe(true)
    expect(isUnlistedModelId(UNLISTED_MODEL_ID)).toBe(true)
    expect(isInspectionServiceBooking({ serviceId: INSPECTION_SERVICE_ID })).toBe(true)
    expect(isInspectionServiceBooking({ serviceId: "maintenance" })).toBe(false)
  })
})
