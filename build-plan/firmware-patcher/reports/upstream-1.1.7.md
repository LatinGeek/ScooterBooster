# Upstream pin bump: bw-patcher 1.1.6 → 1.1.7 (Mi 6 Ultra)

> **Run:** FW-UPSTREAM-1.1.7 · **Date:** 2026-11-28 · **Owner:** Alan (dev agent)
> **From:** `95a8f339787a1fb6486554d61b573b8e2b688c53` (v1.1.6, 2026-09-28)
> **To:** `3ce1cec53898b91821744910f0e62971e4615a7e` (v1.1.7, 2026-11-27)
> **SPEC:** v1.1 (same requirements, gates and decisions; only the pin and the coverage tables moved)

## 1. What upstream added

| Commit    | Change |
| --------- | ------ |
| `276fef7` | `Mi6ultraPatcher`, fulldump stamp detection, Streamlit UI for `mi6ultra` |
| `f29ddd7` | Removed external file/path references from comments/docs (comments only, no behaviour) |
| `0bba90c` | Merge of `feature/mi6ultra-sld-sls` (PR #63) |
| `3ce1cec` | Release 1.1.7 (`pyproject.toml`, version only) |

Behavioural delta:

1. **New patch code `rsob`** — `CorePatcher.remove_soft_overspeed_brake()` stub plus the
   `patch_map` entry. The mi6ultra class overrides it: at `SIG_SOFT_OVERSPEED + 6` it writes
   `b #0x82` + `nop`, skipping the downhill soft-overspeed brake (same skip as region 71942).
2. **New model `mi6ultra`** — LKS32MC071, Cortex-M0 (Thumb-1 only), *full dump only*:
   - live App B window `0x2800..0xF000`; a second signature hit in the idle Path-B staging
     mirror at `0xF004+` must never be patched;
   - `speed_limit_sport()` calls `speed_limit_drive()` first, because the region check has to be
     forced high (`beq` @ `stub-0x1E` → `b stub`) before the KERS `table[1]` constant and the
     mode-5 sport constant are rewritten with a `movs`+`adds` pair;
   - `motor_start_speed()` patches two `cmp r0, #imm` sites;
   - `remove_speed_limit_sport()` (hidden `rsls`) hard-codes 36.7 km/h;
   - upstream GUI hides `sld`, `fdv` and `cce` for this model and offers `sls` (relabelled
     "Top speed"), `mss` and `rsob`.
3. **Detection by fulldump body stamp** — `FULLDUMP_IDS = {b"LKS071BT0006": "mi6ultra"}`,
   `FULLDUMP_ID_SCORE = 50`, `container = "fulldump"`, `header = {"type": "fulldump_id",
   markers: [...]}`. Stamps are scanned over the whole image only when the header did not
   already produce an `ok` detection (raw-marker branch and no-header branch); `_finalize()`
   now resets `best/ok/bwpatcher` and drops stale tie/support notes so it can run twice.
4. **GUI** pre-checks "Full dump" when the detected container is `fulldump`.

## 2. Ported to TypeScript

| Upstream | ScooterBooster |
| -------- | -------------- |
| `bwpatcher/modules/mi6ultra.py` | `src/lib/firmware-patcher/engine/models/mi6ultra.ts` |
| `bwpatcher/core.py` (`remove_soft_overspeed_brake` stub) | `engine/core.ts` |
| `bwpatcher/utils.py` (`rsob` in `patch_map`) | `types.ts` (`PATCH_CODES`), `engine/pipeline.ts`, `server/selection.ts` |
| `bwpatcher/detect.py` (fulldump stamps, `_finalize`) | `detect.ts` + `types.ts` (`DetectionContainer`, `FulldumpHeader`) |
| `app.py` control rules | `scripts/firmware-parity/gen_capabilities.py` → regenerated `capabilities.ts` |
| `movs`+`adds` stub encoding | `assembler/thumb.ts` (new two-operand `adds` encoder) |
| — | UI: `rsob` copy, `fullDump` pre-check for `fulldump`, `PatchFormState` option |

Notes on the encoder: keystone 0.9.2 encodes the **two-operand** `adds Rd, #imm` with the T2
form (`0x3000 | Rd<<8 | imm8`) for every `imm` in `0..255`, including the `imm3` range, and
emits wide/negative forms above that. The new encoder reproduces the T2 form exactly and throws
`UnsupportedEncodingError` for the wide forms, so the golden suite stays byte-exact.

`mi6ultra` is **not** Leqi: `autoPatches` stays `["chk"]`, and in practice the model is only
patchable with `fullDump: true` because a stamp-detected dump has no OTA checksum slot
(`LKS32Patcher.fixChecksum` looks for `LKS32MC0`, absent from a `LKS071BT0006` dump). The UI
pre-checks the toggle, mirroring upstream.

## 3. Verification evidence

| Check | Command | Result |
| ----- | ------- | ------ |
| Assembler vs keystone (new forms) | `npx vitest run src/lib/firmware-patcher/assembler` | 13/13 PASS; 186 new golden vectors, every `must-support` form byte-identical |
| Engine/detection/matrix/UI/API tests | `npx vitest run src/lib/firmware-patcher src/components/firmware-patcher src/app/api/admin/firmware-patcher src/lib/ratelimit.test.ts` | **374/374 PASS** (18 files, 0 failures) |
| Real-fixture parity vs Python 1.1.7 | `npx tsx scripts/firmware-parity.ts --ref tmp/bw-patcher-ref --python python` | **PASS**, 18/18 comparisons (`mi6` + `mi6lite`, detection + log + output SHA-256) |
| `mi6ultra` synthetic parity vs Python 1.1.7 | `npx vitest run src/lib/firmware-patcher/engine/models/mi6ultra.test.ts` | 10/10 PASS; log + output SHA-256 identical on a constructed dump |
| Typecheck | `npx tsc --noEmit` | clean (after removing a corrupt stale `.next/dev/types/routes.d.ts`) |

Parity goldens recorded:

- `engine/__fixtures__/mi6ultra-synthetic-goldens.json` — image SHA-256, detection, and four
  patch vectors (`sls=35,mss=3,rsob`; `sls=27.5`; `mss=1`; `rsob`), generated by
  `scripts/firmware-parity/gen_mi6ultra_synthetic_goldens.py` against the pinned Python.
- `assembler/__fixtures__/keystone-goldens-1.1.7.json` — additive keystone vectors.
- The 1.1.6-era `engine/__fixtures__/parity-goldens.json` is untouched and still reproduces
  byte-identically under 1.1.7 (proved by the harness run above).

## 4. Shipping status (SPEC G5)

`mi6ultra` is **ported, detected and blocked**: `verification: "synthetic-only"`, so
`isModelShipped()` is false, `/detect` reports `supported: false` and the patch form never
appears. This is deliberate: there is no genuine `LKS071BT0006` dump in this run, and G5
requires real-fixture detection + per-patch byte parity before a model ships.

To enable it (one short pass):

1. Put a genuine Mi 6 Ultra full dump under the fixtures root (`D:/Coding/Firmware disassembling/firmware`,
   e.g. `original/6ultra/mi6ultra_factory.bin`) and record its size + SHA-256.
2. Add it to `scripts/firmware-parity/fixture-manifest.json` as `models.mi6ultra.realFixtures[]`.
3. Regenerate the matrix (`python scripts/firmware-parity/gen_capabilities.py --ref <bw-patcher @ 3ce1cec> ...`
   + `npx prettier --write`): `verification` flips to `real-fixture`, `SHIPPED_MODELS` grows.
4. `npx tsx scripts/firmware-parity.ts --ref <bw-patcher @ 3ce1cec> --python python` → must be PASS
   for the new model too, then `npx vitest run src/lib/firmware-patcher`.

Until then the upstream GUI remains the only place where the Mi 6 Ultra can be patched, and the
ScooterBooster catalog/pricing for the model is independent of this gate.

## 5. Files touched

Engine/library: `types.ts`, `detect.ts`, `capabilities.ts` (regenerated), `engine/core.ts`,
`engine/pipeline.ts`, `engine/registry.ts`, `engine/models/mi6ultra.ts`,
`assembler/thumb.ts`, `PROVENANCE.md`.
Server/API: `server/config.ts` (pin derived from `types.ts`), `server/selection.ts`,
`server/test-support.ts`.
UI: `components/firmware-patcher/{api-types.ts,patch-form-state.ts,firmware-patcher-panel.tsx}`.
Tests/fixtures: `detect.test.ts`, `capabilities.test.ts`, `assembler/thumb.test.ts`,
`engine/models/mi6ultra.test.ts`, keystone goldens (new file), mi6ultra synthetic goldens (new file),
panel/patch-form tests, capabilities route test.
Tooling/docs: `scripts/firmware-parity/{gen_capabilities.py,gen_golden_assembler.py,ref_runner.py,gen_mi6ultra_synthetic_goldens.py}`,
`scripts/firmware-parity.ts`, `docs/firmware-patcher.md`, `build-plan/firmware-patcher/SPEC.md`,
`knowledge-base/learnings.md`.
