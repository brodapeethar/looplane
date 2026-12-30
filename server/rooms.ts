import { verifyResponse } from '../stellar/remote.ts'
import { randomBytes } from 'node:crypto'
import { StrKey } from '@stellar/stellar-sdk'
import { plan, validate, type Invoice } from '../shared/batch.ts'
import { payload, type RequestToSign, type Session } from '../shared/session.ts'
import { settle } from '../stellar/settle.ts'
import { contractId } from '../stellar/deployment.json' with { type: 'json' }
import { verify } from './verify.ts'

const token = () => randomBytes(32).toString('hex')
const lifetime = 10 * 60 * 1000

// Each invitation is a single role's bearer capability. Invitation URLs use
// fragments, so tokens never enter referrers, access logs or path parameters.
class Room {
  private admin = token()
  private links: string[]
  private signatures: string[]
  private resolve?: (values: string[]) => void
  private reject?: (err: Error) => void
  private state: Omit<Session, 'links' | 'token' | 'role'>
  constructor(
    readonly rows: Invoice[],
    mode: 'auto' | 'group',
  ) {
    const count = plan(rows).parties.length
    this.links = mode === 'group' ? Array.from({ length: count }, token) : []
    this.signatures = this.links.map(() => '')
    this.state = {
      rows,
      mode,
      phase: 'joining',
      message: 'Waiting for businesses to join',
      expires: Date.now() + lifetime,
      addresses: this.links.map(() => ''),
      approved: this.links.map(() => false),
    }
  }
  start() {
    if (!this.links.length) void this.run()
    return this.view(this.admin)
  }
  get expired() {
    return this.state.expires < Date.now()
  }
  get terminal() {
    return ['done', 'failed'].includes(this.state.phase)
  }
  private role(key: string) {
    if (key === this.admin) return -1
    const i = this.links.indexOf(key)
    if (i < 0) throw Error('Invalid invitation.')
    return i
  }
  owns(key: string) {
    return key === this.admin || this.links.includes(key)
  }
  view(key: string): Session {
    const role = this.role(key)
    const { request, ...data } = this.state
    return {
      ...data,
      token: key,
      role,
      links: role === -1 ? this.links : [],
      request: role === -1 ? undefined : request,
    }
  }
  join(key: string, address: unknown) {
    const i = this.role(key)
    if (i < 0 || this.state.phase !== 'joining' || this.state.addresses[i])
      throw Error('Invitation already claimed or closed.')
    if (
      typeof address !== 'string' ||
      !StrKey.isValidEd25519PublicKey(address) ||
      this.state.addresses.includes(address)
    )
      throw Error('A distinct Testnet key is required for each signer.')
    this.state.addresses[i] = address
    if (this.state.addresses.every(Boolean)) void this.run()
  }
  sign(key: string, xdr: unknown) {
    const i = this.role(key)
    if (
      i < 0 ||
      this.state.phase !== 'signing' ||
      this.signatures[i] ||
      typeof xdr !== 'string' ||
      !xdr ||
      xdr.length > 24000
    )
      throw Error('Cannot submit this signature.')
    verifyResponse(this.state.request!, i, xdr)
    this.signatures[i] = xdr
    this.state.approved[i] = true
    if (this.signatures.every(Boolean)) {
      this.state.phase = 'working'
      this.state.message = 'Checking participant signatures'
      this.resolve?.(this.signatures)
    }
  }
  cancel(key: string) {
    this.role(key)
    if (!['joining', 'signing'].includes(this.state.phase))
      throw Error('This round can no longer be cancelled.')
    this.fail('A participant cancelled this round. No invoices were settled.')
  }
  private fail(message: string) {
    this.state.phase = 'failed'
    this.state.message = message
    this.reject?.(Error(message))
  }
  private async run() {
    this.state.phase = 'working'
    this.state.expires = Date.now() + lifetime
    const sign = async (request: RequestToSign) => {
      this.state.phase = 'signing'
      this.state.message = 'Waiting for all signatures'
      this.state.request = request
      // Keep well inside transaction time bounds and authorization ledger expiry.
      return new Promise<string[]>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(Error('The signing window expired. Start a fresh round.')),
          120000,
        )
        this.state.expires = Date.now() + 120000
        this.resolve = (entries) => {
          clearTimeout(timer)
          this.state.expires = Date.now() + lifetime
          resolve(entries)
        }
        this.reject = (err) => {
          clearTimeout(timer)
          reject(err)
        }
      })
    }
    try {
      const input = await payload(this.rows)
      const receipt = await settle(
        input,
        (s) => (this.state.message = s),
        this.links.length ? { addresses: this.state.addresses, sign } : undefined,
      )
      if (receipt.moved !== String(plan(this.rows).moved))
        throw Error('Unexpected transfer total. Inspect ' + receipt.hash)
      this.state.receipt = { ...receipt, rows: this.rows }
      this.state.message = 'Settlement confirmed'
      this.state.phase = 'done'
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Testnet request failed.'
      this.fail(message.slice(0, 260))
    } finally {
      this.state.expires = Date.now() + lifetime
      this.state.request = undefined
      this.reject = undefined
      this.resolve = undefined
    }
  }
}

const rooms = new Set<Room>()
let starts: number[] = []
export async function api(path: string, body: Record<string, unknown>) {
  for (const room of rooms) if (room.expired) rooms.delete(room)
  if (path === '/api/verify') {
    const { hash, addresses } = body
    const rows = validate(body.rows)
    if (
      body.contractId !== contractId ||
      typeof hash !== 'string' ||
      !Array.isArray(addresses) ||
      addresses.length !== plan(rows).parties.length ||
      !rows.length
    )
      throw Error('Receipt does not match this deployment.')
    const result = await verify(hash, await payload(rows), addresses, contractId)
    if (
      result.ledger !== body.ledger ||
      result.createdAt !== body.createdAt ||
      String(plan(rows).moved) !== body.moved
    )
      throw Error('Receipt amounts or ledger details do not match.')
    return result
  }
  if (path === '/api/start') {
    const rows = validate(body.rows)
    if (!rows.length || (body.mode !== 'auto' && body.mode !== 'group'))
      throw Error('Choose a non-empty batch and a signing mode.')
    starts = starts.filter((t) => t > Date.now() - 60000)
    if (starts.length >= 6 || [...rooms].filter((r) => !r.terminal).length >= 4)
      throw Error('Too many active rounds. Wait a minute or close an open round.')
    starts.push(Date.now())
    const room = new Room(rows, body.mode === 'group' ? 'group' : 'auto')
    rooms.add(room)
    return room.start()
  }
  const key = body.token
  if (typeof key !== 'string') throw Error('Missing access token.')
  const room = [...rooms].find((r) => r.owns(key))
  if (!room) throw Error('This invitation has expired or the server restarted.')
  switch (path) {
    case '/api/join':
      room.join(key, body.address)
      break
    case '/api/sign':
      room.sign(key, body.signature)
      break
    case '/api/cancel':
      room.cancel(key)
      break
    case '/api/status':
      break
    default:
      throw Error('Unknown action.')
  }
  return room.view(key)
}
