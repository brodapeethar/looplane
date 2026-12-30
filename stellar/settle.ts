import { hex } from '../shared/session.ts'
import { Keypair, Operation, rpc, scValToNative, xdr } from '@stellar/stellar-sdk'
import { nativeToken, network, newSponsor, server, submit, transaction } from './network.js'
import { balancesDue, clearOperation, signBatch, type SettlementInput } from './plan.js'
import { requestSignatures, type RemoteSigners } from './remote.js'
import deployment from './deployment.json' with { type: 'json' }

const { contractId } = deployment

// One ledger read per snapshot. RPC responses need not preserve request order.
async function balances(keys: Keypair[]) {
  const lookup = keys.map((key) =>
    xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: key.xdrPublicKey() })),
  )
  const { entries } = await server.getLedgerEntries(...lookup)
  return lookup.map((k) => {
    const entry = entries.find((e) => k.equals(e.key))
    if (entry?.val.type !== 'account') throw new Error('Missing participant account.')
    return entry.val.account.balance.toString()
  })
}

function startingBalance(net: bigint) {
  // Only two XLM for reserve/headroom plus the actual net debit, no gross prefunding.
  const stroops = 20_000_000n + (net < 0n ? -net : 0n)
  return `${stroops / 10_000_000n}.${String(stroops % 10_000_000n).padStart(7, '0')}`
}

/**
 * In group mode the coordinator gets public keys and signed XDR only. For the one-click
 * demo it generates disposable keys in memory for every participant.
 */
export async function settle(
  input: SettlementInput,
  progress: (s: string) => void,
  remote?: RemoteSigners,
) {
  const { net, moved } = balancesDue(input)
  const parties = remote
    ? remote.addresses.map((a) => Keypair.fromPublicKey(a))
    : input.parties.map(() => Keypair.random())
  const addresses = parties.map((key) => key.publicKey())
  if (addresses.length !== net.length || new Set(addresses).size !== net.length) {
    throw new Error('Expected one distinct account per participant.')
  }
  progress('Checking the deployed contract')
  const wasm = await server.getContractWasmByContractId(contractId)
  if (
    network !== deployment.network ||
    nativeToken !== deployment.token ||
    hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(wasm)))) !==
      deployment.wasmSha256
  ) {
    throw new Error('Contract or testnet configuration mismatch.')
  }

  progress('Funding a fee sponsor via Friendbot')
  const sponsor = await newSponsor()
  progress(`Creating ${parties.length} temporary accounts`)
  const funding = await transaction(sponsor)
  addresses.forEach((destination, i) =>
    funding.addOperation(
      Operation.createAccount({
        destination,
        startingBalance: startingBalance(net[i]),
      }),
    ),
  )
  const setup = await submit(funding.build(), sponsor)
  // RPC returns UNIX times as decimal strings on some nodes despite SDK typings.
  const deadline = Number(setup.createdAt) + 300

  progress('Simulating the clearing transaction')
  const before = await balances(parties)
  const draft = (await transaction(sponsor))
    .addOperation(clearOperation(contractId, addresses, input.invoices, deadline))
    .build()
  const op = draft.operations[0]
  if (op.type !== 'invokeHostFunction' || op.func.type !== 'hostFunctionTypeInvokeContract') {
    throw new Error('Expected a contract invocation.')
  }
  const sim = await server.simulateTransaction(draft)
  if (rpc.Api.isSimulationError(sim))
    throw new Error(`Testnet simulation failed. ${sim.error.slice(0, 160)}`)
  if (!sim.result || scValToNative(sim.result.retval) !== moved)
    throw new Error('Simulation differs from plan.')

  progress(
    remote ? 'Waiting for participant signatures' : `Signing with ${parties.length} temporary keys`,
  )
  const expiry = Number(sim.latestLedger) + 90
  const auth = remote
    ? await requestSignatures(
        remote,
        sim.result.auth,
        op.func.invokeContract,
        net,
        contractId,
        deadline,
        expiry,
      )
    : await signBatch(sim.result.auth, op.func.invokeContract, parties, net, expiry)
  const signed = rpc
    .assembleTransaction(draft, sim)
    .clearOperations()
    .addOperation(Operation.invokeHostFunction({ func: op.func, auth }))
    .build()

  progress('Submitting the atomic settlement')
  const result = await submit(signed, sponsor)
  progress('Verifying balances against the ledger')
  const after = await balances(parties)
  if (
    !result.returnValue ||
    scValToNative(result.returnValue) !== moved ||
    net.some((amount, i) => BigInt(after[i]) - BigInt(before[i]) !== amount)
  ) {
    throw new Error(`Transaction confirmed but balances do not match. Inspect ${result.txHash}`)
  }
  return {
    contractId,
    hash: result.txHash,
    ledger: result.ledger,
    addresses,
    moved: moved.toString(),
    deadline,
    fee: result.resultXdr.feeCharged.toString(),
    createdAt: Number(result.createdAt),
    sponsor: sponsor.publicKey(),
    setupHash: setup.txHash,
    before,
    after,
    signatures: auth.length,
  }
}
