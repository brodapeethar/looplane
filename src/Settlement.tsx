import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  Download,
  ExternalLink,
  LoaderCircle,
  ShieldCheck,
  Users,
  WalletCards,
  CircleCheck,
  TriangleAlert,
} from 'lucide-react'
import { fmt, grossOf, plan, sample, type Invoice, type Receipt, type Plan } from '../shared/batch'
import { payload, type Session } from '../shared/session'
import type { createIdentity } from '../stellar/browser'
import example from '../stellar/example.json'
import zero from '../stellar/zero.json'
import { download } from './csv'
import { CopyButton, Dialog, errorText, short } from './ui'
import { Shop } from './Network'

// A default Vite build is deployable as static files. The local development
// server and the optional server build retain the original HTTP transport.
const hosted = import.meta.env.PROD && import.meta.env.MODE !== 'server'
export async function request<T = Session>(action: string, data: object): Promise<T> {
  if (hosted) {
    const { browserRequest } = await import('./staticTransport')
    return (await browserRequest(action, data)) as T
  }
  const res = await fetch('/api/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(20000),
  })
  const json = await res.json()
  if (!res.ok) throw Error(json.error ?? 'Request failed')
  return json
}
function Details({ rows }: { rows: Invoice[] }) {
  return (
    <details>
      <summary>
        Review {rows.length} {rows.length === 1 ? 'invoice' : 'invoices'}
      </summary>
      {rows.map((r) => (
        <div className="line-item" key={r.id}>
          <small>{r.id}</small>
          <span>
            {r.from} → {r.to}
          </span>
          <b>{fmt(r.amount)} XLM</b>
        </div>
      ))}
    </details>
  )
}
function Summary({ p }: { p: Plan }) {
  return (
    <>
      <div className="note">
        <b>
          {fmt(p.gross)} XLM across {p.included.length}{' '}
          {p.included.length === 1 ? 'invoice' : 'invoices'}
        </b>
        <br />
        {fmt(p.moved)} XLM to transfer · {p.parties.length} signers
        {p.deferred.length ? ' · ' + p.deferred.length + ' deferred' : ''}
      </div>
      {p.transfers.map((t, i) => (
        <div className="line-item transfer" key={i}>
          <Shop name={t.from} />
          <span>{t.from}</span>
          <ArrowRight size={15} />
          <span>{t.to}</span>
          <b>{fmt(t.amount)} XLM</b>
        </div>
      ))}
      {!p.moved && (
        <p>Every balance cancels out. The contract will record the invoices without transferring XLM.</p>
      )}
      <Details rows={p.included} />
    </>
  )
}

export function Review({
  p,
  close,
  start,
}: {
  p: Plan
  close: () => void
  start: (rows: Invoice[], mode: 'auto' | 'group') => Promise<void>
}) {
  const [mode, setMode] = useState<'auto' | 'group'>('auto')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async () => {
    setBusy(true)
    try {
      await start(p.included, mode)
      close()
    } catch (e) {
      setBusy(false)
      setError(errorText(e))
    }
  }
  return (
    <Dialog title="Review settlement" close={busy ? undefined : close}>
      <Summary p={p} />
      <h3>Signing method</h3>
      <button className="method" aria-pressed={mode === 'auto'} onClick={() => setMode('auto')}>
        <WalletCards size={20} />
        <span>
          <b>Automatic demo</b>
          <small>
            {hosted ? 'This tab' : 'The local server'} signs with a new temporary key for each business.
          </small>
        </span>
        <i />
      </button>
      <button className="method" aria-pressed={mode === 'group'} onClick={() => setMode('group')}>
        <Users size={20} />
        <span>
          <b>Separate approvals</b>
          <small>Open a tab for each business to review and sign independently.</small>
        </span>
        <i />
      </button>
      <p className="fine">
        Testnet only. A sponsor funds the demo accounts and fees. Invoice amounts, hashed IDs and
        addresses are public. Use fictional data.
      </p>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button className="secondary" disabled={busy} onClick={close}>
          Back
        </button>
        <button className="primary" disabled={busy} onClick={submit}>
          {mode === 'group' ? 'Create invitations' : 'Settle on Testnet'} <ArrowRight size={16} />
        </button>
      </footer>
    </Dialog>
  )
}

