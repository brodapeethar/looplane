import { indexed, type Invoice, type Receipt } from './batch.ts'

export function hex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function payload(rows: Invoice[]) {
  const { parties, invoices } = indexed(rows)
  return {
    parties,
    invoices: await Promise.all(
      invoices.map(async (row) => {
        const bytes = new TextEncoder().encode('looplane:v1:' + row.id)
        const digest = await crypto.subtle.digest('SHA-256', bytes)
        const id = hex(new Uint8Array(digest))
        return { ...row, id, amount: String(row.amount) }
      }),
    ),
  }
}

export interface RequestToSign {
  contractId: string
  auth: string[]
  deadline: number
  validUntilLedger: number
}
export interface Session {
  token: string
  mode: 'auto' | 'group'
  role: number
  rows: Invoice[]
  links: string[]
  phase: 'joining' | 'working' | 'signing' | 'failed' | 'done'
  message: string
  expires: number
  addresses: string[]
  approved: boolean[]
  request?: RequestToSign
  receipt?: Receipt
}
