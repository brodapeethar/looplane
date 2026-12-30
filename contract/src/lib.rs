#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    symbol_short, token::TokenClient, Address, BytesN, Env, Vec,
};

const MAX_PARTIES: usize = 8;
const MAX_INVOICES: u32 = 24;
const MAX_AMOUNT: i128 = 1_000 * 10_000_000; // Stroops per invoice

/// The caller assigns a stable ID per debtor and reference. Party indices refer
/// to the signed, ordered list of addresses passed to clear.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Invoice {
    pub id: BytesN<32>,
    pub debtor: u32,
    pub creditor: u32,
    pub amount: i128,
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    InvalidCount = 1,
    DuplicateParty = 2,
    InvalidInvoice = 3,
    UnusedParty = 4,
    InvalidDeadline = 5,
    AlreadyUsed = 6,
}

#[contractevent]
pub struct Cleared {
    pub parties: u32,
    pub invoices: u32,
    pub gross: i128,
    pub moved: i128,
}

#[contract]
pub struct Looplane;

#[contractimpl]
impl Looplane {
    /// The deployment pins the Stellar Asset Contract for native XLM.
    pub fn __constructor(env: Env, token: Address) {
        env.storage()
            .instance()
            .set(&symbol_short!("token"), &token);
    }

    pub fn token(env: Env) -> Address {
        env.storage()
            .instance()
            .get(&symbol_short!("token"))
            .unwrap()
    }

    pub fn is_used(env: Env, debtor: Address, id: BytesN<32>) -> bool {
        env.storage().persistent().has(&(debtor, id))
    }

    /// Clear a batch with unanimous consent. Returns the stroops transferred.
    pub fn clear(env: Env, parties: Vec<Address>, invoices: Vec<Invoice>, deadline: u64) -> i128 {
        let now = env.ledger().timestamp();
        if deadline <= now || deadline - now > 3600 {
            panic_with_error!(&env, Error::InvalidDeadline);
        }
        let n = parties.len();
        if !(2..=MAX_PARTIES as u32).contains(&n) || !(1..=MAX_INVOICES).contains(&invoices.len()) {
            panic_with_error!(&env, Error::InvalidCount);
        }
        for (i, party) in parties.iter().enumerate() {
            if parties.first_index_of(&party) != Some(i as u32) {
                panic_with_error!(&env, Error::DuplicateParty);
            }
        }

        // Each row creates equal and opposite entries. Absolute balances are
        // bounded by 24 * MAX_AMOUNT, well within the i128 range.
        let mut net = [0_i128; MAX_PARTIES];
        let mut used = [false; MAX_PARTIES];
        let mut gross = 0;
        for invoice in invoices.iter() {
            if invoice.debtor >= n
                || invoice.creditor >= n
                || invoice.debtor == invoice.creditor
                || !(1..=MAX_AMOUNT).contains(&invoice.amount)
            {
                panic_with_error!(&env, Error::InvalidInvoice);
            }
            let debtor = parties.get_unchecked(invoice.debtor);
            let key = (debtor, invoice.id);
            if env.storage().persistent().has(&key) {
                panic_with_error!(&env, Error::AlreadyUsed);
            }
            // Mark immediately so duplicates in the same batch also fail.
            // Any later failure rolls back all markers and token movements.
            env.storage().persistent().set(&key, &true);
            let d = invoice.debtor as usize;
            let c = invoice.creditor as usize;
            used[d] = true;
            used[c] = true;
            net[d] -= invoice.amount;
            net[c] += invoice.amount;
            gross += invoice.amount;
        }
        if used[..n as usize].contains(&false) {
            panic_with_error!(&env, Error::UnusedParty);
        }
        // Even parties with zero net movement release a claim. Each authorizes
        // the entire batch, including order, invoice IDs, amounts and deadline.
        for party in parties.iter() {
            party.require_auth();
        }

        let token = TokenClient::new(&env, &Self::token(env.clone()));
        let mut moved = 0;
        let mut creditor = 0;
        for debtor in 0..n as usize {
            while net[debtor] < 0 {
                // Conservation guarantees a remaining creditor. Each payment
                // exhausts at least one balance, so there are <= n-1 transfers.
                while net[creditor] <= 0 {
                    creditor += 1;
                }
                let amount = (-net[debtor]).min(net[creditor]);
                let from = parties.get_unchecked(debtor as u32);
                let to = parties.get_unchecked(creditor as u32);
                token.transfer(&from, &to, &amount);
                net[debtor] += amount;
                net[creditor] -= amount;
                moved += amount;
            }
        }
        Cleared {
            parties: n,
            invoices: invoices.len(),
            gross,
            moved,
        }
        .publish(&env);
        moved
    }
}

#[cfg(test)]
mod test;
