# Looplane

**What can a group of businesses settle today if nobody can pay first?**

A supplier, bakery, haulier and grocer owe each other 2,400 XLM. Their bookkeeper can settle all seven invoices with 300 XLM in payments. If every business sets a zero spending limit, four invoices worth 2,000 XLM can still close. These are real Stellar Testnet results on a deliberately circular set of fictional invoices.

[Watch the 89-second demo](https://github.com/brodapeethar/looplane/raw/refs/heads/main/docs/Looplane-demo.mp4) · [Pitch and demo script](docs/PITCH.md) · [Market research and prior work](docs/RESEARCH.md) · [Contract and replay tests](contract/README.md)

![Looplane payment map and settlement preview](docs/clearing-room.png)

## Deploy to Vercel

From [Vercel’s New Project page](https://vercel.com/new), import **brodapeethar/looplane** from GitHub. Keep the root directory at the repository root and use the Vite preset. [vercel.json](vercel.json) specifies `npm ci`, `npm run build` and the `dist` output directory. Leave environment variables empty. Click **Deploy**. Use the public production URL in the submission.

The default production build is a static site. The opening tab runs the coordinator and contacts Stellar Testnet directly. Temporary keys stay in memory. **Keep the original tab open** and use the same browser profile and site for all approval tabs. Reloading the original tab stops coordination. Drafts and receipts are stored per browser. A public URL lets visitors run their own demos independently.

Before submitting, open the production URL in a private window. Under **Receipts**, open the 2,000 XLM example and select **Verify on Stellar**. Then run a fresh automatic demo. Confirm that the receipt links to a new successful Testnet transaction.

## How to run

Use **Node.js 22.13+ with npm**. Tested on Node 22.24.0. From the repository root run one command.

```sh
npm run demo
```

Open **[http://127.0.0.1:5173](http://127.0.0.1:5173)**. The command installs pinned packages with `npm ci` and starts both the web app and the local coordinator. There are no required environment variables, seed phrases, extensions or API keys. Set `PORT` to change the port. After installation use `npm run dev` to restart. For the Vercel version use `npm run build && npx vite preview`. To serve the original Node-coordinated version locally, use `npm run build:server && npm start`.

Planning works locally. Live settlement needs internet access to Stellar Testnet RPC and Friendbot. Receipt verification reads Horizon. If a public service is unavailable, the UI still lets you explore the planner and two recorded examples. It never substitutes a saved result for a live submission.

### Try it in a minute

1. Start with the **Demo batch**. Select a shop to inspect its balance. Switch **Invoices** to **Net transfers** to see the three remaining payments.
2. Open **Cash limits**. Set only Kora Foods to 0. Apply the limit. One 100 XLM payment can now clear six invoices. Invoice INV-1045 must wait.
3. Reopen **Cash limits**, choose **Set all to zero** and **Apply limits**. Four invoices qualify. Switch back to **Invoices** to see the 500 XLM cycle.
4. Select **Review settlement → Automatic demo → Settle on Testnet**. The coordinator generates a temporary signer per participant. It checks the deployed code, funds the accounts, simulates the invocation, validates and signs the authorization trees, submits the batch, and compares the resulting balances.
5. Open **Balances before and after**, then **Verify on Stellar**. Download the JSON receipt. The three deferred invoices stay in the room. Use the batch menu to restore the demo.

For independent signatures, choose **Separate approvals** during review. Open each invitation in a new tab on this computer. Join as that business and keep the tab open. After the last business joins, review and sign in each tab within two minutes. Try declining an invitation to stop a round before submission. Every participant must approve, including someone whose net balance is zero. The account keys stay in their respective tabs. Reloading a participant tab loses its key.

### Use another batch

Download the example in **Import CSV** or try the [sample file](docs/sample.csv). Import replaces the current draft. Use the format below, with `from` as payer and `to` as recipient.

```csv
id,from,to,amount
INV-A,Orchard,Mill,150
INV-B,Mill,Kitchen,140
INV-C,Kitchen,Orchard,125
```

Use fictional invoices in XLM. A batch supports 2–8 businesses, 1–24 unique references, up to 1,000 XLM per invoice and 8,000 XLM in total. Values have up to seven decimals. Smaller positions are exact to one stroop. Only the selected invoices enter the signing round.

## Verify the deployed work

**Stellar Testnet** · [Soroban contract](https://stellar.expert/explorer/testnet/contract/CDC5UVK3YXUYRLYMFUXZF5N27233VCG5CHZJERH2KDO2HB4L6PLXPKQ7) · [Deployment transaction](https://horizon-testnet.stellar.org/transactions/4c293d1423991ede4fcffd62104d32908bfccd50d04fef9be21ad739a8404415) · [Manifest](stellar/deployment.json)

```text
CDC5UVK3YXUYRLYMFUXZF5N27233VCG5CHZJERH2KDO2HB4L6PLXPKQ7
```

After installation run **`npm run verify`**. This read-only check compares the deployed Wasm byte for byte with the [release artifact](contract/artifacts/looplane.wasm). It reconstructs the expected invoices, fetches both successful transaction envelopes from Horizon and independently checks the network-bound hashes, contract, method, addresses, amounts, IDs, deadlines and ledger metadata. It also checks the recorded balance deltas against the planner. Live settlement obtains before and after snapshots directly from RPC.

| Run | Gross invoices | XLM transferred | Sponsor fee | Horizon transaction | Receipt |
| --- | ---: | ---: | ---: | --- | --- |
| Seven invoices | 2,400 | 300 | 0.0271229 XLM | [Ledger 6520808](https://horizon-testnet.stellar.org/transactions/482918a366b70ed967390ea8997044da9327cc4732a9cdec49af550faf469cfd) | [JSON](stellar/example.json) |
| Zero limits | 2,000 | 0 | 0.0160103 XLM | [Ledger 6520811](https://horizon-testnet.stellar.org/transactions/35fce01479f06bbfbd9791b03ab9a73be658ec5269ec0e467e1624d89a704b1f) | [JSON](stellar/zero.json) |

In the full example Kora pays 200, Palm pays 100, Rise receives 100 and Swift receives 200. Each payer starts with just its net debit plus 2 XLM of reserve headroom. The sponsor funds account creation separately and covers transaction fees. The 87.5% reduction measures merchant payment volume relative to paying invoices individually. It does not estimate profits or fee savings.

## How it works

| Layer | Responsibility |
| --- | --- |
| [React clearing room](src/Workspace.tsx) | Validate a draft, group directed obligations, edit limits and compare outcomes. |
| [Exact planner](shared/optimizer.ts) | Search whole-invoice subsets with branch and bound. Maximize face value, then count, then minimize transferred value. Limits constrain net spending. An invoice is never partially cleared. |
| [Round coordinator](server/rooms.ts) | Create short-lived rounds and isolated invitations. Fund temporary Testnet accounts. Refuse conflicting keys and invalid signatures. |
| [Stellar signer](stellar/browser.ts) | Rebuild the reviewed contract invocation. Check the pinned contract, addresses, token and nested transfers before signing a Stellar authorization entry. |
| [Soroban contract](contract/src/lib.rs) | Independently derive each net position, require every signature, mark debtor and invoice pairs, execute direct residual XLM transfers and emit a clearing event atomically. No administrator or escrow. |
| [Receipt verifier](server/verify.ts) | Decode the public transaction and match the invocation to the invoice list. Trust Horizon for inclusion and success. |

The contract uses Stellar's native XLM asset contract. It processes payers and recipients in first-appearance order, bringing at least one position to zero per transfer. This takes at most seven transfers and preserves each participant’s balance change exactly. Each account authorizes the entire invocation, including the other parties, invoice references, amounts and deadline. [Stellar authorization](https://developers.stellar.org/docs/learn/fundamentals/contract-development/authorization) lets a separate sponsor pay the transaction fee.

## Test and reproduce

| Command | What it covers |
| --- | --- |
| `npm test` | Offline TypeScript tests for CSV, exact amounts, plans, 200 generated networks compared to exhaustive search, signer checks and tampered XDR. |
| `npm run test:contract` | Rust tests including release Wasm, failed-transfer rollback, authentication, replay and varied graph cases. Requires rustup and the pinned Rust toolchain. |
| `npm run build` | Strict TypeScript and a Vite production build. |
| `npx playwright install chromium` then `npm run test:ui` | Local browser workflows including decline, mobile import and cash limits. Set `CHROME_BIN` for an existing Chromium executable. |
| `npm run test:static` | Browser tests against the static Vercel build with the deployed content policy and no Node API. Use `LIVE_TESTNET=1 npm run test:static` to also verify the recorded transactions and run both signing modes. |
| `LIVE_TESTNET=1 npm run test:ui` | Adds live zero-transfer verification and a four-tab signing round. Creates funded Testnet accounts. |

See [contract build instructions](contract/README.md) for the reproducible Rust toolchain. If Testnet resets, stop the app and run `npm run deploy`, `npm run example` and `npm run example -- --zero` in order. This writes a **new** deployment manifest and replaces both sample receipts. Rebuild or restart the app so it pins the new deployment. These commands use disposable Testnet accounts. Historical URLs in these documents describe the original run.

## Boundaries

- **Demonstration only.** Test XLM carries no real payment value. The included invoices and merchant identities are fictional. Automatic signing models every party in the hosting browser tab on Vercel or the coordinator process in local server mode. Separate approvals prove control of temporary keys, not the legal identities of merchants. There is no production wallet onboarding, identity verification or legal discharge workflow.
- **Consent and selection.** Cash limits and optimization run locally. The contract enforces the approved batch. It cannot check excluded invoices, spending limits, priority or the validity of a commercial claim. Participants must inspect the proposed outcome.
- **Privacy and storage.** Amounts, addresses, relationships and reference digests are public. IDs are uppercase and hashed as SHA-256 of `looplane:v1:` plus the ID. Predictable IDs can be guessed. Room participants and the coordinator see the batch. Drafts and up to 40 receipts live in browser storage. The coordinator holds rounds in memory. Keep invitation links private and use only fictional records.
- **Replay scope.** The contract rejects a repeated reference for the same debtor address on this deployment. Each new demo generates fresh addresses. This permits replaying sample data in a new round. A real deployment would need durable identity binding, account recovery and invoice reconciliation.
- **Availability.** The static site requires HTTPS or localhost and a modern browser. Restarting the coordinator drops active sessions. Network timeouts after submission may leave the outcome unknown. Check the original hash before starting another round. Testnet resets, archival, service limits and Horizon history retention may affect later verification.

[MIT license](LICENSE) · [Illustration generation notes](docs/illustration.md). Developed with OpenAI Codex and ImageGen. The [silent demo](docs/Looplane-demo.mp4) is a screen recording with added captions and shortened waiting periods.
