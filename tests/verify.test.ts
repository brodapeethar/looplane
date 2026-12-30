import assert from 'node:assert/strict'
import test from 'node:test'
import { Account, Asset, Keypair, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk'
import { verify } from '../server/verify.js'
import { clearOperation } from '../stellar/plan.js'

// Build genuine XDR locally and stub Horizon only. No testnet access or funded keys needed.
const signer = Keypair.random()
const addresses = [signer.publicKey(), Keypair.random().publicKey()]
const contract = Asset.native().contractId(Networks.TESTNET)
const input = {
  parties: ['A', 'B'],
  invoices: [
    { id: '1a'.repeat(32), debtor: 0, creditor: 1, amount: '10000000000' },
    { id: '0f'.repeat(32), debtor: 1, creditor: 0, amount: '1' },
  ],
}
const createdAt = 1_798_000_000
const operation = clearOperation(contract, addresses, input.invoices, createdAt + 300)

function fixture(op = operation) {
  const tx = new TransactionBuilder(new Account(signer.publicKey(), '10'), {
    fee: '100',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(op)
    .setTimeout(0)
    .build()
  tx.sign(signer)
  return {
    hash: Buffer.from(tx.hash()).toString('hex'),
    successful: true,
    ledger: 999,
    created_at: new Date(createdAt * 1000).toISOString(),
    envelope_xdr: tx.toXDR(),
  }
}

test('verifies a testnet envelope and returns the ledger and Unix timestamp', async (t) => {
  const record = fixture()
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(url, 'https://horizon-testnet.stellar.org/transactions/' + record.hash)
    return Response.json(record)
  })
  assert.deepEqual(await verify(record.hash, input, addresses, contract), { ledger: 999, createdAt })
})

test('rejects invalid hashes before fetching and handles missing Horizon records', async (t) => {
  const network = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }))
  await assert.rejects(verify('../foo', input, addresses, contract), /Invalid transaction hash/)
  assert.equal(network.mock.callCount(), 0)
  await assert.rejects(verify(fixture().hash, input, addresses, contract), /not found/)
})

test('rejects failed transactions, mismatched hashes and substituted envelopes', async (t) => {
  const record = fixture()
  t.mock.method(globalThis, 'fetch', async () => Response.json(record))
  record.successful = false
  await assert.rejects(verify(record.hash, input, addresses, contract), /successful/)
  record.successful = true
  await assert.rejects(verify('d'.repeat(64), input, addresses, contract), /successful/)
  record.hash = 'd'.repeat(64)
  await assert.rejects(verify(record.hash, input, addresses, contract), /envelope/)
})

test('rejects other contracts, methods, operations and expired arguments', async (t) => {
  let record = fixture()
  t.mock.method(globalThis, 'fetch', async () => Response.json(record))
  const wrongContract = Asset.native().contractId(Networks.PUBLIC)
  await assert.rejects(verify(record.hash, input, addresses, wrongContract), /contract or method/)
  record = fixture(Operation.invokeContractFunction({ contract, function: 'token', args: [] }))
  await assert.rejects(verify(record.hash, input, addresses, contract), /contract or method/)
  record = fixture(Operation.payment({ destination: addresses[1], asset: Asset.native(), amount: '1' }))
  await assert.rejects(verify(record.hash, input, addresses, contract), /contract call/)
  record = fixture(clearOperation(contract, addresses, input.invoices, createdAt))
  await assert.rejects(verify(record.hash, input, addresses, contract), /deadline/)
})

test('compares participant order, length and every invoice field exactly', async (t) => {
  const { hash, ...record } = fixture()
  t.mock.method(globalThis, 'fetch', async () => Response.json({ hash, ...record }))
  await assert.rejects(verify(hash, input, [...addresses].reverse(), contract), /Participant/)
  await assert.rejects(verify(hash, { ...input, parties: ['A'] }, addresses, contract), /Participant/)
  const [a, b] = input.invoices
  for (const invoices of [
    [a],
    [b, a],
    [a, { ...b, id: 'ab'.repeat(32) }],
    [{ ...a, amount: '9999999999' }, b],
    [{ ...a, debtor: 1 }, b],
    [a, { ...b, creditor: 1 }],
  ]) {
    await assert.rejects(verify(hash, { ...input, invoices }, addresses, contract), /Invoices/)
  }
})
