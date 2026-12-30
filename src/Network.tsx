import { useEffect, useRef, useState } from 'react'
import { Expand, Network as NetworkIcon, ArrowRight, Orbit, Route, CheckCircle2, X } from 'lucide-react'
import { fmt, shops, type Plan } from '../shared/batch'
import { Dialog } from './ui'

export function Shop({ name, index = 0 }: { name: string; index?: number }) {
  const n = shops.indexOf(name)
  if (n < 0)
    return (
      <span className={'initial i' + (index % 4)} aria-hidden>
        {name
          .split(/\s+/)
          .map((w) => w[0])
          .join('')
          .slice(0, 2)
          .toUpperCase()}
      </span>
    )
  return <span className={'shop shop' + n} aria-hidden />
}
interface Point {
  x: number
  y: number
}
function locations(n: number, w: number, h: number): Point[] {
  const wide = n === 4
  const dx = w < 460 ? Math.min(62, w * 0.18) : Math.max(80, w * 0.152)
  const y = h * 0.5 - 8
  const dy = h / 2 - (w < 460 ? 47 : 65)
  if (n === 2)
    return [
      { x: dx, y },
      { x: w - dx, y },
    ]
  return Array.from({ length: n }, (_, i) => {
    const t = (2 * Math.PI * i) / n + (n === 3 ? Math.PI / 6 : 0)
    return {
      x: Math.round(w / 2 - (w / 2 - dx) * Math.cos(t)),
      y: Math.round(y - (wide ? dy : dy * 0.98) * Math.sin(t)),
    }
  })
}
type RouteRow = { from: string; to: string; amount: number }
function routesOf(p: Plan, net: boolean) {
  if (net) return p.transfers
  const combined: RouteRow[] = []
  for (const r of p.included) {
    const match = combined.find((item) => item.from === r.from && item.to === r.to)
    if (match) match.amount += r.amount
    else combined.push({ ...r })
  }
  return combined
}
function linkPath(a: Point, b: Point, curve: number, margin: number) {
  const distance = Math.hypot(b.x - a.x, b.y - a.y)
  const mid = {
    x: (a.x + b.x) / 2 + ((b.y - a.y) * curve) / distance,
    y: (a.y + b.y) / 2 - ((b.x - a.x) * curve) / distance,
  }
  const offset = (v: Point) => {
    const angle = Math.atan2(mid.y - v.y, mid.x - v.x)
    const shift = Math.min(distance * 0.32, margin + (Math.sin(angle) > 0.3 ? 19 : 0))
    return { x: v.x + shift * Math.cos(angle), y: v.y + shift * Math.sin(angle) }
  }
  const start = offset(a),
    end = offset(b)
  const label = { x: (start.x + end.x + 2 * mid.x) / 4, y: (start.y + end.y + 2 * mid.y) / 4 }
  return {
    d: 'M' + start.x + ' ' + start.y + ' Q' + mid.x + ' ' + mid.y + ' ' + end.x + ' ' + end.y,
    label,
  }
}
function MapView({ p, net, onSelect }: { p: Plan; net: boolean; onSelect: (name: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [[w, h], resize] = useState([700, 335])
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      resize([entry.contentRect.width, entry.contentRect.height]),
    )
    if (ref.current) observer.observe(ref.current)
    return () => observer.disconnect()
  }, [p, net])
  const nodes = p.parties,
    routes = routesOf(p, net),
    small = w < 500
  const pos = locations(nodes.length, w, h)
  const [active, setActive] = useState('')
  // Switch to a list when labels would overlap or obscure opposing flows.
  const cross = routes.filter((r) => Math.abs(nodes.indexOf(r.from) - nodes.indexOf(r.to)) === 2)
  const dense =
    nodes.length > 4 ||
    routes.length > 6 ||
    (nodes.length === 4 && cross.length > 1) ||
    (nodes.length > 2 &&
      routes.some(
        (r) => fmt(r.amount).length > 7 || routes.some((q) => r.from === q.to && r.to === q.from),
      ))
  const empty = nodes.length === 0
  if (dense)
    return (
      <div className="dense-routes" aria-label="Payment routes">
        {routes.length ? (
          routes.map((r, i) => (
            <div className="dense-row" key={i}>
              <Shop name={r.from} />
              <span>{r.from}</span>
              <ArrowRight size={16} />
              <Shop name={r.to} />
              <span>{r.to}</span>
              <b>{fmt(r.amount)} XLM</b>
            </div>
          ))
        ) : (
          <p>All balances offset · No transfers needed</p>
        )}
      </div>
    )
  const paths = routes.map((r) => {
    const a = nodes.indexOf(r.from),
      b = nodes.indexOf(r.to)
    const perimeter = nodes.length > 2 && (Math.abs(a - b) === 1 || Math.abs(a - b) === nodes.length - 1)
    const reverse = routes.some((v) => v.from === r.to && v.to === r.from)
    const turn = perimeter ? ((a + 1) % nodes.length === b ? 1 : -1) : 0
    const curve = reverse ? (small ? 34 : 58) : turn * (small ? 48 : Math.min(w * 0.089, 78))
    return {
      ...linkPath(pos[a], pos[b], curve, small ? 36 : 51),
      ...r,
      dim: active && r.from !== active && r.to !== active,
    }
  })
  return (
    <div className="map" ref={ref} onMouseLeave={() => setActive('')}>
      {empty ? (
        <div className="map-empty">
          <Orbit size={44} />
          <b>No invoices to show</b>
          <small>Add an invoice or adjust your cash limits.</small>
        </div>
      ) : (
        <>
          <svg className="paths" width="100%" height="100%" aria-hidden>
            <defs>
              <marker
                id="arrow"
                markerWidth="8"
                markerHeight="8"
                refX="7"
                refY="4"
                orient="auto"
                markerUnits="userSpaceOnUse"
              >
                <path d="M0 0L8 4L0 8L2 4Z" fill="currentColor" />
              </marker>
            </defs>
            {paths.map(({ d, dim }, i) => (
              <g key={i} opacity={dim ? 0.13 : 1}>
                <path
                  d={d}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeDasharray="5 5"
                  markerEnd="url(#arrow)"
                />
                <circle className="spark" r="2.65" fill="white">
                  <animateMotion path={d} begin={-i * 0.93 + 's'} dur="4.2s" repeatCount="indefinite" />
                </circle>
              </g>
            ))}
          </svg>
          {paths.map(({ label, amount, from, to, dim }, i) => (
            <span
              key={i}
              className="amount"
              style={{ left: label.x, top: label.y, opacity: dim ? 0.15 : 1 }}
              title={from + ' → ' + to + ' · ' + fmt(amount) + ' XLM'}
            >
              <span className="sr-only">
                {from} pays {to}{' '}
              </span>
              {fmt(amount)} <em>XLM</em>
            </span>
          ))}
          {nodes.map((name, i) => (
            <button
              type="button"
              key={name}
              className="merchant"
              onFocus={() => setActive(name)}
              onBlur={() => setActive('')}
              onMouseEnter={() => setActive(name)}
              onMouseLeave={() => setActive('')}
              onClick={() => onSelect(name)}
              title={'View ' + name + ' balance'}
              aria-label={'View ' + name + ' balance'}
              style={{ left: pos[i].x, top: pos[i].y }}
            >
              <Shop name={name} index={i} />
              <span className="merchant-name">{name}</span>
            </button>
          ))}
          {!routes.length && (
            <div className="zero">
              <CheckCircle2 size={16} /> No transfers needed
            </div>
          )}
        </>
      )}
    </div>
  )
}

