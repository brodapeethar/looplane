import { setTimeout as sleep } from 'node:timers/promises'
import { Keypair, TransactionBuilder, rpc, type Transaction } from '@stellar/stellar-sdk'

// Testnet is intentional. Never accept a passphrase, endpoint, or secret from the client.
import { network } from './plan.js'
export { network, nativeToken } from './plan.js'
export const server = new rpc.Server('https://soroban-testnet.stellar.org', { timeout: 20_000 })

export async function newSponsor() {
  if ((await server.getNetwork()).passphrase !== network) {
    throw new Error('Expected Stellar Testnet.')
  }
  const sponsor = Keypair.random()
  await server.requestAirdrop(sponsor.publicKey(), 'https://friendbot.stellar.org/')
  return sponsor
}

export async function transaction(sponsor: Keypair) {
  const account = await server.getAccount(sponsor.publicKey())
  return new TransactionBuilder(account, { fee: '1000', networkPassphrase: network }).setTimeout(300)
}

/** An interrupted POST can still reach consensus. Poll the original hash, never sign twice. */
export async function submit(tx: Transaction, sponsor: Keypair) {
  if (tx.networkPassphrase !== network) throw new Error('Mainnet signing disabled.')
  tx.sign(sponsor)
  const hash = Buffer.from(tx.hash()).toString('hex')
  const sent = await server.sendTransaction(tx).catch(() => null)
  if (sent?.status === 'ERROR' || sent?.status === 'TRY_AGAIN_LATER') {
    throw new Error(`Testnet rejected ${hash} (${sent.errorResult?.result.type ?? sent.status}).`)
  }

  const until = Date.now() + 45_000
  while (Date.now() < until) {
    await sleep(1200)
    const result = await server.getTransaction(hash).catch(() => null)
    if (result?.status === rpc.Api.GetTransactionStatus.SUCCESS) return result
    if (result?.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new Error(`Testnet transaction failed (${result.resultXdr.result.type}). Hash ${hash}`)
    }
  }
  throw new Error(`No confirmation yet. Check testnet transaction ${hash} before retrying.`)
}
