import { authorizeEntry, Keypair, xdr } from '@stellar/stellar-sdk/base'
import deployment from './deployment.json' with { type: 'json' }
import {
  balancesDue,
  checkAuthorizations,
  clearOperation,
  network,
  type SettlementInput,
} from './plan.js'

import type { RequestToSign as SignatureRequest } from '../shared/session.ts'
export type { SettlementInput, SignatureRequest }

/** One disposable identity per participant per room. The key never leaves this closure. */
export function createIdentity() {
  const key = Keypair.random()
  const address = key.publicKey()

  async function sign(req: SignatureRequest, input: SettlementInput, addresses: string[]) {
    const { net } = balancesDue(input)
    const now = Math.floor(Date.now() / 1000)
    if (
      req.contractId !== deployment.contractId ||
      !addresses.includes(address) ||
      req.auth.length !== addresses.length ||
      req.deadline <= now ||
      req.deadline > now + 600 ||
      !Number.isSafeInteger(req.deadline) ||
      !Number.isSafeInteger(req.validUntilLedger)
    ) {
      throw new Error('Invalid or expired Testnet signature request.')
    }

    // Rebuild the invocation from the reviewed invoice set, independent of the
    // coordinator's serialized request. Inspect every signer and nested payment.
    const op = clearOperation(deployment.contractId, addresses, input.invoices, req.deadline)
    if (op.body.type !== 'invokeHostFunction') throw new Error('Unexpected operation.')
    const host = op.body.value.hostFunction
    if (host.type !== 'hostFunctionTypeInvokeContract') throw new Error('Unexpected invocation.')
    const entries = req.auth.map((encoded) => xdr.SorobanAuthorizationEntry.fromXdr(encoded, 'base64'))
    const order = checkAuthorizations(entries, host.invokeContract, addresses, net)
    const mine = entries[order.indexOf(addresses.indexOf(address))]
    const signed = await authorizeEntry(mine, key, req.validUntilLedger, network)
    return signed.toXdr('base64')
  }
  return { address, sign }
}