export function NetworkView({ p, onSelect }: { p: Plan; onSelect: (name: string) => void }) {
  const [net, setNet] = useState(false)
  const [big, setBig] = useState(false)
  const content = (
    <section className={'network ' + (net ? 'net' : '')} aria-label="Payment network">
      <div className="network-head">
        <h2>
          <NetworkIcon size={19} /> Payment flow
        </h2>
        <div className="switch">
          <button aria-pressed={!net} onClick={() => setNet(false)}>
            Invoices
          </button>
          <button aria-pressed={net} onClick={() => setNet(true)}>
            Net transfers
          </button>
        </div>
        <button
          className="icon fullscreen"
          onClick={() => setBig(!big)}
          aria-label={big ? 'Close full screen' : 'Expand network'}
        >
          {big ? <X size={18} /> : <Expand size={17} />}
        </button>
      </div>
      <MapView
        p={p}
        net={net}
        onSelect={(name) => {
          setBig(false)
          onSelect(name)
        }}
      />
      {big && (
        <div className="map-footer">
          <Route size={16} />
          {net
            ? 'Only the final transfers appear here.'
            : 'Arrows group invoices by payer and recipient.'}{' '}
          Select a business to inspect its balance.
        </div>
      )}
    </section>
  )
  return big ? (
    <Dialog title="Payment flow" close={() => setBig(false)} full>
      {content}
    </Dialog>
  ) : (
    content
  )
}
