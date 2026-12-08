import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getBookingById: vi.fn(),
  updateBookingPaymentLink: vi.fn(),
  upsertPaymentLinkRecord: vi.fn(),
  getPaymentLinkRecord: vi.fn(),
  markPaymentLinkSuperseded: vi.fn(),
  getServiceById: vi.fn(),
  getModelById: vi.fn(),
  createPaymentLink: vi.fn(),
  addAuditLogEntry: vi.fn(),
  loggerInfo: vi.fn(),
  loggerError: vi.fn(),
  loggerWarn: vi.fn(),
}))

vi.mock("@/lib/session", () => ({
  getSession: mocks.getSession,
}))

vi.mock("@/lib/db/bookings", () => ({
  getBookingById: mocks.getBookingById,
  updateBookingPaymentLink: mocks.updateBookingPaymentLink,
}))

vi.mock("@/lib/db/payment-links", () => ({
  upsertPaymentLinkRecord: mocks.upsertPaymentLinkRecord,
  getPaymentLinkRecord: mocks.getPaymentLinkRecord,
  markPaymentLinkSuperseded: mocks.markPaymentLinkSuperseded,
}))

vi.mock("@/lib/db/audit-log", () => ({
  addAuditLogEntry: mocks.addAuditLogEntry,
}))

vi.mock("@/lib/db/services", () => ({
  getServiceById: mocks.getServiceById,
}))

vi.mock("@/lib/db/models", () => ({
  getModelById: mocks.getModelById,
}))

vi.mock("@/lib/mercadopago", () => ({
  createPaymentLink: mocks.createPaymentLink,
  getPaymentLinkTtlMs: () => 60 * 60 * 1000,
}))

vi.mock("@/lib/logger", () => ({
  default: {
    info: mocks.loggerInfo,
    error: mocks.loggerError,
    warn: mocks.loggerWarn,
  },
}))

import { POST } from "@/app/api/payments/initiate/route"

function createPostRequest(body: unknown) {
  return new NextRequest("http://localhost:3000/api/payments/initiate", {
    method: "POST",
    body: JSON.stringify(body),
    headers: {
      "Content-Type": "application/json",
      Origin: "http://localhost:3000",
    },
  })
}

function minutesFromNow(minutes: number) {
  return new Date(Date.now() + minutes * 60 * 1000).toISOString()
}

