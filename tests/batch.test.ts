import assert from 'node:assert/strict'
import test from 'node:test'
import { decimal, fmt, parseAmount, plan, sample, shops, UNIT, validate } from '../shared/batch.ts'
import { payload } from '../shared/session.ts'
import { asCSV, parseCSV } from '../src/csv.ts'
import full from '../stellar/example.json' with { type: 'json' }
import zero from '../stellar/zero.json' with { type: 'json' }

const allZero = Object.fromEntries(shops.map((name) => [name, 0]))

test('CSV through signing payload reproduces both recorded Testnet batches', async () => {
  const rows = parseCSV(asCSV(sample))
  assert.deepEqual(rows, sample)
  for (const [result, receipt] of [
    [plan(rows), full],
    [plan(rows, allZero), zero],
  ] as const) {
    // Includes the exact invoice digests, participant ordering and stroop strings.
    assert.deepEqual(await payload(result.included), receipt.input)
    assert.equal(String(result.moved), receipt.moved)
    const delta = receipt.after.map((balance, i) => BigInt(balance) - BigInt(receipt.before[i]))
    assert.deepEqual(result.net.map(BigInt), delta)
  }
})

test('the full plan directs three payments in contract order and offsets 87.5% by value', () => {
  const result = plan(sample)
  assert.deepEqual(result.deferred, [])
  assert.deepEqual(
    result.net,
    [-200, 100, 200, -100].map((x) => x * UNIT),
  )
  assert.equal(result.gross, 2400 * UNIT)
  assert.equal(result.moved, 300 * UNIT)
  assert.equal(result.offset, 2100 * UNIT)
  assert.equal(result.percent, 87.5)
  assert.deepEqual(result.transfers, [
    { from: 'Kora Foods', to: 'Rise Bakery', amount: 100 * UNIT },
    { from: 'Kora Foods', to: 'Swift Haul', amount: 100 * UNIT },
    { from: 'Palm Mart', to: 'Swift Haul', amount: 100 * UNIT },
  ])
})

test('limits are on net spending and invoices are always kept or deferred whole', () => {
  const single = plan(sample, { 'Kora Foods': 0 })
  assert.deepEqual(
    single.deferred.map((row) => row.id),
    ['INV-1045'],
  )
  assert.equal(single.gross, 2200 * UNIT)
  assert.deepEqual(single.transfers, [{ from: 'Palm Mart', to: 'Rise Bakery', amount: 100 * UNIT }])
  const partial = plan(sample, { 'Kora Foods': 100 * UNIT })
  assert.deepEqual(
    partial.deferred.map((row) => row.id),
    ['INV-1046'],
  )
  assert.equal(partial.gross, 2300 * UNIT)
  const cycle = plan(sample, allZero)
  assert.deepEqual(cycle.included, sample.slice(0, 4))
  assert.deepEqual(cycle.deferred, sample.slice(4))
  assert.equal(cycle.gross, 2000 * UNIT)
  assert.equal(cycle.percent, 100)
  assert.deepEqual(cycle.transfers, [])
})

test('deferred participants drop out and remaining signing indices are rebuilt', async () => {
  const rows = [sample[0], sample[2]]
  const result = plan(rows, { 'Kora Foods': 0 })
  assert.deepEqual(result.parties, ['Swift Haul', 'Palm Mart'])
  assert.deepEqual((await payload(result.included)).invoices, [
    { ...full.input.invoices[2], debtor: 0, creditor: 1 },
  ])
  const blocked = plan(rows, allZero)
  assert.deepEqual(blocked.deferred, rows)
  assert.deepEqual(blocked.parties, [])
  assert.equal(blocked.percent, 0)
  assert.equal(blocked.moved, 0)
})

test('parsing and settlement preserve a one-stroop difference exactly', () => {
  assert.equal(parseAmount(' 0.0000001 '), 1)
  assert.equal(decimal(1), '0.0000001')
  assert.equal(fmt('10000000001'), '1,000.0000001')
  assert.equal(parseAmount('0', true), 0)
  assert.equal(parseAmount('8000', true), 8000 * UNIT)
  assert.throws(() => parseAmount('8000.0000001', true))
  for (const bad of ['0', '1e-7', '-2', '0.00000001', '1,000', '1000.0000001', 'Infinity', '1.', '']) {
    assert.throws(() => parseAmount(bad))
  }
  const rows = parseCSV('id,from,to,amount\n1,A,B,1000\n2,B,A,999.9999999')
  assert.deepEqual(plan(rows, { A: 1 }).transfers, [{ from: 'A', to: 'B', amount: 1 }])
  assert.deepEqual(plan(rows, { A: 0, B: 0 }).included, [])
})

test('quoted CSV, Unicode names and IDs round-trip through normalization', () => {
  const rows = parseCSV('\uFEFFID, From,To,Amount\r\n  inv-1 ,"Baker, Co",Ọlá Foods,5.1200000\r\n\r\n')
  assert.deepEqual(rows, [{ id: 'INV-1', from: 'Baker, Co', to: 'Ọlá Foods', amount: 51200000 }])
  assert.deepEqual(parseCSV(asCSV(rows)), rows)
})

test('rejects malformed CSV and inconsistent identities before planning', () => {
  const header = 'id,from,to,amount\n'
  const cases: [string, RegExp][] = [
    ['id,to,from,amount\n1,A,B,5', /header/],
    [header, /at least one/],
    [header + '1,A,B', /Row 2.*four columns/],
    [header + '1,A,B,3,9', /Row 2.*four columns/],
    [header + '1,A,B,3\n2,A,B,0', /Row 3/],
    [header + '1,"A,B,1', /Invalid CSV/],
    [header + 'invoice,A,B,5\nInvoice,C,D,5', /Duplicate ID/],
    [header + '1,A,A,1', /different businesses/],
    [header + '1,A,B,1\n2,b,A,2', /consistent capitalization/],
    [header + '1,=SUM(2),B,3', /business name/],
    [header + '1,A,B,3' + ' '.repeat(65536), /64 KB/],
  ]
  for (const [text, expected] of cases) assert.throws(() => parseCSV(text), expected)
})

test('batch limits hold even when callers bypass CSV', () => {
  const rows = Array.from({ length: 8 }, (_, i) => ({
    id: String(i),
    from: 'A',
    to: 'B',
    amount: 1000 * UNIT,
  }))
  assert.equal(validate(rows).length, 8)
  assert.throws(() => validate([...rows, { ...sample[0], amount: 1 }]), /8,000 XLM/)
  assert.throws(() => validate(rows.map((r, i) => ({ ...r, to: 'Shop ' + i }))), /8 businesses/)
  assert.throws(() => validate(Array(25).fill(rows[0])), /24 invoices/)
  for (const amount of [0, -1, 0.5, NaN, '1', 1000 * UNIT + 1]) {
    assert.throws(() => validate([{ ...rows[0], amount }]), /amount/)
  }
})
