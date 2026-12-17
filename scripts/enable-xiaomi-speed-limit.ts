/** Copy a source Xiaomi model's speed-limit pricing to Xiaomi models.
 * Preview: npx tsx scripts/enable-xiaomi-speed-limit.ts xiaomi-6-max --source xiaomi-6-ultra
 * Apply: add --apply. Only explicitly named models are updated.
 * Source defaults to xiaomi-6-standard; use --source to copy price and fee from another model.
 * Targets missing from Firestore are created only when they exist in the catalog below.
 * Production caches technician lists (tag "technicians", 5 min): run
 * `npx vercel cache invalidate --tag technicians` if the change must show up immediately.
 */
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"

import { config } from "dotenv"
import { cert, initializeApp } from "firebase-admin/app"
import { FieldValue, getFirestore } from "firebase-admin/firestore"
import { XIAOMI_ESSENTIAL } from "@/lib/xiaomi-essential-catalog"
import { XIAOMI_6_ULTRA } from "@/lib/xiaomi-6-ultra-catalog"

config({ path: ".env.local", quiet: true })
initializeApp({
  credential: cert({
    projectId: process.env.FIREBASE_ADMIN_PROJECT_ID,
    clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL,
    privateKey: process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n"),
  }),
})
const db = getFirestore()
const serviceId = "speed-limit"
const catalogModels = [XIAOMI_ESSENTIAL, XIAOMI_6_ULTRA]
type CatalogModel = (typeof catalogModels)[number]
const creatableModels = new Map<string, CatalogModel>(
  catalogModels.map((model) => [model.id, model] as const)
)

function parseArgs(argv: string[]) {
  const args = argv.filter((arg) => arg !== "--apply")
  const sourceFlagIndex = args.indexOf("--source")
  let sourceId = "xiaomi-6-standard"
  if (sourceFlagIndex !== -1) {
    sourceId = args[sourceFlagIndex + 1] ?? ""
    if (!sourceId || sourceId.startsWith("--")) {
      throw new Error("--source requires a Xiaomi model ID")
    }
    args.splice(sourceFlagIndex, 2)
  }
  return {
    apply: argv.includes("--apply"),
    sourceId,
    targetIds: [...new Set(args)],
  }
}

