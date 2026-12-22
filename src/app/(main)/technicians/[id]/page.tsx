import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import {
  CheckCircle,
  ChevronLeft,
  ClipboardCheck,
  Clock,
  Cpu,
  Gauge,
  MapPin,
  MapPinned,
  Navigation,
  Route,
  Star,
  Wrench,
} from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { ReviewCard } from "@/components/review-card"
import { getActiveBrands } from "@/lib/db/brands"
import { getReviewsByTechnician } from "@/lib/db/reviews"
import { getServicesByIds } from "@/lib/db/services"
import { getTechnicianByIdentifier } from "@/lib/db/technicians"
import { getUsersByIds } from "@/lib/db/users"
import { isInspectionServiceId } from "@/lib/inspection-service"
import {
  getDistanceToTechnician,
  getTechnicianLocationPreset,
} from "@/lib/search"
import { getTechnicianServiceDisplayPrice } from "@/lib/technician-matrix"
import { getPresetBySlug } from "@/lib/uruguay-locations"

export const dynamic = "force-dynamic"

const SERVICE_ICONS: Record<string, React.ElementType> = {
  "speed-limit": Gauge,
  firmware: Cpu,
  "cruise-control": Navigation,
  maintenance: Wrench,
  inspection: ClipboardCheck,
}

const DAY_LABELS: Record<string, string> = {
  monday: "Lunes",
  tuesday: "Martes",
  wednesday: "Miércoles",
  thursday: "Jueves",
  friday: "Viernes",
  saturday: "Sábado",
  sunday: "Domingo",
}

const DAY_ORDER = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]

function getSingleSearchParam(value: string | string[] | undefined): string {
  return typeof value === "string" ? value.trim() : ""
}

function formatDistance(distanceKm: number): string {
  return distanceKm < 10 ? distanceKm.toFixed(1) : String(Math.round(distanceKm))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>
}): Promise<Metadata> {
  const { id } = await params
  const technician = await getTechnicianByIdentifier(id)
  if (!technician) return { title: "Tecnico no encontrado - ScooterBooster" }

  const description = technician.bio?.trim()
    ? `Técnico en ScooterBooster\nAgendá tu servicio técnico\n${technician.bio.trim()}`
    : "Técnico en ScooterBooster\nAgendá tu servicio técnico"

  return {
    title: technician.displayName,
    description,
    alternates: {
      canonical: `https://scooterbooster.uy/technicians/${id}`,
    },
    openGraph: {
      title: technician.displayName,
      description,
      url: `https://scooterbooster.uy/technicians/${id}`,
      siteName: "ScooterBooster",
      type: "profile",
      images: technician.photoURL
        ? [
            {
              url: technician.photoURL,
              alt: technician.displayName,
            },
          ]
        : undefined,
    },
    twitter: {
      card: "summary_large_image",
      title: technician.displayName,
      description,
      images: technician.photoURL ? [technician.photoURL] : undefined,
    },
  }
}