export function SessionView({
  token,
  initial,
  done,
  close,
}: {
  token: string
  initial?: Session
  done: (r: Receipt) => void
  close: () => void
}) {
  const [s, set] = useState(initial)
  const [error, setError] = useState('')
  const [busy, working] = useState(false)
  const [tick, time] = useState(Date.now())
  const key = useRef<ReturnType<typeof createIdentity> | null>(null)
  const finished = useRef(false)
  const phase = s?.phase
  useEffect(() => {
    if (!finished.current && s?.receipt) {
      finished.current = true
      done(s.receipt)
    }
  }, [s, done])
  useEffect(() => {
    if (phase === 'failed' || phase === 'done' || busy) return
    let active = true
    let timer: number
    async function poll() {
      try {
        const data = await request('status', { token })
        if (!active) return
        set(data)
        time(Date.now())
      } catch (e) {
        if (active) setError(errorText(e))
        return
      }
      if (active) timer = window.setTimeout(poll, 1200)
    }
    poll()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [token, busy, phase])
  const act = async (action: string) => {
    working(true)
    setError('')
    try {
      if (!s) return
      const body: { token: string; address?: string; signature?: string } = { token }
      if (action === 'join') {
        const { createIdentity } = await import('../stellar/browser')
        key.current ??= createIdentity()
        body.address = key.current.address
      }
      if (action === 'sign' && s.request && key.current) {
        body.signature = await key.current.sign(s.request, await payload(s.rows), s.addresses)
      }
      set(await request(action, body))
    } catch (e) {
      setError(errorText(e))
    } finally {
      working(false)
    }
  }
  const owner = s?.role === -1
  const p = s && plan(s.rows)
  const url = (link: string) => location.origin + '/#join/' + link
  const end = phase === 'failed'
  const canCancel = phase === 'joining' || phase === 'signing'
  const group = s?.mode === 'group'
  const lost =
    s &&
    s.role >= 0 &&
    s.addresses[s.role] &&
    s.addresses[s.role] !== key.current?.address &&
    !s.approved[s.role]
  return (
    <Dialog
      title={
        end
          ? 'Round closed'
          : group
            ? owner
              ? 'Collect approvals'
              : 'Review and sign'
            : 'Testnet settlement'
      }
      close={end || error ? close : undefined}
    >
      {!s || !p ? (
        !error && <p>Opening round…</p>
      ) : end ? (
        <div className="note">
          <TriangleAlert size={20} /> {s.message}
        </div>
      ) : (
        <>
          {group && !owner && (
            <>
              <div className="highlight">
                <Shop name={p.parties[s.role]} />
                {p.parties[s.role]} ·{' '}
                {p.net[s.role] < 0 ? 'Pay ' : p.net[s.role] > 0 ? 'Receive ' : 'Net '}
                {fmt(Math.abs(p.net[s.role]))} XLM
              </div>
              <Summary p={p} />
            </>
          )}
          {group && owner && (
            <p>
              Open each invitation in a new tab {hosted ? 'in this browser profile' : 'on this device'}.
              Each tab creates its own temporary key. Keep every tab open until settlement finishes. Do
              not refresh.
            </p>
          )}
          <div role="status" className="progress">
            <LoaderCircle className="spin" size={22} />
            {s.message}
          </div>
          {!group && (
            <>
              <Summary p={p} />
              <p className="fine">
                Keep this page open. The contract checks every signature and settles the batch in one
                transaction.
              </p>
            </>
          )}
          {group && (
            <>
              <div className="signers">
                {p.parties.map((n, i) => (
                  <div key={i} className="line-item">
                    <Shop name={n} index={i} />
                    <span title={s.addresses[i]}>{n}</span>
                    {s.approved[i] ? (
                      <b className="green">Signed ✓</b>
                    ) : s.addresses[i] ? (
                      <small>{phase === 'signing' ? 'Needs signature' : 'Joined'}</small>
                    ) : owner ? (
                      <>
                        <a
                          className="link"
                          href={url(s.links[i])}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={'Open ' + n + ' invitation'}
                        >
                          Open <ArrowUpRight size={14} />
                        </a>
                        <CopyButton label={'Copy ' + n + ' invitation'} value={url(s.links[i])} />
                      </>
                    ) : (
                      <small>Waiting</small>
                    )}
                  </div>
                ))}
              </div>
              {canCancel && (
                <p className="fine">
                  Time remaining · {Math.max(0, Math.ceil((s.expires - tick) / 1000))} seconds
                </p>
              )}
              {!owner && (
                <p className="fine">
                  This tab holds a temporary Testnet key. Refreshing loses the key. Signing authorizes
                  the entire batch, including payments and offsets. Amounts and hashed IDs are public.
                </p>
              )}
              {lost && (
                <p role="alert">
                  This tab doesn’t hold the signing key. Return to the original tab or cancel this round.
                </p>
              )}
              {canCancel && (
                <footer>
                  <button disabled={busy} className="secondary" onClick={() => act('cancel')}>
                    {owner ? 'Cancel round' : 'Decline'}
                  </button>
                  {!owner && !s.addresses[s.role] && (
                    <button disabled={busy} className="primary" onClick={() => act('join')}>
                      Join as {p.parties[s.role]}
                    </button>
                  )}
                  {!owner && s.request && !s.approved[s.role] && (
                    <button disabled={busy || !!lost} className="primary" onClick={() => act('sign')}>
                      Sign settlement
                    </button>
                  )}
                </footer>
              )}
            </>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {(end || error) && (
        <footer>
          <button className="secondary" onClick={close}>
            Close
          </button>
        </footer>
      )}
    </Dialog>
  )
}
function Proof({ r }: { r: Receipt }) {
  const [status, set] = useState('')
  const [error, fail] = useState('')
  const verify = async () => {
    set('Checking…')
    fail('')
    try {
      await request('verify', r)
      set('Verified')
    } catch (e) {
      fail(errorText(e))
      set('')
    }
  }
  return (
    <>
      <button className="secondary" onClick={verify} disabled={!!status}>
        <ShieldCheck size={16} />
        {status || 'Verify on Stellar'}
      </button>
      {error && <p role="alert">{error}</p>}
      {status === 'Verified' && (
        <p className="fine green">
          Horizon confirms this contract call, including every invoice amount, reference digest and
          participant address. Business names are local labels.
        </p>
      )}
    </>
  )
}
export function ReceiptDialog({
  r,
  close,
  success = false,
}: {
  r: Receipt
  close: () => void
  success?: boolean
}) {
  const date = new Date(r.createdAt * 1000).toLocaleString()
  const p = plan(r.rows)
  return (
    <Dialog title={success ? 'Settlement confirmed' : 'Settlement receipt'} close={close}>
      <div className="highlight">
        <CircleCheck size={25} />
        {fmt(p.gross)} XLM cleared
      </div>
      <p>{date} · Stellar Testnet</p>
      <dl>
        <div>
          <dt>Transferred</dt>
          <dd>{fmt(r.moved)} XLM</dd>
        </div>
        <div>
          <dt>Signatures</dt>
          <dd>{r.signatures}</dd>
        </div>
        <div>
          <dt>Network fee</dt>
          <dd>{fmt(r.fee)} XLM</dd>
        </div>
        <div>
          <dt>Ledger</dt>
          <dd>{r.ledger}</dd>
        </div>
        <div>
          <dt>Contract</dt>
          <dd>
            <span className="mono">{short(r.contractId)}</span>
            <CopyButton value={r.contractId} label="Copy contract ID" />
          </dd>
        </div>
        <div>
          <dt>Transaction</dt>
          <dd>
            <a
              className="link mono"
              target="_blank"
              rel="noreferrer"
              href={'https://horizon-testnet.stellar.org/transactions/' + r.hash}
            >
              {short(r.hash)}
              <ExternalLink size={14} />
            </a>
            <CopyButton value={r.hash} label="Copy transaction hash" />
          </dd>
        </div>
      </dl>
      <Details rows={r.rows} />
      <details>
        <summary>Balances before and after</summary>
        {p.parties.map((name, i) => (
          <div key={i} className="line-item">
            <span>{name}</span>
            <b>
              {fmt(r.before[i])} → {fmt(r.after[i])} XLM
            </b>
            <CopyButton value={r.addresses[i]} label={'Copy ' + name + ' address'} />
          </div>
        ))}
      </details>
      <div className="proof">
        <Proof r={r} />
        <button
          className="secondary"
          onClick={() =>
            download('looplane-' + r.hash.slice(0, 8) + '.json', JSON.stringify(r, null, 2))
          }
        >
          <Download size={16} />
          Save JSON
        </button>
      </div>
      <footer>
        <button className="primary" onClick={close}>
          Done
        </button>
      </footer>
    </Dialog>
  )
}
export function History({ receipts }: { receipts: Receipt[] }) {
  const [r, open] = useState<Receipt>()
  const saved = [
    { ...example, rows: sample },
    { ...zero, rows: sample.slice(0, 4) },
  ]
  function list(items: Receipt[]) {
    return (
      <div className="card history">
        {items.map((item) => (
          <button key={item.hash} onClick={() => open(item)}>
            <CircleCheck className="green" size={22} />
            <span>
              <b>{fmt(grossOf(item.rows))} XLM cleared</b>
              <small>
                {item.rows.length} invoices · {fmt(item.moved)} XLM moved
              </small>
            </span>
            <span>
              <b>Ledger {item.ledger}</b>
              <small>{new Date(item.createdAt * 1000).toLocaleString()}</small>
            </span>
            <span className="mono">{short(item.hash)}</span>
            <ChevronRight size={17} />
          </button>
        ))}
      </div>
    )
  }
  return (
    <>
      <div className="titlebar">
        <div>
          <h1>Receipts</h1>
          <p>Inspect completed settlements and check the invoices against Stellar Testnet.</p>
        </div>
      </div>
      <h2>Your settlements</h2>
      {receipts.length ? (
        list(receipts)
      ) : (
        <div className="card no-result">No settlements yet in this browser.</div>
      )}
      <h2>Example settlements</h2>
      {list(saved)}
      {r && <ReceiptDialog r={r} close={() => open(undefined)} />}
    </>
  )
}
