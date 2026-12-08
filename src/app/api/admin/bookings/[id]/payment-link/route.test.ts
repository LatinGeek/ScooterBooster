import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getBookingById: vi.fn(),
  createBookingPaymentLink: vi.fn(),
  addAuditLogEntry: vi.fn(),
  loggerWarn: vi.fn(),
  loggerError: vi.fn(),
}))

vi.mock("@/lib/session", () => ({
  getSession: mocks.getSession,
}))

vi.mock("@/lib/db/bookings", () => ({
  getBookingById: mocks.getBookingById,
}))

vi.mock("@/lib/booking-payment-links", () => ({
  createBookingPaymentLink: mocks.createBookingPaymentLink,
}))

vi.mock("@/lib/db/audit-log", () => ({
  addAuditLogEntry: mocks.addAuditLogEntry,
}))

vi.mock("@/lib/logger", () => ({
  default: {
    warn: mocks.loggerWarn,
    error: mocks.loggerError,
    info: vi.fn(),
  },
}))

import { POST } from "@/app/api/admin/bookings/[id]/payment-link/route"

function createRequest() {
  return new NextRequest("http://localhost:3000/api/admin/bookings/booking-1/payment-link", {
    method: "POST",
    headers: { Origin: "http://localhost:3000" },
  })
}

const ctx = { params: Promise.resolve({ id: "booking-1" }) }

function createBooking(overrides: Record<string, unknown> = {}) {
  return {
    id: "booking-1",
    userId: "user-1",
    status: "pending",
    paymentStatus: "pending",
    paymentLinkId: "pref-old",
    paymentLinkUrl: "https://mp.test/old",
    scheduledDate: "2099-04-20T15:00:00.000Z",
    serviceId: "service-1",
    scooterModelId: "model-1",
    serviceFee: 100,
    ...overrides,
  }
}

describe("/api/admin/bookings/[id]/payment-link", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.addAuditLogEntry.mockResolvedValue(undefined)
  })

  it("rejects non-admin callers", async () => {
    mocks.getSession.mockResolvedValue({ uid: "user-1", role: "user" })

    const response = await POST(createRequest(), ctx)

    expect(response.status).toBe(403)
    expect(mocks.createBookingPaymentLink).not.toHaveBeenCalled()
  })

  it("refuses to regenerate a link for a paid booking", async () => {
    mocks.getSession.mockResolvedValue({ uid: "admin-1", role: "admin" })
    mocks.getBookingById.mockResolvedValue(createBooking({ paymentStatus: "paid" }))

    const response = await POST(createRequest(), ctx)
    const json = (await response.json()) as { error: string }

    expect(response.status).toBe(400)
    expect(json.error).toContain("pago confirmado")
    expect(mocks.createBookingPaymentLink).not.toHaveBeenCalled()
  })

  it("refuses to regenerate a link for a booking whose date already passed", async () => {
    mocks.getSession.mockResolvedValue({ uid: "admin-1", role: "admin" })
    mocks.getBookingById.mockResolvedValue(
      createBooking({ scheduledDate: "2020-04-20T15:00:00.000Z" }),
    )

    const response = await POST(createRequest(), ctx)
    const json = (await response.json()) as { error: string }

    expect(response.status).toBe(400)
    expect(json.error).toContain("venció")
  })

  it("regenerates the link and records the action in the audit log", async () => {
    mocks.getSession.mockResolvedValue({ uid: "admin-1", role: "admin" })
    mocks.getBookingById.mockResolvedValue(createBooking())
    mocks.createBookingPaymentLink.mockResolvedValue({
      preferenceId: "pref-new",
      initPoint: "https://mp.test/new",
      expiresAt: "2099-04-20T16:00:00.000Z",
    })

    const response = await POST(createRequest(), ctx)
    const json = (await response.json()) as {
      success: boolean
      data: { bookingId: string; initPoint: string; preferenceId: string; expiresAt: string }
    }

    expect(response.status).toBe(200)
    expect(json.data).toEqual({
      bookingId: "booking-1",
      initPoint: "https://mp.test/new",
      preferenceId: "pref-new",
      expiresAt: "2099-04-20T16:00:00.000Z",
    })
    expect(mocks.addAuditLogEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "admin_payment_link_regenerated",
        actorUid: "admin-1",
        targetId: "booking-1",
      }),
    )
  })
})
