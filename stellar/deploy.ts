import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { Address, Operation, scValToNative, type xdr } from '@stellar/stellar-sdk'
import { nativeToken, network, newSponsor, server, submit, transaction } from './network.js'

const path = new URL('../contract/target/wasm32v1-none/release/looplane.wasm', import.meta.url)
const wasm = await readFile(path).catch((error) => {
  if (error.code !== 'ENOENT') throw error
  console.log('Using the packaged release WASM.')
  return readFile(new URL('../contract/artifacts/looplane.wasm', import.meta.url))
})
const wasmHash = createHash('sha256').update(wasm).digest()
const sponsor = await newSponsor()

async function execute(op: xdr.Operation) {
  const tx = (await transaction(sponsor)).addOperation(op).build()
  const receipt = await submit(await server.prepareTransaction(tx), sponsor)
  if (!receipt.returnValue) throw new Error(`Missing result for ${receipt.txHash}`)
  return { hash: receipt.txHash, ledger: receipt.ledger, value: scValToNative(receipt.returnValue) }
}

console.log('Uploading Looplane to Stellar Testnet…')
const upload = await execute(Operation.uploadContractWasm({ wasm }))
if (!wasmHash.equals(upload.value)) throw new Error('Uploaded WASM hash mismatch.')

console.log('Creating contract with native XLM…')
const deploy = await execute(
  Operation.createCustomContract({
    address: new Address(sponsor.publicKey()),
    wasmHash,
    constructorArgs: [new Address(nativeToken).toScVal()],
  }),
)
const contractId: string = deploy.value
const remote = await server.getContractWasmByContractId(contractId)
if (!wasm.equals(remote)) throw new Error('Installed WASM differs from local build.')

const deployment = {
  network,
  contractId,
  token: nativeToken,
  wasmSha256: wasmHash.toString('hex'),
  deployer: sponsor.publicKey(),
  uploadHash: upload.hash,
  deployHash: deploy.hash,
  ledger: deploy.ledger,
}
await writeFile(
  new URL('./deployment.json', import.meta.url),
  JSON.stringify(deployment, null, 2) + '\n',
)
console.log(deployment)
