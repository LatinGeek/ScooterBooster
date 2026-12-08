import { NextRequest } from "next/server"
import { ok, withErrorHandling } from "@/lib/api-response"
import { createBookingPaymentLink } from "@/lib/booking-payment-links"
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
import { assertTrustedOrigin } from "@/lib/security"
import { getSession } from "@/lib/session"

export const dynamic = "force-dynamic"

/**
 * POST /api/admin/bookings/[id]/payment-link
 * Regenerates a MercadoPago preference for a pending booking so support can send
 * a working link when the original one expired.
 */
export const POST = withErrorHandling(
  async (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
    assertTrustedOrigin(req)

    const session = await getSession()
    if (!session) throw new AuthError()
    if (session.role !== "admin") throw new ForbiddenError()

    const { id } = await ctx.params
    const booking = await getBookingById(id)
    if (!booking) throw new NotFoundError("Reserva no encontrada")

    if (booking.paymentStatus === "paid") {
      throw new ValidationError("Esta reserva ya tiene el pago confirmado")
    }

    if (booking.status !== "pending") {
      throw new ValidationError("Solo se puede regenerar el link de una reserva pendiente de pago")
    }

    const scheduledAt = new Date(booking.scheduledDate).getTime()
    if (!Number.isNaN(scheduledAt) && scheduledAt < Date.now()) {
      throw new ValidationError("La reserva ya venció: no se puede generar un link de pago nuevo")
    }

    const previousPreferenceId = booking.paymentLinkId

    let link
    try {
      link = await createBookingPaymentLink(booking)
    } catch (err) {
      if (isAppError(err)) throw err
      logger.error(
        { bookingId: booking.id, err },
        "Failed to regenerate payment preference from admin"
      )
      throw new AppError(
        "Failed to regenerate payment preference",
        "No se pudo generar el link de pago en este momento. Intenta de nuevo en unos minutos.",
        503
      )
    }

    await addAuditLogEntry({
      action: "admin_payment_link_regenerated",
      actorUid: session.uid,
      targetType: "booking",
      targetId: booking.id,
      metadata: {
        previousPreferenceId,
        preferenceId: link.preferenceId,
        expiresAt: link.expiresAt,
      },
    }).catch((err: unknown) => {
      logger.warn(
        { bookingId: booking.id, err },
        "Failed to record admin payment link regeneration"
      )
    })

    return ok({
      bookingId: booking.id,
      initPoint: link.initPoint,
      preferenceId: link.preferenceId,
      expiresAt: link.expiresAt,
    })
  }
)
