import { setting } from '../platformSettings'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'

/**
 * Payment screenshots are private (they show bank details), so they live OUTSIDE /public and are only served through
 * an API that checks who is asking. Folder: PAYMENT_PROOF_DIR, default ./storage/payment-proofs.
 */
export const proofDir = () => { const d = setting('PAYMENT_PROOF_DIR'); return d ? (d.startsWith('/') ? d : join(/*turbopackIgnore: true*/ process.cwd(), d)) : join(/*turbopackIgnore: true*/ process.cwd(), 'storage', 'payment-proofs') }
export const MAX_PROOF_BYTES = 5 * 1024 * 1024

const TYPES: { ext: string; mime: string; magic: (b: Buffer) => boolean }[] = [
  { ext: 'jpg', mime: 'image/jpeg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'png', mime: 'image/png', magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'webp', mime: 'image/webp', magic: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  { ext: 'pdf', mime: 'application/pdf', magic: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
]

/** Recognise the file by its content (not its name). Returns null for anything that is not a JPG/PNG/WEBP/PDF. */
export function detectProofType(b: Buffer): { ext: string; mime: string } | null {
  const t = TYPES.find((x) => b.length > 12 && x.magic(b))
  return t ? { ext: t.ext, mime: t.mime } : null
}

export function mimeForProof(name: string): string {
  const ext = name.split('.').pop() || ''
  return TYPES.find((t) => t.ext === ext)?.mime || 'application/octet-stream'
}

/** Saves the file under a random server-chosen name and returns that name. */
export async function saveProof(tenantId: number, reference: string, data: Buffer): Promise<string> {
  if (data.length > MAX_PROOF_BYTES) throw new Error('The file is too big (max 5 MB).')
  const t = detectProofType(data)
  if (!t) throw new Error('Please upload a screenshot (JPG, PNG or WEBP) or a PDF receipt.')
  await mkdir(proofDir(), { recursive: true })
  const name = `t${tenantId}-${reference.replace(/[^A-Za-z0-9-]/g, '')}-${randomBytes(6).toString('hex')}.${t.ext}`
  await writeFile(join(proofDir(), name), data, { mode: 0o600 })
  return name
}

export async function readProof(name: string): Promise<Buffer> {
  if (!/^t\d+-[A-Za-z0-9-]+-[a-f0-9]{12}\.(jpg|png|webp|pdf)$/.test(name)) throw new Error('Bad file name')
  return readFile(join(proofDir(), name))
}
