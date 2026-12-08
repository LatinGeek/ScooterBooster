import { NextRequest } from "next/server"
import { fail, ok, withErrorHandling } from "@/lib/api-response"
import { BOOKING_TIME_ZONE } from "@/lib/booking-schedule"
import { getPaymentLinkExpiresAt } from "@/lib/booking-payment-links"
import { addAuditLogEntry } from "@/lib/db/audit-log"
import { getPendingBookings, updateBookingStatus } from "@/lib/db/bookings"
import { getServiceById } from "@/lib/db/services"
import { getTechnicianById } from "@/lib/db/technicians"
import { getUserById } from "@/lib/db/users"
import logger from "@/lib/logger"
import { syncMercadoPagoPayment } from "@/lib/mercadopago-payment-sync"
import { findMercadoPagoPaymentsByExternalReference } from "@/lib/mercadopago-payments"
import { getPaymentLinkTtlMs } from "@/lib/mercadopago"
import { sendBookingExpiredEmail } from "@/lib/notification-emails"
import { notify } from "@/lib/notifications"
import { getSession } from "@/lib/session"
import type { Booking } from "@/types"

export const dynamic = "force-dynamic"

/** Extra time after the link expires before releasing the slot. */
const EXPIRY_GRACE_MS = 15 * 60 * 1000
const MAX_BOOKINGS_PER_RUN = 200
const IN_PROGRESS_PAYMENT_STATUSES = new Set(["pending", "in_process", "authorized"])

function isCronAuthorized(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) return false
  return req.headers.get("authorization") === `Bearer ${cronSecret}`
}

function resolveExpiry(booking: Booking, linkExpiresAt: number | null): number | null {
  if (linkExpiresAt !== null) return linkExpiresAt
  const createdAt = Date.parse(booking.createdAt)
  if (Number.isNaN(createdAt)) return null
  return createdAt + getPaymentLinkTtlMs()
}

/**
 * POST/GET /api/cron/expire-pending-bookings
 *
 * MercadoPago does not notify when a Checkout Pro preference expires, so unpaid
 * bookings stayed `pending` forever and kept blocking the technician slot.
 * This sweep releases those slots, but only after double-checking on MercadoPago
 * that no approved or in-progress payment exists for the booking.
 */
async function handleExpirePendingBookings(req: NextRequest) {
  const isCron = isCronAuthorized(req)
  if (!isCron) {
    const session = await getSession()
    if (!session || session.role !== "admin") {
      return fail("No autorizado", 403)
    }
  }

  const now = Date.now()
  const bookings = await getPendingBookings(MAX_BOOKINGS_PER_RUN)

  let expired = 0
  let confirmed = 0
  let skipped = 0

  for (const booking of bookings) {
    if (booking.paymentStatus !== "pending") {
      continue
    }

    const expiresAt = resolveExpiry(booking, await getPaymentLinkExpiresAt(booking))
    if (expiresAt === null || expiresAt + EXPIRY_GRACE_MS > now) {
      continue
    }

    const payments = await findMercadoPagoPaymentsByExternalReference(`booking_${booking.id}`)
    if (payments === null) {
      // MercadoPago could not be queried: never release a slot on unknown state.
      skipped++
      continue
    }

    const approved = payments.find((payment) => payment.status === "approved")
    if (approved) {
      try {
        await syncMercadoPagoPayment({ paymentId: approved.id })
        confirmed++
      } catch (err) {
        logger.error(
          { bookingId: booking.id, paymentId: approved.id, err },
          "Failed to sync approved payment during expiry sweep"
        )
        skipped++
      }
      continue
    }

    if (payments.some((payment) => IN_PROGRESS_PAYMENT_STATUSES.has(payment.status))) {
      skipped++
      continue
    }

    await updateBookingStatus(booking.id, "expired")
    expired++

    const [user, service, technician] = await Promise.all([
      getUserById(booking.userId),
      getServiceById(booking.serviceId),
      getTechnicianById(booking.technicianId),
    ])

    const scheduledDateLabel = new Date(booking.scheduledDate).toLocaleString("es-UY", {
      dateStyle: "full",
      timeStyle: "short",
      timeZone: BOOKING_TIME_ZONE,
    })

    await Promise.allSettled([
      addAuditLogEntry({
        action: "booking_expired",
        actorUid: isCron ? "cron" : "admin-manual",
        targetType: "booking",
        targetId: booking.id,
        metadata: {
          paymentLinkId: booking.paymentLinkId,
          paymentLinkExpiresAt: booking.paymentLinkExpiresAt ?? null,
          scheduledDate: booking.scheduledDate,
          technicianId: booking.technicianId,
        },
      }),
      ...(!booking.userId.startsWith("guest:")
        ? [
            notify({
              type: "bookingStatusChanged",
              userId: booking.userId,
              bookingId: booking.id,
              newStatus: "expired",
            }),
          ]
        : []),
      ...((user?.email || booking.guestContact?.email) && service && technician
        ? [
            sendBookingExpiredEmail({
              to: user?.email ?? booking.guestContact!.email,
              bookingId: booking.id,
              serviceName: service.name,
              technicianName: technician.displayName,
              scheduledDate: scheduledDateLabel,
            }),
          ]
        : []),
    ])
  }

  return ok({
    scanned: bookings.length,
    expired,
    confirmed,
    skipped,
  })
}

export const GET = withErrorHandling(handleExpirePendingBookings)
export const POST = withErrorHandling(handleExpirePendingBookings)
