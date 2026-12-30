import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  ArrowDownRight,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Info,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
  FilePlus2,
} from 'lucide-react'
import {
  decimal,
  fmt,
  grossOf,
  hasCap,
  parseAmount,
  partiesOf,
  plan,
  sample,
  validate,
  type Caps,
  type Invoice,
  type Plan,
} from '../shared/batch'
import { asCSV, download, parseCSV } from './csv'
import { NetworkView, Shop } from './Network'
import { Dialog, errorText } from './ui'
import { Review } from './Settlement'

type Batch = { rows: Invoice[]; caps: Caps }
type Modal =
  'new' | 'edit' | 'import' | 'limits' | 'review' | 'detail' | 'explain' | 'reset' | 'empty' | null

function useMenu() {
  const [open, show] = useState(false)
  useEffect(() => {
    if (!open) return
    const close = () => show(false)
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('click', close)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('click', close)
      window.removeEventListener('keydown', escape)
    }
  }, [open])
  return {
    open,
    toggle: (e: React.MouseEvent) => {
      e.stopPropagation()
      show(!open)
    },
  }
}

function Preview({ p, caps, modal }: { p: Plan; caps: Caps; modal: (m: Modal) => void }) {
  const limited = Object.keys(caps).length > 0
  return (
    <section className="card preview">
      <div className="preview-head">
        <h2>Settlement preview</h2>
        <button
          onClick={() => modal('explain')}
          className="icon"
          aria-label="How is the amount calculated?"
        >
          <Info size={17} />
        </button>
      </div>
      <div className="focus-amount">
        <strong className={fmt(p.moved).length > 7 ? 'small' : ''}>
          {fmt(p.moved)} <span>XLM</span>
        </strong>
        {p.offset > 0 && (
          <span className="saving">
            <ArrowDownRight size={15} strokeWidth={2.5} />
            {p.percent}% less
          </span>
        )}
      </div>
      <div className="rail" title={fmt(p.moved) + ' XLM to transfer, ' + fmt(p.offset) + ' XLM offset'}>
        <span style={{ width: (p.gross ? (p.moved / p.gross) * 100 : 0) + '%' }} />
      </div>
      <dl>
        <div>
          <dt>{p.deferred.length ? 'Included invoices' : 'Total invoiced'}</dt>
          <dd>{fmt(p.gross)} XLM</dd>
        </div>
        <div>
          <dt>Offset by netting</dt>
          <dd className={p.offset ? 'green' : ''}>
            {p.offset ? '−' : ''}
            {fmt(p.offset)} XLM
          </dd>
        </div>
        <div>
          <dt>Payments</dt>
          <dd>
            {p.included.length}
            <ArrowRight size={14} />
            {p.transfers.length}
          </dd>
        </div>
      </dl>
      <button
        className="limits"
        disabled={!p.included.length && !p.deferred.length}
        onClick={() => modal('limits')}
      >
        <SlidersHorizontal size={17} />
        Cash limits{' '}
        <span>
          {limited ? 'Edit limits' : 'Set limits'} <ChevronRight size={15} />
        </span>
      </button>
      <button className="primary large" disabled={!p.included.length} onClick={() => modal('review')}>
        Review settlement
        <ArrowRight size={18} />
      </button>
    </section>
  )
}
function Editor({
  rows,
  edit,
  save,
  close,
}: {
  rows: Invoice[]
  edit?: Invoice
  save: (rows: Invoice[]) => void
  close: () => void
}) {
  const [error, setError] = useState('')
  const [deleting, confirmDelete] = useState(false)
  const parties = partiesOf(rows)
  let id = 1041
  while (rows.some((r) => r.id === 'INV-' + id)) id++
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const field = (key: string) => String(form.get(key))
    try {
      const row = {
        id: field('id'),
        from: field('from'),
        to: field('to'),
        amount: parseAmount(field('amount')),
      }
      save(validate(edit ? rows.map((r) => (r.id === edit.id ? row : r)) : [...rows, row]))
    } catch (e) {
      setError(errorText(e))
    }
  }
  return (
    <Dialog title={deleting ? 'Remove invoice?' : edit ? 'Edit invoice' : 'Add invoice'} close={close}>
      {deleting && edit ? (
        <>
          <p>Remove {edit.id} from this batch? You can add it again later.</p>
          <footer>
            <button className="secondary" onClick={() => confirmDelete(false)}>
              Keep invoice
            </button>
            <button
              className="primary danger"
              onClick={() => save(rows.filter((r) => r.id !== edit.id))}
            >
              Remove invoice
            </button>
          </footer>
        </>
      ) : (
        <form onSubmit={submit}>
          <p>Choose a business or type a new name. All amounts are in Testnet XLM.</p>
          <label>
            Invoice ID
            <input name="id" required defaultValue={edit?.id ?? 'INV-' + id} maxLength={32} />
          </label>
          <datalist id="businesses">
            {parties.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <div className="fields">
            {(['from', 'to'] as const).map((f) => (
              <label key={f}>
                {f === 'from' ? 'Payer' : 'Recipient'}
                <input
                  name={f}
                  required
                  defaultValue={edit?.[f]}
                  list="businesses"
                  placeholder="Business name"
                  autoComplete="off"
                  maxLength={28}
                />
              </label>
            ))}
          </div>
          <label>
            Amount (XLM)
            <input
              name="amount"
              required
              defaultValue={edit ? decimal(edit.amount) : ''}
              inputMode="decimal"
              placeholder="Up to 1,000"
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <footer>
            {edit ? (
              <button type="button" className="text-danger" onClick={() => confirmDelete(true)}>
                <Trash2 size={16} />
                Remove
              </button>
            ) : (
              <button type="button" className="secondary" onClick={close}>
                Cancel
              </button>
            )}
            <button className="primary" type="submit">
              {edit ? 'Save changes' : 'Add invoice'}
            </button>
          </footer>
        </form>
      )}
    </Dialog>
  )
}
function Importer({ close, save }: { close: () => void; save: (rows: Invoice[]) => void }) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [ready, setReady] = useState<Invoice[]>([])
  function preview(value: string) {
    setText(value)
    try {
      setReady(parseCSV(value))
      setError('')
    } catch (err) {
      setReady([])
      setError(value ? errorText(err) : '')
    }
  }
  return (
    <Dialog title="Import invoices" close={close}>
      <p>
        Choose a CSV or paste rows below. Importing replaces the current batch and removes its cash
        limits.
      </p>
      <button className="link" onClick={() => download('looplane-example.csv', asCSV(sample))}>
        <Download size={15} />
        Download example CSV
      </button>
      <label className="drop">
        <FileSpreadsheet size={21} />
        Choose CSV file
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={async (e) => {
            const file = e.target.files?.[0]
            if (!file) return
            if (file.size > 65536) {
              preview('')
              setError('Choose a file up to 64 KB.')
              return
            }
            try {
              preview(await file.text())
            } catch {
              preview('')
              setError('Could not open this file.')
            }
          }}
        />
      </label>
      <textarea
        aria-label="CSV data"
        placeholder={'id,from,to,amount\nINV-1,Palm Mart,Kora Foods,200'}
        value={text}
        onChange={(e) => preview(e.target.value)}
      />
      {error && <p role="alert">{error}</p>}
      {ready.length > 0 && (
        <div className="note">
          {ready.length} invoices · {partiesOf(ready).length} businesses · {fmt(grossOf(ready))} XLM
        </div>
      )}
      <footer>
        <button className="secondary" onClick={close}>
          Cancel
        </button>
        <button className="primary" disabled={!ready.length} onClick={() => save(ready)}>
          Replace batch
        </button>
      </footer>
    </Dialog>
  )
}
function LimitEditor({
  batch,
  close,
  save,
}: {
  batch: Batch
  close: () => void
  save: (caps: Caps) => void
}) {
  const { rows, caps } = batch
  const names = partiesOf(rows)
  const [draft, setDraft] = useState(() => names.map((n) => (hasCap(caps, n) ? decimal(caps[n]) : '')))
  const { selection, error, limits } = useMemo(() => {
    try {
      const limits: Caps = Object.fromEntries(
        names.flatMap((name, i) => (draft[i].trim() ? [[name, parseAmount(draft[i], true)]] : [])),
      )
      return { selection: plan(rows, limits), limits, error: '' }
    } catch (e) {
      return { error: errorText(e) }
    }
  }, [draft, rows])
  return (
    <Dialog title="Cash limits" close={close}>
      <p>
        Set the most each business can pay after netting. Looplane selects the highest total value of
        whole invoices that fits every limit.
      </p>
      <div className="inline-actions">
        <button className="secondary small-btn" onClick={() => setDraft(names.map(() => '0'))}>
          Set all to zero
        </button>
        <button className="link" onClick={() => setDraft(names.map(() => ''))}>
          Clear limits
        </button>
      </div>
      {names.map((name, i) => (
        <label key={name} className="cap-row">
          <Shop name={name} index={i} />
          <span>{name}</span>
          <input
            aria-label={name + ' cash limit'}
            value={draft[i]}
            placeholder="No limit"
            inputMode="decimal"
            onChange={(e) => setDraft(draft.map((s, j) => (i === j ? e.target.value : s)))}
          />{' '}
          XLM
        </label>
      ))}
      {selection ? (
        <div className="note">
          <b>
            {selection.included.length} of {rows.length} invoices · {fmt(selection.gross)} XLM
          </b>
          <br />
          {fmt(selection.moved)} XLM to transfer · {selection.deferred.length} deferred
        </div>
      ) : (
        <p role="alert">{error}</p>
      )}
      <footer>
        <button className="secondary" onClick={close}>
          Cancel
        </button>
        <button className="primary" disabled={!limits} onClick={() => limits && save(limits)}>
          Apply limits
        </button>
      </footer>
    </Dialog>
  )
}

