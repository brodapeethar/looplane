use super::*;
use soroban_sdk::{
    events::Event,
    testutils::{
        Address as _, AuthorizedFunction, EnvTestConfig, Events, Ledger, MockAuth, MockAuthInvoke,
    },
    token::StellarAssetClient,
    vec, IntoVal,
};

const NOW: u64 = 1_700_000_000;
const DEADLINE: u64 = NOW + 600;

struct Fixture {
    env: Env,
    client: LooplaneClient<'static>,
    asset: StellarAssetClient<'static>,
    parties: Vec<Address>,
}

impl Fixture {
    fn new(count: u32) -> Self {
        let env = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        env.ledger().set_timestamp(NOW);
        let token = env
            .register_stellar_asset_contract_v2(Address::generate(&env))
            .address();
        let contract = env.register(Looplane, (&token,));
        let client = LooplaneClient::new(&env, &contract);
        assert_eq!(client.token(), token);
        let mut parties = Vec::new(&env);
        for _ in 0..count {
            parties.push_back(Address::generate(&env));
        }
        Self {
            asset: StellarAssetClient::new(&env, &token),
            env,
            client,
            parties,
        }
    }

    fn party(&self, i: u32) -> Address {
        self.parties.get_unchecked(i)
    }

    fn invoice(&self, id: u8, debtor: u32, creditor: u32, amount: i128) -> Invoice {
        Invoice {
            id: BytesN::from_array(&self.env, &[id; 32]),
            debtor,
            creditor,
            amount,
        }
    }

    fn reject(&self, invoices: &Vec<Invoice>, deadline: u64, error: Error) {
        assert_eq!(
            self.client
                .mock_all_auths()
                .try_clear(&self.parties, invoices, &deadline),
            Err(Ok(soroban_sdk::Error::from_contract_error(error as u32)))
        );
    }
}

#[test]
fn netting_preserves_positions_and_collects_every_authorization() {
    let f = Fixture::new(4);
    // Gross = 120, balances = [-15, +5, -10, +20].
    let invoices = vec![
        &f.env,
        f.invoice(1, 0, 1, 35),
        f.invoice(2, 1, 2, 30),
        f.invoice(3, 2, 3, 35),
        f.invoice(4, 3, 0, 15),
        f.invoice(5, 2, 0, 5),
    ];
    f.asset.mock_all_auths().mint(&f.party(0), &15);
    f.asset.mock_all_auths().mint(&f.party(2), &10);

    assert_eq!(
        f.client
            .mock_all_auths()
            .clear(&f.parties, &invoices, &DEADLINE),
        25
    );
    let auths = f.env.auths();
    assert_eq!(auths.len(), 4);
    for (i, (address, invocation)) in auths.iter().enumerate() {
        assert_eq!(address, &f.party(i as u32));
        assert_eq!(
            invocation.function,
            AuthorizedFunction::Contract((
                f.client.address.clone(),
                symbol_short!("clear"),
                (&f.parties, &invoices, DEADLINE).into_val(&f.env),
            ))
        );
        assert_eq!(invocation.sub_invocations.len(), [2, 0, 1, 0][i]);
    }
    for (from, index, to, amount) in [(0, 0, 1, 5_i128), (0, 1, 3, 10), (2, 0, 3, 10)] {
        assert_eq!(
            auths[from].1.sub_invocations[index].function,
            AuthorizedFunction::Contract((
                f.asset.address.clone(),
                symbol_short!("transfer"),
                (f.party(from as u32), f.party(to), amount).into_val(&f.env),
            ))
        );
    }
    assert_eq!(
        f.env.events().all().filter_by_contract(&f.client.address),
        [Cleared {
            parties: 4,
            invoices: 5,
            gross: 120,
            moved: 25
        }
        .to_xdr(&f.env, &f.client.address)]
    );
    for (i, expected) in [0, 5, 0, 20].iter().enumerate() {
        assert_eq!(f.asset.balance(&f.party(i as u32)), *expected);
    }
    assert_eq!(f.asset.balance(&f.client.address), 0);
    for invoice in invoices.iter() {
        assert!(f.client.is_used(&f.party(invoice.debtor), &invoice.id));
    }
}

