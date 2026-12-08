import { MercadoPagoConfig, Preference } from "mercadopago"
import { calculatePricing } from "@/lib/pricing"
import type { PaymentLink } from "@/types"
import { getMercadoPagoAccessToken, getMercadoPagoEnvironment } from "@/lib/mercadopago-config"

interface CreatePaymentLinkParams {
  bookingId: string
  serviceName: string
  scooterModelName: string
  serviceFee: number
  guestAccessToken?: string
}

const DEFAULT_PAYMENT_LINK_TTL_MINUTES = 60
const MIN_PAYMENT_LINK_TTL_MINUTES = 10
const MAX_PAYMENT_LINK_TTL_MINUTES = 24 * 60

/**
 * How long a MercadoPago Checkout Pro preference accepts payments.
 * Configurable because the payment window is a business decision: it also
 * defines how long an unpaid booking blocks the technician slot.
 */
export function getPaymentLinkTtlMs(): number {
  const raw = Number(process.env.MERCADOPAGO_PREFERENCE_TTL_MINUTES)
  const minutes = Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_PAYMENT_LINK_TTL_MINUTES
  const clamped = Math.min(
    Math.max(minutes, MIN_PAYMENT_LINK_TTL_MINUTES),
    MAX_PAYMENT_LINK_TTL_MINUTES
  )
  return clamped * 60 * 1000
}

function getMercadoPagoWebhookUrl(): string {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://scooterbooster.uy"
  const url = new URL(appUrl)

  // MercadoPago webhook delivery should hit the canonical host directly.
  // The apex domain currently redirects to www, and webhook providers can fail
  // to deliver POSTs cleanly through that redirect chain.
  if (url.hostname === "scooterbooster.uy") {
    url.hostname = "www.scooterbooster.uy"
  }

  url.pathname = "/api/payments/webhook"
  url.search = ""
  url.hash = ""
  return url.toString()
}

export async function createPaymentLink(params: CreatePaymentLinkParams): Promise<PaymentLink> {
  const ttlMs = getPaymentLinkTtlMs()
  const expiresAt = new Date(Date.now() + ttlMs).toISOString()

  if (process.env.E2E_MOCK_MERCADOPAGO === "1") {
    return {
      preferenceId: `e2e-${params.bookingId}`,
      initPoint: `https://www.mercadopago.com.uy/checkout/v1/redirect?pref_id=e2e-${params.bookingId}`,
      expiresAt,
    }
  }

  const environment = getMercadoPagoEnvironment()
  const accessToken = getMercadoPagoAccessToken(environment)
  if (!accessToken) {
    throw new Error(`Missing MercadoPago ${environment} access token`)
  }

  const client = new MercadoPagoConfig({
    accessToken,
  })
  const preference = new Preference(client)
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://scooterbooster.uy"

  const guestQuery = params.guestAccessToken
    ? `?guest_token=${encodeURIComponent(params.guestAccessToken)}`
    : ""
  const result = await preference.create({
    body: {
      items: [
        {
          id: params.bookingId,
          title: `Reserva ScooterBooster: ${params.serviceName} - ${params.scooterModelName}`,
          quantity: 1,
          unit_price: params.serviceFee,
          currency_id: "UYU",
        },
      ],
      back_urls: {
        success: `${appUrl}/booking/${params.bookingId}/success${guestQuery}`,
        failure: `${appUrl}/booking/${params.bookingId}/failure${guestQuery}`,
        pending: `${appUrl}/booking/${params.bookingId}/pending${guestQuery}`,
      },
      auto_return: "approved",
      notification_url: getMercadoPagoWebhookUrl(),
      external_reference: `booking_${params.bookingId}`,
      expires: true,
      expiration_date_to: expiresAt,
    },
  })

  return {
    preferenceId: result.id!,
    initPoint: result.init_point!,
    expiresAt,
  }
}

export { calculatePricing }