function Ledger({
  p,
  rows,
  edit,
  inspect,
}: {
  p: Plan
  rows: Invoice[]
  edit: (r: Invoice) => void
  inspect: (name: string) => void
}) {
  const [positions, tab] = useState(false)
  const [query, setQuery] = useState('')
  const [search, showSearch] = useState(false)
  const match = (v: string) => v.toLowerCase().includes(query.trim().toLowerCase())
  const shown = rows.filter((r) => [r.id, r.from, r.to].some(match))
  const names = p.parties.filter(match)
  return (
    <section className="card ledger">
      <div className="table-head">
        <div className="tabs">
          <button className={!positions ? 'current' : ''} onClick={() => tab(false)}>
            Invoices <span>{rows.length}</span>
          </button>
          <button className={positions ? 'current' : ''} onClick={() => tab(true)}>
            Net positions <span>{p.parties.length}</span>
          </button>
        </div>
        {search && (
          <input
            aria-label="Search"
            autoFocus
            placeholder="Search…"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        <button
          className="icon"
          aria-label="Search ledger"
          title="Search ledger"
          onClick={() => {
            showSearch(!search)
            setQuery('')
          }}
        >
          {search ? <X size={17} /> : <Search size={18} />}
        </button>
        <button
          aria-label="Export CSV"
          className="icon"
          title="Export CSV"
          disabled={positions ? !names.length : !shown.length}
          onClick={() => {
            if (positions)
              download(
                'positions.csv',
                [
                  'business,incoming,outgoing,net',
                  ...names.map((n) => {
                    const i = p.parties.indexOf(n)
                    return [
                      '"' + n + '"',
                      decimal(p.incoming[i]),
                      decimal(p.outgoing[i]),
                      decimal(p.net[i]),
                    ].join(',')
                  }),
                ].join('\n'),
              )
            else download('invoices.csv', asCSV(shown))
          }}
        >
          <Download size={18} />
        </button>
      </div>
      <div className="scroll-table">
        {!positions ? (
          <table className="invoice-table">
            <thead>
              <tr>
                <th>Invoice ID</th>
                <th>Payer</th>
                <th aria-label="Direction" />
                <th>Recipient</th>
                <th className="right">Amount</th>
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} onClick={() => edit(r)}>
                  <td className="mono">{r.id}</td>
                  <td>
                    <div className="cell">
                      <Shop name={r.from} />
                      {r.from}
                    </div>
                  </td>
                  <td>
                    <ArrowRight size={16} />
                  </td>
                  <td>
                    <div className="cell">
                      <Shop name={r.to} />
                      {r.to}
                    </div>
                  </td>
                  <td className="right">
                    {fmt(r.amount)} <span className="unit">XLM</span>
                  </td>
                  <td>
                    {p.included.includes(r) ? (
                      <span className="tag">Included</span>
                    ) : (
                      <span className="tag amber">Deferred</span>
                    )}
                  </td>
                  <td>
                    <button className="icon" aria-label={'Edit ' + r.id}>
                      <Pencil size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="positions-table">
            <thead>
              <tr>
                <th>Business</th>
                <th>Receivables</th>
                <th>Payables</th>
                <th>Net position</th>
                <th aria-label="Details" />
              </tr>
            </thead>
            <tbody>
              {names.map((name) => {
                const i = p.parties.indexOf(name)
                return (
                  <tr key={name} onClick={() => inspect(name)}>
                    <td>
                      <div className="cell">
                        <Shop name={name} index={i} />
                        {name}
                      </div>
                    </td>
                    <td>{fmt(p.incoming[i])} XLM</td>
                    <td>{fmt(p.outgoing[i])} XLM</td>
                    <td className={p.net[i] > 0 ? 'green' : ''}>{netLabel(p.net[i])}</td>
                    <td>
                      <button className="icon" aria-label={'Inspect ' + name}>
                        <ChevronRight size={17} />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      {!(positions ? names.length : shown.length) && (
        <div className="no-result">
          {query
            ? 'No matches in this view.'
            : positions
              ? 'No businesses in the current plan.'
              : 'Add an invoice or import a CSV to begin.'}
        </div>
      )}
    </section>
  )
}
function netLabel(n: number) {
  return n === 0 ? 'Balanced' : (n > 0 ? 'Receives ' : 'Pays ') + fmt(Math.abs(n)) + ' XLM'
}

export function Workspace({
  batch,
  update,
  start,
}: {
  batch: Batch
  update: (b: Batch) => void
  start: (rows: Invoice[], mode: 'auto' | 'group') => Promise<void>
}) {
  const [modal, show] = useState<Modal>(null)
  const [edit, setEdit] = useState<Invoice>()
  const [detail, inspect] = useState('')
  const menu = useMenu()
  const close = () => show(null)
  const { rows, caps } = batch
  const p = useMemo(() => plan(rows, caps), [batch])
  const demo = JSON.stringify(rows) === JSON.stringify(sample)
  const limited = Object.keys(caps).length > 0
  const select = (name: string) => {
    inspect(name)
    show('detail')
  }
  const i = p.parties.indexOf(detail)
  const replace = (rows: Invoice[]) => {
    update({ rows, caps: {} })
    close()
  }
  return (
    <>
      <div className="titlebar">
        <div>
          <div className="name-line">
            <h1>Clearing room</h1>
            <div className="relative">
              <button className="batch-btn" onClick={menu.toggle} aria-expanded={menu.open}>
                {demo ? 'Demo batch' : 'My batch'}
                <ChevronDown size={14} />
              </button>
              {menu.open && (
                <div className="menu">
                  <button onClick={() => show('reset')}>
                    <RotateCcw size={15} />
                    Restore demo
                  </button>
                  <button onClick={() => show('empty')}>
                    <FilePlus2 size={15} />
                    Start empty batch
                  </button>
                </div>
              )}
            </div>
          </div>
          <p>Offset invoices and settle the difference on Stellar.</p>
        </div>
        <div className="actions">
          <button className="secondary" onClick={() => show('import')}>
            <Upload size={17} />
            Import CSV
          </button>
          <button className="primary" onClick={() => show('new')}>
            <Plus size={18} />
            Add invoice
          </button>
        </div>
      </div>
      <div className="primary-grid">
        <NetworkView p={p} onSelect={select} />
        <Preview p={p} caps={caps} modal={show} />
      </div>
      {limited && (
        <div className="banner">
          <SlidersHorizontal size={18} />
          <span>
            <b>
              {p.included.length} of {rows.length} invoices fit your cash limits.
            </b>{' '}
            {p.deferred.length > 0 && fmt(grossOf(p.deferred)) + ' XLM deferred.'}
          </span>
          <button className="link" onClick={() => update({ rows, caps: {} })}>
            Clear limits
          </button>
        </div>
      )}
      <Ledger
        p={p}
        rows={rows}
        edit={(r) => {
          setEdit(r)
          show('edit')
        }}
        inspect={select}
      />
      {(modal === 'edit' || modal === 'new') && (
        <Editor
          rows={rows}
          edit={modal === 'edit' ? edit : undefined}
          close={close}
          save={(next) => {
            update({
              rows: next,
              caps: Object.fromEntries(
                Object.entries(caps).filter(([n]) => partiesOf(next).includes(n)),
              ),
            })
            close()
          }}
        />
      )}
      {modal === 'import' && <Importer close={close} save={replace} />}
      {modal === 'limits' && (
        <LimitEditor
          batch={batch}
          close={close}
          save={(next) => {
            update({ rows, caps: next })
            close()
          }}
        />
      )}
      {modal === 'review' && <Review p={p} close={close} start={start} />}
      {modal === 'detail' && (
        <Dialog close={close} title={detail}>
          <div className="highlight">
            <Shop name={detail} index={i} />
            {netLabel(p.net[i])}
          </div>
          <dl>
            <div>
              <dt>Receivables</dt>
              <dd>{fmt(p.incoming[i])} XLM</dd>
            </div>
            <div>
              <dt>Payables</dt>
              <dd>{fmt(p.outgoing[i])} XLM</dd>
            </div>
            <div>
              <dt>Cash limit</dt>
              <dd>{hasCap(caps, detail) ? fmt(caps[detail]) + ' XLM' : 'No limit'}</dd>
            </div>
          </dl>
          <h3>Included invoices</h3>
          {p.included
            .filter((r) => r.from === detail || r.to === detail)
            .map((r) => (
              <div key={r.id} className="line-item">
                <span className="mono">{r.id}</span>
                <span>{r.from === detail ? r.to : r.from}</span>
                <b>
                  {r.from === detail ? '−' : '+'}
                  {fmt(r.amount)} XLM
                </b>
              </div>
            ))}
          <footer>
            <button className="secondary" onClick={() => show('limits')}>
              Edit limits
            </button>
            <button className="primary" onClick={close}>
              Done
            </button>
          </footer>
        </Dialog>
      )}
      {modal === 'explain' && (
        <Dialog close={close} title="How netting works">
          <p>
            For each business, subtract what it owes from what it’s owed. Only businesses with a negative
            balance need to send XLM.
          </p>
          <div className="note">
            {fmt(p.gross)} XLM in invoices − {fmt(p.offset)} XLM offset ={' '}
            <b>{fmt(p.moved)} XLM to transfer</b>
          </div>
          <p>
            “Less” compares transfer volume with paying every included invoice separately. Every business
            keeps the same net balance change. The sponsor covers network fees separately.
          </p>
          <button className="secondary" onClick={() => show('limits')}>
            Try cash limits
            <ArrowRight size={16} />
          </button>
        </Dialog>
      )}
      {(modal === 'empty' || modal === 'reset') && (
        <Dialog title={modal === 'empty' ? 'Start an empty batch?' : 'Restore the demo?'} close={close}>
          <p>
            This replaces the current invoices and clears cash limits. Your receipts will stay in this
            browser.
          </p>
          <footer>
            <button className="secondary" onClick={close}>
              Cancel
            </button>
            <button className="primary" onClick={() => replace(modal === 'empty' ? [] : sample)}>
              {modal === 'empty' ? 'Start empty' : 'Restore demo'}
            </button>
          </footer>
        </Dialog>
      )}
    </>
  )
}