#[test]
fn release_wasm_clears_and_blocks_replay() {
    let f = Fixture::new(3);
    let wasm: &[u8] = include_bytes!("../artifacts/looplane.wasm");
    let address = f.env.register(wasm, (&f.asset.address,));
    let contract = LooplaneClient::new(&f.env, &address);
    assert_eq!(contract.token(), f.asset.address);
    let invoices = vec![
        &f.env,
        f.invoice(1, 0, 1, 65),
        f.invoice(2, 1, 2, 65),
        f.invoice(3, 2, 0, 60),
    ];
    f.asset.mock_all_auths().mint(&f.party(0), &5);
    assert_eq!(
        contract
            .mock_all_auths()
            .clear(&f.parties, &invoices, &DEADLINE),
        5
    );
    assert_eq!(f.asset.balance(&f.party(2)), 5);
    assert!(contract.is_used(&f.party(0), &invoices.get_unchecked(0).id));
    assert_eq!(
        contract
            .mock_all_auths()
            .try_clear(&f.parties, &invoices, &DEADLINE),
        Err(Ok(soroban_sdk::Error::from_contract_error(
            Error::AlreadyUsed as u32
        )))
    );
}

#[test]
fn flat_cycle_needs_every_signature_bound_to_the_exact_batch() {
    let f = Fixture::new(3);
    let invoices = vec![
        &f.env,
        f.invoice(1, 0, 1, 50),
        f.invoice(2, 1, 2, 50),
        f.invoice(3, 2, 0, 50),
    ];
    let invoke = MockAuthInvoke {
        contract: &f.client.address,
        fn_name: "clear",
        args: (&f.parties, &invoices, DEADLINE).into_val(&f.env),
        sub_invokes: &[],
    };
    let authorizations = [
        MockAuth {
            address: &f.party(0),
            invoke: &invoke,
        },
        MockAuth {
            address: &f.party(1),
            invoke: &invoke,
        },
        MockAuth {
            address: &f.party(2),
            invoke: &invoke,
        },
    ];
    assert!(f
        .client
        .mock_auths(&authorizations[..2])
        .try_clear(&f.parties, &invoices, &DEADLINE)
        .is_err());
    assert!(f
        .client
        .mock_auths(&authorizations)
        .try_clear(&f.parties, &invoices, &(DEADLINE + 1))
        .is_err());
    assert!(!f.client.is_used(&f.party(0), &invoices.get_unchecked(0).id));
    assert_eq!(
        f.client
            .mock_auths(&authorizations)
            .clear(&f.parties, &invoices, &DEADLINE),
        0
    );
    assert!(f
        .env
        .events()
        .all()
        .filter_by_contract(&f.asset.address)
        .events()
        .is_empty());
    f.reject(&invoices, DEADLINE, Error::AlreadyUsed);
}

#[test]
fn failure_in_later_payment_rolls_back_transfers_and_invoice_marks() {
    let f = Fixture::new(3);
    let invoices = vec![&f.env, f.invoice(1, 0, 2, 100), f.invoice(2, 1, 2, 50)];
    f.asset.mock_all_auths().mint(&f.party(0), &100);
    f.asset.mock_all_auths().mint(&f.party(1), &49);
    assert!(f
        .client
        .mock_all_auths()
        .try_clear(&f.parties, &invoices, &DEADLINE)
        .is_err());
    assert_eq!(f.asset.balance(&f.party(0)), 100);
    assert_eq!(f.asset.balance(&f.party(2)), 0);
    for invoice in invoices.iter() {
        assert!(!f.client.is_used(&f.party(invoice.debtor), &invoice.id));
    }
    f.asset.mock_all_auths().mint(&f.party(1), &1);
    assert_eq!(
        f.client
            .mock_all_auths()
            .clear(&f.parties, &invoices, &DEADLINE),
        150
    );
    assert_eq!(f.asset.balance(&f.party(2)), 150);
}

#[test]
fn replay_key_follows_debtor_across_order_and_amount_changes() {
    let mut f = Fixture::new(2);
    let inv = f.invoice(1, 0, 1, 5);
    f.reject(
        &vec![&f.env, inv.clone(), inv.clone()],
        DEADLINE,
        Error::AlreadyUsed,
    );
    assert!(!f.client.is_used(&f.party(0), &inv.id));
    f.asset.mock_all_auths().mint(&f.party(0), &5);
    f.client
        .mock_all_auths()
        .clear(&f.parties, &vec![&f.env, inv.clone()], &DEADLINE);
    assert!(f.client.is_used(&f.party(0), &inv.id));
    assert!(!f.client.is_used(&f.party(1), &inv.id));
    f.parties = vec![&f.env, f.party(1), f.party(0)];
    f.reject(
        &vec![&f.env, f.invoice(1, 1, 0, 7)],
        DEADLINE + 1,
        Error::AlreadyUsed,
    );
}

