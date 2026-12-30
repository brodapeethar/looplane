import {
  Address,
  Networks,
  Transaction,
  TransactionBuilder,
  scValToNative,
  type xdr,
} from '@stellar/stellar-sdk'
import type { SettlementInput } from '../stellar/plan.js'

function sameInvoice(row: xdr.ScVal, expected: SettlementInput['invoices'][number]) {
  // Soroban encodes struct fields as an ordered map with symbol keys. Decode
  // the ledger values directly, independently of our transaction builder.
  const fields = ['amount', 'creditor', 'debtor', 'id']
  if (
    row.type !== 'scvMap' ||
    row.map?.length !== fields.length ||
    row.map.some(({ key }, i) => key.type !== 'scvSymbol' || key.sym.toString() !== fields[i])
  ) {
    return false
  }
  const [amount, creditor, debtor, id] = row.map.map((field) => field.val)
  return (
    amount.type === 'scvI128' &&
    scValToNative(amount).toString() === expected.amount &&
    creditor.type === 'scvU32' &&
    creditor.u32 === expected.creditor &&
    debtor.type === 'scvU32' &&
    debtor.u32 === expected.debtor &&
    id.type === 'scvBytes' &&
    id.bytes.value.length === 32 &&
    Buffer.from(id.bytes.value).toString('hex') === expected.id
  )
}

/**
 * Trust Stellar Testnet Horizon for inclusion, result and ledger time. Recompute
 * the transaction hash on this network and compare the actual invocation with
 * the claimed batch. Only the ordered addresses are on-chain, not display names.
 * The caller must pin contractId to the server's trusted deployment.
 */
export async function verify(
  hash: string,
  input: SettlementInput,
  addresses: string[],
  contractId: string,
): Promise<{ ledger: number; createdAt: number }> {
  if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))
    throw new Error('Invalid transaction hash.')
  const response = await fetch('https://horizon-testnet.stellar.org/transactions/' + hash, {
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  })
  if (response.status === 404)
    throw new Error('Testnet transaction not found. Horizon may still be indexing it.')
  if (!response.ok) throw new Error('Stellar Testnet Horizon is unavailable. Try again later.')

  const record = (await response.json()) as {
    successful: boolean
    hash: string
    ledger: number
    created_at: string
    envelope_xdr: string
  }
  if (record.successful !== true || record.hash !== hash) {
    throw new Error('No successful Testnet transaction matches this hash.')
  }
  const createdAt = Date.parse(record.created_at) / 1000
  if (
    !Number.isSafeInteger(record.ledger) ||
    record.ledger < 1 ||
    !Number.isSafeInteger(createdAt) ||
    createdAt < 1
  )
    throw new Error('Invalid Horizon ledger metadata.')

  const tx = TransactionBuilder.fromXDR(record.envelope_xdr, Networks.TESTNET)
  if (!(tx instanceof Transaction) || Buffer.from(tx.hash()).toString('hex') !== hash) {
    throw new Error('Testnet envelope does not match the receipt hash.')
  }
  const op = tx.operations[0]
  if (
    tx.operations.length !== 1 ||
    op.type !== 'invokeHostFunction' ||
    op.func.type !== 'hostFunctionTypeInvokeContract'
  )
    throw new Error('Expected one contract call.')
  const call = op.func.invokeContract
  if (
    call.contractAddress.type !== 'scAddressTypeContract' ||
    Address.fromScAddress(call.contractAddress).toString() !== contractId ||
    call.functionName.toString() !== 'clear'
  )
    throw new Error('Unexpected contract or method.')

  const [parties, invoices, deadline] = call.args
  if (
    call.args.length !== 3 ||
    deadline.type !== 'scvU64' ||
    deadline.u64 <= BigInt(createdAt) ||
    deadline.u64 > BigInt(createdAt + 3600)
  ) {
    throw new Error('Unexpected clearing arguments or deadline.')
  }
  if (
    input.parties.length !== addresses.length ||
    parties.type !== 'scvVec' ||
    !parties.vec ||
    parties.vec.length !== addresses.length ||
    parties.vec.some(
      (v, i) => v.type !== 'scvAddress' || Address.fromScAddress(v.address).toString() !== addresses[i],
    )
  ) {
    throw new Error('Participant addresses do not match the settlement.')
  }
  if (
    invoices.type !== 'scvVec' ||
    !invoices.vec ||
    invoices.vec.length !== input.invoices.length ||
    invoices.vec.some((row, i) => !sameInvoice(row, input.invoices[i]))
  ) {
    throw new Error('Invoices do not match the settlement.')
  }
  return { ledger: record.ledger, createdAt }
}
