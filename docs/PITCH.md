# Looplane

**Which invoices can we clear today if nobody can pay first?**

## Submission description

Kora Foods owes a bakery. The bakery owes a haulier. The haulier owes a shop that owes Kora. All four are waiting to get paid.

Looplane helps a bookkeeper find the largest total value of whole invoices a trading group can settle within each member’s spending limit. It shows which bills must wait, who pays whom and how much each business needs to contribute. The group can change a limit and see the consequences before signing.

In our seven-invoice example, four businesses clear **2,400 XLM of obligations with 300 XLM in transfers**. Set every spending limit to zero and they can still clear four invoices worth **2,000 XLM**. Each business gives up a receivable and clears an equal payable.

The planner searches off-chain. A Rust contract on Stellar independently computes each balance, requires every participant’s authorization and executes any remaining XLM transfers directly between accounts. The invoice records and payments succeed or fail together. A bookkeeper can check the signed batch against the public transaction.

This is a Stellar Testnet prototype with fictional businesses. The automatic demo signs with temporary accounts and a sponsor pays fees. The figures describe the sample invoices. Real results depend on who trades with whom.

## 90-second demo

| Time | Show | Say |
| --- | --- | --- |
| 0–15s | Show the first four rows in **Invoices**. Each is for 500 XLM. | “Each business is waiting on the next. If everyone waits for cash to arrive, who goes first?” |
| 15–30s | Switch the payment flow to **Net transfers**. | “Seven invoices add up to 2,400 XLM. Kora only needs to pay 200 and Palm Mart needs 100. Three direct transfers settle the difference.” |
| 30–45s | Open **Cash limits**, enter 0 for Kora Foods only and choose **Apply limits**. | “Kora can’t spend today. Looplane defers just INV-1045. A single 100 XLM payment from Palm Mart to Rise Bakery still clears 2,200 XLM of invoices.” |
| 45–60s | Choose **Set all to zero**, then **Apply limits**. Open **Review settlement** and start the automatic Testnet demo. | “Now nobody can spend. Each has a 500 XLM claim and owes 500. All four must agree to release those claims.” |
| 60–75s | Show the signing and confirmation steps. | “The demo uses disposable accounts. Stellar checks each authorization. The contract records the four invoices together, and the sponsor pays the fee.” |
| 75–90s | Show the confirmed receipt and verify it against Horizon. | “Every merchant’s balance stayed the same. The receipt still proves which invoices cleared. The other three remain open.” |

## Evidence for judges

The links below show two completed runs. A new run creates fresh accounts and its own transaction hash. Account funding happens separately from the clearing transaction.

| Testnet run | Whole invoices | Face value | Merchant transfers | Evidence |
| --- | ---: | ---: | ---: | --- |
| Full batch | 7 | 2,400 XLM | 300 XLM | [Ledger 6520808](https://horizon-testnet.stellar.org/transactions/482918a366b70ed967390ea8997044da9327cc4732a9cdec49af550faf469cfd) · [Balance snapshots](../stellar/example.json) |
| Zero limits | 4 | 2,000 XLM | 0 XLM | [Ledger 6520811](https://horizon-testnet.stellar.org/transactions/35fce01479f06bbfbd9791b03ab9a73be658ec5269ec0e467e1624d89a704b1f) · [Balance snapshots](../stellar/zero.json) |

If Testnet is slow during a presentation, show the saved run and identify it as a previous settlement. [Research and assumptions](RESEARCH.md) explain the choice of market and the limits of the example.
