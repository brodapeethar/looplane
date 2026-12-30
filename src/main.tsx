import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import { CircleHelp, LayoutGrid, ReceiptText, ExternalLink } from 'lucide-react'
import { sample, validate, type Caps, type Invoice, type Receipt } from '../shared/batch'
import type { Session } from '../shared/session'
import { Workspace } from './Workspace'
import { Dialog, StellarIcon } from './ui'
import { History, ReceiptDialog, request, SessionView } from './Settlement'
import { contractId } from '../stellar/deployment.json' with { type: 'json' }
import './style.css'

const storage = 'looplane.v1.'
function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(storage + key) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}
function loadBatch() {
  const demo = { rows: sample, caps: {} as Caps }
  try {
    const data = read('batch', demo)
    const rows = validate(data.rows)
    const caps = Object.fromEntries(
      Object.entries(data.caps).filter(([, v]) => Number.isSafeInteger(v) && v >= 0),
    )
    return { rows, caps }
  } catch {
    return demo
  }
}
let join = location.hash.match(/^#join\/([a-f0-9]{64})$/)?.[1]
function App() {
  const [batch, setBatch] = useState(loadBatch)
  const [help, showHelp] = useState(false)
  const [history, page] = useState(location.hash === '#receipts')
  const [receipts, setReceipts] = useState(() => read<Receipt[]>('receipts', []))
  const [session, setSession] = useState<Session>()
  const [pending, track] = useState(() => {
    try {
      return join ?? sessionStorage.getItem(storage + 'pending')
    } catch {
      return join
    }
  })
  const [confirmed, show] = useState<Receipt>()
  const [notice, warn] = useState('')
  const persist = (key: string, value: unknown) => {
    try {
      localStorage.setItem(storage + key, JSON.stringify(value))
    } catch {
      warn('Browser storage is unavailable. Download your receipt before leaving.')
    }
  }
  useEffect(() => {
    const onChange = () => page(location.hash === '#receipts')
    const onStorage = (e: StorageEvent) => {
      if (e.key === storage + 'receipts') setReceipts(read('receipts', []))
      if (e.key === storage + 'batch') setBatch(loadBatch())
    }
    window.addEventListener('hashchange', onChange)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('hashchange', onChange)
      window.removeEventListener('storage', onStorage)
    }
  }, [])
  function update(b: typeof batch) {
    setBatch(b)
    persist('batch', b)
  }
  async function start(rows: Invoice[], mode: 'auto' | 'group') {
    const s = await request('start', { rows, mode })
    setSession(s)
    track(s.token)
    try {
      sessionStorage.setItem(storage + 'pending', s.token)
    } catch {
      warn('Do not refresh during settlement. Tab storage is unavailable.')
    }
  }
  function stop() {
    if (!join) {
      try {
        sessionStorage.removeItem(storage + 'pending')
      } catch {
        /* storage disabled */
      }
    } else {
      window.history.replaceState(null, '', '/')
      join = undefined
    }
    setSession(undefined)
    track(null)
  }
  function done(r: Receipt) {
    const next = [r, ...read('receipts', receipts).filter((v) => v.hash !== r.hash)].slice(0, 40)
    setReceipts(next)
    persist('receipts', next)
    if (!join) {
      const ids = new Set(
        r.rows
          .filter((p) => batch.rows.some((a) => JSON.stringify(p) === JSON.stringify(a)))
          .map((a) => a.id),
      )
      update({ rows: batch.rows.filter((r) => !ids.has(r.id)), caps: {} })
    }
    show(r)
    stop()
  }
  return (
    <>
      <header className="top">
        <div className="wrap top-inner">
          <a className="brand" href="#room">
            <img src="/loop.svg" alt="" />
            Looplane
          </a>
          <nav>
            <a href="#room" className={!history ? 'active' : ''}>
              <LayoutGrid size={17} />
              Clearing room
            </a>
            <a href="#receipts" className={history ? 'active' : ''}>
              <ReceiptText size={17} />
              Receipts
            </a>
          </nav>
          <button className="help" aria-label="How it works" onClick={() => showHelp(true)}>
            <CircleHelp size={17} />
            <span>How it works</span>
          </button>
          <div className="testnet">
            <StellarIcon /> Stellar Testnet <span />
          </div>
        </div>
      </header>
      <main className="wrap">
        {notice && <p role="alert">{notice}</p>}
        {history ? (
          <History receipts={receipts} />
        ) : (
          <Workspace batch={batch} update={update} start={start} />
        )}
        <div className="bottom">
          <span>Testnet only · Use fictional invoices</span>
          <a
            href={'https://stellar.expert/explorer/testnet/contract/' + contractId}
            target="_blank"
            rel="noreferrer"
          >
            View Soroban contract <ExternalLink size={13} />
          </a>
        </div>
      </main>
      {help && (
        <Dialog close={() => showHelp(false)} title="How Looplane works">
          <p>
            Four businesses trade on credit. Instead of waiting for each other to pay, they agree to
            cancel what they can and transfer the difference.
          </p>
          <h3>1. Map who owes whom</h3>
          <p>
            Try the demo or import up to 24 invoices for 2–8 businesses. Arrows group invoices from payer
            to recipient. Click a business for its balance.
          </p>
          <h3>2. Find what can clear today</h3>
          <p>
            Switch to Net transfers. If a payer is short, set its cash limit. Try setting all limits to
            zero in the demo. Four invoices worth 2,000 XLM can still clear.
          </p>
          <h3>3. Sign and settle</h3>
          <p>
            Run an automatic demo or sign separately in different tabs. Once everyone signs, the Soroban
            contract settles all included invoices together. Deferred invoices stay in the room.
          </p>
          <h3>4. Check the receipt</h3>
          <p>
            Open Receipts to verify the transaction and invoice data on Stellar Testnet. You can inspect
            two completed examples without running a new settlement.
          </p>
          <div className="note">
            Use fictional invoices. This demo stores drafts and receipts in your browser and publishes
            amounts, addresses and hashed invoice IDs on Testnet.
          </div>
          <footer>
            <button className="primary" onClick={() => showHelp(false)}>
              Got it
            </button>
          </footer>
        </Dialog>
      )}
      {pending && <SessionView token={pending} initial={session} close={stop} done={done} />}
      {confirmed && <ReceiptDialog r={confirmed} success close={() => show(undefined)} />}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
