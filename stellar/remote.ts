import {
  buildAuthorizationEntryPreimage,
  hash,
  inspectAuthEntry,
  Keypair,
  xdr,
} from '@stellar/stellar-sdk/base'
import type { SignatureRequest } from './browser.js'
import { checkAuthorizations, network } from './plan.js'

export interface RemoteSigners {
  addresses: string[]
  sign: (req: SignatureRequest) => Promise<string[]>
}

// Match each signature to the original RPC authorization, including its nonce,
// network, expiration and full invocation tree. Verify before paying a fee.
export function verifySignature(
  unsigned: xdr.SorobanAuthorizationEntry,
  encoded: string,
  expiry: number,
) {
  if (typeof encoded !== 'string' || encoded.length > 32_768)
    throw new Error('Invalid authorization size.')
  const signed = xdr.SorobanAuthorizationEntry.fromXdr(encoded, 'base64')
  const info = inspectAuthEntry(signed)
  const expected = inspectAuthEntry(unsigned)
  const signatures = info.signers[0]?.signatures
  const payload = buildAuthorizationEntryPreimage(unsigned, expiry, network)
  if (
    info.credentialType !== 'addressV2' ||
    !info.address ||
    info.address !== expected.address ||
    info.nonce !== expected.nonce ||
    info.signatureExpirationLedger !== expiry ||
    !info.invocation.equals(expected.invocation) ||
    signatures?.length !== 1 ||
    signatures[0].publicKey !== info.address ||
    !Keypair.fromPublicKey(info.address).verify(hash(payload.toXdr()), signatures[0].signature)
  ) {
    throw new Error('Invalid participant signature or changed authorization.')
  }
  return signed
}

export async function requestSignatures(
  remote: RemoteSigners,
  unsigned: xdr.SorobanAuthorizationEntry[],
  root: xdr.InvokeContractArgs,
  net: bigint[],
  contractId: string,
  deadline: number,
  validUntilLedger: number,
) {
  const order = checkAuthorizations(unsigned, root, remote.addresses, net)
  const auth = remote.addresses.map((_, i) => unsigned[order.indexOf(i)].toXdr('base64'))
  const responses = await remote.sign({ auth, contractId, deadline, validUntilLedger })
  if (responses.length !== unsigned.length) throw new Error('Missing signatures.')
  return unsigned.map((entry, i) => verifySignature(entry, responses[order[i]], validUntilLedger))
}

export function verifyResponse(request: SignatureRequest, index: number, encoded: string) {
  const original = xdr.SorobanAuthorizationEntry.fromXdr(request.auth[index], 'base64')
  return verifySignature(original, encoded, request.validUntilLedger)
}
