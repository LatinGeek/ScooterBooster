/**
 * Port of bwpatcher/modules/mi6ultra.py (pinned 3ce1cec / v1.1.7).
 *
 * Xiaomi Electric Scooter 6 Ultra: Linko LKS32MC071, Cortex-M0 (ARMv6-M, Thumb-1 only).
 * Only a full flash dump is supported upstream (detected by the `LKS071BT0006` stamp), so the
 * live App B window is patched directly and the idle Path-B staging mirror above 0xF000 is
 * never touched. `speed_limit_drive` and `speed_limit_sport` are not independent knobs here:
 * sport calls drive first, because the region check has to be forced high before the table
 * constant is rewritten (upstream `speed_limit_sport` -> `speed_limit_drive`).
 */

import { LKS32Patcher } from "../core-lks32"
import { op, type PatchOp } from "../core"
import { FirmwarePatchError } from "../errors"
import { findPattern, type Signature } from "../pattern"
import { bytesToHex, concatBytes, pyRound, pySlice } from "../py-compat"

/** Upstream `Mi6ultraPatcher` (bwpatcher 1.1.7). */
export class Mi6ultraPatcher extends LKS32Patcher {
  /** Live App B only; skip the Path-B staging mirror @ 0xF004+. */
  static readonly APP_B_START = 0x2800
  static readonly APP_B_END = 0xf000

  static readonly SIG_DRIVE_STUB: Signature = [0xff, 0x21, 0x46, 0x31, 0x41, 0x80]
  static readonly DRIVE_STUB_BEQ_BACK = 0x1e
  static readonly SIG_SPORT_MODE5: Signature = [0xff, 0x20, 0x46, 0x30, 0xe3, 0xe7]
  static readonly SIG_MSS_PRIMARY: Signature = [
    0x1e, 0x28, 0x16, 0xda, 0xe8, 0x8b, 0x14, 0x28, 0x11, 0xd2,
  ]
  static readonly SIG_MSS_SECONDARY: Signature = [0x1e, 0x28, 0x06, 0xda, 0xee, 0x71]
  static readonly SIG_SOFT_OVERSPEED: Signature = [
    0x31, 0x48, 0x00, 0x68, 0x31, 0x4a, 0x90, 0x42, 0x3e, 0xd0,
  ]

  /** `0xFF + 0xFF` tenths of km/h => 51.0 km/h, the largest value `movs`+`adds` can build. */
  static readonly SPEED_U16_MAX = 0xff + 0xff

  private driveStub: number | null = null

  /**
   * Upstream `_find_app_b`: first hit at or after `start` that lands in live App B. A hit that
   * only exists outside the window is an error (patching the staging mirror is never correct).
   */
  private findAppB(sig: Signature, start = 0): number {
    let ofs = Math.max(start, Mi6ultraPatcher.APP_B_START)
    for (;;) {
      const hit = findPattern(this.data, sig, null, ofs)
      if (hit >= Mi6ultraPatcher.APP_B_START && hit < Mi6ultraPatcher.APP_B_END) return hit
      ofs = hit + 1
      if (ofs >= Mi6ultraPatcher.APP_B_END) {
        throw new FirmwarePatchError(
          "patch_failed",
          `signature not found in live App B (0x${Mi6ultraPatcher.APP_B_START.toString(16)}-0x${Mi6ultraPatcher.APP_B_END.toString(16)})`
        )
      }
    }
  }

  /** Upstream `_speed_u16`: `int(round(kmh * 10))`, 1.0..51.0 km/h. */
  private speedU16(kmh: number): number {
    const val = pyRound(kmh * 10)
    if (!(val >= 10 && val <= Mi6ultraPatcher.SPEED_U16_MAX)) {
      throw new FirmwarePatchError(
        "invalid_selection",
        `Speed must be between 1.0 and ${(Mi6ultraPatcher.SPEED_U16_MAX / 10).toFixed(1)} km/h: ${kmh}`
      )
    }
    return val
  }

  /** Upstream `_mss_u8`: `int(round(kmh * 10))`, 0.1..9.0 km/h. */
  private mssU8(kmh: number): number {
    const val = pyRound(Number(kmh) * 10)
    if (!(val >= 1 && val <= 90)) {
      throw new FirmwarePatchError(
        "invalid_selection",
        `Motor start speed must be between 0.1 and 9.0 km/h: ${kmh}`
      )
    }
    return val
  }

