import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decodeScaleBarcode, ean13Check, parseScaleSettings, prefixList, scaleLine, scaleCodeMatches } from '../src/lib/scaleBarcode'

const on = parseScaleSettings({ enabled: true, prefixes: '00, 20-29', codeLength: 5, value: 'price', priceDecimals: 0 })

test('the bakery label 0013005001002: item 13005, Rs 100', () => {
  assert.equal(ean13Check('001300500100'), 2)
  assert.deepEqual(decodeScaleBarcode('0013005001002', on), { itemCode: '13005', value: 'price', amount: 100, raw: '0013005001002' })
})

test('Rs 100 of jalebi at Rs 500/kg = 0.200 kg, line total Rs 100', () => {
  const s = decodeScaleBarcode('0013005001002', on)!
  assert.deepEqual(scaleLine(s, 500, 'kg'), { qty: 0.2, price: 500, total: 100 })
})

test('price that does not divide evenly: the line still totals the printed price', () => {
  const s = decodeScaleBarcode('0013005001002', on)!
  const l = scaleLine(s, 480, 'kg')!
  assert.equal(l.qty, 0.208); assert.equal(l.total, 100)
  assert.ok(Math.abs(l.qty * l.price - 100) < 0.005)
})

test('weight labels: 00200 = 0.200 kg; gram products get grams', () => {
  const w = parseScaleSettings({ enabled: true, prefixes: '21', codeLength: 5, value: 'weight' })
  const code = '211300500200'; const full = code + ean13Check(code)
  const s = decodeScaleBarcode(full, w)!
  assert.equal(s.amount, 0.2)
  assert.deepEqual(scaleLine(s, 500, 'kg'), { qty: 0.2, price: 500, total: 100 })
  assert.equal(scaleLine(s, 0.5, 'g')!.qty, 200)
})

test('not a scale label: wrong check digit, other prefix, normal EAN, or switched off', () => {
  assert.equal(decodeScaleBarcode('0013005001003', on), null)
  assert.equal(decodeScaleBarcode('8961014000287', on), null) // a Pepsi barcode
  assert.equal(decodeScaleBarcode('0013005001002', { ...on, enabled: false }), null)
  assert.equal(decodeScaleBarcode('12345', on), null)
})

test('prefix ranges and code matching', () => {
  assert.deepEqual(prefixList('20-22, 0').sort(), ['0', '20', '21', '22'])
  assert.ok(scaleCodeMatches('013005', '13005')); assert.ok(!scaleCodeMatches('1300', '13005')); assert.ok(!scaleCodeMatches('', '00000'))
})

test('price decimals: 01000 with 1 decimal = Rs 100.0', () => {
  const d = parseScaleSettings({ enabled: true, prefixes: '00', codeLength: 5, value: 'price', priceDecimals: 1 })
  const code = '001300501000'; const s = decodeScaleBarcode(code + ean13Check(code), d)!
  assert.equal(s.amount, 100)
})
