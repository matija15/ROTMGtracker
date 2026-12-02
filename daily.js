// =====================================================================
// DAILY GUESS — one mystery white bag item per day (same for everyone)
// Items come from script_wb.js, so new white bags join the pool automatically.
// Saved in this browser under "ui:daily:..." keys (never touches tracker progress).
// =====================================================================
(function () {
    const MAX_TRIES = 8;
    const LAUNCH = Date.UTC(2026, 11, 2);            // Daily #1 = 2 Dec 2026
    const DIFF = ['easy', 'medium', 'hard', 'exalt'];
    const PIXELS = [3, 4, 5, 6, 8, 11, 15, 20];      // picture sharpness per wrong guess
    const STATS_KEY = 'ui:daily-stats';

    const $ = id => document.getElementById(id);
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : '';

    let pool = [];          // unique items
    let byName = new Map();
    let answer = null;
    let guesses = [];       // item names
    let finished = false;
    let won = false;
    let practice = false;
    let dayKey = '';
    let dayNum = 0;
    let suggestIndex = 0;
    const spriteCache = new Map();

    // ---------- helpers ----------
    function todayKey() {
        const d = new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    function dayNumber(key) {
        const [y, m, d] = key.split('-').map(Number);
        return Math.round((Date.UTC(y, m - 1, d) - LAUNCH) / 86400000) + 1;
    }
    function hash(str) {                              // FNV-1a
        let h = 0x811c9dc5;
        for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
        return h >>> 0;
    }
    function pickDaily(key) {
        let best = null, bestH = Infinity;
        pool.forEach(it => { const h = hash(key + '|' + it.name); if (h < bestH) { bestH = h; best = it; } });
        return best;
    }
    function load(key, fallback) {
        try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
    }
    function save(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* ignore */ }
    }
    function toast(msg) {
        const t = $('toast');
        t.textContent = msg;
        t.classList.add('show');
        clearTimeout(t._timer);
        t._timer = setTimeout(() => t.classList.remove('show'), 2500);
    }

    // ---------- build the item pool from White Bags ----------
    function buildPool(data) {
        const map = new Map();
        data.forEach(section => {
            section.items.forEach(item => {
                let entry = map.get(item.name);
                if (!entry) {
                    entry = { name: item.name, img: item.img, type: item.type, difficulty: item.difficulty,
                              dungeons: [], bossImg: section.bossImg, graves: section.graves || 0 };
                    map.set(item.name, entry);
                }
                if (!entry.dungeons.includes(section.dungeon)) entry.dungeons.push(section.dungeon);
            });
        });
        pool = [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
        byName = map;
    }

    // ---------- mystery picture ----------
    function getSprite(src) {
        if (spriteCache.has(src)) return spriteCache.get(src);
        const p = new Promise(res => {
            const img = new Image();
            img.onload = () => res(img);
            img.onerror = () => res(null);
            img.src = src;
        });
        spriteCache.set(src, p);
        return p;
    }
    function drawMystery() {
        const cv = $('dg-canvas');
        const g = cv.getContext('2d');
        const wrong = guesses.length;
        const size = finished ? 0 : PIXELS[Math.min(wrong, PIXELS.length - 1)];
        getSprite(answer.img).then(img => {
            g.clearRect(0, 0, cv.width, cv.height);
            if (!img) return;
            g.imageSmoothingEnabled = false;
            if (!size) {
                g.drawImage(img, 0, 0, cv.width, cv.height);
            } else {
                const tmp = document.createElement('canvas');
                tmp.width = size; tmp.height = size;
                const tg = tmp.getContext('2d');
                tg.imageSmoothingEnabled = true;
                tg.drawImage(img, 0, 0, size, size);
                g.drawImage(tmp, 0, 0, size, size, 0, 0, cv.width, cv.height);
            }
        });
        cv.classList.toggle('revealed', finished);
        const left = MAX_TRIES - guesses.length;
        $('dg-tries').textContent = finished ? (won ? 'Solved in ' + guesses.length + '!' : 'It was…')
            : left + (left === 1 ? ' try left' : ' tries left');
        const hint = $('dg-hint');
        if (!finished && guesses.length >= 5) {
            hint.hidden = false;
            hint.innerHTML = '💡 Hint: it starts with <b>' + esc(answer.name.charAt(0)) + '</b>' +
                (guesses.length >= 7 ? ' and drops in <b>' + esc(answer.dungeons[0]) + '</b>' : '');
        } else hint.hidden = true;
    }

    // ---------- compare a guess ----------
    function compare(g) {
        const sameDungeon = g.dungeons.some(d => answer.dungeons.includes(d));
        const di = DIFF.indexOf(g.difficulty), ai = DIFF.indexOf(answer.difficulty);
        return {
            dungeon: sameDungeon ? 'ok' : 'no',
            type: g.type === answer.type ? 'ok' : 'no',
            diff: di === ai ? 'ok' : (ai > di ? 'up' : 'down'),
            graves: g.graves === answer.graves ? 'ok' : (answer.graves > g.graves ? 'up' : 'down')
        };
    }

    function cell(state, label, extraClass) {
        const arrow = state === 'up' ? ' ↑' : state === 'down' ? ' ↓' : '';
        const cls = state === 'ok' ? 'ok' : state === 'no' ? 'no' : 'near';
        return '<div class="dg-cell ' + cls + (extraClass ? ' ' + extraClass : '') + '">' + label + arrow + '</div>';
    }

    function rowHTML(name, animate) {
        const g = byName.get(name);
        if (!g) return '';
        const c = compare(g);
        const right = g.name === answer.name;
        const dungeonLabel = g.dungeons.length > 1 ? esc(g.dungeons[0]) + ' +' + (g.dungeons.length - 1) : esc(g.dungeons[0]);
        return '<div class="dg-row' + (animate ? ' dg-anim' : '') + '">' +
            '<div class="dg-cell dg-item ' + (right ? 'ok' : '') + '"><img src="' + esc(g.img) + '" alt=""><span>' + esc(g.name) + '</span></div>' +
            cell(c.dungeon, dungeonLabel, 'dg-small') +
            cell(c.type, cap(g.type)) +
            cell(c.diff, cap(g.difficulty)) +
            cell(c.graves, String(g.graves)) +
            '</div>';
    }

    function renderBoard(animateLast) {
        const rows = guesses.map((n, i) => rowHTML(n, animateLast && i === guesses.length - 1)).reverse();
        $('dg-rows').innerHTML = rows.join('');
        $('dg-input-row').hidden = finished;
        drawMystery();
        renderResult();
    }

    // ---------- result + share ----------
    function emojiRows() {
        const map = { ok: '🟩', no: '🟥', up: '⬆️', down: '⬇️' };
        return guesses.map(n => {
            const c = compare(byName.get(n));
            return [c.dungeon, c.type, c.diff, c.graves].map(s => map[s]).join('');
        }).join('\n');
    }
    function shareText() {
        const head = practice ? 'RotMG Daily Guess (practice)' : 'RotMG Daily Guess #' + dayNum;
        return head + ' — ' + (won ? guesses.length : 'X') + '/' + MAX_TRIES + '\n' + emojiRows() + '\nrotmgtracker.com/daily';
    }
    function renderResult() {
        const box = $('dg-result');
        if (!finished) { box.hidden = true; return; }
        box.hidden = false;
        box.className = 'dg-result ' + (won ? 'win' : 'lose');
        box.innerHTML =
            '<img src="' + esc(answer.img) + '" alt="">' +
            '<div class="dg-result-text">' +
            '<div class="dg-result-title">' + (won ? '🎉 You got it!' : '💀 Out of tries') + '</div>' +
            '<div>The item was <b>' + esc(answer.name) + '</b> from <b>' + esc(answer.dungeons.join(', ')) + '</b>.</div>' +
            (practice ? '' : '<div class="dg-next">Next item in <span id="dg-countdown"></span></div>') +
            '</div>' +
            '<div class="dg-result-btns">' +
            '<button type="button" class="tool-btn" id="dg-share-btn">📋 Copy result</button>' +
            (practice ? '<button type="button" class="tool-btn" id="dg-again-btn">🎲 Another one</button>' : '') +
            '</div>';
        $('dg-share-btn').onclick = () => {
            const text = shareText();
            (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject())
                .then(() => toast('Copied! Paste it in Discord'))
                .catch(() => prompt('Copy your result:', text));
        };
        if ($('dg-again-btn')) $('dg-again-btn').onclick = startPractice;
        tickCountdown();
    }
    function tickCountdown() {
        const el = $('dg-countdown');
        if (!el) return;
        const now = new Date();
        const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
        let s = Math.max(0, Math.floor((next - now) / 1000));
        const h = Math.floor(s / 3600); s %= 3600;
        const m = Math.floor(s / 60); s %= 60;
        el.textContent = h + 'h ' + String(m).padStart(2, '0') + 'm ' + String(s).padStart(2, '0') + 's';
        if (h === 0 && m === 0 && s === 0 && !practice) setTimeout(() => location.reload(), 1500);
    }
    setInterval(tickCountdown, 1000);

    // ---------- stats ----------
    function getStats() {
        return load(STATS_KEY, { played: 0, wins: 0, streak: 0, maxStreak: 0, lastDay: '', dist: {} });
    }
    function recordResult() {
        if (practice) return;
        const st = getStats();
        if (st.lastDay === dayKey) return;
        const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
        const yKey = yesterday.getFullYear() + '-' + String(yesterday.getMonth() + 1).padStart(2, '0') + '-' + String(yesterday.getDate()).padStart(2, '0');
        st.played++;
        if (won) {
            st.wins++;
            st.streak = (st.lastWin === yKey) ? st.streak + 1 : 1;
            st.lastWin = dayKey;
            st.maxStreak = Math.max(st.maxStreak, st.streak);
            st.dist[guesses.length] = (st.dist[guesses.length] || 0) + 1;
        } else {
            st.streak = 0;
            st.dist.X = (st.dist.X || 0) + 1;
        }
        st.lastDay = dayKey;
        save(STATS_KEY, st);
    }
    function showStats() {
        const st = getStats();
        const max = Math.max(1, ...Object.values(st.dist));
        let bars = '';
        for (let i = 1; i <= MAX_TRIES; i++) {
            const n = st.dist[i] || 0;
            bars += '<div class="dg-bar-row"><span>' + i + '</span><div class="dg-bar" style="width:' + Math.max(6, n / max * 100) + '%">' + n + '</div></div>';
        }
        bars += '<div class="dg-bar-row"><span>✗</span><div class="dg-bar lose" style="width:' + Math.max(6, (st.dist.X || 0) / max * 100) + '%">' + (st.dist.X || 0) + '</div></div>';
        $('dg-modal-body').innerHTML =
            '<h3>Your Daily Guess stats</h3>' +
            '<div class="dg-stat-grid">' +
            '<div><b>' + st.played + '</b>Played</div>' +
            '<div><b>' + (st.played ? Math.round(st.wins / st.played * 100) : 0) + '%</b>Won</div>' +
            '<div><b>' + st.streak + '</b>Streak</div>' +
            '<div><b>' + st.maxStreak + '</b>Best streak</div>' +
            '</div><h4>Guesses needed</h4>' + bars;
        $('dg-modal').hidden = false;
    }

    // ---------- guessing ----------
    function makeGuess(name) {
        if (finished) return;
        const item = byName.get(name);
        if (!item) { toast('Pick an item from the list'); return; }
        if (guesses.includes(name)) { toast('You already guessed that'); return; }
        guesses.push(name);
        if (name === answer.name) { finished = true; won = true; }
        else if (guesses.length >= MAX_TRIES) { finished = true; won = false; }
        if (!practice) save('ui:daily:' + dayKey, { answer: answer.name, guesses });
        if (finished) {
            recordResult();
            if (!practice) countEvent(won ? 'daily-won' : 'daily-lost');
        } else if (guesses.length === 1 && !practice) countEvent('daily-started');
        $('dg-input').value = '';
        hideSuggest();
        renderBoard(true);
    }

    function countEvent(name) {
        if (localStorage.getItem('ui:skip-count') === 'true') return;
        if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: name, title: name, event: true });
    }

    // ---------- autocomplete ----------
    function matches(q) {
        q = q.toLowerCase().trim();
        if (!q) return [];
        const starts = [], contains = [];
        pool.forEach(it => {
            if (guesses.includes(it.name)) return;
            const n = it.name.toLowerCase();
            if (n.startsWith(q)) starts.push(it);
            else if (n.includes(q)) contains.push(it);
        });
        return starts.concat(contains).slice(0, 8);
    }
    function showSuggest() {
        const list = matches($('dg-input').value);
        const box = $('dg-suggest');
        if (!list.length) { hideSuggest(); return; }
        suggestIndex = Math.min(suggestIndex, list.length - 1);
        box.innerHTML = list.map((it, i) =>
            '<div class="dg-opt' + (i === suggestIndex ? ' sel' : '') + '" data-name="' + esc(it.name) + '">' +
            '<img src="' + esc(it.img) + '" alt=""><span>' + esc(it.name) + '</span></div>').join('');
        box.hidden = false;
    }
    function hideSuggest() { $('dg-suggest').hidden = true; suggestIndex = 0; }

    function wireInput() {
        const input = $('dg-input');
        input.addEventListener('input', () => { suggestIndex = 0; showSuggest(); });
        input.addEventListener('focus', showSuggest);
        input.addEventListener('keydown', e => {
            const opts = [...$('dg-suggest').querySelectorAll('.dg-opt')];
            if (e.key === 'ArrowDown' && opts.length) { e.preventDefault(); suggestIndex = (suggestIndex + 1) % opts.length; showSuggest(); }
            else if (e.key === 'ArrowUp' && opts.length) { e.preventDefault(); suggestIndex = (suggestIndex - 1 + opts.length) % opts.length; showSuggest(); }
            else if (e.key === 'Enter') {
                e.preventDefault();
                if (opts.length) makeGuess(opts[suggestIndex].getAttribute('data-name'));
                else makeGuess(findExact(input.value));
            } else if (e.key === 'Escape') hideSuggest();
        });
        $('dg-suggest').addEventListener('mousedown', e => {
            const opt = e.target.closest('.dg-opt');
            if (opt) { e.preventDefault(); makeGuess(opt.getAttribute('data-name')); }
        });
        document.addEventListener('click', e => { if (!e.target.closest('.dg-search')) hideSuggest(); });
        $('dg-guess-btn').addEventListener('click', () => {
            const opts = $('dg-suggest').querySelectorAll('.dg-opt');
            if (!$('dg-suggest').hidden && opts.length) makeGuess(opts[suggestIndex].getAttribute('data-name'));
            else makeGuess(findExact(input.value) || (matches(input.value)[0] || {}).name);
        });
        $('dg-stats-btn').addEventListener('click', showStats);
        $('dg-practice-btn').addEventListener('click', startPractice);
        $('dg-back-daily').addEventListener('click', startDaily);
        $('dg-modal').addEventListener('click', e => {
            if (e.target.id === 'dg-modal' || e.target.classList.contains('dg-close')) $('dg-modal').hidden = true;
        });
    }
    function findExact(v) {
        v = String(v || '').toLowerCase().trim();
        const it = pool.find(x => x.name.toLowerCase() === v);
        return it ? it.name : '';
    }

    // ---------- modes ----------
    function startDaily() {
        practice = false;
        dayKey = todayKey();
        dayNum = dayNumber(dayKey);
        answer = pickDaily(dayKey);
        const saved = load('ui:daily:' + dayKey, null);
        guesses = (saved && saved.answer === answer.name && Array.isArray(saved.guesses))
            ? saved.guesses.filter(n => byName.has(n)) : [];
        won = guesses.includes(answer.name);
        finished = won || guesses.length >= MAX_TRIES;
        $('dg-number').textContent = '#' + dayNum;
        $('dg-mode-banner').hidden = true;
        renderBoard(false);
    }
    function startPractice() {
        practice = true;
        let next;
        do { next = pool[Math.floor(Math.random() * pool.length)]; } while (pool.length > 1 && answer && next.name === answer.name);
        answer = next;
        guesses = []; finished = false; won = false;
        $('dg-number').textContent = '';
        $('dg-mode-banner').hidden = false;
        renderBoard(false);
        $('dg-input').focus();
    }

    // ---------- go ----------
    wireInput();
    window.loadTrackerData('script_wb.js')
        .then(data => {
            buildPool(data);
            startDaily();
        })
        .catch(err => {
            const e = $('dg-error');
            e.hidden = false;
            e.textContent = "Couldn't load the items. If you opened this file directly, use Live Server or the real site instead. (" + err.message + ')';
        });
})();
