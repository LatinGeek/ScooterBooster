import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  collection: vi.fn(),
}))

vi.mock("next/cache", () => ({
  unstable_cache: (fn: () => unknown) => fn,
}))

vi.mock("@/lib/firebase-admin", () => ({
  adminDb: {
    collection: mocks.collection,
  },
}))

import { getModelById } from "@/lib/db/models"
import { getServiceById } from "@/lib/db/services"

describe("virtual inspection catalog records", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("resolves the unlisted model without reading Firestore", async () => {
    const model = await getModelById("modelo-no-listado")

    expect(model).toMatchObject({
      id: "modelo-no-listado",
      name: "Modelo no listado",
      bookingFeeAmount: 350,
      compatibleServices: ["inspection"],
      isActive: true,
    })
    expect(mocks.collection).not.toHaveBeenCalled()
  })

  it("resolves the inspection service without reading Firestore", async () => {
    const service = await getServiceById("inspection")

    expect(service).toMatchObject({
      id: "inspection",
      name: "Inspección y Presupuesto",
      category: "inspection",
      isActive: true,
    })
    expect(mocks.collection).not.toHaveBeenCalled()
  })
})
