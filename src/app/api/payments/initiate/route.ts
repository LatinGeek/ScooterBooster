import { NextRequest } from "next/server"
import { z } from "zod"
import { ok, withErrorHandling } from "@/lib/api-response"
import { addAuditLogEntry } from "@/lib/db/audit-log"
import { getBookingById } from "@/lib/db/bookings"
import {
  AppError,
  AuthError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  isAppError,
} from "@/lib/errors"
import logger from "@/lib/logger"
import { createBookingPaymentLink, isPaymentLinkExpired } from "@/lib/booking-payment-links"
import { enforceRateLimit } from "@/lib/ratelimit"
import { assertTrustedOrigin } from "@/lib/security"
import { getSession } from "@/lib/session"

export const dynamic = "force-dynamic"

const schema = z.object({
  bookingId: z.string().min(1),
})

function isPastScheduledDate(iso: string): boolean {
  const scheduledAt = new Date(iso).getTime()
  if (Number.isNaN(scheduledAt)) return false
  return scheduledAt < Date.now()
}

/**
 * POST /api/payments/initiate
 * Returns a payable MercadoPago Checkout Pro URL for a pending booking.
 *
 * Reuses the stored preference only while it is still payable. Once it expires
 * (MercadoPago preferences have a hard `expiration_date_to`) a fresh preference
 * is created and the previous one is archived as `superseded`.
 */
export const POST = withErrorHandling(async (req: NextRequest) => {
  assertTrustedOrigin(req)

  const session = await getSession()
  if (!session) throw new AuthError()
  await enforceRateLimit("paymentUser", session.uid)

  const body: unknown = await req.json()
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Datos invalidos")
  }

  const { bookingId } = parsed.data

  const booking = await getBookingById(bookingId)
  if (!booking) throw new NotFoundError("Reserva no encontrada")

  if (booking.userId !== session.uid) throw new ForbiddenError()

  if (booking.status !== "pending") {
    throw new ValidationError("Esta reserva no esta pendiente de pago")
  }

  if (isPastScheduledDate(booking.scheduledDate)) {
    throw new ValidationError("No podes generar un link de pago para una reserva vencida")
  }

  if (booking.paymentLinkId && booking.paymentLinkUrl) {
    const expired = await isPaymentLinkExpired(booking)
    if (!expired) {
      logger.info(
        { bookingId, preferenceId: booking.paymentLinkId },
        "Reusing existing payment preference"
      )
      return ok({
        initPoint: booking.paymentLinkUrl,
        preferenceId: booking.paymentLinkId,
        expiresAt: booking.paymentLinkExpiresAt ?? null,
      })
    }

    logger.info(
      { bookingId, preferenceId: booking.paymentLinkId },
      "Stored payment preference expired - regenerating"
    )
  }

  const previousPreferenceId = booking.paymentLinkId
  let link
  try {
    link = await createBookingPaymentLink(booking)
  } catch (err) {
    if (isAppError(err)) throw err
    logger.error({ bookingId, err }, "Failed to create payment preference")
    throw new AppError(
      "Failed to create payment preference",
      "No se pudo generar el link de pago en este momento. Intenta de nuevo en unos minutos.",
      503
    )
  }

  if (previousPreferenceId) {
    await addAuditLogEntry({
      action: "payment_link_regenerated",
      actorUid: session.uid,
      targetType: "booking",
      targetId: booking.id,
      metadata: {
        previousPreferenceId,
        preferenceId: link.preferenceId,
        expiresAt: link.expiresAt,
      },
    }).catch((err: unknown) => {
      logger.warn({ bookingId, err }, "Failed to record payment link regeneration")
    })
  }

  logger.info({ bookingId, preferenceId: link.preferenceId }, "Payment preference created")

  return ok(link)
})
