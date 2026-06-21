#![no_std]

//! LAKbayGAbayPH — Eco/Environmental Fee Contract
//!
//! A small Soroban contract that lets a traveler pay a province-level
//! "ecological / environmental conservation fee" in native XLM, directly
//! from a Freighter wallet. Every payment also acts as an on-chain
//! "proof of visit" / tip counter for that province.
//!
//! Methods:
//!   - initialize(admin, treasury, token)   one-time setup after deploy
//!   - pay_fee(payer, province, amount)     pay an eco fee for a province
//!   - get_total_fees(province) -> i128     total stroops collected for a province
//!   - get_visit_count(province) -> u32     number of fee payments for a province
//!   - set_treasury(admin, new_treasury)    admin-only: update payout address
//!   - claim_reward(to, item) -> i128       pay a 1 XLM reward to `to` for an
//!                                          accomplished bucket-list goal (once
//!                                          per (wallet, item)); paid from this
//!                                          contract's own balance
//!   - has_claimed(to, item) -> bool        read-only: already rewarded?
//!   - reward_balance() -> i128             read-only: remaining reward pool
//!
//! `province` is a Soroban `Symbol`, which only allows `a-zA-Z0-9_` (max 32
//! chars) — no spaces. The frontend sends province names as alphanumeric
//! slugs, e.g. "Metro Manila" -> "MetroManila" (see js/stellar-wallet.js,
//! `provinceToSymbol`). Keep that slug rule in sync if you change either side.

use soroban_sdk::{contract, contractimpl, contracttype, Address, Env, Symbol};

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    Treasury,
    Token,
    TotalFees(Symbol),
    VisitCount(Symbol),
    // Tracks that `Address` already claimed the reward for bucket-list `Symbol`.
    Claimed(Address, Symbol),
}

const LEDGER_BUMP: u32 = 100_000; // ~5.7 days at 5s/ledger
const LEDGER_THRESHOLD: u32 = 50_000;

// Reward paid to a traveler for accomplishing one bucket-list goal: 1 XLM.
const REWARD_STROOPS: i128 = 10_000_000;

#[contract]
pub struct EcoFeeContract;

#[contractimpl]
impl EcoFeeContract {
    /// One-time setup. Call this immediately after deploying the contract.
    /// `token` is the native XLM Stellar Asset Contract id for the network
    /// you deployed to (different on testnet vs mainnet — see README).
    pub fn initialize(env: Env, admin: Address, treasury: Address, token: Address) {
        admin.require_auth();

        if env.storage().instance().has(&DataKey::Admin) {
            panic!("contract already initialized");
        }

        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Treasury, &treasury);
        env.storage().instance().set(&DataKey::Token, &token);
        env.storage()
            .instance()
            .extend_ttl(LEDGER_THRESHOLD, LEDGER_BUMP);
    }

    /// Pay an eco/environmental fee for `province`. `amount` is in stroops
    /// (1 XLM = 10,000,000 stroops). The connected wallet (Freighter) signs
    /// this, which is what satisfies `payer.require_auth()`.
    pub fn pay_fee(env: Env, payer: Address, province: Symbol, amount: i128) {
        payer.require_auth();

        if amount <= 0 {
            panic!("amount must be positive");
        }

        let treasury: Address = env
            .storage()
            .instance()
            .get(&DataKey::Treasury)
            .expect("contract not initialized");
        let token_id: Address = env
            .storage()
            .instance()
            .get(&DataKey::Token)
            .expect("contract not initialized");

        // Move the fee from the traveler straight to the local-tourism treasury.
        let token_client = soroban_sdk::token::TokenClient::new(&env, &token_id);
        token_client.transfer(&payer, &treasury, &amount);

        // Track running totals per province.
        let total_key = DataKey::TotalFees(province.clone());
        let prev_total: i128 = env.storage().persistent().get(&total_key).unwrap_or(0);
        let new_total = prev_total + amount;
        env.storage().persistent().set(&total_key, &new_total);
        env.storage()
            .persistent()
            .extend_ttl(&total_key, LEDGER_THRESHOLD, LEDGER_BUMP);

        // Each payment also counts as an on-chain "proof of visit / tip".
        let visit_key = DataKey::VisitCount(province.clone());
        let prev_visits: u32 = env.storage().persistent().get(&visit_key).unwrap_or(0);
        let new_visits = prev_visits + 1;
        env.storage().persistent().set(&visit_key, &new_visits);
        env.storage()
            .persistent()
            .extend_ttl(&visit_key, LEDGER_THRESHOLD, LEDGER_BUMP);

        env.events()
            .publish((Symbol::new(&env, "eco_fee"), province), (payer, amount));
    }

    /// Read-only: total eco fees collected for `province`, in stroops.
    pub fn get_total_fees(env: Env, province: Symbol) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::TotalFees(province))
            .unwrap_or(0)
    }

    /// Read-only: number of eco-fee payments ("visits") for `province`.
    pub fn get_visit_count(env: Env, province: Symbol) -> u32 {
        env.storage()
            .persistent()
            .get(&DataKey::VisitCount(province))
            .unwrap_or(0)
    }

    /// Admin-only: redirect future fee payouts to a new treasury address.
    pub fn set_treasury(env: Env, admin: Address, new_treasury: Address) {
        admin.require_auth();

        let stored_admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .expect("contract not initialized");
        if admin != stored_admin {
            panic!("not authorized");
        }

        env.storage().instance().set(&DataKey::Treasury, &new_treasury);
    }

    /// Reward a traveler with a fixed XLM payout for accomplishing a bucket-list
    /// goal. The reward is paid out of *this contract's own* XLM balance, so the
    /// contract address must be funded after deploy (see README). Each
    /// `(to, item)` pair can be claimed only once.
    ///
    /// The connected Freighter wallet is both the transaction source (it pays
    /// the tiny network fee) and the recipient `to`. `to.require_auth()` ties
    /// the claim to the real wallet owner; the contract authorizes the outgoing
    /// transfer of its own funds implicitly.
    pub fn claim_reward(env: Env, to: Address, item: Symbol) -> i128 {
        to.require_auth();

        let claim_key = DataKey::Claimed(to.clone(), item.clone());
        if env.storage().persistent().has(&claim_key) {
            panic!("reward already claimed for this goal");
        }

        let token_id: Address = env
            .storage()
            .instance()
            .get(&DataKey::Token)
            .expect("contract not initialized");

        // Pay the reward from this contract's balance to the traveler.
        let token_client = soroban_sdk::token::TokenClient::new(&env, &token_id);
        token_client.transfer(&env.current_contract_address(), &to, &REWARD_STROOPS);

        env.storage().persistent().set(&claim_key, &true);
        env.storage()
            .persistent()
            .extend_ttl(&claim_key, LEDGER_THRESHOLD, LEDGER_BUMP);

        env.events()
            .publish((Symbol::new(&env, "reward"), item), (to, REWARD_STROOPS));

        REWARD_STROOPS
    }

    /// Read-only: has `to` already claimed the reward for `item`?
    pub fn has_claimed(env: Env, to: Address, item: Symbol) -> bool {
        env.storage().persistent().has(&DataKey::Claimed(to, item))
    }

    /// Read-only: remaining reward pool held by this contract, in stroops.
    pub fn reward_balance(env: Env) -> i128 {
        let token_id: Address = match env.storage().instance().get(&DataKey::Token) {
            Some(t) => t,
            None => return 0,
        };
        let token_client = soroban_sdk::token::TokenClient::new(&env, &token_id);
        token_client.balance(&env.current_contract_address())
    }
}

#[cfg(test)]
mod tests;
