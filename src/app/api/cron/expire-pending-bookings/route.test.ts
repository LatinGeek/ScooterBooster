import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Booking } from "@/types"

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getPendingBookings: vi.fn(),
  updateBookingStatus: vi.fn(),
  getPaymentLinkExpiresAt: vi.fn(),
  findMercadoPagoPaymentsByExternalReference: vi.fn(),
  syncMercadoPagoPayment: vi.fn(),
  addAuditLogEntry: vi.fn(),
  notify: vi.fn(),
  sendBookingExpiredEmail: vi.fn(),
  getUserById: vi.fn(),
  getServiceById: vi.fn(),
  getTechnicianById: vi.fn(),
  loggerError: vi.fn(),
  loggerWarn: vi.fn(),
  loggerInfo: vi.fn(),
}))

vi.mock("@/lib/session", () => ({
  getSession: mocks.getSession,
}))

vi.mock("@/lib/db/bookings", () => ({
  getPendingBookings: mocks.getPendingBookings,
  updateBookingStatus: mocks.updateBookingStatus,
}))

vi.mock("@/lib/booking-payment-links", () => ({
  getPaymentLinkExpiresAt: mocks.getPaymentLinkExpiresAt,
}))

vi.mock("@/lib/mercadopago-payments", () => ({
  findMercadoPagoPaymentsByExternalReference: mocks.findMercadoPagoPaymentsByExternalReference,
}))

vi.mock("@/lib/mercadopago-payment-sync", () => ({
  syncMercadoPagoPayment: mocks.syncMercadoPagoPayment,
}))

vi.mock("@/lib/mercadopago", () => ({
  getPaymentLinkTtlMs: () => 60 * 60 * 1000,
}))

vi.mock("@/lib/db/audit-log", () => ({
  addAuditLogEntry: mocks.addAuditLogEntry,
}))

vi.mock("@/lib/notifications", () => ({
  notify: mocks.notify,
}))

vi.mock("@/lib/notification-emails", () => ({
  sendBookingExpiredEmail: mocks.sendBookingExpiredEmail,
}))

vi.mock("@/lib/db/users", () => ({
  getUserById: mocks.getUserById,
}))

vi.mock("@/lib/db/services", () => ({
  getServiceById: mocks.getServiceById,
}))

vi.mock("@/lib/db/technicians", () => ({
  getTechnicianById: mocks.getTechnicianById,
}))

vi.mock("@/lib/logger", () => ({
  default: {
    info: mocks.loggerInfo,
    error: mocks.loggerError,
    warn: mocks.loggerWarn,
  },
}))

import { GET, POST } from "@/app/api/cron/expire-pending-bookings/route"

function createCronRequest(secret = "cron-secret") {
  return new NextRequest("http://localhost:3000/api/cron/expire-pending-bookings", {
    method: "GET",
    headers: { authorization: `Bearer ${secret}` },
  })
}

function createBooking(overrides: Partial<Booking> = {}): Booking {
  return {
    id: "booking-1",
    userId: "user-1",
    technicianId: "tech-1",
    serviceId: "service-1",
    scooterModelId: "model-1",
    status: "pending",
    scheduledDate: "2099-04-20T15:00:00.000Z",
    notes: null,
    basePrice: 1800,
    serviceFee: 100,
    totalPrice: 1900,
    paymentStatus: "pending",
    paymentId: null,
    paymentLinkId: "pref-1",
    paymentLinkUrl: "https://mp.test/pay",
    paymentLinkExpiresAt: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
    disclaimerAccepted: false,
    disclaimerAcceptedAt: null,
    disclaimerVersion: null,
    refundedAt: null,
    reminderSentAt: null,
    createdAt: new Date(Date.now() - 90 * 60 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 90 * 60 * 1000).toISOString(),
    ...overrides,
  }
}

