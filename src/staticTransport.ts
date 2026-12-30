import { api } from '../server/rooms'
import type { Session } from '../shared/session'

// The tab that starts a round runs its coordinator. An invitation opens
// a private same-origin channel keyed to that single participant's token.
// Never broadcast to a common channel or accept a token from a message.
const owners = new Set<string>()
const unavailable =
  'The coordinating tab is unavailable. Keep it open in the same browser profile. Check your receipts before starting another round.'
const channelFor = (token: string) => new BroadcastChannel('looplane.v1.invite.' + token)
const methods = new Set(['join', 'sign', 'cancel', 'status'])

function listen(session: Session) {
  owners.add(session.token)
  const channels = session.links.map((token) => {
    const channel = channelFor(token)
    channel.onmessage = async ({ data }) => {
      if (data?.kind !== 'call' || typeof data.id !== 'string' || !methods.has(data.action)) return
      const { id, action, address, signature } = data
      try {
        const result = await api('/api/' + action, { token, address, signature })
        channel.postMessage({ kind: 'reply', id, result })
      } catch (e) {
        channel.postMessage({
          kind: 'reply',
          id,
          error: e instanceof Error ? e.message : 'Round unavailable.',
        })
      }
    }
    return channel
  })
  // A round can wait ten minutes for participants and another ten after
  // settlement. The coordinator checks the shorter phase-specific deadlines.
  window.setTimeout(() => {
    channels.forEach((c) => c.close())
    owners.delete(session.token)
  }, 30 * 60_000)
}

function participantCall(token: string, action: string, data: Record<string, unknown>) {
  if (!methods.has(action) || !/^[a-f0-9]{64}$/.test(token)) throw Error('Invalid invitation.')
  return new Promise<Session>((resolve, reject) => {
    const channel = channelFor(token)
    const id = crypto.randomUUID()
    const timer = window.setTimeout(() => {
      channel.close()
      reject(Error(unavailable))
    }, 6000)
    channel.onmessage = ({ data: message }) => {
      if (message?.kind !== 'reply' || message.id !== id) return
      window.clearTimeout(timer)
      channel.close()
      if (message.error) reject(Error(message.error))
      else resolve(message.result)
    }
    channel.postMessage({ kind: 'call', id, action, address: data.address, signature: data.signature })
  })
}

export async function browserRequest(action: string, body: object) {
  const data = body as Record<string, unknown>
  if (action === 'verify') return api('/api/verify', data)
  if (action === 'start') {
    if (data.mode === 'group' && typeof BroadcastChannel === 'undefined') {
      throw Error(
        'Separate approvals require a browser with BroadcastChannel support. Use the automatic demo here.',
      )
    }
    const session = (await api('/api/start', data)) as Session
    listen(session)
    return structuredClone(session)
  }
  const token = String(data.token)
  if (owners.has(token)) return structuredClone(await api('/api/' + action, data))
  // Do not send an organizer token to any other tab after a refresh.
  if (location.hash !== '#join/' + token) throw Error(unavailable)
  return participantCall(token, action, data)
}
