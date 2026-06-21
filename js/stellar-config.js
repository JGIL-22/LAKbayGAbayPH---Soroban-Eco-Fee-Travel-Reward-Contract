/* ============================================
   LAKbayGAbayPh — Stellar / Soroban Config
   Edit the values below after you deploy the eco-fee
   contract (see contracts/eco_fee/README.md). Nothing
   else in the app needs to change.
   ============================================ */
window.LAKBAY_STELLAR_CONFIG = {
    // "TESTNET" while you're building/demoing for the Belt program.
    // Switch to "PUBLIC" only once you deploy the contract to mainnet.
    NETWORK: 'TESTNET',
    NETWORK_PASSPHRASE: 'Test SDF Network ; September 2015',
    RPC_URL: 'https://soroban-testnet.stellar.org',
    HORIZON_URL: 'https://horizon-testnet.stellar.org',
    EXPLORER_TX_BASE: 'https://stellar.expert/explorer/testnet/tx',

    // ⚠️ REPLACE after deploying contracts/eco_fee (starts with "C...").
    CONTRACT_ID: 'CCM6V5ILIWFGEZRLMHNUBKRIN46TI3Y6DVBVMUTVRVN224NRFDA5EUMS',

    // Native XLM Stellar Asset Contract id for the network above.
    // Testnet's is fixed and shouldn't need to change. If you deploy to
    // mainnet/PUBLIC, run: stellar contract id asset --asset native --network public
    NATIVE_SAC_TESTNET: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',

    // Quick-pick eco-fee amounts shown in the modal, in whole XLM.
    FEE_PRESETS_XLM: [1, 5, 10],

    // Reward (in whole XLM) paid into the traveler's Freighter wallet each time
    // they complete a Philippines Bucket List goal. Paid from the contract's
    // own funded balance — must match REWARD_STROOPS in contracts/eco_fee/src/lib.rs.
    REWARD_XLM: 1,

    get isConfigured() {
        return this.CONTRACT_ID && this.CONTRACT_ID !== 'PASTE_YOUR_DEPLOYED_CONTRACT_ID_HERE';
    }
};
