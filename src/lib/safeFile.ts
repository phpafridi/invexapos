import { basename } from 'path'
import { randomBytes } from 'crypto'

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif'])

/** Lower-case extension if it is a plain image type, otherwise null. Never contains slashes or dots. */
export function safeImageExt(originalName: string): string | null {
  const ext = (basename(originalName || '').split('.').pop() || '').toLowerCase()
  return IMAGE_EXT.has(ext) ? ext : null
}

/**
 * Server-chosen file name for an upload: random, no user-controlled path characters, image extension only.
 * (The client's file name was previously used verbatim, which allowed writing outside the uploads folder.)
 */
export function safeUploadName(originalName: string, prefix = ''): string {
  const ext = safeImageExt(originalName)
  if (!ext) throw new Error('Only PNG, JPG, WEBP or GIF images can be uploaded')
  const stem = basename(originalName).replace(/\.[^.]*$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'file'
  return `${prefix}${Date.now()}-${randomBytes(4).toString('hex')}-${stem}.${ext}`
}
