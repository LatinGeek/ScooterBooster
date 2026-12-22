import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => {
  const docRef = { get: vi.fn() }
  return {
    collection: vi.fn(() => ({ doc: vi.fn(() => docRef) })),
    docRef,
  }
})

vi.mock("next/cache", () => ({
  unstable_cache: (fn: () => unknown) => fn,
}))

vi.mock("@/lib/firebase-admin", () => ({
  adminDb: {
    collection: mocks.collection,
  },
}))

import { getTechnicianById } from "@/lib/db/technicians"

function technicianDoc(overrides: Record<string, unknown>) {
  return {
    exists: true,
    id: "tech-1",
    data: () => ({
      slug: "carlos",
      userId: "tech-user-1",
      displayName: "Carlos",
      bio: "Bio",
      photoURL: "",
      phone: "59899123456",
      whatsappNumber: "59899123456",
      location: "Montevideo",
      availability: {},
      supportedBrands: ["brand-xiaomi"],
      rating: 5,
      reviewCount: 0,
      isApproved: true,
      isActive: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      ...overrides,
    }),
  }
}

const maintenancePricing = {
  maintenance: { basePrice: 1000, currency: "UYU" },
}

describe("getTechnicianById inspection defaults", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("adds inspection enabled at $0 to matrix-based technicians without an entry", async () => {
    mocks.docRef.get.mockResolvedValue(
      technicianDoc({
        pricingMatrix: {
          maintenance: {
            "xiaomi-1s": { price: 1000, currency: "UYU", isAvailable: true },
          },
        },
        services: ["maintenance"],
        pricing: maintenancePricing,
      })
    )

    const technician = await getTechnicianById("tech-1")

    expect(technician?.pricingMatrix?.inspection?.["modelo-no-listado"]).toMatchObject({
      price: 0,
      isAvailable: true,
    })
    expect(technician?.services).toContain("inspection")
    expect(technician?.pricing.inspection).toEqual({ basePrice: 0, currency: "UYU" })
  })

  it("respects an explicit inspection opt-out", async () => {
    mocks.docRef.get.mockResolvedValue(
      technicianDoc({
        pricingMatrix: {
          maintenance: {
            "xiaomi-1s": { price: 1000, currency: "UYU", isAvailable: true },
          },
          inspection: {
            "modelo-no-listado": { price: 150, currency: "UYU", isAvailable: false },
          },
        },
        services: ["maintenance", "inspection"],
        pricing: {
          ...maintenancePricing,
          inspection: { basePrice: 150, currency: "UYU" },
        },
      })
    )

    const technician = await getTechnicianById("tech-1")

    expect(technician?.pricingMatrix?.inspection?.["modelo-no-listado"]).toMatchObject({
      isAvailable: false,
    })
    expect(technician?.services).not.toContain("inspection")
    expect(technician?.pricing.inspection).toBeUndefined()
  })

  it("defaults legacy technicians to inspection enabled at $0", async () => {
    mocks.docRef.get.mockResolvedValue(
      technicianDoc({
        pricingMatrix: undefined,
        services: ["maintenance"],
        pricing: maintenancePricing,
      })
    )

    const technician = await getTechnicianById("tech-1")

    expect(technician?.pricingMatrix).toEqual({})
    expect(technician?.services).toContain("inspection")
    expect(technician?.pricing.inspection).toEqual({ basePrice: 0, currency: "UYU" })
  })
})