async function main() {
  const { apply, sourceId, targetIds } = parseArgs(process.argv.slice(2))
  if (!sourceId.startsWith("xiaomi-")) {
    throw new Error("Source must be a Xiaomi model ID")
  }
  if (!targetIds.length || targetIds.some((id) => !id.startsWith("xiaomi-") || id === sourceId)) {
    throw new Error("Specify Xiaomi model IDs (existing or catalog-backed) other than the source")
  }
  const [source, targets, technicians, service] = await Promise.all([
    db.collection("scooterModels").doc(sourceId).get(),
    db.getAll(...targetIds.map((id) => db.collection("scooterModels").doc(id))),
    db.collection("technicians").get(),
    db.collection("services").doc(serviceId).get(),
  ])
  const sourceData = source.data()
  if (
    !sourceData?.isActive ||
    !sourceData.compatibleServices?.includes(serviceId) ||
    !Number.isFinite(sourceData.bookingFeeAmount) ||
    !service.data()?.isActive
  ) {
    throw new Error("Source model must have active speed-limit service and explicit booking fee")
  }
  for (const target of targets) {
    if (!target.exists && creatableModels.has(target.id)) {
      const catalogModel = creatableModels.get(target.id)!
      if (
        !catalogModel.compatibleServices.includes(serviceId) ||
        catalogModel.brandId !== "brand-xiaomi"
      ) {
        throw new Error(`Catalog model is not speed-limit compatible: ${target.id}`)
      }
      continue
    }
    if (!target.exists || target.data()?.brandId !== "brand-xiaomi" || !target.data()?.isActive) {
      throw new Error(`Missing or inactive Xiaomi model: ${target.id}`)
    }
  }
  const matchingTechnicians = technicians.docs.filter((doc) => {
    const data = doc.data()
    return (
      data.isActive && data.isApproved && data.pricingMatrix?.[serviceId]?.[sourceId]?.isAvailable
    )
  })
  if (!matchingTechnicians.length) throw new Error("No active technician offers the source service")
  for (const technician of matchingTechnicians) {
    const entry = technician.data().pricingMatrix[serviceId][sourceId]
    if (!Number.isFinite(entry.price) || entry.price < 0 || entry.currency !== "UYU") {
      throw new Error(`Invalid source pricing: ${technician.id}`)
    }
  }
  console.log(
    JSON.stringify(
      {
        mode: apply ? "apply" : "preview",
        models: targets.map((doc) => ({
          id: doc.id,
          action: doc.exists ? "update" : "create",
          name: doc.data()?.name ?? creatableModels.get(doc.id)?.name ?? doc.id,
        })),
        bookingFeeAmount: sourceData.bookingFeeAmount,
        technicians: matchingTechnicians.map((doc) => ({
          id: doc.id,
          pricing: doc.data().pricingMatrix[serviceId][sourceId],
        })),
      },
      null,
      2
    )
  )
  if (!apply) return

  const snapshots = [source, service, ...targets, ...matchingTechnicians]
  const backupDirectory = path.resolve("tmp", "xiaomi-speed-limit-backups")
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
    const current = await transaction.getAll(...snapshots.map((doc) => doc.ref))
    for (const [index, doc] of current.entries()) {
      const before = snapshots[index]!
      if (
        doc.exists !== before.exists ||
        (before.exists && !doc.updateTime?.isEqual(before.updateTime!))
      ) {
        throw new Error("Data changed after backup; rerun to capture current data")
      }
    }
    const updatedAt = new Date().toISOString()
    for (const target of targets) {
      if (!target.exists) {
        const catalogModel = creatableModels.get(target.id)
        if (!catalogModel) throw new Error(`Unexpected new model: ${target.id}`)
        const { id, ...model } = catalogModel
        if (target.id !== id) throw new Error("Unexpected new model")
        transaction.create(target.ref, {
          ...model,
          bookingFeeAmount: sourceData.bookingFeeAmount,
          createdAt: updatedAt,
          updatedAt,
        })
        continue
      }
      transaction.update(target.ref, {
        compatibleServices: FieldValue.arrayUnion(serviceId),
        bookingFeeAmount: sourceData.bookingFeeAmount,
        searchTokens: FieldValue.arrayUnion("eliminacion", "de", "limite", "velocidad"),
        updatedAt,
      })
    }
    for (const technician of matchingTechnicians) {
      const updates: Record<string, unknown> = { updatedAt }
      for (const targetId of targetIds) {
        updates[`pricingMatrix.${serviceId}.${targetId}`] =
          technician.data().pricingMatrix[serviceId][sourceId]
      }
      transaction.update(technician.ref, updates)
    }
  })

  for (const target of targets) {
    const data = (await target.ref.get()).data()!
    if (
      !data.compatibleServices.includes(serviceId) ||
      data.bookingFeeAmount !== sourceData.bookingFeeAmount
    ) {
      throw new Error(`Model verification failed: ${target.id}`)
    }
  }
  for (const technician of matchingTechnicians) {
    const data = (await technician.ref.get()).data()!
    const sourceEntry = data.pricingMatrix[serviceId][sourceId]
    for (const targetId of targetIds) {
      const entry = data.pricingMatrix[serviceId][targetId]
      if (
        entry.price !== sourceEntry.price ||
        entry.currency !== sourceEntry.currency ||
        !entry.isAvailable
      ) {
        throw new Error(`Pricing verification failed: ${technician.id}/${targetId}`)
      }
    }
  }
  console.log(`Applied and verified. Backup: ${backupPath}`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
