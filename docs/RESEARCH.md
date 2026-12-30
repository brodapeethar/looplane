# Why start with a trading group?

A bookkeeper serving a food cooperative can see a pattern that any single member might miss. One supplier’s overdue receivable is another member’s payable. If the businesses agree to offset their claims, the group can close some invoices even when cash is scarce.

Our first proposed users are bookkeepers working with two to eight businesses that trade with one another repeatedly, share a settlement currency and agree on which invoices are due. A group that only buys from a single supplier may have little to offset. A disputed invoice should stay outside the batch.

## Evidence and limits

| Source | Finding | Product implication |
| --- | --- | --- |
| [UK Office of the Small Business Commissioner, July 2025](https://www.smallbusinesscommissioner.gov.uk/late-payments-research-2/) | The study estimates that UK businesses are owed £26 billion in overdue payments at any given time. | Late payment is a substantial problem. The share that could clear through mutual obligations remains unknown. |
| [Slovenia’s AJPES, December 2026 results](https://www.ajpes.si/novice/?id=678) | Its December 17 round offset €3.88 million out of €214.54 million submitted, or 1.8%. [AJPES runs these rounds monthly](https://www.ajpes.si/Bonitetne_storitve/Vecstranski_pobot/Splosno/). | Businesses already use multilateral clearing. The modest share in this round makes network selection an important pilot question. |
| [Research using Sardex transaction data, 2020](https://www.mdpi.com/1911-8074/13/12/295) | The authors modeled a roughly 25% reduction in net internal debt from obligation clearing alone. | The structure of a trading network matters. This study measures a different outcome from Looplane’s transfer volume. |

The [full sample](../stellar/example.json) was constructed to contain a circular set of obligations. Its 87.5% offset is the difference between 2,400 XLM in submitted invoices and 300 XLM in merchant transfers, divided by 2,400. It measures payment volume. It says nothing about profit, fees saved or the amount of cash a business would otherwise have held. The [zero-transfer example](../stellar/zero.json) still required funded accounts and a transaction fee.

## Where Looplane differs

[SettleZK](https://settlezk.vercel.app/) already describes private multilateral netting on Stellar using proofs and escrow. [Stellar’s overview of InvoiceMate](https://stellar.org/blog/ecosystem/what-the-defi-is-happening-on-stellar) describes a financing route to working capital. Looplane focuses on a specific decision a bookkeeper faces when a group cannot afford the full batch.

- **Which bills can we close in full?** The [planner](../shared/optimizer.ts) maximizes the total value of whole invoices within each business’s limit on net payments. Ties favor more invoices, then less value transferred. A large invoice can take precedence over several smaller ones. The planner has no concept of priority or due date.
- **What exactly did everyone approve?** Each participant authorizes an ordered list of addresses and invoices with an expiry. The [contract](../contract/src/lib.rs) calculates the balances again and transfers the difference directly. Spending limits guide the off-chain search. Participants must review the chosen batch.
- **How can we check it later?** The [verifier](../server/verify.ts) recomputes the Testnet transaction hash and checks the contract, method, addresses and invoice fields against [Horizon’s transaction record](https://developers.stellar.org/docs/data/apis/horizon/api-reference/resources/transactions/object). Display names stay off-chain. Addresses, amounts, relationships and invoice digests are public. Predictable invoice references can be guessed.

## Proposed pilot

Start with a bookkeeper and one consenting trading group. Replay four past payment cycles locally with synthetic identifiers and no public submission. For each cycle, compare the group’s normal payment plan with the largest feasible batch under the limits members report. Track the value and number of invoices closed, cash transferred, time spent reconciling and the age of deferred invoices.

Ask each member which proposed payments they would refuse and why. If invoices rarely overlap, approvals take longer than normal payment or the same suppliers repeatedly wait, reconsider the target group or the ranking rule. No customer interviews or pilot outcomes are claimed here.

## Full Orbit event notes

Checked December 30, 2026. An [earlier listing](https://web3voyager.com/event/stellar-hacks-full-orbit) gives December 29 at 20:00 UTC. A [December 29 extension announcement from @iamjayrome](https://x.com/iamjayrome/status/2137991218193907766) gives **January 1, 2027 at 17:00 UTC**, or **18:00 in Lagos**. [Hackathon Radar](https://www.hackathonradar.com/database/hackathon/stellar-hacks-full-orbit-2026) shows January 1 in its date field and December 29 in its copied description. Direct access to the [DoraHacks event page](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) required human verification. Confirm the live submission window and [official rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) before relying on the extension.

The [mirrored submission requirements](https://www.hackathonradar.com/database/hackathon/stellar-hacks-full-orbit-2026) call for a public open-source repository, clear setup and run instructions, disclosure of unfinished or simulated work, and verifiable Stellar activity. The published scoring allocates 30 points to a working product, 25 to innovation, 25 to market fit and 20 to code quality.
