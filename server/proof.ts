import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { plan, sample, fmt } from '../shared/batch.ts'
import { payload } from '../shared/session.ts'
import { server, network, nativeToken } from '../stellar/network.ts'
import deployment from '../stellar/deployment.json' with { type: 'json' }
import full from '../stellar/example.json' with { type: 'json' }
import zero from '../stellar/zero.json' with { type: 'json' }
import { verify } from './verify.ts'

// Read-only verification. No local wallet or sponsor is needed.
assert.equal(deployment.network, network)
assert.equal(deployment.token, nativeToken)
const wasm = await readFile(new URL('../contract/artifacts/looplane.wasm', import.meta.url))
assert.equal(createHash('sha256').update(wasm).digest('hex'), deployment.wasmSha256)
const deployed = await server.getContractWasmByContractId(deployment.contractId)
assert.ok(wasm.equals(deployed), 'On-chain contract code differs from the packaged Wasm.')
console.log('✓ Testnet code matches packaged Wasm', deployment.contractId)
for (const [rows, receipt] of [
  [sample, full],
  [sample.slice(0, 4), zero],
] as const) {
  const input = await payload(rows)
  const expected = plan(rows)
  assert.deepEqual(receipt.input, input)
  assert.equal(receipt.contractId, deployment.contractId)
  const confirmed = await verify(receipt.hash, input, receipt.addresses, deployment.contractId)
  assert.equal(receipt.ledger, confirmed.ledger)
  assert.equal(receipt.createdAt, confirmed.createdAt)
  assert.equal(receipt.moved, String(expected.moved))
  assert.deepEqual(
    receipt.after.map((n, i) => BigInt(n) - BigInt(receipt.before[i])),
    expected.net.map(BigInt),
  )
  console.log(
    '✓ Horizon confirms ' +
      rows.length +
      ' invoices on ledger ' +
      confirmed.ledger +
      ' · ' +
      fmt(expected.gross) +
      ' XLM gross · ' +
      fmt(expected.moved) +
      ' XLM net',
  )
  console.log('https://horizon-testnet.stellar.org/transactions/' + receipt.hash)
}
console.log(
  'The saved balance deltas match the plan. Historical balances and display names are not attested by this check.',
)
