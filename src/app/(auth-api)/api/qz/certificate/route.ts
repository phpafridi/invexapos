// The public certificate QZ Tray checks the app's print requests against. Empty = not set up (QZ Tray then asks
// "Allow?" before printing).
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { qzCertificate } from '@/lib/print/qzKeys'

export const dynamic = 'force-dynamic'

export async function GET() {
  const s = await getServerSession(authOptions)
  if (!s?.user) return new Response('', { status: 401 })
  return new Response(qzCertificate(), { headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } })
}
