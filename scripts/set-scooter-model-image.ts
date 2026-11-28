/** Attach a bundled product image to an existing scooter model document.
 * Preview: npx tsx scripts/set-scooter-model-image.ts xiaomi-6-ultra /assets/scooter-model-images/<file>.png
 * Apply: add --apply.
 * The image must be committed under public/ AND deployed before this change goes live, otherwise
 * production serves a broken <img> (the asset ships with the build, the Firestore field does not).
 */
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"

import { config } from "dotenv"
import { cert, initializeApp } from "firebase-admin/app"
import { getFirestore } from "firebase-admin/firestore"

config({ path: ".env.local", quiet: true })
initializeApp({
  credential: cert({
    projectId: process.env.FIREBASE_ADMIN_PROJECT_ID,
    clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL,
    privateKey: process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n"),
  }),
})
const db = getFirestore()

async function main() {
  const apply = process.argv.includes("--apply")
  const [modelId, imageURL] = process.argv.slice(2).filter((arg) => arg !== "--apply")
  if (!modelId || !imageURL) {
    throw new Error(
      "Usage: set-scooter-model-image.ts <modelId> </assets/scooter-model-images/file.png>"
    )
  }
  if (!imageURL.startsWith("/assets/")) throw new Error(`Not a local public asset: ${imageURL}`)

  const assetPath = path.join(
    process.cwd(),
    "public",
    imageURL.replace(/^\//, "").replaceAll("/", path.sep)
  )
  if (!existsSync(assetPath)) throw new Error(`Asset missing from public/: ${imageURL}`)

  const model = await db.collection("scooterModels").doc(modelId).get()
  if (!model.exists) throw new Error(`Unknown scooter model: ${modelId}`)

  const before = model.data() ?? {}
  const plan = {
    mode: apply ? "apply" : "preview",
    model: { id: model.id, name: before.name, currentImageURL: before.imageURL ?? null },
    imageURL,
    assetBytes: statSync(assetPath).size,
  }
  console.log(JSON.stringify(plan, null, 2))
  if (!apply) return

  const snapshots = [model]
  const backupDirectory = path.resolve("tmp", "model-image-backups")
  mkdirSync(backupDirectory, { recursive: true })
  const backupPath = path.join(
    backupDirectory,
    `${new Date().toISOString().replace(/[:.]/g, "-")}.json`
  )
  writeFileSync(
    backupPath,
    JSON.stringify(
      snapshots.map((doc) => ({
        path: doc.ref.path,
        exists: doc.exists,
        data: doc.data() ?? null,
      })),
      null,
      2
    ),
    { encoding: "utf8", flag: "wx" }
  )

  await db.runTransaction(async (transaction) => {
    const current = await transaction.get(model.ref)
    if (!current.exists || !current.updateTime?.isEqual(model.updateTime!)) {
      throw new Error("Data changed after backup; rerun to capture current data")
    }
    transaction.update(model.ref, { imageURL, updatedAt: new Date().toISOString() })
  })

  const verified = (await model.ref.get()).data()
  if (verified?.imageURL !== imageURL) throw new Error(`Model verification failed: ${modelId}`)
  console.log(`Applied and verified. Backup: ${backupPath}`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
