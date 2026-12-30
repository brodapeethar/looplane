import assert from 'node:assert/strict'
import test from 'node:test'
import { Address, Keypair, inspectAuthEntry, nativeToScVal, xdr } from '@stellar/stellar-sdk'
import { balancesDue, checkAuthorizations, signBatch } from './plan.js'
import { nativeToken } from './network.js'

const parties = [Keypair.random(), Keypair.random()]
const addresses = parties.map((k) => k.publicKey())
const row = { id: 'ef'.repeat(32), amount: '1', debtor: 0, creditor: 1 }
const { net } = balancesDue({ parties: addresses, invoices: [row] })

test('rejects ambiguous amounts, duplicate IDs and self-payments before calling the network', () => {
  for (const amount of ['0', '-1', '1.2', '1e3', '10000000001']) {
    assert.throws(() => balancesDue({ parties: addresses, invoices: [{ ...row, amount }] }))
  }
  assert.throws(() => balancesDue({ parties: addresses, invoices: [row, row] }))
  assert.throws(() => balancesDue({ parties: addresses, invoices: [{ ...row, debtor: 1 }] }))
  assert.equal(
    balancesDue({ parties: addresses, invoices: [row, { ...row, debtor: 1, creditor: 0 }] }).moved,
    0n,
  )
})

const root = new xdr.InvokeContractArgs({
  contractAddress: Address.contract(new Uint8Array(32)).toScAddress(),
  functionName: 'clear',
  args: [],
})

function invocation(call: xdr.InvokeContractArgs, children: xdr.SorobanAuthorizedInvocation[] = []) {
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
    subInvocations: children,
  })
}

function auth(amount = 1n, token = nativeToken, to = addresses[1]) {
  const transfer = new xdr.InvokeContractArgs({
    contractAddress: new Address(token).toScAddress(),
    functionName: 'transfer',
    args: [
      new Address(addresses[0]).toScVal(),
      new Address(to).toScVal(),
      nativeToScVal(amount, { type: 'i128' }),
    ],
  })
  return addresses.map(
    (address, i) =>
      new xdr.SorobanAuthorizationEntry({
        rootInvocation: invocation(root, i ? [] : [invocation(transfer)]),
        credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(
          new xdr.SorobanAddressCredentials({
            address: new Address(address).toScAddress(),
            nonce: 1n,
            signatureExpirationLedger: 0,
            signature: xdr.ScVal.scvVoid(),
          }),
        ),
      }),
  )
}

test('signs both simulated entries even when returned in reverse order', async () => {
  const entries = await signBatch(auth().reverse(), root, parties, net, 50)
  assert.deepEqual(
    entries.map((e) => inspectAuthEntry(e).signed),
    [true, true],
  )
})

test('rejects wrong amount, token, recipient, duplicate signer or missing creditor consent', () => {
  const correct = auth()
  for (const entries of [
    auth(2n),
    auth(1n, Address.contract(new Uint8Array(32)).toString()),
    auth(1n, nativeToken, addresses[0]),
    [correct[0], correct[0]],
    [correct[0]],
  ]) {
    assert.throws(() => checkAuthorizations(entries, root, addresses, net))
  }
})
