import { createHash } from "node:crypto"

import { describe, expect, it } from "vitest"

import { detectBytes } from "../../detect"
import type { PatchSelectionEntry } from "../../types"
import { FirmwarePatchError } from "../errors"
import { applyFirmwarePatches } from "../pipeline"
import goldens from "../__fixtures__/mi6ultra-synthetic-goldens.json"
import { Mi6ultraPatcher } from "./mi6ultra"

/**
 * Synthetic Mi 6 Ultra full dump — NOT vendor firmware.
 *
 * The layout mirrors `scripts/firmware-parity/gen_mi6ultra_synthetic_goldens.py`, which records
 * the pinned bw-patcher 1.1.7 patch log and output SHA-256 for the same bytes. Change both
 * files together: the input SHA-256 assertion below catches drift immediately.
 *
 * SPEC G5 still requires a genuine dump before this model can ship; this suite only proves the
 * port reproduces upstream byte for byte on the bytes we can construct.
 */

const SIZE = 0x19000
const STAMP = "LKS071BT0006"
const STAMP_OFFSET = 0xbf44
const DRIVE_STUB = 0x3000
const SPORT_MODE5 = 0x3100
const MSS_PRIMARY = 0x3200
const MSS_SECONDARY = 0x3300
const SOFT_OVERSPEED = 0x3400
const DECOY_STUB = 0xf004

const SIG_DRIVE_STUB = [0xff, 0x21, 0x46, 0x31, 0x41, 0x80]
const SIG_SPORT_MODE5 = [0xff, 0x20, 0x46, 0x30, 0xe3, 0xe7]
const SIG_MSS_PRIMARY = [0x1e, 0x28, 0x16, 0xda, 0xe8, 0x8b, 0x14, 0x28, 0x11, 0xd2]
const SIG_MSS_SECONDARY = [0x1e, 0x28, 0x06, 0xda, 0xee, 0x71]
const SIG_SOFT_OVERSPEED = [0x31, 0x48, 0x00, 0x68, 0x31, 0x4a, 0x90, 0x42, 0x3e, 0xd0]
const STOCK_BEQ = [0x01, 0xd0]

function put(data: Uint8Array, offset: number, bytes: readonly number[]): void {
  data.set(Uint8Array.from(bytes), offset)
}

function asciiBytes(text: string): number[] {
  return Array.from(text, (char) => char.charCodeAt(0))
}

function buildImage(options: { withLiveAppB?: boolean } = {}): Uint8Array {
  const data = new Uint8Array(SIZE)
  if (options.withLiveAppB !== false) {
    put(data, DRIVE_STUB, SIG_DRIVE_STUB)
    put(data, DRIVE_STUB - 0x1e, STOCK_BEQ)
  }
  put(data, SPORT_MODE5, SIG_SPORT_MODE5)
  put(data, MSS_PRIMARY, SIG_MSS_PRIMARY)
  put(data, MSS_SECONDARY, SIG_MSS_SECONDARY)
  put(data, SOFT_OVERSPEED, SIG_SOFT_OVERSPEED)
  // Idle Path-B staging mirror: a second signature hit that must never be patched.
  put(data, DECOY_STUB, SIG_DRIVE_STUB)
  put(data, STAMP_OFFSET, asciiBytes(STAMP))
  return data
}

const sha256 = (data: Uint8Array): string => createHash("sha256").update(data).digest("hex")

interface GoldenVector {
  id: string
  patches: string[]
  fullDump: boolean
  allowExperimental: boolean
  outputSha256: string
  outputSize: number
  log: Array<{ name: string; offset: string; before: string; after: string }>
}

const vectors = goldens.vectors as GoldenVector[]

function selectionOf(patches: string[]): PatchSelectionEntry[] {
  return patches.map((patch) => {
    const [code, raw] = patch.split("=")
    if (code === "fdv") return { code: code as PatchSelectionEntry["code"], value: raw as string }
    return {
      code: code as PatchSelectionEntry["code"],
      value: raw === undefined ? true : Number(raw),
    }
  })
}

describe("mi6ultra (bw-patcher 1.1.7) on a synthetic full dump", () => {
  it("builds the exact image the upstream goldens were generated from", () => {
    const image = buildImage()
    expect(image.length).toBe(goldens.image.size)
    expect(sha256(image)).toBe(goldens.image.sha256)
  })

  it("detects the model from the fulldump stamp", () => {
    const detection = detectBytes(buildImage())
    expect(detection.family).toBe("brightway")
    expect(detection.container).toBe("fulldump")
    expect(detection.best).toBe("mi6ultra")
    expect(detection.ok).toBe(true)
    expect(detection.bwpatcher).toBe(true)
    expect(detection.hits).toEqual(goldens.detection.hits)
    expect(detection.notes).toEqual(goldens.detection.notes)
    expect(detection.header).toEqual(goldens.detection.header)
  })

  for (const vector of vectors) {
    it(`matches the upstream patch log and output hash: ${vector.id}`, () => {
      const image = buildImage()
      const result = applyFirmwarePatches(image, "mi6ultra", selectionOf(vector.patches), {
        fullDump: vector.fullDump,
        allowExperimental: vector.allowExperimental,
      })
      expect(result.log).toEqual(vector.log)
      expect(result.data.length).toBe(vector.outputSize)
      expect(sha256(result.data)).toBe(vector.outputSha256)
      // The staging mirror above 0xF000 is left untouched.
      expect(Array.from(result.data.slice(DECOY_STUB, DECOY_STUB + SIG_DRIVE_STUB.length))).toEqual(
        SIG_DRIVE_STUB
      )
    })
  }

  it("refuses to patch when the signature only exists in the staging mirror", () => {
    const image = buildImage({ withLiveAppB: false })
    expect(() =>
      applyFirmwarePatches(image, "mi6ultra", [{ code: "sls", value: 25 }], { fullDump: true })
    ).toThrowError(/live App B/)
  })

  it("rejects speeds the movs/adds stub cannot build", () => {
    const patcher = new Mi6ultraPatcher(buildImage())
    expect(() => patcher.speedLimitSport(51.1)).toThrow(FirmwarePatchError)
    expect(() => patcher.speedLimitSport(0.9)).toThrow(FirmwarePatchError)
    expect(() => patcher.motorStartSpeed(9.1)).toThrow(FirmwarePatchError)
  })

  it("rounds speeds half-to-even like upstream int(round(...))", () => {
    // 25.05 * 10 = 250.5 -> Python round() -> 250 (banker's rounding), so movs r0, #0xfa + adds #0.
    const result = new Mi6ultraPatcher(buildImage()).speedLimitSport(25.05)
    expect(result.at(-1)).toEqual({
      name: "speed_limit_sport_mode5",
      offset: "0x3100",
      before: "ff204630",
      after: "fa200030",
    })
  })

  it("accepts the upstream 0.1 km/h motor-start floor at class level", () => {
    // The capability matrix mirrors the upstream GUI slider (min 1.0), so this value can only
    // reach the class directly; byte parity for it still matters to the port.
    const result = new Mi6ultraPatcher(buildImage()).motorStartSpeed(0.1)
    expect(result.map((entry) => entry.after)).toEqual(["0128", "0128"])
  })
})
