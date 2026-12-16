import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'crypto'
import { execSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { printerKind, sameKindIds } from '../src/lib/print/printerKind'

test('label printers and document printers are told apart', () => {
  assert.equal(printerKind(JSON.stringify({ documents: ['barcode'] }), 'barcode'), 'label')
  assert.equal(printerKind(JSON.stringify({ documents: ['barcode', 'qr'] }), 'all'), 'label')
  assert.equal(printerKind(JSON.stringify({ documents: [] }), 'all'), 'doc')
  assert.equal(printerKind(JSON.stringify({ documents: ['receipt', 'barcode'] }), 'all'), 'doc')
  assert.equal(printerKind('{}', 'barcode'), 'label') // old row: only "applies_to"
})

test('making a printer default only clears the default of the same kind', () => {
  const rows = [
    { printer_id: 1, layout_json: JSON.stringify({ documents: [] }), applies_to: 'all' },
    { printer_id: 2, layout_json: JSON.stringify({ documents: ['barcode'] }), applies_to: 'barcode' },
    { printer_id: 3, layout_json: JSON.stringify({ documents: ['qr'] }), applies_to: 'qr' },
  ]
  assert.deepEqual(sameKindIds(rows, 'label', 2), [3])
  assert.deepEqual(sameKindIds(rows, 'doc', 9), [1])
})

test('QZ signing: what the server signs verifies with the certificate QZ Tray is given', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qz-'))
  execSync(`openssl req -x509 -newkey rsa:2048 -keyout ${dir}/k.pem -out ${dir}/c.pem -days 30 -nodes -subj "/CN=t"`, { stdio: 'ignore' })
  process.env.QZ_PRIVATE_KEY_FILE = `${dir}/k.pem`; process.env.QZ_CERTIFICATE = fs.readFileSync(`${dir}/c.pem`, 'utf8').replace(/\n/g, '\\n')
  const { qzCertificate, qzPrivateKey } = await import('../src/lib/print/qzKeys')
  const toSign = '{"call":"print","params":{},"timestamp":1}'
  const sig = crypto.createSign('SHA512').update(toSign).sign(qzPrivateKey(), 'base64')
  const ok = crypto.createVerify('SHA512').update(toSign).verify(new crypto.X509Certificate(qzCertificate()).publicKey, sig, 'base64')
  assert.equal(ok, true)
  fs.rmSync(dir, { recursive: true, force: true })
})
