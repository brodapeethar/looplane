import { optimize } from './optimizer.ts'

export const UNIT = 10_000_000
export interface Invoice {
  id: string
  from: string
  to: string
  amount: number
}
export type Caps = Record<string, number>
export interface Receipt {
  contractId: string
  hash: string
  ledger: number
  addresses: string[]
  moved: string
  deadline: number
  fee: string
  createdAt: number
  sponsor: string
  setupHash: string
  before: string[]
  after: string[]
  signatures: number
  rows: Invoice[]
}
export const shops = ['Kora Foods', 'Rise Bakery', 'Swift Haul', 'Palm Mart']
export const sample: Invoice[] = [
  [0, 1, 500],
  [1, 2, 500],
  [2, 3, 500],
  [3, 0, 500],
  [0, 2, 200],
  [0, 1, 100],
  [3, 0, 100],
].map(([a, b, n], i) => ({
  id: 'INV-' + (1041 + i),
  from: shops[a],
  to: shops[b],
  amount: n * UNIT,
}))

export function parseAmount(raw: string, allowZero = false) {
  const value = raw.trim()
  if (!/^\d{1,5}(\.\d{1,7})?$/.test(value))
    throw Error('Enter an XLM amount with up to 7 decimal places.')
  const [whole, frac = ''] = value.split('.')
  const amount = Number(whole) * UNIT + Number(frac.padEnd(7, '0'))
  if (allowZero && amount > 8000 * UNIT) throw Error('Enter a limit up to 8,000 XLM or leave it blank.')
  if (!allowZero && (amount === 0 || amount > 1000 * UNIT))
    throw Error('Each invoice must be greater than 0 and at most 1,000 XLM.')
  return amount
}

const numberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 7 })
export const fmt = (amount: number | string) => numberFormat.format(Number(amount) / UNIT)
export const decimal = (amount: number) => fmt(amount).replaceAll(',', '')
export const partiesOf = (rows: Invoice[]) => [...new Set(rows.flatMap((r) => [r.from, r.to]))]
export const grossOf = (rows: Invoice[]) => rows.reduce((n, r) => n + r.amount, 0)
export const hasCap = (caps: Caps, name: string) => Object.hasOwn(caps, name)
export function validate(raw: unknown): Invoice[] {
  if (!Array.isArray(raw) || raw.length > 24) throw Error('A batch supports up to 24 invoices.')
  const ids = new Set<string>(),
    names = new Map<string, string>()
  const rows = raw.map((r, i) => {
    const fail = (why: string): never => {
      throw Error('Invoice ' + (i + 1) + ' · ' + why)
    }
    if (
      !r ||
      typeof r !== 'object' ||
      typeof r.id !== 'string' ||
      typeof r.from !== 'string' ||
      typeof r.to !== 'string'
    )
      return fail('Missing invoice details.')
    const id = r.id.trim().toUpperCase(),
      from = r.from.trim(),
      to = r.to.trim(),
      amount = r.amount
    if (!/^[A-Z0-9][A-Z0-9_./-]{0,31}$/.test(id))
      fail('Use 1–32 letters, digits, dots, slashes, underscores or dashes for the ID.')
    if (ids.has(id)) fail('Duplicate ID ' + id + '.')
    ids.add(id)
    for (const name of [from, to]) {
      if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .&’,()'/-]{0,27}$/u.test(name))
        fail('Use a business name of 1–28 characters starting with a letter or number.')
      const key = name.toLowerCase()
      if (names.has(key) && names.get(key) !== name)
        fail('Use consistent capitalization for ' + names.get(key) + '.')
      names.set(key, name)
    }
    if (from === to) fail('Choose two different businesses.')
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 1000 * UNIT)
      fail('Invalid invoice amount.')
    return { id, from, to, amount }
  })
  if (names.size > 8) throw Error('A batch supports at most 8 businesses.')
  if (grossOf(rows) > 8000 * UNIT) throw Error('The demo supports up to 8,000 XLM in invoices.')
  return rows
}

export function indexed(rows: Invoice[]) {
  const parties = partiesOf(rows)
  return {
    parties,
    invoices: rows.map((r) => ({
      id: r.id,
      debtor: parties.indexOf(r.from),
      creditor: parties.indexOf(r.to),
      amount: r.amount,
    })),
  }
}

export function plan(rows: Invoice[], caps: Caps = {}) {
  const all = indexed(rows)
  const limits = all.parties.map((name) => (hasCap(caps, name) ? caps[name] : Infinity))
  const selected = new Set(optimize(all.invoices, limits))
  const included = rows.filter((_, i) => selected.has(i)),
    deferred = rows.filter((_, i) => !selected.has(i))
  const { parties, invoices } = indexed(included)
  const incoming = parties.map(() => 0),
    outgoing = parties.map(() => 0)
  for (const row of invoices) {
    incoming[row.creditor] += row.amount
    outgoing[row.debtor] += row.amount
  }
  const net = incoming.map((v, i) => v - outgoing[i])
  const remaining = [...net],
    transfers: { from: string; to: string; amount: number }[] = []
  // The contract consumes positive balances in order of first appearance.
  for (let i = 0, j = 0; i < remaining.length; i++) {
    while (remaining[i] < 0) {
      while (remaining[j] <= 0) j++
      const amount = Math.min(-remaining[i], remaining[j])
      remaining[i] += amount
      remaining[j] -= amount
      transfers.push({ from: parties[i], to: parties[j], amount })
    }
  }
  const gross = grossOf(included),
    moved = transfers.reduce((n, r) => n + r.amount, 0)
  const offset = gross - moved
  const percent = gross ? Math.floor((offset * 1000) / gross) / 10 : 0
  return {
    parties,
    net,
    incoming,
    outgoing,
    included,
    deferred,
    transfers,
    gross,
    moved,
    offset,
    percent,
  }
}
export type Plan = ReturnType<typeof plan>
