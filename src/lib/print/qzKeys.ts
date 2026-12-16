// QZ Tray signing keys. With these set, QZ Tray trusts the app and prints silently (no "Allow?" pop-up on every
// print). Set either the PEM text (QZ_CERTIFICATE / QZ_PRIVATE_KEY, "\n" allowed) or file paths
// (QZ_CERTIFICATE_FILE / QZ_PRIVATE_KEY_FILE). See SAAS_SETUP.md → "QZ Tray: print without pop-ups".
import fs from 'fs'

const pem = (text?: string, file?: string): string => {
  if (text && text.trim()) return text.replace(/\\n/g, '\n').trim()
  if (file) { try { return fs.readFileSync(file, 'utf8').trim() } catch { /* missing file */ } }
  return ''
}
export const qzCertificate = () => pem(process.env.QZ_CERTIFICATE, process.env.QZ_CERTIFICATE_FILE)
export const qzPrivateKey = () => pem(process.env.QZ_PRIVATE_KEY, process.env.QZ_PRIVATE_KEY_FILE)
