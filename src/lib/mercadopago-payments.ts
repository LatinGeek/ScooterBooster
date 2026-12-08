import logger from "@/lib/logger"
import {
  getMercadoPagoAccessToken,
  getMercadoPagoEnvironmentCandidates,
} from "@/lib/mercadopago-config"

export interface MercadoPagoPaymentSummary {
  id: string
  status: string
}

/**
 * Looks up MercadoPago payments by `external_reference` ("booking_<id>").
 *
 * Returns `null` when no configured environment could be queried, so callers
 * can fail safe instead of acting on incomplete information.
 */
export async function findMercadoPagoPaymentsByExternalReference(
  externalReference: string
): Promise<MercadoPagoPaymentSummary[] | null> {
  for (const environment of getMercadoPagoEnvironmentCandidates()) {
    const accessToken = getMercadoPagoAccessToken(environment)
    if (!accessToken) continue

    const url = new URL("https://api.mercadopago.com/v1/payments/search")
    url.searchParams.set("external_reference", externalReference)
    url.searchParams.set("sort", "date_created")
    url.searchParams.set("criteria", "desc")
    url.searchParams.set("limit", "20")

    try {
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      })

      if (!response.ok) {
        logger.warn(
          { status: response.status, environment, externalReference },
          "MercadoPago payment search failed"
        )
        continue
      }

      const json = (await response.json()) as {
        results?: Array<{ id?: string | number; status?: string | null }>
      }

      return (json.results ?? []).map((payment) => ({
        id: String(payment.id ?? ""),
        status: String(payment.status ?? ""),
      }))
    } catch (err) {
      logger.warn(
        { err, environment, externalReference },
        "MercadoPago payment search request failed"
      )
    }
  }

  return null
}
