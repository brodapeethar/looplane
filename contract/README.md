# Looplane clearing contract

One Soroban invocation accepts a set of invoices, collects authorization from **every participating account**, then transfers XLM only for residual balances. The contract has no administrator, upgrade endpoint or escrow. The [deployment manifest](../stellar/deployment.json) records the Testnet instance and its configured Stellar Asset Contract.

## Reproduce the release

Run these commands from this directory with rustup and [Stellar CLI 28.0.0](https://github.com/stellar/stellar-cli/releases/tag/v28.0.0). The local toolchain file selects Rust 1.97.1 and the Wasm target. On memory-constrained machines, set `CARGO_BUILD_JOBS=1` before building or testing.

```sh
cargo test --locked
stellar contract build --locked
cmp artifacts/looplane.wasm target/wasm32v1-none/release/looplane.wasm
stellar contract info interface --wasm artifacts/looplane.wasm
```

The optimized [release Wasm](artifacts/looplane.wasm) is 4,669 bytes. Its SHA-256 is `6e75204fe289d654c0db98b2a32a78e409ae5dd965cfbe8a6cf276dae053bfc6`. Tests execute both native Rust and this artifact in a local Soroban host with a test asset and mock authorizations. The [example receipt](../stellar/example.json) records a separate XLM run on Stellar Testnet.

## Check the sample directly on Testnet

From this directory, read the saved receipt with Node.js and simulate two queries using the sponsor's public address. Neither command signs or submits a transaction.

```sh
CONTRACT=$(node -p "require('../stellar/example.json').contractId")
SPONSOR=$(node -p "require('../stellar/example.json').sponsor")
DEBTOR=$(node -p "require('../stellar/example.json').addresses[0]")
DIGEST=$(node -p "require('../stellar/example.json').input.invoices[0].id")

stellar contract invoke --send=no --network testnet --source-account "$SPONSOR" \
  --id "$CONTRACT" -- token
stellar contract invoke --send=no --network testnet --source-account "$SPONSOR" \
  --id "$CONTRACT" -- is_used --debtor "$DEBTOR" --id "$DIGEST"
```

The first query should return `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`, the Testnet XLM asset contract. The second should return `true` for the first invoice in the sample. A Testnet reset or archived contract state may prevent live lookup.

## Interface

| Method | Behavior |
| --- | --- |
| `__constructor(token: Address)` | Permanently sets the deployment's settlement asset. Check the contract ID and its token before signing. |
| `token() -> Address` | Reads the configured asset contract. |
| `is_used(debtor: Address, id: BytesN<32>) -> bool` | Looks up a previously cleared reference for that debtor in this deployment. |
| `clear(parties: Vec<Address>, invoices: Vec<Invoice>, deadline: u64) -> i128` | Returns the total tokens moved in base units, excluding fees. For XLM each unit is one stroop. |

Each invoice holds an opaque 32-byte `id`, a positive `amount: i128`, and zero-based `debtor: u32` and `creditor: u32` indices into the signed address list. The [TypeScript client](../stellar/plan.ts) encodes the struct as a symbol-keyed map. All arguments, including amounts and the relationship graph, are public on the ledger. Avoid sensitive data and predictable references.

### Settlement rule

For each party, subtract outgoing invoice amounts from incoming amounts. The resulting balances sum to zero because every invoice contributes both a debit and a credit. Visit negative balances in list order, paying positive balances in list order. Each transfer brings at least one balance to zero. This takes at most `parties.len() - 1` payments and moves exactly the sum of the positive balances. That is the smallest possible total amount to transfer while preserving every net position. The number of payments may vary with account order.

For example, if A owes B 65 XLM, B owes C 65 XLM and C owes A 60 XLM, the only payment is 5 XLM from A to C. B still signs the full batch. For a balanced cycle every account signs, and zero XLM moves. On success a `cleared` event records `parties`, `invoices`, `gross` and `moved`.

### Rejections

| Code | Cause |
| --- | --- |
| 1 | Outside 2–8 parties or 1–24 invoices |
| 2 | An address occurs more than once |
| 3 | Invalid index, self-invoice, zero or negative amount, or over 1,000 XLM on one invoice |
| 4 | An address has no invoice |
| 5 | Unix deadline is at or before the ledger timestamp, or over one hour ahead |
| 6 | Repeated pair of debtor address and invoice ID, including within one call |

An authorization or token failure aborts the invocation. All invoice markers and transfers roll back together. A successful marker lives in persistent storage and has no delete method. Archived entries must be restored to access them. Changing an invoice ID, creating a fresh debtor address as the demo does, or deploying another instance creates a different replay domain.

The off-chain planner selects invoices using user-supplied cash limits. The contract enforces the signed selection. It cannot evaluate omitted invoices, verify that a real-world invoice is valid or independently identify who controls an account. Network resource limits can further constrain a batch. Simulate each transaction before signing.
