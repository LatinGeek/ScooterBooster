# ScooterBooster — Firebase Schema

## Firestore Database Structure

### Collection: `users`

Stores user profiles for all roles (user, technician, admin).

```typescript
interface UserDoc {
  uid: string // Firebase Auth UID (also document ID)
  displayName: string
  email: string
  photoURL: string | null
  role: "user" | "technician" | "admin"
  phone: string | null
  createdAt: Timestamp
  updatedAt: Timestamp
}
```

**Indexes:** None required (queries by UID only)

### Collection: `technicians`

Stores technician-specific profile data. Document ID is auto-generated.

```typescript
interface TechnicianDoc {
  userId: string // ref to users (Firebase Auth UID)
  displayName: string
  bio: string
  photoURL: string
  phone: string
  whatsappNumber: string // Format: +598XXXXXXXX
  location: string // City/neighborhood
  pricingMatrix: {
    [serviceId: string]: {
      [modelId: string]: {
        price: number // In UYU
        currency: "UYU"
        isAvailable: boolean
      }
    }
  }
  services: string[] // Derived summary field for active service IDs
  supportedBrands: string[] // Derived summary field for active brand IDs
  availability: {
    [day: string]: {
      // "monday", "tuesday", etc.
      start: string // "09:00"
      end: string // "18:00"
      isAvailable: boolean
    }
  }
  pricing: {
    [serviceId: string]: {
      basePrice: number // In UYU
      currency: "UYU"
    }
  }
  rating: number // Average rating (1.0 - 5.0)
  reviewCount: number
  isApproved: boolean // Admin-approved
  isActive: boolean // Self-managed visibility
  createdAt: Timestamp
  updatedAt: Timestamp
}
```

**Indexes:**

- `isApproved` + `isActive` (for listing active technicians)
- `services` (array-contains for filtering by service)
- `supportedBrands` (array-contains for filtering by brand)
- `rating` (descending, for sorting)

> `pricingMatrix` is the primary source of truth. `services`, `supportedBrands`, and `pricing` are maintained as derived summary fields for query compatibility and backwards compatibility with older read paths.
>
> **Inspection entry:** inspection is enabled by default (markup `0`) for every
> approved active technician. The optional override lives at
> `pricingMatrix.inspection["modelo-no-listado"]` (`isAvailable` = toggle,
> `price` = technician markup). An explicit `isAvailable: false` opts the technician
> out; a missing entry means enabled with $0 markup. `docToTechnician()` normalizes the
> read model so `services` includes `"inspection"` and `pricing.inspection.basePrice`
> equals the markup unless the technician opted out.

### Collection: `scooterBrands`

Scooter manufacturer brands.

```typescript
interface ScooterBrandDoc {
  name: string
  slug: string
  logoURL: string | null
  isActive: boolean
  createdAt: Timestamp
}
```

### Collection: `scooterModels`

Individual scooter models within a brand.

```typescript
interface ScooterModelDoc {
  brandId: string // ref to scooterBrands
  name: string
  slug: string
  imageURL: string | null
  specs: {
    maxSpeed: number // km/h (factory speed)
    range: number // km
    battery: string // e.g., "474 Wh"
    motor: string // e.g., "300W"
    weight: number // kg
  }
  compatibleServices: string[] // Array of service IDs
  isActive: boolean
  createdAt: Timestamp
}
```

**Indexes:**

- `brandId` + `isActive` (for listing models by brand)

### Collection: `services`

The service catalog.

```typescript
interface ServiceDoc {
  name: string // Spanish name
  slug: string
  description: string // Spanish description
  category: "speed-limit" | "firmware" | "cruise-control" | "maintenance" | "inspection"
  estimatedDuration: number // minutes
  requiresDisclaimer: boolean
  isActive: boolean
  createdAt: Timestamp
}
```

### Collection: `bookings`

Appointment bookings.

```typescript
interface BookingDoc {
  userId: string // ref to users
  technicianId: string // ref to technicians
  serviceId: string // ref to services
  scooterModelId: string // ref to scooterModels
  status: "pending" | "confirmed" | "in-progress" | "completed" | "cancelled"
  scheduledDate: Timestamp
  notes: string | null
  basePrice: number // UYU (technician's price)
  serviceFee: number // UYU (platform fee)
  totalPrice: number // UYU (basePrice + serviceFee)
  paymentStatus: "pending" | "paid" | "refunded"
  paymentLinkId: string | null // MercadoPago preference ID
  paymentLinkUrl: string | null // MercadoPago init_point URL
  disclaimerAccepted: boolean
  disclaimerAcceptedAt: Timestamp | null
  disclaimerVersion: string | null // e.g., "1.0"
  createdAt: Timestamp
  updatedAt: Timestamp
}
```

> **Virtual inspection booking:** `scooterModelId: "modelo-no-listado"` and
> `serviceId: "inspection"` are reserved virtual IDs that are not stored in
> `scooterModels` / `services`. `getModelById()`, `getServiceById()` and
> `getServicesByIds()` resolve them to built-in records. For these bookings
> `serviceFee` is `350` (platform inspection fee, charged online), `basePrice` is
> the technician's markup (default `0`, paid directly to the technician) and
> `totalPrice = 350 + markup`. The API rejects any other pairing of these IDs
> with regular models/services.

**Indexes:**

- `userId` + `createdAt` (user's booking history)
- `technicianId` + `status` (technician's active bookings)
- `status` + `createdAt` (admin view)

### Collection: `reviews`

User reviews for technicians.

```typescript
interface ReviewDoc {
  bookingId: string // ref to bookings
  userId: string // ref to users
  technicianId: string // ref to technicians
  rating: number // 1-5
  comment: string // 10-500 characters
  createdAt: Timestamp
  updatedAt: Timestamp | null
}
```

**Indexes:**

- `technicianId` + `createdAt` (technician's reviews, sorted by date)
- `userId` + `createdAt` (user's review history)

## Firebase Auth Configuration

### Providers

- Google Sign-In (only provider enabled)

### Custom Claims

```typescript
{
  role: "user" | "technician" | "admin"
}
```

### Security Rules

See `/knowledge-base/platform/roles-and-permissions.md` for full Firestore security rules.

## Firebase Project Setup Checklist

1. Create Firebase project in Firebase Console
2. Enable Firestore Database (production mode)
3. Enable Authentication → Google Sign-In provider
4. Set up Firestore security rules
5. Create composite indexes (listed above)
6. Generate service account key for Firebase Admin SDK
7. Set environment variables in Vercel
