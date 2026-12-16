/* Sync & Transfer: keep ALL your progress (trackers, Bag Sim, Realm Idle, Daily Guess…) on every device.
 * Live sync: the save is stored online (Supabase) under a secret sync key, no account needed.
 * Transfer code: no server, the whole save is packed into one text code (backup / one-time move). */
(function () {
    'use strict';
    const PREFIX = 'RTX1.';
    // Supabase: only the public URL + publishable key belong here (never the secret / service_role key)
    const SB_URL = 'https://jyxetilxdtwcqakegrlt.supabase.co';
    const SB_KEY = 'sb_publishable_5lCZmIB1n-esJIvgP7_c_A_RPwCMA-6';
    const META = 'ui:sync';                                    // this device's sync settings (never synced itself)
    const PUSH_EVERY = 60 * 1000;

    // ---- packing ----
    const toB64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
    const fromB64 = str => { const s = atob(str.replace(/-/g, '+').replace(/_/g, '/')); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
    async function squeeze(bytes, way) {
        const stream = new Blob([bytes]).stream().pipeThrough(way === 'in' ? new CompressionStream('deflate-raw') : new DecompressionStream('deflate-raw'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    function check(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

    function collect() {
        const data = {};
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k === 'ui:skip-count' || k === META) continue; // device-only settings stay on this device
            data[k] = localStorage.getItem(k);
        }
        return data;
    }
    async function makeCode(data) {
        const json = JSON.stringify({ site: 'rotmgtracker.com', v: 1, t: Date.now(), data: data || collect() });
        const raw = new TextEncoder().encode(json);
        const packed = window.CompressionStream ? await squeeze(raw, 'in') : raw;
        const body = (window.CompressionStream ? 'z' : 'p') + toB64(packed);
        return PREFIX + body + '.' + check(body);
    }
    async function readCode(code) {
        const c = String(code || '').replace(/\s+/g, '');
        if (!c.startsWith(PREFIX)) throw new Error('That is not a transfer code.');
        const rest = c.slice(PREFIX.length), dot = rest.lastIndexOf('.');
        const body = rest.slice(0, dot), sum = rest.slice(dot + 1);
        if (dot < 0 || check(body) !== sum) throw new Error('The code is cut off or changed. Copy the whole code again.');
        let bytes = fromB64(body.slice(1));
        if (body[0] === 'z') {
            if (!window.DecompressionStream) throw new Error('This browser is too old to read the code. Update it and try again.');
            bytes = await squeeze(bytes, 'out');
        }
        const save = JSON.parse(new TextDecoder().decode(bytes));
        if (!save || save.site !== 'rotmgtracker.com' || typeof save.data !== 'object') throw new Error('That is not a RotMG Tracker transfer code.');
        return save;
    }

    // ---- replace this device's progress with a save ----
    function applySave(save, meta) {
        window.RT_NO_SAVE = true;                               // stop open games from saving over the new data
        const keep = localStorage.getItem('ui:skip-count');
        localStorage.clear();
        Object.keys(save.data).forEach(k => { try { localStorage.setItem(k, save.data[k]); } catch (err) {} });
        if (keep) localStorage.setItem('ui:skip-count', keep);
        if (meta) localStorage.setItem(META, JSON.stringify(meta));
    }

    // ---- live sync ----
    let meta = (() => { try { return JSON.parse(localStorage.getItem(META)) || {}; } catch (e) { return {}; } })();
    let state = 'off', lastErr = '', busy = false;
    const saveMeta = () => { try { localStorage.setItem(META, JSON.stringify(meta)); } catch (e) {} };
    const dataHash = data => check(JSON.stringify(Object.keys(data).sort().map(k => [k, data[k]])));
    function newKey() {
        const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = new Uint32Array(16);
        crypto.getRandomValues(r);
        let k = 'RT';
        for (let i = 0; i < 16; i++) { if (i % 4 === 0) k += '-'; k += abc[r[i] % abc.length]; }
        return k;                                               // e.g. RT-K7QM-2XPA-9DHN-W4TB
    }
    const cleanKey = k => String(k || '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
    async function rpc(name, body, keepalive) {
        const r = await fetch(SB_URL + '/rest/v1/rpc/' + name, {
            method: 'POST', keepalive: !!keepalive,
            headers: { apikey: SB_KEY, 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        if (!r.ok) throw new Error('Server ' + r.status);
        return r.json();
    }
    async function pull(key) {                                  // → { data, updated } or null
        const rows = await rpc('rotmg_get', { p_key: key });
        return rows && rows[0] ? { data: rows[0].data, updated: +rows[0].updated } : null;
    }
    function setState(s, err) { state = s; lastErr = err || ''; paint(); }
    async function push(leaving) {
        if (!meta.on || !meta.key || busy || window.RT_NO_SAVE) return;
        const data = collect(), h = dataHash(data);
        if (h === meta.hash) { if (state !== 'error') setState('ok'); return; }
        busy = true;
        try {
            const code = await makeCode(data), updated = Date.now();
            if (code.length > 480000) throw new Error('Save is too big to sync');
            setState('busy');
            const ok = await rpc('rotmg_put', { p_key: meta.key, p_data: code, p_updated: updated }, leaving && code.length < 60000);
            if (ok === true) { meta.hash = h; meta.at = updated; meta.last = Date.now(); saveMeta(); setState('ok'); }
            else { busy = false; await syncDown(true); return; }  // another device saved something newer
        } catch (e) { setState('error', e.message); }
        busy = false;
    }
    async function syncDown(auto) {                             // load the online save if it is newer than ours
        if (!meta.on || !meta.key) return false;
        setState('busy');
        let remote;
        try { remote = await pull(meta.key); } catch (e) { setState('error', e.message); return false; }
        if (remote && remote.updated > (meta.at || 0)) {
            let save;
            try { save = await readCode(remote.data); } catch (e) { setState('error', 'Online save is broken'); return false; }
            meta.at = remote.updated; meta.hash = dataHash(save.data); meta.last = Date.now();
            applySave(save, meta);
            if (auto) location.reload();
            return true;
        }
        meta.last = Date.now(); saveMeta();
        setState('ok');
        return false;
    }
    async function startSync() {                                // first device: new key, upload now
        meta = { key: newKey(), on: true, at: 0, hash: null, shown: false };
        saveMeta();
        await push();
        if (state === 'ok') msg('✅ Sync is on! Write down your key, you need it on your other devices.', 'ok');
        else msg('Could not reach the server: ' + lastErr + '. It will retry by itself.', 'bad');
        paint(true);
    }
    async function joinSync(key) {                              // other device: use an existing key
        key = cleanKey(key);
        if (key.length < 16) { msg('That key is too short. It looks like RT-XXXX-XXXX-XXXX-XXXX.', 'bad'); return; }
        let remote;
        try { remote = await pull(key); } catch (e) { msg('Could not reach the server: ' + e.message, 'bad'); return; }
        if (!remote) { msg('No save found for that key. Check for typos.', 'bad'); return; }
        if (!confirm('Load your synced save from ' + new Date(remote.updated).toLocaleString() + '?\n\nThe progress on THIS device will be replaced by it.')) return;
        meta = { key, on: true, at: 0, hash: null, shown: true };
        saveMeta();
        if (await syncDown(false)) { msg('✅ Connected! Loading your save…', 'ok'); setTimeout(() => location.reload(), 700); }
        else msg('Connected.', 'ok');
    }
    function stopSync() {
        if (!confirm('Stop syncing on this device?\n\nYour progress stays here and online, but this device stops saving and loading. You can connect again later with your key.')) return;
        meta = {}; try { localStorage.removeItem(META); } catch (e) {}
        setState('off');
        msg('Sync stopped on this device.', 'ok');
    }
    const ago = t => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago'; };

    // ---- window ----
    const css = `
    .tx-back { position: fixed; inset: 0; z-index: 960; background: rgba(0,0,0,.65); display: flex; align-items: center; justify-content: center; padding: 16px; }
    .tx-back[hidden] { display: none; }
    .tx-box { background: #1c1c2a; border: 1px solid #3a3a55; border-radius: 14px; max-width: 460px; width: 100%; padding: 20px; color: #ddd;
        font: 14px/1.45 system-ui, sans-serif; position: relative; max-height: 90vh; overflow-y: auto; }
    .tx-box h3 { margin: 0 0 6px; color: #c8a951; font-size: 19px; }
    .tx-box h4 { margin: 14px 0 4px; color: #eee; }
    .tx-box p { margin: 4px 0; color: #aaa; font-size: 13px; }
    .tx-x { position: absolute; top: 8px; right: 12px; background: none; border: 0; color: #888; font-size: 22px; cursor: pointer; }
    .tx-box textarea { width: 100%; box-sizing: border-box; min-height: 90px; margin: 6px 0; padding: 8px; border-radius: 8px; border: 1px solid #3a3a55;
        background: #12121c; color: #ddd; font: 11px monospace; word-break: break-all; }
    .tx-row { display: flex; gap: 6px; flex-wrap: wrap; }
    .tx-row button { padding: 9px 14px; border-radius: 8px; border: 0; background: #c8a951; color: #15151f; font-weight: 700; cursor: pointer; }
    .tx-row button.tx-sec { background: #2c2c40; color: #ddd; }
    .tx-msg { min-height: 18px; font-size: 13px; margin-top: 4px; }
    .tx-msg.ok { color: #6fdc8c; } .tx-msg.bad { color: #ff7b7b; }
    .tx-open { cursor: pointer; }
    .tx-sync { background: #15151f; border: 1px solid #2e3a2e; border-radius: 10px; padding: 10px 12px; margin: 10px 0 4px; }
    .tx-sync input { flex: 1; min-width: 0; padding: 9px; border-radius: 8px; border: 1px solid #3a3a55; background: #12121c; color: #ddd; font: 13px monospace; text-transform: uppercase; }
    .tx-key { font: 700 15px monospace; color: #ffd84d; letter-spacing: 1px; background: #12121c; border-radius: 6px; padding: 6px 10px; display: inline-block; margin: 4px 0; user-select: all; }
    .tx-warn { color: #ffb86b !important; }
    .tx-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-left: 6px; vertical-align: middle; background: #666; }
    .tx-dot.ok { background: #4ade80; box-shadow: 0 0 6px #4ade80; } .tx-dot.busy { background: #facc15; } .tx-dot.error { background: #f87171; }
    .tx-small { font-size: 11px !important; color: #777 !important; }
    `;
    const st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);

    const back = document.createElement('div');
    back.className = 'tx-back';
    back.hidden = true;
    back.innerHTML =
        '<div class="tx-box" role="dialog" aria-label="Transfer progress">' +
        '<button type="button" class="tx-x" aria-label="Close">×</button>' +
        '<h3>🔄 Sync & Transfer</h3>' +
        '<p>Keeps <b>everything</b> on all your devices: all trackers, Bag Sim, Realm Idle, Daily Guess and your wishlist.</p>' +
        '<div class="tx-sync" id="tx-sync"></div>' +
        '<h4 style="margin-top:16px">Or move it once with a code</h4><p class="tx-small">Works without sync, also as a backup.</p>' +
        '<h4>1. On this device</h4><p>Make a code and send it to yourself (Discord, WhatsApp, email…).</p>' +
        '<div class="tx-row"><button type="button" id="tx-make">Make my code</button><button type="button" class="tx-sec" id="tx-copy" hidden>📋 Copy</button></div>' +
        '<textarea id="tx-out" readonly hidden></textarea>' +
        '<h4>2. On the other device</h4><p>Open this site there, press 🔄 Transfer and paste the code. ⚠ It replaces the progress on that device.</p>' +
        '<textarea id="tx-in" placeholder="RTX1.…"></textarea>' +
        '<div class="tx-row"><button type="button" id="tx-load">Load code</button></div>' +
        '<div class="tx-msg" id="tx-msg"></div>' +
        '</div>';

    function msg(t, cls) { const m = back.querySelector('#tx-msg'); m.textContent = t; m.className = 'tx-msg ' + (cls || ''); }
    let showKey = false;
    function paint(reveal) {
        if (reveal) showKey = true;
        document.querySelectorAll('.tx-open .tx-dot').forEach(d => { d.className = 'tx-dot ' + state; d.hidden = !meta.on; d.title = meta.on ? (state === 'error' ? 'Sync problem: ' + lastErr : 'Sync is on') : ''; });
        const box = back.querySelector('#tx-sync');
        if (!box) return;
        if (!meta.on) {
            box.innerHTML = '<h4 style="margin:0 0 4px">☁ Live sync (PC ⇄ phone)</h4>' +
                '<p>Your progress saves online by itself and loads on your other devices. No account, no email, no password: just a secret key.</p>' +
                '<div class="tx-row" style="margin:8px 0"><button type="button" id="tx-start">☁ Start sync on this device</button></div>' +
                '<p>Already syncing on another device? Enter your key:</p>' +
                '<div class="tx-row"><input id="tx-key-in" placeholder="RT-XXXX-XXXX-XXXX-XXXX" maxlength="30" autocomplete="off"><button type="button" id="tx-join">Connect</button></div>';
            return;
        }
        const txt = state === 'busy' ? 'Syncing…' : state === 'error' ? 'Problem: ' + lastErr + ' (will retry)' : 'Synced' + (meta.last ? ' ' + ago(meta.last) : '');
        box.innerHTML = '<h4 style="margin:0 0 4px">☁ Live sync is on <span class="tx-dot ' + state + '"></span></h4>' +
            '<p>' + txt + '. Saves every minute and when you leave the page.</p>' +
            '<p>Your key: <span class="tx-key">' + (showKey ? meta.key : 'RT-••••-••••-••••-••••') + '</span></p>' +
            '<div class="tx-row"><button type="button" class="tx-sec" id="tx-show">' + (showKey ? '🙈 Hide key' : '👁 Show key') + '</button><button type="button" class="tx-sec" id="tx-keycopy">📋 Copy key</button><button type="button" class="tx-sec" id="tx-now">⟳ Sync now</button><button type="button" class="tx-sec" id="tx-stop">Stop syncing</button></div>' +
            '<p class="tx-warn">⚠ Write your key down somewhere safe! It is the only way to get your save back. Anyone with your key can load and change your save, so don\'t share it.</p>' +
            '<p class="tx-small">Use one device at a time: the newest save always wins. Saves are stored in the tracker\'s database (Supabase). Unused saves may be deleted after a year.</p>';
    }
    function open() { back.hidden = false; msg(''); paint(); }
    window.openTransfer = open;

    back.addEventListener('click', async e => {
        if (e.target === back || e.target.closest('.tx-x')) { back.hidden = true; return; }
        const id = e.target.id;
        if (id === 'tx-start') { e.target.disabled = true; await startSync(); return; }
        if (id === 'tx-join') { await joinSync(back.querySelector('#tx-key-in').value); return; }
        if (id === 'tx-show') { showKey = !showKey; paint(); return; }
        if (id === 'tx-keycopy') { try { await navigator.clipboard.writeText(meta.key); msg('📋 Key copied. Keep it safe!', 'ok'); } catch (err) { showKey = true; paint(); msg('Select the key and copy it.', 'ok'); } return; }
        if (id === 'tx-now') { await push(); if (state === 'ok') await syncDown(true); paint(); msg(state === 'error' ? 'Sync problem: ' + lastErr : '✅ Up to date.', state === 'error' ? 'bad' : 'ok'); return; }
        if (id === 'tx-stop') { stopSync(); return; }
        if (id === 'tx-make') {
            try {
                const code = await makeCode();
                const out = back.querySelector('#tx-out');
                out.value = code;
                out.hidden = false;
                back.querySelector('#tx-copy').hidden = false;
                msg('Code ready (' + Math.ceil(code.length / 1024) + ' KB of text). It is a snapshot: make a new one each time you switch devices.', 'ok');
            } catch (err) { msg('Could not make the code: ' + err.message, 'bad'); }
        }
        if (id === 'tx-copy') {
            const out = back.querySelector('#tx-out');
            try { await navigator.clipboard.writeText(out.value); msg('📋 Copied! Now paste it on your other device.', 'ok'); }
            catch (err) { out.select(); document.execCommand('copy'); msg('📋 Copied!', 'ok'); }
        }
        if (id === 'tx-load') {
            let save;
            try { save = await readCode(back.querySelector('#tx-in').value); }
            catch (err) { msg(err.message, 'bad'); return; }
            const n = Object.keys(save.data).length;
            if (!confirm('Load progress from ' + new Date(save.t).toLocaleString() + '?\n\nEverything on THIS device (trackers, Bag Sim, Realm Idle…) will be replaced.')) return;
            if (meta.on) { meta.hash = null; meta.at = Date.now(); }  // a loaded code becomes the newest synced save
            applySave(save, meta.on ? meta : null);
            msg('✅ Loaded ' + n + ' saved things. Reloading…', 'ok');
            setTimeout(() => location.reload(), 700);
        }
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') back.hidden = true; });

    function addButton() {
        const reset = document.getElementById('reset-btn');
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tool-btn tx-open';
        b.innerHTML = '🔄 Sync<span class="tx-dot" hidden></span>';
        b.title = 'Sync or move all your progress to another phone or PC';
        b.addEventListener('click', open);
        if (reset && reset.parentNode) { reset.insertAdjacentElement('beforebegin', b); return; }
        const links = document.querySelector('.game-links-top');
        if (links) { b.className = 'game-link tx-open'; links.appendChild(b); return; }
        document.body.appendChild(b);
    }
    function init() {
        document.body.appendChild(back);
        addButton();
        if (!meta.on) return;
        setState('busy');
        syncDown(true).then(loaded => { if (!loaded) push(); });     // newer save online? load it. Else upload ours.
        setInterval(() => push(), PUSH_EVERY);
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') push(true); else syncDown(true); });
        window.addEventListener('pagehide', () => push(true));
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
