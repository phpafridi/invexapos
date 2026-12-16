// The shop's own accounts customers can pay into (rider app, WhatsApp). Pure: safe for browser and server.
export type PayAccount = { kind: 'easypaisa' | 'jazzcash' | 'bank' | 'raast'; title: string; number: string; bank: string; isDefault?: boolean }
export const PAY_KINDS: { k: PayAccount['kind']; label: string }[] = [
  { k: 'easypaisa', label: 'Easypaisa' }, { k: 'jazzcash', label: 'JazzCash' }, { k: 'bank', label: 'Bank account' }, { k: 'raast', label: 'Raast ID' },
]
export const kindLabel = (k: string) => PAY_KINDS.find(x => x.k === k)?.label || k

export function parsePayAccounts(raw: string | null | undefined): PayAccount[] {
  try {
    const v = JSON.parse(raw || '[]')
    if (!Array.isArray(v)) return []
    return v.map((a: any) => cleanPayAccount(a)).filter((a): a is PayAccount => a !== null).slice(0, 8)
  } catch { return [] }
}

export function cleanPayAccount(a: any): PayAccount | null {
  const kind = PAY_KINDS.some(x => x.k === a?.kind) ? a.kind : null
  const number = String(a?.number ?? '').replace(/[^\dA-Za-z+\- ]/g, '').trim().slice(0, 40)
  const title = String(a?.title ?? '').replace(/[<>]/g, '').trim().slice(0, 80)
  const bank = kind === 'bank' ? String(a?.bank ?? '').replace(/[<>]/g, '').trim().slice(0, 60) : ''
  if (!kind || number.replace(/\D/g, '').length < 4 || title.length < 2) return null
  return { kind, title, number, bank, isDefault: a?.isDefault === true }
}

// ── Sale screen: paid by Easypaisa → the Easypaisa accounts; paid by Bank → bank accounts and Raast IDs.
export type SaleMethod = 'easypaisa' | 'bank'
export const saleGroup = (k: PayAccount['kind']): SaleMethod | null => (k === 'easypaisa' ? 'easypaisa' : k === 'bank' || k === 'raast' ? 'bank' : null)
export const accountsFor = (list: PayAccount[], m: SaleMethod) => list.filter(a => saleGroup(a.kind) === m)
/** The default account for a sale method (the one ticked Default, else the first). */
export const defaultAccount = (list: PayAccount[], m: SaleMethod): PayAccount | undefined => {
  const g = accountsFor(list, m)
  return g.find(a => a.isDefault) || g[0]
}
/** How the account is shown on the order / invoice screen. */
export const accountLabel = (a: PayAccount) => `${kindLabel(a.kind)}${a.bank ? ` (${a.bank})` : ''}: ${a.number} — ${a.title}`
/** Keeps one default per sale method (the last one ticked wins). */
export function oneDefaultPerMethod(list: PayAccount[]): PayAccount[] {
  const seen = new Set<string>()
  return [...list].reverse().map(a => {
    const g = saleGroup(a.kind)
    if (!a.isDefault || !g || seen.has(g)) return { ...a, isDefault: false }
    seen.add(g); return a
  }).reverse()
}

/** One message with all accounts, for WhatsApp. */
export function payMessage(accounts: PayAccount[], shop: string, amount: number, orderNo: number | string) {
  const lines = accounts.map(a => `• ${kindLabel(a.kind)}${a.bank ? ` (${a.bank})` : ''}: ${a.number} — ${a.title}`)
  return `Assalam o Alaikum, please send Rs ${amount.toLocaleString('en-PK')} for order #${orderNo} from ${shop} to:\n${lines.join('\n')}\nSend the screenshot here. Thank you!`
}
