/* ============================================
   LAKbayGAbayPh — Freighter Wallet + Soroban Eco-Fee Module
   Loads via plain <script> tags (no bundler), same pattern as Firebase:
     window.freighterApi  -> @stellar/freighter-api UMD build
     window.StellarSdk    -> @stellar/stellar-sdk UMD build
   Config lives in js/stellar-config.js (window.LAKBAY_STELLAR_CONFIG).
   ============================================ */
(function () {
    'use strict';

    const cfg = window.LAKBAY_STELLAR_CONFIG;
    let walletAddress = null;
    let serverInstance = null;
    let selectedPreset = null;
    let selectedProvince = null;

    function getServer() {
        if (!serverInstance && window.StellarSdk) {
            serverInstance = new window.StellarSdk.rpc.Server(cfg.RPC_URL, { allowHttp: false });
        }
        return serverInstance;
    }

    /* ---------- Helpers ---------- */
    function provinceToSymbol(name) {
        // Soroban Symbol only allows a-zA-Z0-9_ and is capped at 32 chars.
        return name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 32);
    }

    function xlmToStroops(xlm) {
        return BigInt(Math.round(xlm * 10_000_000));
    }

    function stroopsToXlm(stroops) {
        const n = typeof stroops === 'bigint' ? stroops : BigInt(stroops || 0);
        return Number(n) / 10_000_000;
    }

    function formatXlm(stroops) {
        return `${stroopsToXlm(stroops).toLocaleString(undefined, { maximumFractionDigits: 7 })} XLM`;
    }

    function shortAddr(addr) {
        return addr ? `${addr.slice(0, 4)}…${addr.slice(-4)}` : '';
    }

    function sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    function toast(msg, type) {
        if (window.LAKbay && window.LAKbay.showToast) window.LAKbay.showToast(msg, type);
    }

    /* ---------- DOM refs (queried lazily, modal is in the page already) ---------- */
    const $ = id => document.getElementById(id);

    function setResult(html, isError) {
        const el = $('ecofee-result');
        if (!el) return;
        el.innerHTML = html;
        el.classList.toggle('ecofee-result-error', !!isError);
    }

    /* ---------- Success popout (centered, blurs the modal) ---------- */
    function showEcoSuccess(province, link) {
        const overlay = $('ecofee-success');
        const text = $('ecofee-success-text');
        const linkEl = $('ecofee-success-link');
        if (!overlay) return;
        if (text) text.innerHTML = `You supported <strong>${province}</strong>'s local tourism fund on Stellar.`;
        if (linkEl) {
            if (link) {
                linkEl.href = link;
                linkEl.style.display = 'inline-block';
            } else {
                linkEl.style.display = 'none';
            }
        }
        overlay.style.display = 'flex';
    }

    function hideEcoSuccess() {
        const overlay = $('ecofee-success');
        if (overlay) overlay.style.display = 'none';
    }

    /* ---------- Province dropdown (custom, visited-only) ---------- */
    // Supporting local tourism only makes sense for a place you've actually been,
    // so the list mirrors the traveler's map: only provinces marked Visited (1)
    // or Stayed (2). Status lives on each Leaflet layer as `_status`, so this
    // always reflects the user's current map — guests included.
    function getVisitedProvinces() {
        const groups = (window.LAKbay && window.LAKbay.provinceGroups) || {};
        const out = [];
        Object.keys(groups).forEach(name => {
            const group = groups[name];
            const status = (group && group[0] && group[0]._status) || 0;
            if (status >= 1) out.push({ name, status });
        });
        out.sort((a, b) => a.name.localeCompare(b.name));
        return out;
    }

    function setDropdownLabel() {
        const label = $('ecofee-dropdown-label');
        if (!label) return;
        if (selectedProvince) {
            label.textContent = selectedProvince;
            label.classList.remove('placeholder');
        } else {
            label.textContent = 'Select a province…';
            label.classList.add('placeholder');
        }
    }

    // (Re)build the dropdown from the live map state. Safe to call repeatedly;
    // runs on map-ready and every time the modal opens.
    function populateProvinces() {
        const menu = $('ecofee-dropdown-menu');
        if (!menu) return;

        const visited = getVisitedProvinces();
        const names = visited.map(v => v.name);

        if (!visited.length) {
            selectedProvince = null;
            menu.innerHTML =
                '<div class="ecofee-dropdown-empty">No visited provinces yet.<br>' +
                'Mark a province as <strong>Visited</strong> or <strong>Stayed</strong> on your map, then come back to support it. 🗺️</div>';
            setDropdownLabel();
            refreshStats();
            updateWalletUI();
            return;
        }

        // Preserve the current pick if it's still valid; otherwise default to first.
        if (!selectedProvince || !names.includes(selectedProvince)) {
            selectedProvince = visited[0].name;
        }

        menu.innerHTML = visited.map(v => {
            const badge = v.status === 2
                ? '<span class="ecofee-opt-badge stayed">Stayed</span>'
                : '<span class="ecofee-opt-badge visited">Visited</span>';
            const isActive = v.name === selectedProvince;
            return `<button type="button" class="ecofee-dropdown-option${isActive ? ' active' : ''}" ` +
                `role="option" aria-selected="${isActive}" data-name="${v.name}">` +
                `<span class="ecofee-opt-name">${v.name}</span>${badge}</button>`;
        }).join('');

        menu.querySelectorAll('.ecofee-dropdown-option').forEach(btn => {
            btn.addEventListener('click', () => selectProvince(btn.dataset.name));
        });

        setDropdownLabel();
        refreshStats();
        updateWalletUI();
    }

    function selectProvince(name) {
        selectedProvince = name;
        setDropdownLabel();
        const menu = $('ecofee-dropdown-menu');
        if (menu) menu.querySelectorAll('.ecofee-dropdown-option').forEach(b => {
            const on = b.dataset.name === name;
            b.classList.toggle('active', on);
            b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        closeDropdown();
        refreshStats();
        updateWalletUI();
    }

    function toggleDropdown() {
        const dd = $('ecofee-dropdown');
        const toggle = $('ecofee-dropdown-toggle');
        if (!dd) return;
        // Don't open an empty list.
        if (!dd.classList.contains('open') && !getVisitedProvinces().length) return;
        const willOpen = !dd.classList.contains('open');
        dd.classList.toggle('open', willOpen);
        if (toggle) toggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    }

    function closeDropdown() {
        const dd = $('ecofee-dropdown');
        if (dd) dd.classList.remove('open');
        const toggle = $('ecofee-dropdown-toggle');
        if (toggle) toggle.setAttribute('aria-expanded', 'false');
    }

    window.addEventListener('lakbay:map-ready', populateProvinces);

    /* ---------- Wallet connect ---------- */
    // Core connect routine shared by the eco-fee modal button and the bucket-list
    // reward flow. Returns the connected address on success, or null (after
    // showing a toast) on any failure.
    async function acquireWallet() {
        if (typeof window.freighterApi === 'undefined') {
            toast('Freighter wallet extension not detected. Install it from freighter.app.', 'error');
            return null;
        }

        const { isConnected, error: connErr } = await window.freighterApi.isConnected();
        if (connErr) {
            toast('Could not reach Freighter.', 'error');
            return null;
        }
        if (!isConnected) {
            toast('Install or enable the Freighter extension to continue.', 'error');
            return null;
        }

        const access = await window.freighterApi.requestAccess();
        if (access.error || !access.address) {
            toast('Freighter access was not granted.', 'error');
            return null;
        }

        const net = await window.freighterApi.getNetworkDetails();
        if (net.networkPassphrase && net.networkPassphrase !== cfg.NETWORK_PASSPHRASE) {
            toast(`Switch Freighter to ${cfg.NETWORK} in the extension, then reconnect.`, 'error');
            return null;
        }

        walletAddress = access.address;
        return walletAddress;
    }

    async function connectWallet() {
        const addr = await acquireWallet();
        if (!addr) return;
        updateWalletUI();
        refreshStats();
    }

    function updateWalletUI() {
        const statusEl = $('ecofee-wallet-status');
        const connectBtn = $('ecofee-connect-btn');
        const payBtn = $('ecofee-pay-btn');
        if (!statusEl) return;

        if (walletAddress) {
            statusEl.textContent = `Connected: ${shortAddr(walletAddress)}`;
            statusEl.classList.add('connected');
            if (connectBtn) connectBtn.textContent = 'Reconnect';
        } else {
            statusEl.textContent = 'Wallet not connected';
            statusEl.classList.remove('connected');
            if (connectBtn) connectBtn.textContent = 'Connect Freighter';
        }

        const configured = cfg.isConfigured;
        $('ecofee-not-configured').style.display = configured ? 'none' : 'block';
        if (payBtn) payBtn.disabled = !(walletAddress && configured && selectedPreset && selectedProvince);
    }

    /* ---------- Amount presets ---------- */
    function renderPresets() {
        const wrap = $('ecofee-presets');
        if (!wrap || wrap.dataset.built) return;
        wrap.dataset.built = '1';
        wrap.innerHTML = cfg.FEE_PRESETS_XLM.map(
            (xlm, i) => `<button type="button" class="ecofee-preset-btn" data-xlm="${xlm}">${xlm} XLM</button>`
        ).join('');

        wrap.querySelectorAll('.ecofee-preset-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                wrap.querySelectorAll('.ecofee-preset-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                selectedPreset = parseFloat(btn.dataset.xlm);
                updateWalletUI();
            });
        });
    }

    /* ---------- Read-only stats ---------- */
    async function refreshStats() {
        const totalEl = $('ecofee-stat-total');
        const visitsEl = $('ecofee-stat-visits');
        if (!totalEl || !visitsEl || !selectedProvince) {
            if (totalEl) totalEl.textContent = '—';
            if (visitsEl) visitsEl.textContent = '—';
            return;
        }

        if (!cfg.isConfigured || !walletAddress || typeof window.StellarSdk === 'undefined') {
            totalEl.textContent = '—';
            visitsEl.textContent = '—';
            return;
        }

        totalEl.textContent = '…';
        visitsEl.textContent = '…';

        try {
            const StellarSdk = window.StellarSdk;
            const server = getServer();
            const account = await server.getAccount(walletAddress);
            const contract = new StellarSdk.Contract(cfg.CONTRACT_ID);
            const provinceSym = StellarSdk.nativeToScVal(provinceToSymbol(selectedProvince), { type: 'symbol' });

            const totalTx = new StellarSdk.TransactionBuilder(account, {
                fee: StellarSdk.BASE_FEE,
                networkPassphrase: cfg.NETWORK_PASSPHRASE
            }).addOperation(contract.call('get_total_fees', provinceSym)).setTimeout(30).build();
            const totalSim = await server.simulateTransaction(totalTx);

            // Re-fetch the account for the second simulation (sequence numbers
            // must not be reused across simulated transactions).
            const account2 = await server.getAccount(walletAddress);
            const visitsTx = new StellarSdk.TransactionBuilder(account2, {
                fee: StellarSdk.BASE_FEE,
                networkPassphrase: cfg.NETWORK_PASSPHRASE
            }).addOperation(contract.call('get_visit_count', provinceSym)).setTimeout(30).build();
            const visitsSim = await server.simulateTransaction(visitsTx);

            if (StellarSdk.rpc.Api.isSimulationSuccess(totalSim) && totalSim.result) {
                const val = StellarSdk.scValToNative(totalSim.result.retval);
                totalEl.textContent = formatXlm(val);
            } else {
                totalEl.textContent = '0 XLM';
            }
            if (StellarSdk.rpc.Api.isSimulationSuccess(visitsSim) && visitsSim.result) {
                const val = StellarSdk.scValToNative(visitsSim.result.retval);
                visitsEl.textContent = String(val);
            } else {
                visitsEl.textContent = '0';
            }
        } catch (err) {
            console.warn('Eco-fee stats lookup failed:', err);
            totalEl.textContent = '0 XLM';
            visitsEl.textContent = '0';
        }
    }

    /* ---------- Pay ---------- */
    async function payEcoFee() {
        const province = selectedProvince;

        if (!cfg.isConfigured) {
            toast('Contract not deployed yet — see contracts/eco_fee/README.md.', 'error');
            return;
        }
        if (!walletAddress) {
            toast('Connect your Freighter wallet first.', 'error');
            return;
        }
        if (!province) {
            toast('Pick a province you\'ve visited first.', 'error');
            return;
        }
        if (!selectedPreset) {
            toast('Pick an eco-fee amount.', 'error');
            return;
        }
        if (typeof window.StellarSdk === 'undefined') {
            toast('Stellar SDK failed to load — check your connection and reload.', 'error');
            return;
        }

        const payBtn = $('ecofee-pay-btn');
        if (payBtn) payBtn.disabled = true;
        setResult('Building transaction…', false);

        const StellarSdk = window.StellarSdk;
        const server = getServer();

        try {
            const account = await server.getAccount(walletAddress);
            const contract = new StellarSdk.Contract(cfg.CONTRACT_ID);
            const stroops = xlmToStroops(selectedPreset);

            const op = contract.call(
                'pay_fee',
                StellarSdk.Address.fromString(walletAddress).toScVal(),
                StellarSdk.nativeToScVal(provinceToSymbol(province), { type: 'symbol' }),
                StellarSdk.nativeToScVal(stroops, { type: 'i128' })
            );

            let tx = new StellarSdk.TransactionBuilder(account, {
                fee: StellarSdk.BASE_FEE,
                networkPassphrase: cfg.NETWORK_PASSPHRASE
            }).addOperation(op).setTimeout(60).build();

            tx = await server.prepareTransaction(tx);

            setResult('Waiting for your approval in Freighter…', false);
            const signed = await window.freighterApi.signTransaction(tx.toXDR(), {
                networkPassphrase: cfg.NETWORK_PASSPHRASE,
                address: walletAddress
            });
            if (signed.error || !signed.signedTxXdr) {
                throw new Error(signed.error || 'Signing was cancelled.');
            }

            const signedTx = StellarSdk.TransactionBuilder.fromXDR(signed.signedTxXdr, cfg.NETWORK_PASSPHRASE);

            setResult('Submitting to the network…', false);
            const sendResult = await server.sendTransaction(signedTx);
            if (sendResult.status === 'ERROR') {
                throw new Error('The network rejected the transaction.');
            }

            setResult('Confirming…', false);
            let getResult = await server.getTransaction(sendResult.hash);
            let attempts = 0;
            while (getResult.status === 'NOT_FOUND' && attempts < 15) {
                await sleep(1500);
                getResult = await server.getTransaction(sendResult.hash);
                attempts++;
            }

            if (getResult.status !== 'SUCCESS') {
                throw new Error(`Transaction status: ${getResult.status}`);
            }

            const link = `${cfg.EXPLORER_TX_BASE}/${sendResult.hash}`;
            setResult('', false);
            showEcoSuccess(province, link);
            toast(`Thanks for supporting ${province}!`, 'success');
            refreshStats();
        } catch (err) {
            console.error('Eco-fee payment failed:', err);
            const friendly = (err && err.message) ? err.message : 'Something went wrong.';
            const fundHint = friendly.toLowerCase().includes('not found')
                ? ` If your wallet has never been funded on Testnet, use <a href="https://friendbot.stellar.org/?addr=${walletAddress}" target="_blank" rel="noopener">Friendbot</a> first.`
                : '';
            setResult(`❌ ${friendly}${fundHint}`, true);
            toast('Eco-fee payment did not go through.', 'error');
        } finally {
            updateWalletUI();
        }
    }

    /* ---------- Bucket-list reward payout ---------- */
    // Called by app.js when a traveler newly completes a Bucket List goal.
    // Pays REWARD_XLM straight into their Freighter wallet, out of the contract's
    // own funded balance. The wallet is the tx source (pays the tiny fee) and the
    // recipient; the contract dedupes so each goal pays at most once per wallet.
    // `itemId` is the bucket item id (e.g. "whale-shark"); `itemLabel` is for
    // human-friendly toasts. Returns { ok, ... }.
    async function claimReward(itemId, itemLabel) {
        const reward = (cfg && cfg.REWARD_XLM) || 1;
        const label = itemLabel || itemId;

        if (!cfg || !cfg.isConfigured) {
            toast('Rewards aren\'t available yet — the eco-fee contract isn\'t configured.', 'info');
            return { ok: false, reason: 'not-configured' };
        }
        if (typeof window.StellarSdk === 'undefined') {
            toast('Stellar SDK failed to load — reload the page to earn rewards.', 'error');
            return { ok: false, reason: 'no-sdk' };
        }

        const addr = walletAddress || await acquireWallet();
        if (!addr) return { ok: false, reason: 'no-wallet' };
        updateWalletUI();

        const StellarSdk = window.StellarSdk;
        const server = getServer();
        const itemSym = provinceToSymbol(itemId);

        try {
            // Avoid a guaranteed-to-fail tx (and a needless Freighter popup) if
            // this wallet already claimed this goal on a previous device/session.
            try {
                const acctCheck = await server.getAccount(addr);
                const contractCheck = new StellarSdk.Contract(cfg.CONTRACT_ID);
                const claimedTx = new StellarSdk.TransactionBuilder(acctCheck, {
                    fee: StellarSdk.BASE_FEE,
                    networkPassphrase: cfg.NETWORK_PASSPHRASE
                }).addOperation(contractCheck.call(
                    'has_claimed',
                    StellarSdk.Address.fromString(addr).toScVal(),
                    StellarSdk.nativeToScVal(itemSym, { type: 'symbol' })
                )).setTimeout(30).build();
                const claimedSim = await server.simulateTransaction(claimedTx);
                if (StellarSdk.rpc.Api.isSimulationSuccess(claimedSim) && claimedSim.result &&
                    StellarSdk.scValToNative(claimedSim.result.retval) === true) {
                    toast(`You already earned your ${reward} XLM for “${label}”.`, 'info');
                    return { ok: false, already: true };
                }
            } catch (preErr) {
                console.warn('Reward pre-check skipped:', preErr);
            }

            toast(`Approve the ${reward} XLM reward in Freighter…`, 'info');

            const account = await server.getAccount(addr);
            const contract = new StellarSdk.Contract(cfg.CONTRACT_ID);
            const op = contract.call(
                'claim_reward',
                StellarSdk.Address.fromString(addr).toScVal(),
                StellarSdk.nativeToScVal(itemSym, { type: 'symbol' })
            );

            let tx = new StellarSdk.TransactionBuilder(account, {
                fee: StellarSdk.BASE_FEE,
                networkPassphrase: cfg.NETWORK_PASSPHRASE
            }).addOperation(op).setTimeout(60).build();

            tx = await server.prepareTransaction(tx);

            const signed = await window.freighterApi.signTransaction(tx.toXDR(), {
                networkPassphrase: cfg.NETWORK_PASSPHRASE,
                address: addr
            });
            if (signed.error || !signed.signedTxXdr) {
                throw new Error(signed.error || 'Signing was cancelled.');
            }

            const signedTx = StellarSdk.TransactionBuilder.fromXDR(signed.signedTxXdr, cfg.NETWORK_PASSPHRASE);
            const sendResult = await server.sendTransaction(signedTx);
            if (sendResult.status === 'ERROR') {
                throw new Error('The network rejected the reward transaction.');
            }

            let getResult = await server.getTransaction(sendResult.hash);
            let attempts = 0;
            while (getResult.status === 'NOT_FOUND' && attempts < 15) {
                await sleep(1500);
                getResult = await server.getTransaction(sendResult.hash);
                attempts++;
            }
            if (getResult.status !== 'SUCCESS') {
                throw new Error(`Reward status: ${getResult.status}`);
            }

            const link = `${cfg.EXPLORER_TX_BASE}/${sendResult.hash}`;
            toast(`🎉 You earned ${reward} XLM for “${label}”! It's in your Freighter wallet.`, 'success');
            console.log('Reward tx:', link);
            return { ok: true, hash: sendResult.hash, link };
        } catch (err) {
            console.error('Reward claim failed:', err);
            const msg = (err && err.message) ? err.message : 'Reward could not be sent.';
            if (msg.toLowerCase().includes('already claimed')) {
                toast(`You already earned your ${reward} XLM for “${label}”.`, 'info');
                return { ok: false, already: true };
            }
            const fundHint = msg.toLowerCase().includes('not found')
                ? ` If your wallet is brand new, fund it on Testnet with <a href="https://friendbot.stellar.org/?addr=${addr}" target="_blank" rel="noopener">Friendbot</a> first.`
                : '';
            toast(`Reward couldn't be sent: ${msg}`, 'error');
            return { ok: false, error: msg, fundHint };
        }
    }

    /* ---------- Modal open/close ---------- */
    function openModal() {
        const overlay = $('ecofee-modal');
        if (!overlay) return;
        overlay.style.display = 'flex';
        renderPresets();
        populateProvinces();
        updateWalletUI();
        setResult('', false);
        hideEcoSuccess();
    }

    function closeModal() {
        closeDropdown();
        hideEcoSuccess();
        const overlay = $('ecofee-modal');
        if (overlay) overlay.style.display = 'none';
    }

    function init() {
        const openBtn = $('btn-ecofee');
        if (openBtn) openBtn.addEventListener('click', openModal);

        const closeBtn = $('ecofee-close');
        const cancelBtn = $('ecofee-cancel');
        if (closeBtn) closeBtn.addEventListener('click', closeModal);
        if (cancelBtn) cancelBtn.addEventListener('click', closeModal);

        const overlay = $('ecofee-modal');
        if (overlay) overlay.addEventListener('click', e => { if (e.target === overlay) closeModal(); });

        const connectBtn = $('ecofee-connect-btn');
        if (connectBtn) connectBtn.addEventListener('click', connectWallet);

        const payBtn = $('ecofee-pay-btn');
        if (payBtn) payBtn.addEventListener('click', payEcoFee);

        const successDone = $('ecofee-success-done');
        if (successDone) successDone.addEventListener('click', hideEcoSuccess);

        const successOverlay = $('ecofee-success');
        if (successOverlay) successOverlay.addEventListener('click', e => {
            if (e.target === successOverlay) hideEcoSuccess();
        });

        const ddToggle = $('ecofee-dropdown-toggle');
        if (ddToggle) ddToggle.addEventListener('click', e => { e.stopPropagation(); toggleDropdown(); });

        // Close the custom dropdown when clicking outside of it.
        document.addEventListener('click', e => {
            const dd = $('ecofee-dropdown');
            if (dd && dd.classList.contains('open') && !dd.contains(e.target)) closeDropdown();
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    /* ---------- Public API (used by js/app.js bucket list) ---------- */
    window.LAKbayStellar = {
        connect: connectWallet,
        claimReward,
        rewardAmount: () => (cfg && cfg.REWARD_XLM) || 1,
        isConfigured: () => !!(cfg && cfg.isConfigured),
        hasFreighter: () => typeof window.freighterApi !== 'undefined',
        isWalletConnected: () => !!walletAddress
    };
})();
