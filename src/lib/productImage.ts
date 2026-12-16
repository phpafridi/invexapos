// Saves a product / menu photo (already cropped in the browser) into ./uploads, served by /api/uploads/<name>.
// (Files written into public/ after a production build are not served, so photos go to ./uploads.)
import { writeFile, mkdir } from 'fs/promises'
import { existsSync } from 'fs'
import { join } from 'path'

const OK = /^data:image\/(png|jpe?g|webp);base64,/

/** data URL from the cropper → saved file → "/api/uploads/menu_…jpg". Throws on a bad / too large image. */
export async function saveProductPhoto(dataUrl: string): Promise<{ path: string; name: string }> {
  const m = OK.exec(dataUrl || '')
  if (!m) throw new Error('Choose a JPG, PNG or WebP photo.')
  const buf = Buffer.from(dataUrl.slice(m[0].length), 'base64')
  if (buf.length > 3 * 1024 * 1024) throw new Error('The photo is too large (max 3 MB).')
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1]
  const name = `menu_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`
  const dir = join(/*turbopackIgnore: true*/ process.cwd(), 'uploads')
  if (!existsSync(dir)) await mkdir(dir, { recursive: true })
  await writeFile(join(dir, name), buf)
  return { path: `/api/uploads/${name}`, name }
}

/** Image URL to show for a product (old photos under /uploads/products still work while they exist). */
export const productImageUrl = (p: string | null | undefined) => (!p || /default-product/.test(p) ? null : p)
