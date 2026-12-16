/** Server action results must be plain data: Prisma Decimals → numbers, Dates → ISO strings (deep). */
export function toPlain<T>(v: T): any {
  if (v === null || v === undefined) return v
  if (v instanceof Date) return v.toISOString()
  if (typeof v === 'bigint') return Number(v)
  if (typeof v === 'object') {
    const o = v as any
    if (typeof o.toNumber === 'function' && typeof o.toFixed === 'function') return o.toNumber() // Prisma.Decimal
    if (Array.isArray(o)) return o.map(toPlain)
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(o)) out[k] = toPlain(o[k])
    return out
  }
  return v
}
