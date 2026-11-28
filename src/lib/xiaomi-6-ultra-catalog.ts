// Xiaomi Electric Scooter 6 Ultra official specs:
// https://www.mi.com/be-nl/product/xiaomi-electric-scooter-6-ultra/specs/
// Catalog entry for models created outside `scripts/seed.ts`.
// Keep `compatibleServices` limited to what technicians can actually price for this model.
export const XIAOMI_6_ULTRA = {
  id: "xiaomi-6-ultra",
  brandId: "brand-xiaomi",
  name: "Xiaomi Scooter 6 Ultra",
  slug: "xiaomi-scooter-6-ultra",
  imageURL: "/assets/scooter-model-images/xiaomi-scooter-6-ultra-refresh-20260502.png",
  specs: { maxSpeed: 25, range: 75, battery: "585 Wh", motor: "500W", weight: 33.7 },
  compatibleServices: ["speed-limit"],
  bookingFeeAmount: 500,
  isActive: true,
  searchTokens: [
    "xiaomi",
    "scooter",
    "6",
    "ultra",
    "xiaomi-scooter-6-ultra",
    "eliminacion",
    "de",
    "limite",
    "velocidad",
  ],
}