export default async function TechnicianDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{
    q?: string | string[]
    service?: string | string[]
    brand?: string | string[]
    location?: string | string[]
    minRating?: string | string[]
    minPrice?: string | string[]
    maxPrice?: string | string[]
    lat?: string | string[]
    lng?: string | string[]
    near?: string | string[]
  }>
}) {
  const [{ id }, resolvedSearchParams] = await Promise.all([params, searchParams])
  const technician = await getTechnicianByIdentifier(id)
  if (!technician) notFound()

  const latitudeRaw = getSingleSearchParam(resolvedSearchParams.lat)
  const longitudeRaw = getSingleSearchParam(resolvedSearchParams.lng)
  const near = getSingleSearchParam(resolvedSearchParams.near)
  const location = getSingleSearchParam(resolvedSearchParams.location)
  const latitude = latitudeRaw ? Number(latitudeRaw) : undefined
  const longitude = longitudeRaw ? Number(longitudeRaw) : undefined
  const hasCoordinates =
    latitude !== undefined &&
    longitude !== undefined &&
    !Number.isNaN(latitude) &&
    !Number.isNaN(longitude)

  const reviews = await getReviewsByTechnician(technician.id, 10)
  const [services, brands, users] = await Promise.all([
    getServicesByIds(technician.services),
    getActiveBrands(),
    getUsersByIds(reviews.map((review) => review.userId)),
  ])

  const currentSearch = new URLSearchParams()
  for (const [key, rawValue] of Object.entries(resolvedSearchParams)) {
    if (Array.isArray(rawValue)) {
      for (const value of rawValue) {
        if (value) currentSearch.append(key, value)
      }
      continue
    }

    if (rawValue) currentSearch.set(key, rawValue)
  }

  const backHref = currentSearch.toString()
    ? `/technicians?${currentSearch.toString()}`
    : "/technicians"
  const locationPreset = getTechnicianLocationPreset(technician)
  const searchPreset = near ? getPresetBySlug(near) : null
  const approximateDistance = hasCoordinates
    ? getDistanceToTechnician(technician, latitude, longitude)
    : null
  const distanceContextLabel =
    near === "mi-ubicacion" ? "tu ubicación" : (searchPreset?.label ?? location ?? null)
  const brandNames = new Map(brands.map((brand) => [brand.id, brand.name]))

  const localBusinessJsonLd = {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    name: technician.displayName,
    description: technician.bio,
    areaServed: "Uruguay",
    address: {
      "@type": "PostalAddress",
      addressLocality: technician.location,
      addressCountry: "UY",
    },
    telephone: technician.phone,
    url: `https://scooterbooster.uy/technicians/${technician.id}`,
    image: technician.photoURL || undefined,
    makesOffer: services.map((service) => ({
      "@type": "Offer",
      itemOffered: {
        "@type": "Service",
        name: service.name,
      },
      priceCurrency: "UYU",
      price: getTechnicianServiceDisplayPrice(technician, service.id) ?? undefined,
    })),
    aggregateRating:
      technician.reviewCount > 0
        ? {
            "@type": "AggregateRating",
            ratingValue: technician.rating,
            reviewCount: technician.reviewCount,
          }
        : undefined,
  }

  const initials = technician.displayName
    .split(" ")
    .map((chunk) => chunk[0])
    .join("")
    .toUpperCase()
    .slice(0, 2)

  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(localBusinessJsonLd) }}
      />

      <nav className="mb-6">
        <Link
          href={backHref}
          className="inline-flex cursor-pointer items-center gap-1.5 text-sm text-[#6b7280] transition-colors hover:text-[#10b981]"
        >
          <ChevronLeft className="h-4 w-4" />
          Volver a técnicos
        </Link>
      </nav>

      <div className="mb-8 flex flex-col items-start gap-6 sm:flex-row sm:items-center">
        <Avatar className="h-24 w-24 flex-shrink-0">
          {technician.photoURL && (
            <AvatarImage src={technician.photoURL} alt={technician.displayName} />
          )}
          <AvatarFallback className="text-2xl">{initials}</AvatarFallback>
        </Avatar>

        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-extrabold text-[#111827]">{technician.displayName}</h1>
            <div className="flex items-center gap-1.5 rounded-full bg-[#f0fdf4] px-3 py-1 text-sm font-semibold text-[#10b981]">
              <CheckCircle className="h-4 w-4" />
              Verificado
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-1.5 text-sm text-[#6b7280]">
              <MapPin className="h-4 w-4" />
              {technician.location}
            </div>
            <div className="flex items-center gap-1">
              <Star className="h-4 w-4 fill-[#f59e0b] text-[#f59e0b]" />
              <span className="text-sm font-semibold text-[#111827]">
                {technician.rating.toFixed(1)}
              </span>
              <span className="text-sm text-[#9ca3af]">({technician.reviewCount} reseñas)</span>
            </div>
          </div>

          {technician.bio && <p className="mt-3 text-[#6b7280]">{technician.bio}</p>}
        </div>

        <div className="flex flex-col gap-2">
          <Link
            href={`/booking?technicianId=${technician.id}`}
            className="cursor-pointer rounded-lg bg-[#10b981] px-5 py-2.5 text-center text-sm font-semibold text-white transition-colors duration-200 hover:bg-[#059669]"
          >
            Reservar turno
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        <div className="space-y-8 lg:col-span-2">
          <section>
            <div className="mb-4 flex items-end justify-between gap-4">
              <div>
                <h2 className="text-xl font-bold text-[#111827]">Servicios y precios</h2>
                <p className="mt-1 text-sm text-[#6b7280]">
                  Perfil público con servicios activos y precios base publicados por el técnico.
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {services.map((service) => {
                const Icon = SERVICE_ICONS[service.category] ?? Wrench
                const displayPrice = getTechnicianServiceDisplayPrice(technician, service.id)

                return (
                  <div
                    key={service.id}
                    className="flex items-center gap-4 rounded-xl border border-[#e5e7eb] bg-white p-4"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#f0fdf4]">
                      <Icon className="h-5 w-5 text-[#10b981]" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[#111827]">{service.name}</p>
                      <div className="flex items-center gap-2 text-xs text-[#9ca3af]">
                        <Clock className="h-3 w-3" />~{service.estimatedDuration} min
                      </div>
                    </div>
                    {displayPrice !== null && (
                      <div className="text-right">
                        <p className="text-sm font-bold text-[#10b981]">
                          ${displayPrice.toLocaleString("es-UY")} UYU
                        </p>
                        <p className="text-xs text-[#9ca3af]">
                          {isInspectionServiceId(service.id) ? "precio total" : "precio base"}
                        </p>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </section>

          <section>
            <h2 className="mb-4 text-xl font-bold text-[#111827]">
              Reseñas <span className="text-base font-normal text-[#9ca3af]">({reviews.length})</span>
            </h2>
            {reviews.length === 0 ? (
              <p className="text-sm text-[#9ca3af]">Aún no hay reseñas para este técnico.</p>
            ) : (
              <div className="space-y-3">
                {reviews.map((review) => (
                  <ReviewCard key={review.id} review={review} reviewer={users[review.userId] ?? null} />
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="space-y-6">
          <section className="rounded-2xl border border-[#e5e7eb] bg-white p-5">
            <h2 className="mb-4 text-base font-bold text-[#111827]">Ubicación aproximada</h2>
            <div className="space-y-3 text-sm text-[#4b5563]">
              <div className="flex items-start gap-3">
                <MapPinned className="mt-0.5 h-4 w-4 text-[#10b981]" />
                <div>
                  <p className="font-semibold text-[#111827]">{technician.location}</p>
                  <p className="mt-1 text-[#6b7280]">
                    {locationPreset
                      ? `Zona estimada: ${locationPreset.label}.`
                      : "La ubicación pública se muestra de forma aproximada por privacidad."}
                  </p>
                </div>
              </div>

              {approximateDistance !== null && distanceContextLabel ? (
                <div className="flex items-start gap-3 rounded-xl bg-[#f8fafc] px-3 py-3">
                  <Route className="mt-0.5 h-4 w-4 text-[#2563eb]" />
                  <div>
                    <p className="font-semibold text-[#111827]">
                      Aprox. a {formatDistance(approximateDistance)} km
                    </p>
                    <p className="mt-1 text-[#6b7280]">
                      Distancia estimada desde {distanceContextLabel} usando la zona publica del
                      perfil.
                    </p>
                  </div>
                </div>
              ) : null}
            </div>
          </section>

          <section className="rounded-2xl border border-[#e5e7eb] bg-white p-5">
            <h2 className="mb-4 text-base font-bold text-[#111827]">Disponibilidad semanal</h2>
            <ul className="space-y-2">
              {DAY_ORDER.map((day) => {
                const availability = technician.availability[day]

                return (
                  <li key={day} className="flex items-center justify-between text-sm">
                    <span className="text-[#374151]">{DAY_LABELS[day]}</span>
                    {availability?.isAvailable ? (
                      <span className="text-[#10b981]">
                        {availability.start} - {availability.end}
                      </span>
                    ) : (
                      <span className="text-[#9ca3af]">No disponible</span>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>

          {technician.supportedBrands.length > 0 && (
            <section className="rounded-2xl border border-[#e5e7eb] bg-white p-5">
              <h2 className="mb-3 text-base font-bold text-[#111827]">Marcas soportadas</h2>
              <div className="flex flex-wrap gap-2">
                {technician.supportedBrands.map((brandId) => (
                  <Badge key={brandId} variant="secondary" className="capitalize">
                    {brandNames.get(brandId) ?? brandId.replace("brand-", "")}
                  </Badge>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  )
}
