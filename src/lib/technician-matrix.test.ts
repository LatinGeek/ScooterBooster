import { describe, expect, it } from "vitest"
import {
  deriveLegacyFieldsFromMatrix,
  derivePricingFromMatrix,
  deriveServicesFromMatrix,
  getPriceForBooking,
  getTechnicianBookingPrice,
  getTechnicianServiceDisplayPrice,
  getTechnicianStartingPrice,
  isTechnicianCompatible,
  isTechnicianCompatibleForBooking,
  isServiceAvailableFromAnyTechnicianForBooking,
} from "@/lib/technician-matrix"

describe("technician-matrix", () => {
  const matrix = {
    "speed-limit": {
      "xiaomi-mi5-gen3": { price: 1500, currency: "UYU" as const, isAvailable: true },
      "ninebot-g2": { price: 2200, currency: "UYU" as const, isAvailable: true },
      "vsett-9": { price: 0, currency: "UYU" as const, isAvailable: false },
    },
    maintenance: {
      "xiaomi-mi5-gen3": { price: 500, currency: "UYU" as const, isAvailable: true },
    },
  }

  it("derives legacy summary fields from the matrix", () => {
    expect(deriveServicesFromMatrix(matrix)).toEqual(["speed-limit", "maintenance"])
    expect(derivePricingFromMatrix(matrix)).toEqual({
      "speed-limit": { basePrice: 1500, currency: "UYU" },
      maintenance: { basePrice: 500, currency: "UYU" },
    })
    expect(
      deriveLegacyFieldsFromMatrix(matrix, {
        "xiaomi-mi5-gen3": "xiaomi",
        "ninebot-g2": "ninebot",
      })
    ).toEqual({
      services: ["speed-limit", "maintenance"],
      supportedBrands: ["xiaomi", "ninebot"],
      pricing: {
        "speed-limit": { basePrice: 1500, currency: "UYU" },
        maintenance: { basePrice: 500, currency: "UYU" },
      },
    })
  })

  it("resolves booking prices from the exact service x model pair", () => {
    expect(getPriceForBooking(matrix, "speed-limit", "xiaomi-mi5-gen3")).toBe(1500)
    expect(getPriceForBooking(matrix, "speed-limit", "vsett-9")).toBeNull()
    expect(isTechnicianCompatible(matrix, "speed-limit", "xiaomi-mi5-gen3")).toBe(true)
    expect(isTechnicianCompatible(matrix, "speed-limit", "vsett-9")).toBe(false)
  })

  it("falls back to legacy summary pricing when the matrix is absent", () => {
    expect(
      getTechnicianBookingPrice(
        {
          pricingMatrix: undefined,
          pricing: { maintenance: { basePrice: 800, currency: "UYU" } },
        },
        "maintenance",
        "xiaomi-mi5-gen3"
      )
    ).toBe(800)

    expect(
      isTechnicianCompatibleForBooking(
        {
          pricingMatrix: undefined,
          services: ["maintenance"],
          supportedBrands: ["xiaomi"],
        },
        "maintenance",
        "xiaomi-mi5-gen3",
        "xiaomi"
      )
    ).toBe(true)
  })

  it("detects when at least one technician can perform a service for the selected model", () => {
    expect(
      isServiceAvailableFromAnyTechnicianForBooking(
        [
          {
            pricingMatrix: undefined,
            services: ["maintenance"],
            supportedBrands: ["xiaomi"],
          },
          {
            pricingMatrix: {
              maintenance: {
                "xiaomi-mi5-gen3": { price: 600, currency: "UYU" as const, isAvailable: true },
              },
            },
            services: [],
            supportedBrands: [],
          },
        ],
        "maintenance",
        "xiaomi-mi5-gen3",
        "xiaomi"
      )
    ).toBe(true)

    expect(
      isServiceAvailableFromAnyTechnicianForBooking(
        [
          {
            pricingMatrix: undefined,
            services: ["maintenance"],
            supportedBrands: ["xiaomi"],
          },
          {
            pricingMatrix: {
              maintenance: {
                "xiaomi-mi5-gen3": { price: 600, currency: "UYU" as const, isAvailable: false },
              },
            },
            services: [],
            supportedBrands: [],
          },
        ],
        "speed-limit",
        "xiaomi-mi5-gen3",
        "xiaomi"
      )
    ).toBe(false)
  })

  it("enables inspection by default with a $0 markup and lets technicians opt out", () => {
    const defaultTechnician = {
      pricingMatrix: {
        maintenance: {
          "xiaomi-mi5-gen3": { price: 500, currency: "UYU" as const, isAvailable: true },
        },
      },
      pricing: { maintenance: { basePrice: 500, currency: "UYU" as const } },
      services: ["maintenance"],
      supportedBrands: ["xiaomi"],
    }
    const disabledTechnician = {
      pricingMatrix: {
        maintenance: {
          "xiaomi-mi5-gen3": { price: 500, currency: "UYU" as const, isAvailable: true },
        },
        inspection: {
          "modelo-no-listado": { price: 0, currency: "UYU" as const, isAvailable: false },
        },
      },
      pricing: { maintenance: { basePrice: 500, currency: "UYU" as const } },
      services: ["maintenance"],
      supportedBrands: ["xiaomi"],
    }
    const enabledTechnician = {
      pricingMatrix: {
        inspection: {
          "modelo-no-listado": { price: 150, currency: "UYU" as const, isAvailable: true },
        },
      },
      pricing: { inspection: { basePrice: 150, currency: "UYU" as const } },
      services: ["inspection"],
      supportedBrands: [],
    }

    expect(
      isTechnicianCompatibleForBooking(defaultTechnician, "inspection", "modelo-no-listado")
    ).toBe(true)
    expect(getTechnicianBookingPrice(defaultTechnician, "inspection", "modelo-no-listado")).toBe(0)
    expect(getTechnicianStartingPrice(defaultTechnician)).toBe(350)
    expect(getTechnicianServiceDisplayPrice(defaultTechnician, "inspection")).toBe(350)
    expect(
      isTechnicianCompatibleForBooking(disabledTechnician, "inspection", "modelo-no-listado")
    ).toBe(false)
    expect(
      isServiceAvailableFromAnyTechnicianForBooking(
        [disabledTechnician],
        "inspection",
        "modelo-no-listado"
      )
    ).toBe(false)
    expect(
      isTechnicianCompatibleForBooking(enabledTechnician, "inspection", "modelo-no-listado")
    ).toBe(true)
    expect(
      isTechnicianCompatibleForBooking(enabledTechnician, "inspection", "xiaomi-mi5-gen3", "xiaomi")
    ).toBe(false)
    expect(
      isTechnicianCompatibleForBooking(
        enabledTechnician,
        "maintenance",
        "modelo-no-listado",
        "unlisted-brand"
      )
    ).toBe(false)
    expect(getTechnicianBookingPrice(enabledTechnician, "inspection", "modelo-no-listado")).toBe(
      150
    )
    expect(getTechnicianStartingPrice(enabledTechnician)).toBe(500)
    expect(getTechnicianServiceDisplayPrice(enabledTechnician, "inspection")).toBe(500)
  })

  it("supports legacy technicians with their inspection markup", () => {
    const legacyTechnician = {
      pricingMatrix: undefined,
      pricing: { inspection: { basePrice: 50, currency: "UYU" as const } },
      services: ["inspection"],
      supportedBrands: [],
    }

    expect(
      isTechnicianCompatibleForBooking(legacyTechnician, "inspection", "modelo-no-listado")
    ).toBe(true)
    expect(getTechnicianBookingPrice(legacyTechnician, "inspection", "modelo-no-listado")).toBe(50)
    expect(getTechnicianServiceDisplayPrice(legacyTechnician, "inspection")).toBe(400)
  })
})
