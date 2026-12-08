/**
 * Booking payment link helpers.
 *
 * A MercadoPago preference is only payable until `expiration_date_to`, so the
 * booking must remember that deadline. Without it the retry path kept handing
 * the customer an expired `init_point` and the only way out was manual support.
 */
import {
  getPaymentLinkRecord,
  markPaymentLinkSuperseded,
  upsertPaymentLinkRecord,
} from "@/lib/db/payment-links"
import { getModelById } from "@/lib/db/models"
import { getServiceById } from "@/lib/db/services"
import { updateBookingPaymentLink } from "@/lib/db/bookings"
import { NotFoundError } from "@/lib/errors"
import { createPaymentLink, getPaymentLinkTtlMs } from "@/lib/mercadopago"
import type { Booking, PaymentLink } from "@/types"

/** Stop reusing a link this close to its expiry so the customer has time to pay. */
const REUSE_SAFETY_MARGIN_MS = 2 * 60 * 1000

/**
 * Resolves when the booking's current preference stops accepting payments.
 * Falls back to the stored `paymentLinks.createdAt` for bookings created before
 * `paymentLinkExpiresAt` existed.
 */
export async function getPaymentLinkExpiresAt(
  booking: Pick<Booking, "paymentLinkId" | "paymentLinkExpiresAt">
): Promise<number | null> {
  if (booking.paymentLinkExpiresAt) {
    const parsed = Date.parse(booking.paymentLinkExpiresAt)
    if (!Number.isNaN(parsed)) return parsed
  }

  if (booking.paymentLinkId) {
    const record = await getPaymentLinkRecord(booking.paymentLinkId)
    const createdAt = record?.createdAt ? Date.parse(record.createdAt) : Number.NaN
    if (!Number.isNaN(createdAt)) return createdAt + getPaymentLinkTtlMs()
  }

  return null
}

export async function isPaymentLinkExpired(
  booking: Pick<Booking, "paymentLinkId" | "paymentLinkExpiresAt">,
  now = Date.now()
): Promise<boolean> {
  const expiresAt = await getPaymentLinkExpiresAt(booking)
  if (expiresAt === null) return true
  return expiresAt - now <= REUSE_SAFETY_MARGIN_MS
}

/**
 * Creates a fresh MercadoPago preference for a booking, persists it on the
 * booking, and archives the previous preference record when there was one.
 */
export async function createBookingPaymentLink(booking: Booking): Promise<PaymentLink> {
  const [service, scooterModel] = await Promise.all([
    getServiceById(booking.serviceId),
    getModelById(booking.scooterModelId),
  ])

  if (!service || !scooterModel) {
    throw new NotFoundError("Datos de reserva incompletos")
  }

  const link = await createPaymentLink({
    bookingId: booking.id,
    serviceName: service.name,
    scooterModelName: scooterModel.name,
    serviceFee: booking.serviceFee,
  })

  if (booking.paymentLinkId && booking.paymentLinkId !== link.preferenceId) {
    await markPaymentLinkSuperseded(booking.paymentLinkId)
  }

  await updateBookingPaymentLink(booking.id, link.preferenceId, link.initPoint, link.expiresAt)
  await upsertPaymentLinkRecord({
    preferenceId: link.preferenceId,
    bookingId: booking.id,
    initPoint: link.initPoint,
    expiresAt: link.expiresAt,
  })

  return link
}
