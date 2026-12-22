import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getTechnicianByUserId: vi.fn(),
  updateTechnicianProfile: vi.fn(),
  getAllModels: vi.fn(),
  getAllServices: vi.fn(),
  safeRevalidateTag: vi.fn(),
}))

vi.mock("@/lib/session", () => ({
  getSession: mocks.getSession,
}))

vi.mock("@/lib/db/technicians", () => ({
  getTechnicianByUserId: mocks.getTechnicianByUserId,
  updateTechnicianProfile: mocks.updateTechnicianProfile,
}))

vi.mock("@/lib/db/models", () => ({
  getAllModels: mocks.getAllModels,
}))

vi.mock("@/lib/db/services", () => ({
  getAllServices: mocks.getAllServices,
}))

vi.mock("@/lib/revalidate", () => ({
  safeRevalidateTag: mocks.safeRevalidateTag,
}))

import { PATCH } from "@/app/api/technicians/me/pricing-matrix/route"

function createPatchRequest(body: unknown) {
  return new NextRequest("http://localhost:3000/api/technicians/me/pricing-matrix", {
    method: "PATCH",
    body: JSON.stringify(body),
    headers: {
      "Content-Type": "application/json",
      Origin: "http://localhost:3000",
    },
  })
}

describe("/api/technicians/me/pricing-matrix", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getSession.mockResolvedValue({ uid: "tech-user-1", role: "technician" })
    mocks.getTechnicianByUserId.mockResolvedValue({ id: "tech-1" })
    mocks.getAllModels.mockResolvedValue([])
    mocks.getAllServices.mockResolvedValue([{ id: "maintenance" }])
    mocks.updateTechnicianProfile.mockResolvedValue({ id: "tech-1" })
  })

  it("accepts enabling inspection with a markup for the unlisted model", async () => {
    const pricingMatrix = {
      inspection: {
        "modelo-no-listado": { price: 150, currency: "UYU", isAvailable: true },
      },
    }

    const response = await PATCH(createPatchRequest({ pricingMatrix }))
    const json = (await response.json()) as { success: boolean }

    expect(response.status).toBe(200)
    expect(json.success).toBe(true)
    expect(mocks.updateTechnicianProfile).toHaveBeenCalledWith("tech-1", { pricingMatrix })
    expect(mocks.safeRevalidateTag).toHaveBeenCalledWith("technicians")
  })

  it("rejects inspection pricing for a listed model", async () => {
    mocks.getAllModels.mockResolvedValue([{ id: "xiaomi-1s" }])

    const response = await PATCH(
      createPatchRequest({
        pricingMatrix: {
          inspection: {
            "xiaomi-1s": { price: 150, currency: "UYU", isAvailable: true },
          },
        },
      })
    )
    const json = (await response.json()) as { success: boolean; error: string }

    expect(response.status).toBe(400)
    expect(json.success).toBe(false)
    expect(json.error).toContain("solo se puede configurar para 'Modelo no listado'")
    expect(mocks.updateTechnicianProfile).not.toHaveBeenCalled()
  })

  it("rejects the unlisted model under a regular service", async () => {
    const response = await PATCH(
      createPatchRequest({
        pricingMatrix: {
          maintenance: {
            "modelo-no-listado": { price: 150, currency: "UYU", isAvailable: true },
          },
        },
      })
    )
    const json = (await response.json()) as { success: boolean; error: string }

    expect(response.status).toBe(400)
    expect(json.success).toBe(false)
    expect(json.error).toContain("solo se puede configurar para 'Modelo no listado'")
    expect(mocks.updateTechnicianProfile).not.toHaveBeenCalled()
  })
})
