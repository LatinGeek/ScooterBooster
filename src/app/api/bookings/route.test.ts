import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", async () => {
  const actual = await vi.importActual<typeof import("next/server")>("next/server")
  return {
    ...actual,
    after: vi.fn((callback: () => unknown) => callback()),
  }
})

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getBookingsByUser: vi.fn(),
  getTechnicianById: vi.fn(),
  getServiceById: vi.fn(),
  getModelById: vi.fn(),
  getUserById: vi.fn(),
  getPlatformSettings: vi.fn(),
  createBooking: vi.fn(),
  updateBookingPaymentLink: vi.fn(),
  upsertPaymentLinkRecord: vi.fn(),
  calculatePricing: vi.fn(),
  createPaymentLink: vi.fn(),
  notify: vi.fn(),
  addAuditLogEntry: vi.fn(),
  sendBookingCreatedEmail: vi.fn(),
  loggerInfo: vi.fn(),
  loggerError: vi.fn(),
}))

vi.mock("@/lib/session", () => ({
  getSession: mocks.getSession,
}))

vi.mock("@/lib/db/bookings", () => ({
  createBooking: mocks.createBooking,
  getBookingsByUser: mocks.getBookingsByUser,
  updateBookingPaymentLink: mocks.updateBookingPaymentLink,
}))

vi.mock("@/lib/db/payment-links", () => ({
  upsertPaymentLinkRecord: mocks.upsertPaymentLinkRecord,
}))

vi.mock("@/lib/db/technicians", () => ({
  getTechnicianById: mocks.getTechnicianById,
}))

vi.mock("@/lib/db/services", () => ({
  getServiceById: mocks.getServiceById,
}))

vi.mock("@/lib/db/models", () => ({
  getModelById: mocks.getModelById,
}))

vi.mock("@/lib/db/users", () => ({
  getUserById: mocks.getUserById,
}))

vi.mock("@/lib/db/platform-settings", () => ({
  getPlatformSettings: mocks.getPlatformSettings,
}))

vi.mock("@/lib/db/audit-log", () => ({
  addAuditLogEntry: mocks.addAuditLogEntry,
}))

vi.mock("@/lib/mercadopago", () => ({
  calculatePricing: mocks.calculatePricing,
  createPaymentLink: mocks.createPaymentLink,
}))

vi.mock("@/lib/notifications", () => ({
  notify: mocks.notify,
}))

vi.mock("@/lib/notification-emails", () => ({
  sendBookingCreatedEmail: mocks.sendBookingCreatedEmail,
}))

vi.mock("@/lib/logger", () => ({
  default: {
    info: mocks.loggerInfo,
    error: mocks.loggerError,
  },
}))

import { GET, POST } from "@/app/api/bookings/route"

function createJsonRequest(body: unknown) {
  return new NextRequest("http://localhost:3000/api/bookings", {
    method: "POST",
    body: JSON.stringify(body),
    headers: {
      "Content-Type": "application/json",
      Origin: "http://localhost:3000",
    },
  })
}

