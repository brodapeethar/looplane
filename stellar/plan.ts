import {
  Address,
  Asset,
  Keypair,
  Networks,
  Operation,
  authorizeEntry,
  inspectAuthEntry,
  nativeToScVal,
  scValToNative,
  type xdr,
} from '@stellar/stellar-sdk/base'

// Shared by the browser verifier and the Testnet-only coordinator.
export const network = Networks.TESTNET
export const nativeToken = Asset.native().contractId(network)

export interface SettlementInput {
  parties: string[]
  invoices: { id: string; debtor: number; creditor: number; amount: string }[]
}

export function balancesDue({ parties, invoices }: SettlementInput) {
  if (parties.length < 2 || parties.length > 8 || invoices.length < 1 || invoices.length > 24) {
    throw new Error('Batch must have 2–8 participants and 1–24 invoices.')
  }
  const net = parties.map(() => 0n)
  const ids = new Set<string>()
  const active = new Set<number>()
  const valid = (idx: number) => Number.isInteger(idx) && idx >= 0 && idx < parties.length
  for (const { id, amount, debtor, creditor } of invoices) {
    if (!/^[a-f0-9]{64}$/.test(id) || ids.has(`${debtor}/${id}`)) {
      throw new Error('Expected a distinct 32-byte invoice digest per debtor.')
    }
    if (
      !/^[1-9][0-9]{0,10}$/.test(amount) ||
      BigInt(amount) > 10_000_000_000n ||
      !valid(debtor) ||
      !valid(creditor) ||
      debtor === creditor
    ) {
      throw new Error('Invalid invoice amount or participant index.')
    }
    ids.add(`${debtor}/${id}`)
    active.add(debtor).add(creditor)
    net[debtor] -= BigInt(amount)
    net[creditor] += BigInt(amount)
  }
  if (active.size !== parties.length)
    throw new Error('Only include participants in the selected invoices.')
  const moved = net.reduce((sum, n) => (n > 0n ? sum + n : sum), 0n)
  if (moved > 99_000_000_000n) throw new Error('Net payment exceeds testnet funding limit.')
  return { net, moved }
}

// The Soroban struct encoding uses symbol keys. Only digests, addresses and
// invoice economics go on chain. Business names stay off chain.
export function clearOperation(
  contract: string,
  addresses: string[],
  invoices: SettlementInput['invoices'],
  deadline: number,
  auth: xdr.SorobanAuthorizationEntry[] = [],
) {
  return Operation.invokeContractFunction({
    contract,
    function: 'clear',
    auth,
    args: [
      nativeToScVal(addresses.map((a) => new Address(a))),
      nativeToScVal(
        invoices.map((row) => ({
          id: Uint8Array.from(row.id.match(/../g)!, (pair) => Number.parseInt(pair, 16)),
          debtor: row.debtor,
          creditor: row.creditor,
          amount: BigInt(row.amount),
        })),
        {
          type: {
            id: ['symbol', 'bytes'],
            debtor: ['symbol', 'u32'],
            creditor: ['symbol', 'u32'],
            amount: ['symbol', 'i128'],
          },
        },
      ),
      nativeToScVal(BigInt(deadline), { type: 'u64' }),
    ],
  })
}

/** Validate the RPC-provided authorization trees *before* asking any key to sign. */
export function checkAuthorizations(
  auth: xdr.SorobanAuthorizationEntry[],
  root: xdr.InvokeContractArgs,
  addresses: string[],
  net: bigint[],
) {
  const pending = new Set(addresses)
  if (pending.size !== net.length || addresses.length !== net.length) {
    throw new Error('Expected one distinct account per participant.')
  }
  const received = addresses.map(() => 0n)
  const signers = auth.map((entry) => {
    const { address, invocation, credentialType } = inspectAuthEntry(entry)
    if (
      credentialType !== 'addressV2' ||
      !address ||
      !pending.delete(address) ||
      invocation.function.type !== 'sorobanAuthorizedFunctionTypeContractFn' ||
      !invocation.function.contractFn.equals(root)
    ) {
      throw new Error('Unexpected signer or batch in contract authorization.')
    }
    const signer = addresses.indexOf(address)
    let outgoing = 0n
    for (const child of invocation.subInvocations) {
      if (
        child.subInvocations.length ||
        child.function.type !== 'sorobanAuthorizedFunctionTypeContractFn'
      ) {
        throw new Error('Unexpected nested authorization.')
      }
      const call = child.function.contractFn
      if (
        !call.contractAddress.equals(new Address(nativeToken).toScAddress()) ||
        call.functionName.toString() !== 'transfer' ||
        call.args.length !== 3
      ) {
        throw new Error('Only direct XLM transfers are permitted.')
      }
      const [from, to, amount] = call.args.map((arg) => scValToNative(arg))
      const recipient = addresses.indexOf(to)
      if (
        from !== address ||
        recipient === -1 ||
        net[recipient] <= 0n ||
        typeof amount !== 'bigint' ||
        amount <= 0n
      ) {
        throw new Error('Unexpected transfer in contract authorization.')
      }
      outgoing += amount
      received[recipient] += amount
    }
    if (outgoing !== (net[signer] < 0n ? -net[signer] : 0n)) throw new Error('Wrong net debit.')
    return signer
  })
  if (pending.size) throw new Error('Missing participant authorization.')
  if (net.some((v, i) => received[i] !== (v > 0n ? v : 0n))) throw new Error('Wrong net credit.')
  return signers
}

export async function signBatch(
  auth: xdr.SorobanAuthorizationEntry[],
  root: xdr.InvokeContractArgs,
  parties: Keypair[],
  net: bigint[],
  validUntilLedger: number,
) {
  const signers = checkAuthorizations(
    auth,
    root,
    parties.map((p) => p.publicKey()),
    net,
  )
  return Promise.all(
    auth.map((entry, i) => authorizeEntry(entry, parties[signers[i]], validUntilLedger, network)),
  )
}
