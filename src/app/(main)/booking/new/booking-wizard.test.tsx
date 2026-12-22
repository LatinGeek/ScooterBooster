// @vitest-environment jsdom

import type { ReactNode } from "react"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { BookingWizard } from "@/app/(main)/booking/new/booking-wizard"
import type { ScooterBrand, ScooterModel, Service, Technician } from "@/types"

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  push: vi.fn(),
  trackAnalyticsEvent: vi.fn(),
  fetch: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: mocks.replace,
    push: mocks.push,
  }),
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock("next/dynamic", () => ({
  default: () =>
    function MockDynamicComponent() {
      return <div data-testid="technician-map" />
    },
}))

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }: { children: ReactNode }) => <>{children}</>,
  motion: {
    div: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  },
  useReducedMotion: () => true,
}))

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}))

vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({
    user: { uid: "user-1", email: "user@example.com" },
    loading: false,
  }),
}))

vi.mock("@/hooks/use-geolocation", () => ({
  useGeolocation: () => ({
    lat: null,
    lng: null,
    error: null,
    loading: false,
    request: vi.fn(),
  }),
}))

vi.mock("@/lib/analytics", () => ({
  trackAnalyticsEvent: mocks.trackAnalyticsEvent,
}))

const brand: ScooterBrand = {
  id: "brand-xiaomi",
  name: "Xiaomi",
  slug: "xiaomi",
  logoURL: null,
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
}

const model: ScooterModel = {
  id: "xiaomi-1s",
  brandId: "brand-xiaomi",
  name: "Mi Electric Scooter 1S",
  slug: "xiaomi-mi-1s",
  imageURL: null,
  specs: { maxSpeed: 25, range: 30, battery: "275 Wh", motor: "300W", weight: 12.5 },
  compatibleServices: ["maintenance"],
  bookingFeeAmount: 500,
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
}

const service: Service = {
  id: "maintenance",
  name: "Mantenimiento General",
  slug: "maintenance",
  description: "Servicio completo de mantenimiento para tu scooter eléctrico.",
  category: "maintenance",
  estimatedDuration: 90,
  requiresDisclaimer: false,
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
}

const technician: Technician = {
  id: "tech-1",
  slug: "carlos",
  userId: "tech-user-1",
  displayName: "Carlos Rodríguez",
  bio: "Técnico verificado",
  photoURL: "",
  phone: "59899123456",
  whatsappNumber: "59899123456",
  location: "Montevideo",
  services: ["maintenance", "inspection"],
  supportedBrands: ["brand-xiaomi"],
  availability: {
    monday: { start: "09:00", end: "18:00", isAvailable: true },
    tuesday: { start: "09:00", end: "18:00", isAvailable: true },
    wednesday: { start: "09:00", end: "18:00", isAvailable: true },
    thursday: { start: "09:00", end: "18:00", isAvailable: true },
    friday: { start: "09:00", end: "18:00", isAvailable: true },
    saturday: { start: "09:00", end: "18:00", isAvailable: true },
    sunday: { start: "09:00", end: "18:00", isAvailable: true },
  },
  pricingMatrix: {
    maintenance: {
      "xiaomi-1s": { price: 1000, currency: "UYU", isAvailable: true },
    },
    inspection: {
      "modelo-no-listado": { price: 150, currency: "UYU", isAvailable: true },
    },
  },
  pricing: {
    maintenance: { basePrice: 1000, currency: "UYU" },
    inspection: { basePrice: 150, currency: "UYU" },
  },
  rating: 5,
  reviewCount: 10,
  isApproved: true,
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
}

function futureDate(daysFromNow = 10) {
  const date = new Date()
  date.setDate(date.getDate() + daysFromNow)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

describe("BookingWizard — Modelo no listado", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("NEXT_PUBLIC_E2E_AUTH", "")
    mocks.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: {
          booking: { id: "booking-1", serviceFee: 350 },
          paymentLinkUrl: null,
        },
      }),
    })
    vi.stubGlobal("fetch", mocks.fetch)
  })

  it("offers the $350 inspection for an unlisted model and submits the virtual IDs", async () => {
    render(
      <BookingWizard
        brands={[brand]}
        models={[model]}
        services={[service]}
        technicians={[technician]}
        serviceFeeAmount={100}
      />
    )

    const unlistedOption = screen.getByRole("button", { name: /Modelo no listado/i })
    expect(unlistedOption.textContent).toContain("Inspección y presupuesto")
    expect(unlistedOption.textContent).toContain("350")

    fireEvent.click(unlistedOption)
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }))

    expect(screen.getByRole("button", { name: /Inspección y Presupuesto/i })).toBeTruthy()
    expect(screen.getByText(/350.*Pago online/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }))

    fireEvent.click(screen.getByRole("button", { name: /Carlos Rodríguez/i }))
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }))

    fireEvent.change(screen.getByLabelText("Fecha de la cita *"), {
      target: { value: futureDate() },
    })
    fireEvent.change(screen.getByLabelText("Hora de la cita *"), {
      target: { value: "10:00" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }))

    expect(screen.getByRole("heading", { name: "Revisá tu reserva" })).toBeTruthy()
    expect(screen.getAllByText("Inspección (pago online)").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Mark-up del técnico").length).toBeGreaterThan(0)
    expect(screen.getAllByText(/500/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole("button", { name: /Confirmar reserva/i }))

    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(1))
    const [, init] = mocks.fetch.mock.calls[0] as [string, RequestInit]
    const body = JSON.parse(String(init.body)) as Record<string, unknown>

    expect(body).toMatchObject({
      technicianId: "tech-1",
      serviceId: "inspection",
      scooterModelId: "modelo-no-listado",
    })
    expect(mocks.push).toHaveBeenCalledWith("/booking/booking-1")
  })

  it("disables the unlisted option when every technician opted out of inspection", () => {
    const technicianWithoutInspection: Technician = {
      ...technician,
      services: ["maintenance"],
      pricing: { maintenance: { basePrice: 1000, currency: "UYU" } },
      pricingMatrix: {
        maintenance: {
          "xiaomi-1s": { price: 1000, currency: "UYU", isAvailable: true },
        },
        inspection: {
          "modelo-no-listado": { price: 0, currency: "UYU", isAvailable: false },
        },
      },
    }

    render(
      <BookingWizard
        brands={[brand]}
        models={[model]}
        services={[service]}
        technicians={[technicianWithoutInspection]}
        serviceFeeAmount={100}
      />
    )

    const unlistedOption = screen.getByRole("button", {
      name: /Modelo no listado/i,
    }) as HTMLButtonElement
    expect(unlistedOption.disabled).toBe(true)
    expect(screen.getByText(/Todavía no hay técnicos disponibles para inspecciones/)).toBeTruthy()
  })
})
