/* Support / VIP — a small "☕ Support" button on every page.
 *
 * ▶ Your support link (Buy Me a Coffee). Change it here if you ever move to Ko-fi.
 */
const KOFI_URL = 'https://buymeacoffee.com/malimate';

/* 💛 Supporters wall: add the RotMG in-game name of everyone who supported you, one per line, e.g.
 *     'GoreMiNoge',
 * Put a ⭐ in front of a name for VIP members:  '⭐ SomeName',
 */
const SUPPORTERS = [
];

/* VIP codes: each month has its own code (you have the list in vip-codes.txt — never upload that file!).
 * Post the month's code in a members-only post on Buy Me a Coffee. Only scrambled versions (hashes) are stored here. */
const VIP_HASHES = {"2026-12":"e68ae1de5da245bab9bdee470562b77c44bd9f02829f80027e5eb71a914d0633","2027-01":"00b6b9285c472313e695807a3d714287c531b2b3b61bbb822d9b530e799fb4c7","2027-02":"0f68305900949c17d7438d94f20e0be7da63411a651ab2dbf0373f2943fc6102","2027-03":"9061a94eaaecfb44c18e275b6789b21da90ed2e174e145025bb3616f44cc84b7","2027-04":"7ae8aa9a803a7ba24848e73f8143e8716fcd6c87e15edffb15bf13ba463f8ae8","2027-05":"b5512ed70294cd897bc6b889ba69e59b7036b120ea04731d09e7675467a99511","2027-06":"2b1aa0a6436c7fa43a1dc074f09108998311e0c76e6c6f2fe2ed33f8b408b6fe","2027-07":"0ae5c3d81846e85fe64d67a7408aed27c516067ae063cdac35fde58cf92e7d9c","2027-08":"ebb885eccb08c0dd97729cb42ddeebaf8b34a024fc643d21bba303eb84598dc4","2027-09":"652ae0378ed8ec450399ff38b8f05ff4a84f631d21f89d5468a05bc65d2d07b3","2027-10":"92672df0053d8c5e55629f3f766162ed27d596a5e7c90693277103ae6e2e1f01","2027-11":"508af2fcc734618e760c19eabd500373e2da12a337e974d73f84810e6385f84b","2027-12":"f3a56458fb90ca28bd3f735e40e00aa69fc1fd9ba626c53f4b4cd942f59f188e"};

/* Lifetime VIP codes (never expire). To switch one off, delete its line here. Codes themselves are only in your private vip-lifetime-codes.txt. */
const VIP_LIFETIME = ["cfb91207be81572449cacc5aa2871e0e5dbb0cf84923577ef485691eaed638b7","0d55fa45ad8255841d7cb84c87e586ac55e0ed5742be36b297a5120dcf0d7cc7","01d9b2f20d56abfceca3de24fd2c6c671d857b2886b856f661b9d78aeced5a38","4ecd05e5a1919fb4ad56663cd698bf225f570e3a39215ce619112c730481c8f0","01818370c00d8597370f069b23d259510209560128b608ba30bab35479a92d70","a84fe3178a4e95f039dfdc8e3f6af3afb43538debbafc4ed165f1cbd249cd9d0","5858c60589c5e75bbc82e16a4842510aaf48f78ffe52ebc2fae8bcb0cecca048","ee47b0abfc399ba2ae8a0a757d7b584de191de12e08b60be03862d872f5f2c68","517ce186dff653adc2fa8f013b854d8dfc4f0c944f6cd36f615ef3d41543789f","c7caeb4ef0d57800fea2a316e06d475d21233cf67e121626fd42bb19aa1918ef"];