describe("/api/payments/initiate", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.addAuditLogEntry.mockResolvedValue(undefined)
  })

  it("requires authentication", async () => {
    mocks.getSession.mockResolvedValue(null)

    const response = await POST(createPostRequest({ bookingId: "booking-1" }))
    const json = (await response.json()) as { success: boolean; error: string }

    expect(response.status).toBe(401)
    expect(json.success).toBe(false)
    expect(json.error).toContain("iniciar sesión")
  })

  it("only allows the booking owner to initiate payment", async () => {
    mocks.getSession.mockResolvedValue({ uid: "user-1" })
    mocks.getBookingById.mockResolvedValue({
      id: "booking-1",
      userId: "user-2",
      status: "pending",
    })

    const response = await POST(createPostRequest({ bookingId: "booking-1" }))
    const json = (await response.json()) as { success: boolean; error: string }

    expect(response.status).toBe(403)
    expect(json.success).toBe(false)
    expect(json.error).toContain("permisos")
  })

  it("blocks payment recreation for non-pending bookings", async () => {
    mocks.getSession.mockResolvedValue({ uid: "user-1" })
    mocks.getBookingById.mockResolvedValue({
      id: "booking-1",
      userId: "user-1",
      status: "confirmed",
    })

    const response = await POST(createPostRequest({ bookingId: "booking-1" }))
    const json = (await response.json()) as { success: boolean; error: string }

    expect(response.status).toBe(400)
    expect(json.success).toBe(false)
    expect(json.error).toContain("pendiente de pago")
  })

  it("reuses a payment link that has not expired yet", async () => {
    const expiresAt = minutesFromNow(45)

    mocks.getSession.mockResolvedValue({ uid: "user-1" })
    mocks.getBookingById.mockResolvedValue({
      id: "booking-1",
      userId: "user-1",
      scheduledDate: "2099-04-20T15:00:00.000Z",
      paymentLinkId: "pref-existing",
      paymentLinkUrl: "https://mp.test/existing",
      paymentLinkExpiresAt: expiresAt,
      status: "pending",
    })

    const response = await POST(createPostRequest({ bookingId: "booking-1" }))
    const json = (await response.json()) as {
      success: boolean
      data: { initPoint: string; preferenceId: string; expiresAt: string }
    }

    expect(response.status).toBe(200)
    expect(json.success).toBe(true)
    expect(json.data).toEqual({
      initPoint: "https://mp.test/existing",
      preferenceId: "pref-existing",
      expiresAt,
    })
    expect(mocks.createPaymentLink).not.toHaveBeenCalled()
    expect(mocks.updateBookingPaymentLink).not.toHaveBeenCalled()
    expect(mocks.upsertPaymentLinkRecord).not.toHaveBeenCalled()
  })

  it("regenerates the link when the stored preference expired", async () => {
    mocks.getSession.mockResolvedValue({ uid: "user-1" })
    mocks.getBookingById.mockResolvedValue({
      id: "booking-1",
      userId: "user-1",
      serviceId: "service-1",
      scooterModelId: "model-1",
      scheduledDate: "2099-04-20T15:00:00.000Z",
      serviceFee: 180,
      status: "pending",
      paymentLinkId: "pref-expired",
      paymentLinkUrl: "https://mp.test/expired",
      paymentLinkExpiresAt: minutesFromNow(-30),
    })
    mocks.getServiceById.mockResolvedValue({ id: "service-1", name: "Firmware" })
    mocks.getModelById.mockResolvedValue({ id: "model-1", name: "Xiaomi 1S" })
    mocks.createPaymentLink.mockResolvedValue({
      preferenceId: "pref-new",
      initPoint: "https://mp.test/new",
      expiresAt: minutesFromNow(60),
    })

    const response = await POST(createPostRequest({ bookingId: "booking-1" }))
    const json = (await response.json()) as {
      success: boolean
      data: { initPoint: string; preferenceId: string; expiresAt: string }
    }

    expect(response.status).toBe(200)
    expect(json.success).toBe(true)
    expect(json.data.preferenceId).toBe("pref-new")
    expect(mocks.markPaymentLinkSuperseded).toHaveBeenCalledWith("pref-expired")
    expect(mocks.updateBookingPaymentLink).toHaveBeenCalledWith(
      "booking-1",
      "pref-new",
      "https://mp.test/new",
      expect.any(String),
    )
    expect(mocks.upsertPaymentLinkRecord).toHaveBeenCalledWith({
      preferenceId: "pref-new",
      bookingId: "booking-1",
      initPoint: "https://mp.test/new",
      expiresAt: expect.any(String),
    })
    expect(mocks.addAuditLogEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "payment_link_regenerated",
        targetId: "booking-1",
      }),
    )
  })

  it("regenerates legacy links by deriving expiry from the paymentLinks record", async () => {
    mocks.getSession.mockResolvedValue({ uid: "user-1" })
    mocks.getBookingById.mockResolvedValue({
      id: "booking-1",
      userId: "user-1",
      serviceId: "service-1",
      scooterModelId: "model-1",
      scheduledDate: "2099-04-20T15:00:00.000Z",
      serviceFee: 180,
      status: "pending",
      paymentLinkId: "pref-legacy",
      paymentLinkUrl: "https://mp.test/legacy",
      paymentLinkExpiresAt: null,
    })
    mocks.getPaymentLinkRecord.mockResolvedValue({
      id: "pref-legacy",
      createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    })
    mocks.getServiceById.mockResolvedValue({ id: "service-1", name: "Firmware" })
    mocks.getModelById.mockResolvedValue({ id: "model-1", name: "Xiaomi 1S" })
    mocks.createPaymentLink.mockResolvedValue({
      preferenceId: "pref-new",
      initPoint: "https://mp.test/new",
      expiresAt: minutesFromNow(60),
    })

    const response = await POST(createPostRequest({ bookingId: "booking-1" }))

    expect(response.status).toBe(200)
    expect(mocks.getPaymentLinkRecord).toHaveBeenCalledWith("pref-legacy")
    expect(mocks.markPaymentLinkSuperseded).toHaveBeenCalledWith("pref-legacy")
    expect(mocks.createPaymentLink).toHaveBeenCalled()
  })

  it("reuses legacy links that are still inside the one-hour window", async () => {
    mocks.getSession.mockResolvedValue({ uid: "user-1" })
    mocks.getBookingById.mockResolvedValue({
      id: "booking-1",
      userId: "user-1",
      scheduledDate: "2099-04-20T15:00:00.000Z",
      paymentLinkId: "pref-legacy",
      paymentLinkUrl: "https://mp.test/legacy",
      paymentLinkExpiresAt: null,
      status: "pending",
    })
    mocks.getPaymentLinkRecord.mockResolvedValue({
      id: "pref-legacy",
      createdAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
    })

    const response = await POST(createPostRequest({ bookingId: "booking-1" }))
    const json = (await response.json()) as { data: { preferenceId: string } }

    expect(response.status).toBe(200)
    expect(json.data.preferenceId).toBe("pref-legacy")
    expect(mocks.createPaymentLink).not.toHaveBeenCalled()
  })

  it("creates a payment link for a pending booking", async () => {
    mocks.getSession.mockResolvedValue({ uid: "user-1" })
    mocks.getBookingById.mockResolvedValue({
      id: "booking-1",
      userId: "user-1",
      serviceId: "service-1",
      scooterModelId: "model-1",
      scheduledDate: "2099-04-20T15:00:00.000Z",
      serviceFee: 180,
      totalPrice: 1980,
      status: "pending",
      paymentLinkId: null,
      paymentLinkUrl: null,
    })
    mocks.getServiceById.mockResolvedValue({ id: "service-1", name: "Firmware" })
    mocks.getModelById.mockResolvedValue({ id: "model-1", name: "Xiaomi 1S" })
    mocks.createPaymentLink.mockResolvedValue({
      preferenceId: "pref-1",
      initPoint: "https://mp.test/pay",
      expiresAt: "2099-04-20T16:00:00.000Z",
    })

    const response = await POST(createPostRequest({ bookingId: "booking-1" }))
    const json = (await response.json()) as {
      success: boolean
      data: { initPoint: string; preferenceId: string; expiresAt: string }
    }

    expect(response.status).toBe(200)
    expect(json.success).toBe(true)
    expect(json.data).toEqual({
      initPoint: "https://mp.test/pay",
      preferenceId: "pref-1",
      expiresAt: "2099-04-20T16:00:00.000Z",
    })
    expect(mocks.updateBookingPaymentLink).toHaveBeenCalledWith(
      "booking-1",
      "pref-1",
      "https://mp.test/pay",
      "2099-04-20T16:00:00.000Z",
    )
    expect(mocks.upsertPaymentLinkRecord).toHaveBeenCalledWith({
      preferenceId: "pref-1",
      bookingId: "booking-1",
      initPoint: "https://mp.test/pay",
      expiresAt: "2099-04-20T16:00:00.000Z",
    })
    expect(mocks.createPaymentLink).toHaveBeenCalledWith({
      bookingId: "booking-1",
      serviceName: "Firmware",
      scooterModelName: "Xiaomi 1S",
      serviceFee: 180,
    })
    expect(mocks.loggerInfo).toHaveBeenCalled()
  })

  it("returns a handled error when payment link creation fails", async () => {
    mocks.getSession.mockResolvedValue({ uid: "user-1" })
    mocks.getBookingById.mockResolvedValue({
      id: "booking-1",
      userId: "user-1",
      serviceId: "service-1",
      scooterModelId: "model-1",
      scheduledDate: "2099-04-20T15:00:00.000Z",
      serviceFee: 180,
      status: "pending",
      paymentLinkId: null,
      paymentLinkUrl: null,
    })
    mocks.getServiceById.mockResolvedValue({ id: "service-1", name: "Firmware" })
    mocks.getModelById.mockResolvedValue({ id: "model-1", name: "Xiaomi 1S" })
    mocks.createPaymentLink.mockRejectedValue(new Error("PA_UNAUTHORIZED_RESULT_FROM_POLICIES"))

    const response = await POST(createPostRequest({ bookingId: "booking-1" }))
    const json = (await response.json()) as { success: boolean; error: string }

    expect(response.status).toBe(503)
    expect(json.success).toBe(false)
    expect(json.error).toContain("No se pudo generar el link de pago")
    expect(mocks.loggerError).toHaveBeenCalled()
  })

  it("blocks payment recreation for past bookings", async () => {
    mocks.getSession.mockResolvedValue({ uid: "user-1" })
    mocks.getBookingById.mockResolvedValue({
      id: "booking-1",
      userId: "user-1",
      status: "pending",
      scheduledDate: "2020-04-20T15:00:00.000Z",
    })

    const response = await POST(createPostRequest({ bookingId: "booking-1" }))
    const json = (await response.json()) as { success: boolean; error: string }

    expect(response.status).toBe(400)
    expect(json.success).toBe(false)
    expect(json.error).toContain("reserva vencida")
    expect(mocks.createPaymentLink).not.toHaveBeenCalled()
  })
})
