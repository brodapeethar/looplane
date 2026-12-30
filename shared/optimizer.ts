type Obligation = { debtor: number; creditor: number; amount: number }

/**
 * Exact whole-invoice clearing for a validated batch (≤24 invoices, ≤8 parties).
 * Caps limit net outflows. Infinity leaves a participant unconstrained.
 * All finite amounts are integer stroops. Even the maximum possible sum of
 * 24 × 10^10 fits safely in a JS integer. Each bit represents one input index.
 *
 * Search starts with every invoice included. At each branch we either lock in
 * the next invoice or remove it. A feasible node needs no further search since
 * all amounts are positive. The worst case is exponential, with linear space.
 */
export function optimize(invoices: Obligation[], caps: number[]): number[] {
  if (invoices.length > 24) throw new RangeError('At most 24 invoices are supported')

  // Lock larger invoices first to find high-value feasible plans early.
  const order = invoices.map((invoice, index) => ({ ...invoice, index }))
  order.sort(
    (a, b) => b.amount - a.amount || a.debtor - b.debtor || a.creditor - b.creditor || a.index - b.index,
  )

  const net: number[] = caps.map(() => 0) // Positive means this party pays.
  const removable: number[] = caps.map(() => 0)
  let gross = 0
  for (const { debtor, creditor, amount } of invoices) {
    net[debtor] += amount
    net[creditor] -= amount
    removable[debtor] += amount
    gross += amount
  }

  let best = { gross: 0, count: 0, moved: 0, mask: 0 }

  function search(i: number, gross: number, count: number, mask: number) {
    if (gross < best.gross) return

    // Every over-cap party must drop at least the excess from its outgoing
    // invoices. Dropping incoming invoices can only increase its shortfall.
    // Each invoice has just one debtor, so these lower bounds can be added.
    let excess = 0
    let overCap = 0
    let moved = 0
    for (let p = 0; p < caps.length; p++) {
      if (net[p] > 0) moved += net[p]
      const gap = net[p] - caps[p]
      if (gap <= 0) continue
      if (gap > removable[p]) return
      excess += gap
      overCap++
    }

    const maxGross = gross - excess
    const maxCount = count - overCap
    if (maxGross < best.gross) return
    if (maxGross === best.gross) {
      if (maxCount < best.count) return
      // To tie on value only 'excess' may be dropped. Each stroop dropped
      // reduces total positive net outflows by at most one stroop.
      if (maxCount === best.count && moved - excess >= best.moved) return
    }

    if (!overCap) {
      best = { gross, count, moved, mask }
      return
    }

    const { debtor, creditor, amount } = order[i]
    removable[debtor] -= amount
    search(i + 1, gross, count, mask)

    // Among identical obligations, prefer earlier input rows. If this one
    // is dropped, dropping its remaining twins avoids equivalent subsets.
    let end = i
    while (end < order.length) {
      const row = order[end]
      if (row.debtor !== debtor || row.creditor !== creditor || row.amount !== amount) break
      mask &= ~(1 << row.index)
      end++
    }
    const removed = (end - i) * amount
    removable[debtor] -= removed - amount
    net[debtor] -= removed
    net[creditor] += removed
    search(end, gross - removed, count - (end - i), mask)
    net[creditor] -= removed
    net[debtor] += removed
    removable[debtor] += removed
  }

  search(0, gross, invoices.length, (1 << invoices.length) - 1)
  return invoices.flatMap((_, i) => (best.mask & (1 << i) ? [i] : []))
}
