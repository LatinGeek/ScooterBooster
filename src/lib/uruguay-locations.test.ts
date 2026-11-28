import { describe, expect, it } from "vitest"

import { getCoordinatesForLocation, matchUruguayLocation } from "@/lib/uruguay-locations"

describe("Uruguay location presets", () => {
  it("matches Unión with or without the accent", () => {
    expect(matchUruguayLocation("Unión, Montevideo")?.label).toBe("Unión")
    expect(matchUruguayLocation("Union, Montevideo")?.label).toBe("Unión")
  })

  it("returns Unión coordinates for the technician neighborhood", () => {
    // Guards the longest-alias rule: "unión montevideo" must beat the generic
    // "montevideo" alias of Montevideo Centro, otherwise Unión technicians get
    // Centro coordinates and wrong distances.
    expect(getCoordinatesForLocation("Unión, Montevideo")).toEqual({
      lat: -34.8858,
      lng: -56.1367,
    })
  })
})
