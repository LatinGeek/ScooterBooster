#!/usr/bin/env python3
"""
Generate SYNTHETIC mi6ultra parity goldens (bw-patcher 1.1.7 `Mi6ultraPatcher`).

There is no lawful real Mi 6 Ultra dump in this run, so this script builds a synthetic full
dump that only contains the bytes the patcher signatures look for, runs the PINNED upstream
`ref_runner.py` on it, and records the upstream patch log + output SHA-256. The TypeScript port
must reproduce them byte for byte (`src/lib/firmware-patcher/engine/models/mi6ultra.test.ts`).

This is NOT shipping evidence under SPEC G5: it proves the port, not the hardware offsets.
A real dump still has to be added to `fixture-manifest.json` to ship the model.

  python scripts/firmware-parity/gen_mi6ultra_synthetic_goldens.py \
      --ref <bw-patcher @ 3ce1cec> \
      --out src/lib/firmware-patcher/engine/__fixtures__/mi6ultra-synthetic-goldens.json

Layout (mirrored in the TypeScript test builder — change both together):
  size              0x19000
  FULLDUMP stamp    LKS071BT0006 @ 0xBF44
  SIG_DRIVE_STUB    0x3000   (beq @ 0x2FE2 patched by speed_limit_drive)
  SIG_SPORT_MODE5   0x3100
  SIG_MSS_PRIMARY   0x3200
  SIG_MSS_SECONDARY 0x3300
  SIG_SOFT_OVERSPEED 0x3400
  decoy SIG_DRIVE_STUB 0xF004 (idle Path-B staging mirror; must never be patched)
"""

import argparse
import hashlib
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REF_RUNNER = os.path.join(HERE, "ref_runner.py")

SIZE = 0x19000
STAMP = b"LKS071BT0006"
STAMP_OFFSET = 0xBF44
DRIVE_STUB = 0x3000
SPORT_MODE5 = 0x3100
MSS_PRIMARY = 0x3200
MSS_SECONDARY = 0x3300
SOFT_OVERSPEED = 0x3400
DECOY_STUB = 0xF004

SIG_DRIVE_STUB = bytes([0xFF, 0x21, 0x46, 0x31, 0x41, 0x80])
SIG_SPORT_MODE5 = bytes([0xFF, 0x20, 0x46, 0x30, 0xE3, 0xE7])
SIG_MSS_PRIMARY = bytes([0x1E, 0x28, 0x16, 0xDA, 0xE8, 0x8B, 0x14, 0x28, 0x11, 0xD2])
SIG_MSS_SECONDARY = bytes([0x1E, 0x28, 0x06, 0xDA, 0xEE, 0x71])
SIG_SOFT_OVERSPEED = bytes([0x31, 0x48, 0x00, 0x68, 0x31, 0x4A, 0x90, 0x42, 0x3E, 0xD0])
STOCK_BEQ = bytes([0x01, 0xD0])

VECTORS = [
    {"id": "all-three", "patches": ["sls=35", "mss=3", "rsob"]},
    {"id": "top-speed-27.5", "patches": ["sls=27.5"]},
    {"id": "mss-min-1", "patches": ["mss=1"]},
    {"id": "rsob-only", "patches": ["rsob"]},
]


def build_image() -> bytes:
    data = bytearray(SIZE)
    data[DRIVE_STUB : DRIVE_STUB + len(SIG_DRIVE_STUB)] = SIG_DRIVE_STUB
    data[DRIVE_STUB - 0x1E : DRIVE_STUB - 0x1E + 2] = STOCK_BEQ
    data[SPORT_MODE5 : SPORT_MODE5 + len(SIG_SPORT_MODE5)] = SIG_SPORT_MODE5
    data[MSS_PRIMARY : MSS_PRIMARY + len(SIG_MSS_PRIMARY)] = SIG_MSS_PRIMARY
    data[MSS_SECONDARY : MSS_SECONDARY + len(SIG_MSS_SECONDARY)] = SIG_MSS_SECONDARY
    data[SOFT_OVERSPEED : SOFT_OVERSPEED + len(SIG_SOFT_OVERSPEED)] = SIG_SOFT_OVERSPEED
    data[DECOY_STUB : DECOY_STUB + len(SIG_DRIVE_STUB)] = SIG_DRIVE_STUB
    data[STAMP_OFFSET : STAMP_OFFSET + len(STAMP)] = STAMP
    return bytes(data)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ref", required=True, help="clean bw-patcher checkout at the pinned commit")
    ap.add_argument("--out", required=True)
    ap.add_argument("--work-dir", default=os.path.join(HERE, "..", "..", "tmp", "mi6ultra-synthetic"))
    args = ap.parse_args()

    work = os.path.abspath(args.work_dir)
    os.makedirs(work, exist_ok=True)
    image = build_image()
    image_path = os.path.join(work, "mi6ultra-synthetic.bin")
    with open(image_path, "wb") as fh:
        fh.write(image)

    jobs = [{"id": "detect-mi6ultra-synthetic", "kind": "detect", "input": image_path, "model": "mi6ultra"}]
    for vector in VECTORS:
        jobs.append(
            {
                "id": "patch-%s" % vector["id"],
                "kind": "patch",
                "input": image_path,
                "model": "mi6ultra",
                "patches": vector["patches"],
                "allowExperimental": True,
            }
        )
    jobs_path = os.path.join(work, "jobs.json")
    with open(jobs_path, "w", encoding="utf-8") as fh:
        json.dump(jobs, fh, indent=2)

    run = subprocess.run(
        [
            sys.executable,
            REF_RUNNER,
            "--ref",
            os.path.abspath(args.ref),
            "--jobs",
            jobs_path,
            "--out-dir",
            os.path.join(work, "out"),
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    document = json.loads(run.stdout)
    results = {result["id"]: result for result in document["results"]}

    detection = results["detect-mi6ultra-synthetic"]
    if not detection.get("ok"):
        raise SystemExit("upstream detection failed: %s" % detection.get("error"))

    vectors = []
    for vector in VECTORS:
        result = results["patch-%s" % vector["id"]]
        if not result.get("ok"):
            raise SystemExit("upstream patch %s failed: %s" % (vector["id"], result.get("error")))
        vectors.append(
            {
                "id": vector["id"],
                "patches": vector["patches"],
                "fullDump": True,
                "allowExperimental": True,
                "outputSha256": result["outputSha256"],
                "outputSize": result["outputSize"],
                "log": result["log"],
            }
        )

    # Keep the environment as evidence but never the local checkout path.
    reference = {key: value for key, value in document["reference"].items() if key != "path"}
    payload = {
        "_comment": (
            "SYNTHETIC parity fixture: builds from code, no vendor firmware. Generated by "
            "scripts/firmware-parity/gen_mi6ultra_synthetic_goldens.py against the pinned "
            "bw-patcher; not shipping evidence under SPEC G5."
        ),
        "reference": reference,
        "image": {"size": len(image), "sha256": hashlib.sha256(image).hexdigest()},
        "detection": detection["detection"],
        "vectors": vectors,
    }
    with open(args.out, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(payload, fh, indent=2)
        fh.write("\n")
    print("wrote", args.out, "vectors:", len(vectors), "head:", document["reference"]["head"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