#[test]
fn rejects_bad_invoice_data_and_deadlines() {
    let f = Fixture::new(2);
    for invoice in [
        f.invoice(1, 0, 1, 0),
        f.invoice(1, 0, 1, -1),
        f.invoice(1, 0, 1, MAX_AMOUNT + 1),
        f.invoice(1, 0, 0, 1),
        f.invoice(1, 2, 0, 1),
        f.invoice(1, 1, u32::MAX, 1),
    ] {
        f.reject(&vec![&f.env, invoice], DEADLINE, Error::InvalidInvoice);
    }
    for deadline in [NOW - 1, NOW, NOW + 3601, u64::MAX] {
        f.reject(
            &vec![&f.env, f.invoice(1, 0, 1, 5)],
            deadline,
            Error::InvalidDeadline,
        );
    }
}

#[test]
fn rejects_ambiguous_or_unused_parties_and_out_of_range_counts() {
    let mut f = Fixture::new(3);
    let invoices = vec![&f.env, f.invoice(1, 0, 1, 1)];
    f.reject(&invoices, DEADLINE, Error::UnusedParty);
    f.parties.set(2, f.party(0));
    f.reject(&invoices, DEADLINE, Error::DuplicateParty);
    f.reject(&Vec::new(&f.env), DEADLINE, Error::InvalidCount);
    f.parties = vec![&f.env, f.party(0)];
    f.reject(&invoices, DEADLINE, Error::InvalidCount);

    let f = Fixture::new(9);
    f.reject(
        &vec![&f.env, f.invoice(1, 0, 1, 1)],
        DEADLINE,
        Error::InvalidCount,
    );
}

#[test]
fn full_batch_clears_at_upper_bounds() {
    let f = Fixture::new(8);
    let mut invoices = Vec::new(&f.env);
    for i in 0..MAX_INVOICES {
        invoices.push_back(f.invoice(i as u8, i % 8, (i + 1) % 8, MAX_AMOUNT));
    }
    assert_eq!(
        f.client
            .mock_all_auths()
            .clear(&f.parties, &invoices, &(NOW + 3600)),
        0
    );
    invoices.push_back(f.invoice(99, 1, 7, 10));
    f.reject(&invoices, DEADLINE, Error::InvalidCount);
}

#[test]
fn varied_graphs_clear_with_only_the_exact_shortfall_funded() {
    // Reproducible input generation. Vary graph size, invoice count and routing.
    let mut seed = 42_u32;
    let mut next = || {
        seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        seed >> 8
    };
    for n in 2..=MAX_PARTIES as u32 {
        for count in [n, 12, MAX_INVOICES] {
            let f = Fixture::new(n);
            let mut invoices = Vec::new(&f.env);
            for i in 0..count {
                let debtor = i % n;
                let creditor = (debtor + 1 + next() % (n - 1)) % n;
                invoices.push_back(f.invoice(i as u8, debtor, creditor, 1 + i128::from(next())));
            }
            // Independent reference calculation per account, with no routing.
            let position = |party: u32| {
                let incoming: i128 = invoices
                    .iter()
                    .filter(|r| r.creditor == party)
                    .map(|r| r.amount)
                    .sum();
                let outgoing: i128 = invoices
                    .iter()
                    .filter(|r| r.debtor == party)
                    .map(|r| r.amount)
                    .sum();
                incoming - outgoing
            };
            let mut funded = 0;
            for i in 0..n {
                let balance = position(i);
                if balance < 0 {
                    f.asset.mock_all_auths().mint(&f.party(i), &-balance);
                    funded -= balance;
                }
            }
            assert_eq!(
                f.client
                    .mock_all_auths()
                    .clear(&f.parties, &invoices, &DEADLINE),
                funded
            );
            let events = f.env.events().all().filter_by_contract(&f.asset.address);
            assert!(events.events().len() < n as usize);
            for i in 0..n {
                assert_eq!(f.asset.balance(&f.party(i)), position(i).max(0));
            }
        }
    }
}