  /** Upstream `_movs_adds`: build a 16-bit value with `movs` + `adds` (Thumb-1, no movw). */
  private movsAdds(reg: string, val: number): Uint8Array {
    const lo = val <= 0xff ? val : 0xff
    const hi = val <= 0xff ? 0 : val - 0xff
    const post = concatBytes(this.assembly(`movs ${reg}, #${lo}`), this.assembly(`adds ${reg}, #${hi}`))
    assertLength(post, 4, "movs/adds pair")
    return post
  }

  /** Upstream `_force_high_region_stub`: turn the `beq` @ stub-0x1E into `b stub`. */
  private forceHighRegionStub(): [number, PatchOp | null] {
    if (this.driveStub !== null) return [this.driveStub, null]
    const stub = this.findAppB(Mi6ultraPatcher.SIG_DRIVE_STUB)
    const beqOfs = stub - Mi6ultraPatcher.DRIVE_STUB_BEQ_BACK
    const pre = pySlice(this.data, beqOfs, beqOfs + 2)
    const post = this.assembly(`b #${stub - beqOfs}`)
    assertLength(post, 2, "region stub branch")
    this.data.set(post, beqOfs)
    this.driveStub = stub
    return [stub, op("speed_limit_force_high_stub", beqOfs, bytesToHex(pre), bytesToHex(post))]
  }

  /** Upstream `_write_drive_stub`: rewrite the KERS table[1] constant at the drive stub. */
  private writeDriveStub(stub: number, val: number): PatchOp {
    const pre = pySlice(this.data, stub, stub + 6)
    const post = concatBytes(this.movsAdds("r1", val), this.assembly("strh r1, [r0, #0x2]"))
    assertLength(post, 6, "drive stub")
    this.data.set(post, stub)
    return op("speed_limit_drive_table1", stub, bytesToHex(pre), bytesToHex(post))
  }

  override speedLimitDrive(kmh: number): PatchOp[] {
    const val = this.speedU16(kmh)
    const [stub, force] = this.forceHighRegionStub()
    const result: PatchOp[] = []
    if (force !== null) result.push(force)
    result.push(this.writeDriveStub(stub, val))
    return result
  }

  override speedLimitSport(kmh: number): PatchOp[] {
    const val = this.speedU16(kmh)
    const res = this.speedLimitDrive(kmh)

    const mode5 = this.findAppB(Mi6ultraPatcher.SIG_SPORT_MODE5)
    const pre = pySlice(this.data, mode5, mode5 + 4)
    const post = this.movsAdds("r0", val)
    assertLength(post, 4, "sport mode-5 constant")
    this.data.set(post, mode5)
    res.push(op("speed_limit_sport_mode5", mode5, bytesToHex(pre), bytesToHex(post)))
    return res
  }

  /** Upstream hidden patch (`rsls` in `patch_map`); not user-selectable (SPEC D6). */
  override removeSpeedLimitSport(): PatchOp[] {
    return this.speedLimitSport(36.7)
  }

  override motorStartSpeed(kmh: number): PatchOp[] {
    const val = this.mssU8(kmh)
    const post = this.assembly(`cmp r0, #${val}`)
    assertLength(post, 2, "motor start threshold")

    const ofs = this.findAppB(Mi6ultraPatcher.SIG_MSS_PRIMARY)
    const pre = pySlice(this.data, ofs, ofs + 2)
    this.data.set(post, ofs)

    const ofs2 = this.findAppB(Mi6ultraPatcher.SIG_MSS_SECONDARY)
    const pre2 = pySlice(this.data, ofs2, ofs2 + 2)
    this.data.set(post, ofs2)

    return [
      op("motor_start_speed_primary", ofs, bytesToHex(pre), bytesToHex(post)),
      op("motor_start_speed_secondary", ofs2, bytesToHex(pre2), bytesToHex(post)),
    ]
  }

  /** Upstream `remove_soft_overspeed_brake` (RSOB): skip the downhill overspeed brake. */
  override removeSoftOverspeedBrake(): PatchOp[] {
    const ofs = this.findAppB(Mi6ultraPatcher.SIG_SOFT_OVERSPEED) + 6
    const pre = pySlice(this.data, ofs, ofs + 4)
    const post = concatBytes(this.assembly("b #0x82"), this.assembly("nop"))
    assertLength(post, 4, "overspeed brake skip")
    this.data.set(post, ofs)
    return [op("remove_soft_overspeed_brake", ofs, bytesToHex(pre), bytesToHex(post))]
  }
}

function assertLength(bytes: Uint8Array, expected: number, what: string): void {
  if (bytes.length !== expected) {
    throw new FirmwarePatchError("patch_failed", `${what} length mismatch (got ${bytes.length})`)
  }
}
