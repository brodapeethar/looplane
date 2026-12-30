import assert from 'node:assert/strict'
import test from 'node:test'
import { optimize } from '../shared/optimizer.js'

const invoice = (debtor: number, creditor: number, amount: number) => ({ debtor, creditor, amount })

test('net caps allow a cycle with no cash and defer the extra leg', () => {
  const bills = [invoice(0, 1, 100), invoice(1, 2, 100), invoice(2, 0, 100), invoice(0, 2, 20)]
  assert.deepEqual(optimize(bills, [0, 0, 0]), [0, 1, 2])
  assert.deepEqual(optimize(bills, [20, 0, 0]), [0, 1, 2, 3])
  assert.deepEqual(optimize(bills, [Infinity, Infinity, Infinity]), [0, 1, 2, 3])
})

test('chooses the highest gross, then most invoices, then lowest amount moved', () => {
  assert.deepEqual(optimize([invoice(0, 1, 9), invoice(0, 1, 5), invoice(0, 1, 5)], [10, 0]), [1, 2])
  assert.deepEqual(optimize([invoice(0, 1, 10), invoice(0, 1, 5), invoice(0, 1, 5)], [10, 0]), [1, 2])
  assert.deepEqual(optimize([invoice(0, 1, 1), invoice(0, 2, 1), invoice(2, 0, 1)], [0, 0, 1]), [1, 2])
})

test('handles empty, unpayable and maximum-size batches with exact stroop arithmetic', () => {
  assert.deepEqual(optimize([], []), [])
  assert.deepEqual(optimize([invoice(0, 1, 1)], [0, 100]), [])
  const bills = Array.from({ length: 24 }, () => invoice(0, 7, 10_000_000_000))
  const caps = [79_999_999_999, 0, 0, 0, 0, 0, 0, 0]
  assert.deepEqual(optimize(bills, caps), [0, 1, 2, 3, 4, 5, 6])
  assert.throws(() => optimize([...bills, invoice(1, 2, 1)], caps), RangeError)
})

test('agrees with exhaustive enumeration on 200 seeded networks', () => {
  let seed = 4201
  function draw(n: number) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return Math.floor((seed / 2 ** 32) * n)
  }
  for (let round = 0; round < 200; round++) {
    const parties = 2 + draw(7)
    const caps = Array.from({ length: parties }, () => (draw(8) === 0 ? Infinity : draw(8)))
    const rows = Array.from({ length: 1 + draw(11) }, () => {
      const from = draw(parties)
      return invoice(from, (from + 1 + draw(parties - 1)) % parties, 1 + draw(9))
    })
    // For these tiny examples, encode the objective tuple as a single rank.
    // Count is at most 11, and moved is at most 99.
    function rank(indices: number[]) {
      const balances = caps.map(() => 0)
      let gross = 0
      for (const i of indices) {
        const { debtor, creditor, amount } = rows[i]
        balances[debtor] -= amount
        balances[creditor] += amount
        gross += amount
      }
      if (balances.some((v, i) => -v > caps[i])) return -1
      const received = balances.reduce((a, x) => a + Math.max(0, x), 0)
      return gross * 1200 + indices.length * 100 - received
    }
    let best = 0
    for (let mask = 1; mask < 1 << rows.length; mask++) {
      const chosen = rows.map((_, i) => i).filter((i) => mask & (1 << i))
      best = Math.max(best, rank(chosen))
    }
    const actual = optimize(rows, caps)
    assert.equal(rank(actual), best, 'network ' + round)
    assert.deepEqual(
      actual,
      [...new Set(actual)].sort((a, b) => a - b),
    )
    assert.deepEqual(actual, optimize(rows, caps))
  }
})