(function () {
    'use strict';
    const KEY = 'ui:vip';
    const month = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
    function isVip() {
        try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return !!(v && (v.month === month() || (v.life && VIP_LIFETIME.includes(v.life)))); } catch (e) { return false; }
    }
    window.rotmgIsVip = isVip;

    const css = `
    .sup-pill { position: fixed; right: 14px; bottom: 14px; z-index: 900; background: #c8a951; color: #15151f; border: 0; border-radius: 999px;
        padding: 9px 15px; font: 600 13px system-ui, sans-serif; cursor: pointer; box-shadow: 0 4px 14px rgba(0,0,0,.45); }
    .sup-pill:hover { filter: brightness(1.08); }
    body.is-vip .sup-pill { background: linear-gradient(90deg, #ffd84d, #ffb52e); }
    .sup-back { position: fixed; inset: 0; z-index: 950; background: rgba(0,0,0,.6); display: flex; align-items: center; justify-content: center; padding: 16px; }
    .sup-back[hidden] { display: none; }
    .sup-box { background: #1c1c2a; border: 1px solid #3a3a55; border-radius: 14px; max-width: 420px; width: 100%; padding: 20px; color: #ddd;
        font: 14px/1.45 system-ui, sans-serif; position: relative; max-height: 90vh; overflow-y: auto; }
    .sup-box h3 { margin: 0 0 6px; color: #c8a951; font-size: 20px; }
    .sup-box p { margin: 6px 0; color: #aaa; }
    .sup-x { position: absolute; top: 8px; right: 12px; background: none; border: 0; color: #888; font-size: 22px; cursor: pointer; }
    .sup-kofi { display: block; text-align: center; margin: 12px 0; padding: 11px; border-radius: 10px; background: #ffdd00; color: #111 !important;
        font-weight: 700; text-decoration: none; }
    .sup-kofi.off { background: #333; color: #888 !important; pointer-events: none; }
    .sup-perks { margin: 8px 0 12px; padding-left: 18px; color: #ccc; }
    .sup-row { display: flex; gap: 6px; }
    .sup-row input { flex: 1; min-width: 0; padding: 9px 10px; border-radius: 8px; border: 1px solid #3a3a55; background: #12121c; color: #eee;
        text-transform: uppercase; font: 600 14px monospace; }
    .sup-row button { padding: 9px 14px; border-radius: 8px; border: 0; background: #c8a951; color: #15151f; font-weight: 700; cursor: pointer; }
    .sup-msg { min-height: 20px; margin-top: 6px; font-size: 13px; }
    .sup-msg.ok { color: #6fdc8c; } .sup-msg.bad { color: #ff7b7b; }
    .sup-wall { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0; max-height: 40vh; overflow-y: auto; }
    .sup-wall span { padding: 4px 10px; border-radius: 999px; background: #2a2a3c; color: #eee; font: 600 13px system-ui, sans-serif; }
    .sup-wall span.vip { background: linear-gradient(90deg, #ffd84d, #ffb52e); color: #2a1d00; }
    .sup-empty { color: #888; font-style: italic; }
    .sup-thanks-btn { display: inline-block; margin: 10px 0 0 8px; background: #2a2a3c; color: #ffd84d; border: 1px solid #c8a951; border-radius: 4px;
        padding: 7px 13px; font: 700 14px system-ui, sans-serif; cursor: pointer; }
    .vip-badge { display: inline-block; margin-left: 6px; padding: 1px 7px; border-radius: 999px; font: 700 11px system-ui, sans-serif;
        background: linear-gradient(90deg, #ffd84d, #ffb52e); color: #2a1d00; vertical-align: middle; }
    /* VIP looks (thank-you cosmetics) */
    body.is-vip .idle-bar { border-color: #ffd84d !important; box-shadow: 0 0 14px rgba(255, 216, 77, .25); }
    body.is-vip .hero-card { border-color: rgba(255, 216, 77, .55) !important; }
    body.is-vip .sim-stage { border-color: #ffd84d !important; box-shadow: 0 0 18px rgba(255, 216, 77, .18) inset; }
    @media (max-width: 600px) { .sup-pill { right: 10px; bottom: 10px; padding: 8px 12px; font-size: 12px; } }
    `;
    const st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);

    const back = document.createElement('div');
    back.className = 'sup-back';
    back.hidden = true;
    back.innerHTML =
        '<div class="sup-box" role="dialog" aria-label="Support the site">' +
        '<button type="button" class="sup-x" aria-label="Close">×</button>' +
        '<h3>☕ Support the site</h3>' +
        '<p>This site is free and made by one fan. If you like it, you can buy me a coffee — it helps a lot! 💛</p>' +
        '<a class="sup-kofi" target="_blank" rel="noopener">☕ Buy me a coffee</a>' +
        '<p><b style="color:#ffd84d">VIP members</b> get a monthly code in a members-only post. VIP gives you:</p>' +
        '<ul class="sup-perks"><li>⭐ VIP badge on the site</li><li>Golden look in Realm Idle and Bag Sim</li><li>A big thank you from me 🙏</li></ul>' +
        '<div class="sup-row"><input type="text" id="sup-code" placeholder="VIP-XXXX-XXXX" maxlength="20" autocomplete="off"><button type="button" id="sup-go">Activate</button></div>' +
        '<div class="sup-msg" id="sup-msg"></div>' +
        '<button type="button" class="sup-thanks-btn" id="sup-open-wall" style="margin-left:0">💛 Supporters</button>' +
        '</div>';
    const wall = document.createElement('div');
    wall.className = 'sup-back';
    wall.hidden = true;
    function renderWall() {
        const vip = isVip();
        wall.innerHTML = '<div class="sup-box" role="dialog" aria-label="Supporters"><button type="button" class="sup-x" aria-label="Close">×</button>' +
            '<h3>💛 Thank you!</h3>' +
            (vip ? '<p style="color:#ffd84d"><b>⭐ You are a VIP. Thank you so much for supporting the site!</b></p>' : '') +
            '<p>These amazing people keep the tracker, Bag Sim and Realm Idle alive:</p>' +
            '<div class="sup-wall">' + (SUPPORTERS.length ? SUPPORTERS.map(n => { const v = /^⭐/.test(n); return '<span class="' + (v ? 'vip' : '') + '">' + String(n).replace(/[<>&"]/g, '') + '</span>'; }).join('')
                : '<span class="sup-empty">Be the first supporter! ☕</span>') + '</div>' +
            '<p>Supported me? Tell me your RotMG name and you\'ll be added here.</p></div>';
    }
    function openWall() { renderWall(); wall.hidden = false; }
    window.openSupporters = openWall;
    wall.addEventListener('click', e => { if (e.target === wall || e.target.closest('.sup-x')) wall.hidden = true; });

    function render() {
        const vip = isVip();
        document.body.classList.toggle('is-vip', vip);
        const foot = document.querySelector('footer a[href*="buymeacoffee"]');
        if (foot) foot.textContent = vip ? '⭐ VIP' : '☕ Support';
        const k = back.querySelector('.sup-kofi');
        if (KOFI_URL) { k.href = KOFI_URL; k.classList.remove('off'); k.textContent = '☕ Buy me a coffee'; }
        else { k.removeAttribute('href'); k.classList.add('off'); k.textContent = 'Ko-fi link coming soon'; }
        const fame = document.getElementById('idle-fame');
        if (fame && fame.parentNode) {
            let b = fame.parentNode.querySelector('.vip-badge');
            if (vip && !b) { b = document.createElement('span'); b.className = 'vip-badge'; b.textContent = '⭐ VIP'; fame.parentNode.appendChild(b); }
            if (!vip && b) b.remove();
        }
        if (vip) {
            setMsg('⭐ VIP is active until the end of this month. Thank you!', 'ok');
        }
        document.dispatchEvent(new CustomEvent('vipchange', { detail: { vip } }));
    }
    function setMsg(t, cls) { const m = back.querySelector('#sup-msg'); m.textContent = t; m.className = 'sup-msg ' + (cls || ''); }

    async function sha256(s) {
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
        return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    async function activate() {
        const code = back.querySelector('#sup-code').value.trim().toUpperCase().replace(/\s+/g, '');
        if (!code) return;
        if (!window.crypto || !crypto.subtle) { setMsg('Open the site with https:// to use codes.', 'bad'); return; }
        const m = month(), h = await sha256('rotmgtracker:' + code);
        if (VIP_LIFETIME.includes(h)) {                         // lifetime code: VIP forever (until its line is removed above)
            try { localStorage.setItem(KEY, JSON.stringify({ life: h })); } catch (e) {}
            render(); setMsg('⭐ Lifetime VIP activated. Thank you!', 'ok');
            return;
        }
        if (!VIP_HASHES[m]) { setMsg('No VIP code for this month yet.', 'bad'); return; }
        if (h === VIP_HASHES[m]) {
            try { localStorage.setItem(KEY, JSON.stringify({ month: m })); } catch (e) {}
            render();
        } else {
            setMsg('That code is not right for this month.', 'bad');
        }
    }

    back.addEventListener('click', e => { if (e.target === back || e.target.closest('.sup-x')) back.hidden = true; });
    back.querySelector('#sup-go').addEventListener('click', activate);
    back.querySelector('#sup-open-wall').addEventListener('click', () => { back.hidden = true; openWall(); });
    back.querySelector('#sup-code').addEventListener('keydown', e => { if (e.key === 'Enter') activate(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { back.hidden = true; wall.hidden = true; } });

    function init() {
        document.body.appendChild(back);
        document.body.appendChild(wall);
        // 💛 Supporters button next to the Buy Me a Coffee link in the footer
        const bmc = document.querySelector('footer a[href*="buymeacoffee"]');
        if (bmc) bmc.addEventListener('click', e => { e.preventDefault(); back.hidden = false; });   // opens the support window (coffee link + VIP code)
        if (bmc && !document.querySelector('.sup-thanks-foot')) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'sup-thanks-btn sup-thanks-foot';
            b.textContent = '💛 Supporters';
            b.addEventListener('click', openWall);
            bmc.insertAdjacentElement('afterend', b);
        }
        render();
        setTimeout(render, 1500);          // Realm Idle draws its top bar a bit later
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