describe("/api/bookings", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-04-20T11:00:00.000Z"))
    process.env.MERCADOPAGO_ACCESS_TOKEN = "test-access-token"

    mocks.calculatePricing.mockReturnValue({
      basePrice: 1800,
      serviceFee: 100,
      totalPrice: 1900,
      feeAmount: 100,
    })
    mocks.getPlatformSettings.mockResolvedValue({
      serviceFeeAmount: 100,
    })

    mocks.getSession.mockResolvedValue({
      uid: "user-1",
      role: "user",
    })
    mocks.getUserById.mockResolvedValue({
      uid: "user-1",
      email: "user@example.com",
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    delete process.env.MERCADOPAGO_ACCESS_TOKEN
  })

  it.each(["2026-04-20T14:59:59.999Z", "2026-04-20T10:00:00.000Z"])(
    "rejects bookings without four hours of notice: %s",
    async (scheduledDate) => {
      const response = await POST(
        createJsonRequest({
          technicianId: "tech-1",
          serviceId: "service-1",
          scooterModelId: "model-1",
          scheduledDate,
        })
      )
      expect(response.status).toBe(400)
      expect((await response.json()).error).toContain("4 horas")
      expect(mocks.createBooking).not.toHaveBeenCalled()
      expect(mocks.createPaymentLink).not.toHaveBeenCalled()
    }
  )

  it("returns the current user's bookings", async () => {
    const bookings = [{ id: "booking-1" }]
    mocks.getBookingsByUser.mockResolvedValue(bookings)

    const response = await GET()
    const json = (await response.json()) as { success: boolean; data: unknown }

    expect(response.status).toBe(200)
    expect(json).toEqual({ success: true, data: bookings })
    expect(mocks.getBookingsByUser).toHaveBeenCalledWith("user-1")
  })

  it("rejects unauthenticated booking list requests", async () => {
    mocks.getSession.mockResolvedValue(null)

    const response = await GET()
    const json = (await response.json()) as { success: boolean; error: string }

    expect(response.status).toBe(401)
    expect(json.success).toBe(false)
    expect(json.error).toContain("iniciar sesión")
  })

  it("creates a booking and appends the payment link when MercadoPago succeeds", async () => {
    mocks.getTechnicianById.mockResolvedValue({
      id: "tech-1",
      isApproved: true,
      isActive: true,
      services: ["service-1"],
      pricingMatrix: {
        "service-1": {
          "model-1": {
            price: 1800,
            currency: "UYU",
            isAvailable: true,
          },
        },
      },
      pricing: { "service-1": { basePrice: 1800, currency: "UYU" } },
    })
    mocks.getServiceById.mockResolvedValue({
      id: "service-1",
      name: "Firmware",
      isActive: true,
      requiresDisclaimer: false,
    })
    mocks.getModelById.mockResolvedValue({
      id: "model-1",
      name: "Xiaomi 1S",
      isActive: true,
      compatibleServices: ["service-1"],
    })
    mocks.getPlatformSettings.mockResolvedValue({
      serviceFeeAmount: 250,
    })
    mocks.calculatePricing.mockImplementation((basePrice: number, serviceFeeAmount = 100) => ({
      basePrice,
      serviceFee: serviceFeeAmount,
      totalPrice: basePrice + serviceFeeAmount,
      feeAmount: serviceFeeAmount,
    }))
    mocks.createBooking.mockResolvedValue({
      id: "booking-1",
      serviceFee: 250,
      totalPrice: 2050,
    })
    mocks.createPaymentLink.mockResolvedValue({
      preferenceId: "pref-1",
      initPoint: "https://mp.test/pay/booking-1",
      expiresAt: "2026-04-20T12:00:00.000Z",
    })

    const response = await POST(
      createJsonRequest({
        technicianId: "tech-1",
        serviceId: "service-1",
        scooterModelId: "model-1",
        scheduledDate: "2026-04-20T15:00:00.000Z",
      })
    )
    const json = (await response.json()) as {
      success: boolean
      data: {
        booking: { id: string; paymentLinkUrl: string | null }
        paymentLinkUrl: string | null
      }
    }

    expect(response.status).toBe(201)
    expect(json.success).toBe(true)
    expect(json.data.paymentLinkUrl).toBe("https://mp.test/pay/booking-1")
    expect(json.data.booking.paymentLinkUrl).toBe("https://mp.test/pay/booking-1")
    expect(mocks.createBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        technicianId: "tech-1",
        serviceId: "service-1",
        scooterModelId: "model-1",
        basePrice: 1800,
        serviceFee: 250,
        totalPrice: 2050,
      })
    )
    expect(mocks.updateBookingPaymentLink).toHaveBeenCalledWith(
      "booking-1",
      "pref-1",
      "https://mp.test/pay/booking-1",
      "2026-04-20T12:00:00.000Z"
    )
    expect(mocks.upsertPaymentLinkRecord).toHaveBeenCalledWith({
      preferenceId: "pref-1",
      bookingId: "booking-1",
      initPoint: "https://mp.test/pay/booking-1",
      expiresAt: "2026-04-20T12:00:00.000Z",
    })
    expect(mocks.createPaymentLink).toHaveBeenCalledWith({
      bookingId: "booking-1",
      serviceName: "Firmware",
      scooterModelName: "Xiaomi 1S",
      serviceFee: 250,
    })
    expect(mocks.calculatePricing).toHaveBeenCalledWith(1800, 250)
  })

  it("allows an unauthenticated guest to create a booking with contact details", async () => {
    mocks.getSession.mockResolvedValue(null)
    mocks.getTechnicianById.mockResolvedValue({
      id: "tech-1",
      isApproved: true,
      isActive: true,
      services: ["service-1"],
      pricingMatrix: {
        "service-1": { "model-1": { price: 1800, currency: "UYU", isAvailable: true } },
      },
      pricing: { "service-1": { basePrice: 1800, currency: "UYU" } },
    })
    mocks.getServiceById.mockResolvedValue({
      id: "service-1",
      name: "Firmware",
      isActive: true,
      requiresDisclaimer: false,
    })
    mocks.getModelById.mockResolvedValue({
      id: "model-1",
      name: "Xiaomi 1S",
      isActive: true,
      compatibleServices: ["service-1"],
    })
    mocks.createBooking.mockResolvedValue({
      id: "booking-guest",
      serviceFee: 100,
      totalPrice: 1900,
    })
    mocks.createPaymentLink.mockResolvedValue({
      preferenceId: "pref-guest",
      initPoint: "https://mp.test/pay/guest",
    })

    const response = await POST(
      createJsonRequest({
        technicianId: "tech-1",
        serviceId: "service-1",
        scooterModelId: "model-1",
        scheduledDate: "2026-04-20T15:00:00.000Z",
        guest: { name: "Ana Pérez", email: "ana@example.com", phone: "099 123 456" },
      })
    )
    const json = (await response.json()) as {
      success: boolean
      data: { guestAccessToken?: string }
    }

    expect(response.status).toBe(201)
    expect(json.success).toBe(true)
    expect(json.data.guestAccessToken).toBeTruthy()
    expect(mocks.createBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: expect.stringMatching(/^guest:/),
        guestContact: { name: "Ana Pérez", email: "ana@example.com", phone: "099 123 456" },
        guestAccessTokenHash: expect.any(String),
      })
    )
    expect(mocks.createPaymentLink).toHaveBeenCalledWith(
      expect.objectContaining({ guestAccessToken: expect.any(String) })
    )
  })

  it("blocks bookings that require a disclaimer until accepted", async () => {
    mocks.getTechnicianById.mockResolvedValue({
      id: "tech-1",
      isApproved: true,
      isActive: true,
      services: ["speed-limit"],
      pricingMatrix: {
        "speed-limit": {
          "model-1": {
            price: 1800,
            currency: "UYU",
            isAvailable: true,
          },
        },
      },
      pricing: { "speed-limit": { basePrice: 1800, currency: "UYU" } },
    })
    mocks.getServiceById.mockResolvedValue({
      id: "speed-limit",
      name: "Speed Limit",
      isActive: true,
      requiresDisclaimer: true,
    })
    mocks.getModelById.mockResolvedValue({
      id: "model-1",
      name: "Xiaomi 1S",
      isActive: true,
      compatibleServices: ["speed-limit"],
    })

    const response = await POST(
      createJsonRequest({
        technicianId: "tech-1",
        serviceId: "speed-limit",
        scooterModelId: "model-1",
        scheduledDate: "2026-04-20T15:00:00.000Z",
        disclaimerAccepted: false,
      })
    )
    const json = (await response.json()) as { success: boolean; error: string }

    expect(response.status).toBe(400)
    expect(json.success).toBe(false)
    expect(json.error).toContain("aviso legal")
    expect(mocks.createBooking).not.toHaveBeenCalled()
  })

  it("returns a friendly validation error when the booking slot is already taken", async () => {
    mocks.getTechnicianById.mockResolvedValue({
      id: "tech-1",
      isApproved: true,
      isActive: true,
      services: ["service-1"],
      pricingMatrix: {
        "service-1": {
          "model-1": {
            price: 1800,
            currency: "UYU",
            isAvailable: true,
          },
        },
      },
      pricing: { "service-1": { basePrice: 1800, currency: "UYU" } },
    })
    mocks.getServiceById.mockResolvedValue({
      id: "service-1",
      name: "Firmware",
      isActive: true,
      requiresDisclaimer: false,
    })
    mocks.getModelById.mockResolvedValue({
      id: "model-1",
      name: "Xiaomi 1S",
      isActive: true,
      compatibleServices: ["service-1"],
    })
    mocks.createBooking.mockRejectedValue(new Error("SLOT_TAKEN"))

    const response = await POST(
      createJsonRequest({
        technicianId: "tech-1",
        serviceId: "service-1",
        scooterModelId: "model-1",
        scheduledDate: "2026-04-20T15:00:00.000Z",
      })
    )
    const json = (await response.json()) as { success: boolean; error: string }

    expect(response.status).toBe(400)
    expect(json.success).toBe(false)
    expect(json.error).toContain("ya tiene una reserva")
  })

  it("keeps the booking when MercadoPago fails and logs the incident", async () => {
    mocks.getTechnicianById.mockResolvedValue({
      id: "tech-1",
      isApproved: true,
      isActive: true,
      services: ["service-1"],
      pricingMatrix: {
        "service-1": {
          "model-1": {
            price: 1800,
            currency: "UYU",
            isAvailable: true,
          },
        },
      },
      pricing: { "service-1": { basePrice: 1800, currency: "UYU" } },
    })
    mocks.getServiceById.mockResolvedValue({
      id: "service-1",
      name: "Firmware",
      isActive: true,
      requiresDisclaimer: false,
    })
    mocks.getModelById.mockResolvedValue({
      id: "model-1",
      name: "Xiaomi 1S",
      isActive: true,
      compatibleServices: ["service-1"],
    })
    mocks.createBooking.mockResolvedValue({
      id: "booking-1",
      serviceFee: 100,
      totalPrice: 1900,
    })
    mocks.createPaymentLink.mockRejectedValue(new Error("MP down"))

    const response = await POST(
      createJsonRequest({
        technicianId: "tech-1",
        serviceId: "service-1",
        scooterModelId: "model-1",
        scheduledDate: "2026-04-20T15:00:00.000Z",
      })
    )
    const json = (await response.json()) as {
      success: boolean
      data: { paymentLinkUrl: string | null; booking: { id: string } }
    }

    expect(response.status).toBe(201)
    expect(json.success).toBe(true)
    expect(json.data.paymentLinkUrl).toBeNull()
    expect(mocks.updateBookingPaymentLink).not.toHaveBeenCalled()
    expect(mocks.upsertPaymentLinkRecord).not.toHaveBeenCalled()
    expect(mocks.loggerError).toHaveBeenCalled()
  })

  it("accepts empty notes when the client sends null", async () => {
    mocks.getTechnicianById.mockResolvedValue({
      id: "tech-1",
      isApproved: true,
      isActive: true,
      services: ["service-1"],
      pricingMatrix: {
        "service-1": {
          "model-1": {
            price: 1800,
            currency: "UYU",
            isAvailable: true,
          },
        },
      },
      pricing: { "service-1": { basePrice: 1800, currency: "UYU" } },
    })
    mocks.getServiceById.mockResolvedValue({
      id: "service-1",
      name: "Firmware",
      isActive: true,
      requiresDisclaimer: false,
    })
    mocks.getModelById.mockResolvedValue({
      id: "model-1",
      name: "Xiaomi 1S",
      isActive: true,
      compatibleServices: ["service-1"],
    })
    mocks.createBooking.mockResolvedValue({
      id: "booking-1",
      serviceFee: 100,
      totalPrice: 1900,
      notes: null,
    })
    mocks.createPaymentLink.mockResolvedValue({
      preferenceId: "pref-1",
      initPoint: "https://mp.test/pay/booking-1",
    })

    const response = await POST(
      createJsonRequest({
        technicianId: "tech-1",
        serviceId: "service-1",
        scooterModelId: "model-1",
        scheduledDate: "2026-04-20T15:00:00.000Z",
        notes: null,
      })
    )
    const json = (await response.json()) as {
      success: boolean
      data: { booking: { id: string } }
    }

    expect(response.status).toBe(201)
    expect(json.success).toBe(true)
    expect(mocks.createBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        notes: null,
      })
    )
  })

  it("creates an inspection booking with the online $350 fee plus the technician markup", async () => {
    mocks.getTechnicianById.mockResolvedValue({
      id: "tech-1",
      isApproved: true,
      isActive: true,
      services: ["inspection"],
      pricingMatrix: {
        inspection: {
          "modelo-no-listado": {
            price: 150,
            currency: "UYU",
            isAvailable: true,
          },
        },
      },
      pricing: {},
    })
    mocks.createBooking.mockResolvedValue({
      id: "booking-inspection",
      serviceFee: 350,
      totalPrice: 500,
    })
    mocks.createPaymentLink.mockResolvedValue({
      preferenceId: "pref-inspection",
      initPoint: "https://mp.test/pay/inspection",
      expiresAt: "2026-04-20T12:00:00.000Z",
    })

    const response = await POST(
      createJsonRequest({
        technicianId: "tech-1",
        serviceId: "inspection",
        scooterModelId: "modelo-no-listado",
        scheduledDate: "2026-04-20T15:00:00.000Z",
        notes: "Scooter marca X, quiero evaluar batería y controller",
      })
    )
    const json = (await response.json()) as {
      success: boolean
      data: { booking: { id: string; paymentLinkUrl: string | null } }
    }

    expect(response.status).toBe(201)
    expect(json.success).toBe(true)
    expect(json.data.booking.paymentLinkUrl).toBe("https://mp.test/pay/inspection")
    expect(mocks.getServiceById).not.toHaveBeenCalled()
    expect(mocks.getModelById).not.toHaveBeenCalled()
    expect(mocks.calculatePricing).not.toHaveBeenCalled()
    expect(mocks.createBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        technicianId: "tech-1",
        serviceId: "inspection",
        scooterModelId: "modelo-no-listado",
        basePrice: 150,
        serviceFee: 350,
        totalPrice: 500,
        notes: "Scooter marca X, quiero evaluar batería y controller",
      })
    )
    expect(mocks.createPaymentLink).toHaveBeenCalledWith({
      bookingId: "booking-inspection",
      serviceName: "Inspección y Presupuesto",
      scooterModelName: "Modelo no listado",
      serviceFee: 350,
    })
  })

  it("defaults to a $0 inspection markup when the technician has no explicit entry", async () => {
    mocks.getTechnicianById.mockResolvedValue({
      id: "tech-1",
      isApproved: true,
      isActive: true,
      services: ["maintenance"],
      pricingMatrix: {
        maintenance: {
          "xiaomi-1s": {
            price: 1000,
            currency: "UYU",
            isAvailable: true,
          },
        },
      },
      pricing: {},
    })
    mocks.createBooking.mockResolvedValue({
      id: "booking-inspection-default",
      serviceFee: 350,
      totalPrice: 350,
    })
    mocks.createPaymentLink.mockResolvedValue({
      preferenceId: "pref-inspection-default",
      initPoint: "https://mp.test/pay/inspection-default",
      expiresAt: "2026-04-20T12:00:00.000Z",
    })

    const response = await POST(
      createJsonRequest({
        technicianId: "tech-1",
        serviceId: "inspection",
        scooterModelId: "modelo-no-listado",
        scheduledDate: "2026-04-20T15:00:00.000Z",
      })
    )
    const json = (await response.json()) as {
      success: boolean
      data: { booking: { id: string } }
    }

    expect(response.status).toBe(201)
    expect(json.success).toBe(true)
    expect(mocks.createBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        basePrice: 0,
        serviceFee: 350,
        totalPrice: 350,
      })
    )
  })

  it("rejects inspection bookings when the technician explicitly disabled the service", async () => {
    mocks.getTechnicianById.mockResolvedValue({
      id: "tech-1",
      isApproved: true,
      isActive: true,
      services: ["maintenance"],
      pricingMatrix: {
        maintenance: {
          "xiaomi-1s": {
            price: 1000,
            currency: "UYU",
            isAvailable: true,
          },
        },
        inspection: {
          "modelo-no-listado": {
            price: 0,
            currency: "UYU",
            isAvailable: false,
          },
        },
      },
      pricing: {},
    })

    const response = await POST(
      createJsonRequest({
        technicianId: "tech-1",
        serviceId: "inspection",
        scooterModelId: "modelo-no-listado",
        scheduledDate: "2026-04-20T15:00:00.000Z",
      })
    )
    const json = (await response.json()) as { success: boolean; error: string }

    expect(response.status).toBe(400)
    expect(json.success).toBe(false)
    expect(json.error).toContain("El técnico no ofrece este servicio para este modelo")
    expect(mocks.createBooking).not.toHaveBeenCalled()
  })

  it("rejects an unlisted model paired with a regular service", async () => {
    const response = await POST(
      createJsonRequest({
        technicianId: "tech-1",
        serviceId: "maintenance",
        scooterModelId: "modelo-no-listado",
        scheduledDate: "2026-04-20T15:00:00.000Z",
      })
    )
    const json = (await response.json()) as { success: boolean; error: string }

    expect(response.status).toBe(400)
    expect(json.success).toBe(false)
    expect(json.error).toContain("solo está disponible el servicio de inspección")
    expect(mocks.createBooking).not.toHaveBeenCalled()
    expect(mocks.getTechnicianById).not.toHaveBeenCalled()
  })

  it("rejects the inspection service paired with a listed model", async () => {
    const response = await POST(
      createJsonRequest({
        technicianId: "tech-1",
        serviceId: "inspection",
        scooterModelId: "xiaomi-1s",
        scheduledDate: "2026-04-20T15:00:00.000Z",
      })
    )
    const json = (await response.json()) as { success: boolean; error: string }

    expect(response.status).toBe(400)
    expect(json.success).toBe(false)
    expect(json.error).toContain("solo está disponible para 'Modelo no listado'")
    expect(mocks.createBooking).not.toHaveBeenCalled()
  })

  it("requires an approved active technician for inspection bookings", async () => {
    mocks.getTechnicianById.mockResolvedValue({
      id: "tech-1",
      isApproved: false,
      isActive: true,
      services: [],
      pricingMatrix: undefined,
      pricing: {},
    })

    const response = await POST(
      createJsonRequest({
        technicianId: "tech-1",
        serviceId: "inspection",
        scooterModelId: "modelo-no-listado",
        scheduledDate: "2026-04-20T15:00:00.000Z",
      })
    )
    const json = (await response.json()) as { success: boolean; error: string }

    expect(response.status).toBe(404)
    expect(json.success).toBe(false)
    expect(json.error).toContain("Técnico no disponible")
    expect(mocks.createBooking).not.toHaveBeenCalled()
  })
})
