// Signs one QZ Tray print request with the private key (SHA-512), so QZ Tray knows it really comes from this app.
// Only for signed-in users; the private key never leaves the server.
import crypto from 'crypto'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { qzPrivateKey } from '@/lib/print/qzKeys'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  const s = await getServerSession(authOptions)
  if (!s?.user) return new Response('', { status: 401 })
  const key = qzPrivateKey()
  if (!key) return new Response('', { status: 204 }) // not set up: unsigned (QZ Tray asks "Allow?")
  let toSign = ''
  try { toSign = String((await req.json())?.request ?? '') } catch { /* bad body */ }
  if (!toSign || toSign.length > 100_000) return new Response('', { status: 400 })
  try {
    const sig = crypto.createSign('SHA512').update(toSign).sign(key, 'base64')
    return new Response(sig, { headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } })
  } catch {
    return new Response('', { status: 500 })
  }
}