describe("/api/cron/expire-pending-bookings", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.CRON_SECRET = "cron-secret"
    mocks.getPendingBookings.mockResolvedValue([])
    mocks.getPaymentLinkExpiresAt.mockResolvedValue(Date.now() - 30 * 60 * 1000)
    mocks.findMercadoPagoPaymentsByExternalReference.mockResolvedValue([])
    mocks.getUserById.mockResolvedValue({ uid: "user-1", email: "user@example.com" })
    mocks.getServiceById.mockResolvedValue({ id: "service-1", name: "Firmware" })
    mocks.getTechnicianById.mockResolvedValue({ id: "tech-1", displayName: "Carlos" })
  })

  it("rejects unauthenticated callers that are not cron or admin", async () => {
    mocks.getSession.mockResolvedValue(null)

    const response = await POST(
      new NextRequest("http://localhost:3000/api/cron/expire-pending-bookings", { method: "POST" }),
    )

    expect(response.status).toBe(403)
    expect(mocks.getPendingBookings).not.toHaveBeenCalled()
  })

  it("expires stale unpaid bookings and notifies the customer", async () => {
    const booking = createBooking()
    mocks.getPendingBookings.mockResolvedValue([booking])

    const response = await GET(createCronRequest())
    const json = (await response.json()) as { success: boolean; data: { expired: number } }

    expect(response.status).toBe(200)
    expect(json.data.expired).toBe(1)
    expect(mocks.updateBookingStatus).toHaveBeenCalledWith("booking-1", "expired")
    expect(mocks.notify).toHaveBeenCalledWith(
      expect.objectContaining({ type: "bookingStatusChanged", newStatus: "expired" }),
    )
    expect(mocks.sendBookingExpiredEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "user@example.com", bookingId: "booking-1" }),
    )
    expect(mocks.addAuditLogEntry).toHaveBeenCalledWith(
      expect.objectContaining({ action: "booking_expired", targetId: "booking-1" }),
    )
  })

  it("confirms instead of expiring when MercadoPago already has an approved payment", async () => {
    mocks.getPendingBookings.mockResolvedValue([createBooking()])
    mocks.findMercadoPagoPaymentsByExternalReference.mockResolvedValue([
      { id: "pay-1", status: "approved" },
    ])
    mocks.syncMercadoPagoPayment.mockResolvedValue({ result: "processed", bookingId: "booking-1" })

    const response = await GET(createCronRequest())
    const json = (await response.json()) as { data: { expired: number; confirmed: number } }

    expect(json.data.expired).toBe(0)
    expect(json.data.confirmed).toBe(1)
    expect(mocks.syncMercadoPagoPayment).toHaveBeenCalledWith({ paymentId: "pay-1" })
    expect(mocks.updateBookingStatus).not.toHaveBeenCalled()
  })

  it("skips bookings with a payment still in progress", async () => {
    mocks.getPendingBookings.mockResolvedValue([createBooking()])
    mocks.findMercadoPagoPaymentsByExternalReference.mockResolvedValue([
      { id: "pay-2", status: "in_process" },
    ])

    const response = await GET(createCronRequest())
    const json = (await response.json()) as { data: { expired: number; skipped: number } }

    expect(json.data.expired).toBe(0)
    expect(json.data.skipped).toBe(1)
    expect(mocks.updateBookingStatus).not.toHaveBeenCalled()
  })

  it("does not release slots when MercadoPago cannot be queried", async () => {
    mocks.getPendingBookings.mockResolvedValue([createBooking()])
    mocks.findMercadoPagoPaymentsByExternalReference.mockResolvedValue(null)

    const response = await GET(createCronRequest())
    const json = (await response.json()) as { data: { expired: number; skipped: number } }

    expect(json.data.expired).toBe(0)
    expect(json.data.skipped).toBe(1)
    expect(mocks.updateBookingStatus).not.toHaveBeenCalled()
  })

  it("leaves bookings whose payment link is still valid untouched", async () => {
    mocks.getPendingBookings.mockResolvedValue([createBooking()])
    mocks.getPaymentLinkExpiresAt.mockResolvedValue(Date.now() + 20 * 60 * 1000)

    const response = await GET(createCronRequest())
    const json = (await response.json()) as { data: { expired: number } }

    expect(json.data.expired).toBe(0)
    expect(mocks.findMercadoPagoPaymentsByExternalReference).not.toHaveBeenCalled()
    expect(mocks.updateBookingStatus).not.toHaveBeenCalled()
  })

  it("accepts an admin session as a manual trigger", async () => {
    mocks.getSession.mockResolvedValue({ uid: "admin-1", role: "admin" })
    delete process.env.CRON_SECRET

    const response = await POST(
      new NextRequest("http://localhost:3000/api/cron/expire-pending-bookings", { method: "POST" }),
    )

    expect(response.status).toBe(200)
    expect(mocks.getPendingBookings).toHaveBeenCalled()
  })
})
