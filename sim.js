// =====================================================================
// BAG SIM — open bags in any dungeon. Just for fun.
//  - Whites come from script_wb.js, shinies from script_s.js, ST pieces from script.js
//  - Brown / pink / purple / blue / red bags + extra cyan UTs come from LOOT lists below (with pictures)
//  - Open spins a CS:GO-style reel, Auto spin keeps spinning by itself
// ALL DROP RATES BELOW ARE MADE UP — they are not the real game's.
// Saved in this browser under "ui:sim..." keys (never touches tracker progress).
// =====================================================================
(function () {
    // ---------- made-up odds (change these freely) ----------
    const WHITE_RATE = { easy: 120, medium: 250, hard: 400, exalt: 600 }; // 1 in X per item per run
    const MAX_WHITE_CHANCE = 0.12;   // never more than 12% for any white in one run
    const SHINY_CHANCE = 1 / 30;     // a white turns shiny (if a shiny version exists)
    const ST_CHANCE = 1 / 80;        // orange bag, only in dungeons that drop ST pieces
    const BLUE_CHANCE = 1 / 14;      // stat potion
    const PURPLE_CHANCE = 1 / 6;
    const PINK_CHANCE = 1 / 3;
    // Item rarity like the real game: each step is a new roll (Uncommon 50%, then Rare 37.5%, Legendary 25%, Divine 12.5%)
    const RARITIES = ['Common', 'Uncommon', 'Rare', 'Legendary', 'Divine'];
    const RARITY_UP = [0.5, 0.375, 0.25, 0.125];
    function rollRarity(start) {
        let r = start || 0;
        while (r < 4 && Math.random() < RARITY_UP[r]) r++;
        return r;
    }
    function addR(map, key, r) {
        const a = map[key] || (map[key] = [0, 0, 0, 0, 0]);
        a[r]++;
    }
    const RED_CHANCE = 1 / 220;      // red bag: event items
    const CYAN_EXTRA_CHANCE = 1 / 70; // cyan UTs that are not on the White Bags page
    const PITY_MAX = 150;            // runs without orange/white -> next one is guaranteed
    const BOOST_RUNS = 50;
    const BOOST_COST = 100;                 // Realm Idle fame
    const BOOST_MULT = 1.5;

    const SAVE_KEY = 'ui:sim';
    const SOUND_KEY = 'ui:sim-sound';

    // Bag pictures. If a file is missing, a recoloured white bag is used until you add it.
    const BAG_DIR = 'rotmg sheet/bags/';
    const BAGS = {
        brown:  { label: 'Brown bag',  file: 'brown.png',  fallback: 'white.png', filter: 'sepia(1) saturate(3.5) hue-rotate(-12deg) brightness(0.55)' },
        pink:   { label: 'Pink bag',   file: 'pink.png' },
        purple: { label: 'Purple bag', file: 'purple.png' },
        cyan:   { label: 'Cyan bag',   file: 'cyan.png' },
        blue:   { label: 'Blue bag',   file: 'blue.png',   fallback: 'cyan.png', filter: 'hue-rotate(18deg) saturate(1.6) brightness(0.62)' },
        red:    { label: 'Red bag',    file: 'red.png' },
        orange: { label: 'Orange bag', file: 'orange.png' },
        white:  { label: 'White bag',  file: 'white.png' },
        shiny:  { label: 'Shiny!',     file: 'white.png' }
    };
    const ORDER = ['brown', 'pink', 'purple', 'cyan', 'blue', 'orange', 'red', 'white', 'shiny'];
    // In the real game the starter-dungeon UTs (our "easy" items) drop in the cyan bag, not the white one
    // These White Bags items also drop in the cyan bag in the real game
    const CYAN_NAMES = new Set(["Amulet of Dispersion", "Barely Attuned Magic Thingy", "Candy Ring", "Lethargic Sentience", "Precisely Calibrated Stringstick", "Toy Knife", "Unstable Anomaly"]);
    const utBagFor = it => (it.difficulty === 'easy' || CYAN_NAMES.has(it.name)) ? 'cyan' : 'white';
    const RANK = k => ORDER.indexOf(k);

    // Loot for the common bags. Plain text works fine; add img for a picture,
    // and dungeon: "..." if it only drops in one dungeon.
    const LOOT_DIR = 'rotmg sheet/loot/';
    const TEXT_LOOT = {
        brown: [
            { name: 'Health Potion', img: LOOT_DIR + 'health-potion.png', weight: 4 },
            { name: 'Magic Potion', img: LOOT_DIR + 'magic-potion.png', weight: 4 },
            { name: 'Ring of Minor Defense', img: LOOT_DIR + 'ring-of-minor-defense.png' },
            { name: 'Forgotten Log', img: LOOT_DIR + 'forgotten-log.png', dungeon: 'Deadwater Docks', weight: 6 },
            { name: 'Spectral Prison Ration', img: LOOT_DIR + 'spectral-prison-ration.png', dungeon: 'Spectral Penitentiary', weight: 6 }
        ],
        pink: [
            { name: 'Blue Steel Dagger', img: LOOT_DIR + 'blue-steel-dagger.png', weight: 2 },
            { name: 'Dirk', img: LOOT_DIR + 'dirk.png', weight: 2 },
            { name: 'Broad Sword', img: LOOT_DIR + 'broad-sword.png', weight: 2 },
            { name: 'Hardwood Bow', img: LOOT_DIR + 'hardwood-bow.png', weight: 2 },
            { name: 'Reinforced Bow', img: LOOT_DIR + 'reinforced-bow.png', weight: 2 },
            { name: 'Firebrand Staff', img: LOOT_DIR + 'firebrand-staff.png', weight: 2 },
            { name: 'Force Wand', img: LOOT_DIR + 'force-wand.png', weight: 2 },
            { name: 'Energy Staff', img: LOOT_DIR + 'energy-staff.png' },
            { name: 'Fire Wand', img: LOOT_DIR + 'fire-wand.png' },
            { name: 'Kendo Stick', img: LOOT_DIR + 'kendo-stick.png' }
        ],
        purple: [
            { name: 'Fire Dagger', img: LOOT_DIR + 'fire-dagger.png' },
            { name: 'Golden Bow', img: LOOT_DIR + 'golden-bow.png' },
            { name: 'Wand of Death', img: LOOT_DIR + 'wand-of-death.png' },
            { name: 'Staff of Horror', img: LOOT_DIR + 'staff-of-horror.png' },
            { name: 'Blazing Blades', img: LOOT_DIR + 'blazing-blades.png' },
            { name: 'Spellblade of Nightmares', img: LOOT_DIR + 'spellblade-of-nightmares.png' },
            { name: 'Gilded Longbow', img: LOOT_DIR + 'gilded-longbow.png' },
            { name: 'Ragetalon Dagger', img: LOOT_DIR + 'ragetalon-dagger.png' },
            { name: 'Garnet Blades', img: LOOT_DIR + 'garnet-blades.png' },
            { name: "Drakerider's Flail", img: LOOT_DIR + 'drakeriders-flail.png' },
            { name: "Dragonsoul Sword", img: LOOT_DIR + 'dragonsoul-sword.png' },
            { name: "Morning Star of Hidden Secrets", img: LOOT_DIR + 'morning-star-of-hidden-secrets.png' },
            { name: "Wand of Deep Sorcery", img: LOOT_DIR + 'wand-of-deep-sorcery.png' },
            { name: "Spellblade of Arcane Magic", img: LOOT_DIR + 'spellblade-of-arcane-magic.png' },
            { name: "Staff of Necrotic Arcana", img: LOOT_DIR + 'staff-of-necrotic-arcana.png' },
            { name: "Emerald Longbow", img: LOOT_DIR + 'emerald-longbow.png' },
            { name: "Verdant Bow", img: LOOT_DIR + 'verdant-bow.png' },
            { name: "Buster Katana", img: LOOT_DIR + 'buster-katana.png' },
            { name: "Cactus Juice", img: LOOT_DIR + 'cactus-juice.png' },
            { name: "Cloudstrike Tachi", img: LOOT_DIR + 'cloudstrike-tachi.png' },
            { name: "Coral Juice", img: LOOT_DIR + 'coral-juice.png' },
            { name: "Gilded Flail", img: LOOT_DIR + 'gilded-flail.png' },
            { name: "Golden Sword", img: LOOT_DIR + 'golden-sword.png' },
            { name: "Greater Health Potion", img: LOOT_DIR + 'greater-health-potion.png' },
            { name: "Greater Magic Potion", img: LOOT_DIR + 'greater-magic-potion.png' },
            { name: "Healing Ichor", img: LOOT_DIR + 'healing-ichor.png' },
            { name: "Herbal Tincture", img: LOOT_DIR + 'herbal-tincture.png' },
            { name: "Hunter's Longbow", img: LOOT_DIR + 'hunters-longbow.png' },
            { name: "Mithril Dagger", img: LOOT_DIR + 'mithril-dagger.png' },
            { name: "Morning Star of Mystic Light", img: LOOT_DIR + 'morning-star-of-mystic-light.png' },
            { name: "Pollen Powder", img: LOOT_DIR + 'pollen-powder.png' },
            { name: "Redwood Bow", img: LOOT_DIR + 'redwood-bow.png' },
            { name: "Royal Blades", img: LOOT_DIR + 'royal-blades.png' },
            { name: "Spellblade of Decimation", img: LOOT_DIR + 'spellblade-of-decimation.png' },
            { name: "Staff of Destruction", img: LOOT_DIR + 'staff-of-destruction.png' },
            { name: "Wand of Arcane Flame", img: LOOT_DIR + 'wand-of-arcane-flame.png' }
        ],
        blue: [
            { name: "Potion of Life", img: LOOT_DIR + 'potion-of-life.png', weight: 4 },
            { name: "Potion of Mana", img: LOOT_DIR + 'potion-of-mana.png', weight: 4 },
            { name: "Potion of Attack", img: LOOT_DIR + 'potion-of-attack.png', weight: 4 },
            { name: "Potion of Defense", img: LOOT_DIR + 'potion-of-defense.png', weight: 4 },
            { name: "Potion of Speed", img: LOOT_DIR + 'potion-of-speed.png', weight: 4 },
            { name: "Potion of Dexterity", img: LOOT_DIR + 'potion-of-dexterity.png', weight: 4 },
            { name: "Potion of Vitality", img: LOOT_DIR + 'potion-of-vitality.png', weight: 4 },
            { name: "Potion of Wisdom", img: LOOT_DIR + 'potion-of-wisdom.png', weight: 4 },
            { name: "Greater Potion of Life", img: LOOT_DIR + 'greater-potion-of-life.png' },
            { name: "Greater Potion of Mana", img: LOOT_DIR + 'greater-potion-of-mana.png' },
            { name: "Greater Potion of Attack", img: LOOT_DIR + 'greater-potion-of-attack.png' },
            { name: "Greater Potion of Defense", img: LOOT_DIR + 'greater-potion-of-defense.png' },
            { name: "Greater Potion of Speed", img: LOOT_DIR + 'greater-potion-of-speed.png' },
            { name: "Greater Potion of Dexterity", img: LOOT_DIR + 'greater-potion-of-dexterity.png' },
            { name: "Greater Potion of Vitality", img: LOOT_DIR + 'greater-potion-of-vitality.png' },
            { name: "Greater Potion of Wisdom", img: LOOT_DIR + 'greater-potion-of-wisdom.png' },
            { name: "Mystery Stat Pot", img: LOOT_DIR + 'mystery-stat-pot.png' },
            { name: "Elderfrost Heirloom", img: LOOT_DIR + 'elderfrost-heirloom.png', dungeon: "Realm Whites", weight: 1 }
        ],
        red: [
            { name: "Acrobat's Edge", img: LOOT_DIR + 'acrobats-edge.png' },
            { name: "Beach Shovel", img: LOOT_DIR + 'beach-shovel.png' },
            { name: "Beach Umbrella", img: LOOT_DIR + 'beach-umbrella.png' },
            { name: "Blooming Bouquet", img: LOOT_DIR + 'blooming-bouquet.png' },
            { name: "Blossom Bow", img: LOOT_DIR + 'blossom-bow.png' },
            { name: "Carnival's Conjurer", img: LOOT_DIR + 'carnivals-conjurer.png' },
            { name: "Dreamcaster", img: LOOT_DIR + 'dreamcaster.png' },
            { name: "Dual Pops", img: LOOT_DIR + 'dual-pops.png' },
            { name: "Eternal Bloom Wand", img: LOOT_DIR + 'eternal-bloom-wand.png' },
            { name: "Flip-Flops", img: LOOT_DIR + 'flip-flops.png' },
            { name: "Floral Edge Katana", img: LOOT_DIR + 'floral-edge-katana.png' },
            { name: "Floral Guard Armor", img: LOOT_DIR + 'floral-guard-armor.png' },
            { name: "Jacket of Blossoms", img: LOOT_DIR + 'jacket-of-blossoms.png' },
            { name: "Leaf Woven Robe", img: LOOT_DIR + 'leaf-woven-robe.png' },
            { name: "Life Jacket", img: LOOT_DIR + 'life-jacket.png' },
            { name: "Lion Tamer", img: LOOT_DIR + 'lion-tamer.png' },
            { name: "Longbow of the Void", img: LOOT_DIR + 'longbow-of-the-void.png' },
            { name: "Morning Star of the Void", img: LOOT_DIR + 'morning-star-of-the-void.png' },
            { name: "Petal Strike Sword", img: LOOT_DIR + 'petal-strike-sword.png' },
            { name: "Pool Noodle", img: LOOT_DIR + 'pool-noodle.png' },
            { name: "Ring of Radiant Petals", img: LOOT_DIR + 'ring-of-radiant-petals.png' },
            { name: "Ringmaster's Bow", img: LOOT_DIR + 'ringmasters-bow.png' },
            { name: "Rosebite Dagger", img: LOOT_DIR + 'rosebite-dagger.png' },
            { name: "Spellblade of the Void", img: LOOT_DIR + 'spellblade-of-the-void.png' },
            { name: "Summer Dress", img: LOOT_DIR + 'summer-dress.png' },
            { name: "Swim Tube", img: LOOT_DIR + 'swim-tube.png' },
            { name: "Throwing Knives", img: LOOT_DIR + 'throwing-knives.png' },
            { name: "Void Blades", img: LOOT_DIR + 'void-blades.png' },
            { name: "Void Flail", img: LOOT_DIR + 'void-flail.png' },
            { name: "Void Tachi", img: LOOT_DIR + 'void-tachi.png' },
            { name: "Water Pistol", img: LOOT_DIR + 'water-pistol.png' }
        ],
        cyan: [
            { name: "An Icicle", img: LOOT_DIR + 'an-icicle.png' },
            { name: "Bow of Eternal Frost", img: LOOT_DIR + 'bow-of-eternal-frost.png' },
            { name: "Bow of Nightmares", img: LOOT_DIR + 'bow-of-nightmares.png' },
            { name: "Corrupted Cleaver", img: LOOT_DIR + 'corrupted-cleaver.png' },
            { name: "Dagger of the Terrible Talon", img: LOOT_DIR + 'dagger-of-the-terrible-talon.png' },
            { name: "Frostbite", img: LOOT_DIR + 'frostbite.png' },
            { name: "Helmet Rune", img: LOOT_DIR + 'helmet-rune.png' },
            { name: "Present Dispensing Wand", img: LOOT_DIR + 'present-dispensing-wand.png' },
            { name: "Salju", img: LOOT_DIR + 'salju.png' },
            { name: "Shield Rune", img: LOOT_DIR + 'shield-rune.png' },
            { name: "Skull-splitter Sword", img: LOOT_DIR + 'skull-splitter-sword.png' },
            { name: "Staff of Horrific Knowledge", img: LOOT_DIR + 'staff-of-horrific-knowledge.png' },
            { name: "Staff of Yuletide Carols", img: LOOT_DIR + 'staff-of-yuletide-carols.png' },
            { name: "Sword Rune", img: LOOT_DIR + 'sword-rune.png' },
            { name: "Vial of Pure Darkness", img: LOOT_DIR + 'vial-of-pure-darkness.png' },
            { name: "Wand of Ancient Terror", img: LOOT_DIR + 'wand-of-ancient-terror.png' },
            { name: "Wine Cellar Incantation", img: LOOT_DIR + 'wine-cellar-incantation.png' }
        ]
    };
    // Pick loot for a bag in the current dungeon -> { name, img }
    function lootFor(kind) {
        const list = (TEXT_LOOT[kind] || []).map(x => typeof x === 'string' ? { name: x } : x)
            .filter(x => !x.dungeon || (current && x.dungeon === current.dungeon));
        const total = list.reduce((s, x) => s + (x.weight || 1), 0);
        let r = Math.random() * total;
        for (const x of list) { r -= (x.weight || 1); if (r <= 0) return { name: x.name, img: x.img || null }; }
        return list.length ? { name: list[0].name, img: list[0].img || null } : { name: '' };
    }

    const $ = id => document.getElementById(id);
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const pick = arr => arr[Math.floor(Math.random() * arr.length)];

    let sections = [];
    let shinyImg = new Map();       // white name -> shiny picture
    let stBySection = new Map();    // section -> [ST items]
    let stImg = new Map();          // ST name -> picture
    let whiteImg = new Map();       // white name -> picture
    let easyNames = new Set();      // UTs that drop in the cyan bag
    let current = null;
    let busy = false;               // reel spinning / instant animation
    let auto = null;                // running auto-run state
    // like the game: shinies are always Rare or better; Kendo Stick & Jewel Eye Katana shinies are always Divine
    const DIVINE_SHINY = new Set(['Kendo Stick', 'Jewel Eye Katana']);
    const shinyMinR = name => DIVINE_SHINY.has(name) ? 4 : 2;
    let stats = load();
    let soundOn = localStorage.getItem(SOUND_KEY) !== 'off';
    const bagSrc = {};              // kind -> { src, filter }

    function fresh() {
        return { runs: 0, whites: 0, shinies: 0, st: 0, dry: 0, worst: 0, pity: 0, boost: 0,
                 loot: {}, stLoot: {}, xLoot: {}, lootR: {}, stLootR: {}, pots: {}, divine: 0, bags: {}, best: null };
    }
    function load() {
        let st;
        try { st = Object.assign(fresh(), JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); } catch (e) { st = fresh(); }
        Object.keys(st.loot).forEach(k => {                // older shinies (from before rarity, or Common/Uncommon) → at least Rare
            if (!/ \(Shiny\)$/.test(k)) return;
            const lo = shinyMinR(k.replace(/ \(Shiny\)$/, ''));
            const a = (st.lootR[k] || [0, 0, 0, 0, 0]).slice();
            a[0] = Math.max(0, (st.loot[k] || 0) - a[1] - a[2] - a[3] - a[4]);
            for (let i = 0; i < lo; i++) { if (lo === 4) st.divine += a[i]; a[lo] += a[i]; a[i] = 0; }
            st.lootR[k] = a;
        });
        return st;
    }
    let saveTimer = null;
    function save(now) {
        clearTimeout(saveTimer);
        const write = () => { if (window.RT_NO_SAVE) return; try { localStorage.setItem(SAVE_KEY, JSON.stringify(stats)); } catch (e) { /* ignore */ } };
        if (now) write(); else saveTimer = setTimeout(write, 400);
    }
    function toast(msg) {
        const t = $('toast');
        t.textContent = msg;
        t.classList.add('show');
        clearTimeout(t._timer);
        t._timer = setTimeout(() => t.classList.remove('show'), 2600);
    }
    function wishNames() {
        try { return new Set((JSON.parse(localStorage.getItem('ui:wishlist') || '[]')).map(w => w.name)); } catch (e) { return new Set(); }
    }

    // ---------- bag pictures (with fallback while files are missing) ----------
    function prepareBags() {
        return Promise.all(Object.keys(BAGS).map(kind => new Promise(res => {
            const b = BAGS[kind];
            const img = new Image();
            img.onload = () => { bagSrc[kind] = { src: BAG_DIR + b.file, filter: '' }; res(); };
            img.onerror = () => { bagSrc[kind] = { src: BAG_DIR + (b.fallback || 'white.png'), filter: b.filter || '' }; res(); };
            img.src = BAG_DIR + b.file;
        })));
    }
    function bagImgTag(kind, cls) {
        const b = bagSrc[kind] || { src: BAG_DIR + 'white.png', filter: '' };
        return '<img class="' + (cls || '') + '" src="' + esc(b.src) + '"' + (b.filter ? ' style="--bagf:' + b.filter + '"' : '') + ' data-kind="' + kind + '" alt="">';
    }

    // ---------- sound (tiny synth, no files) ----------
    let ctx = null;
    function beep(notes, type, vol) {
        if (!soundOn) return;
        try {
            ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
            const t0 = ctx.currentTime;
            notes.forEach(([freq, at, len]) => {
                const o = ctx.createOscillator(), g = ctx.createGain();
                o.type = type; o.frequency.value = freq;
                g.gain.setValueAtTime(0.0001, t0 + at);
                g.gain.exponentialRampToValueAtTime(vol, t0 + at + 0.01);
                g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
                o.connect(g); g.connect(ctx.destination);
                o.start(t0 + at); o.stop(t0 + at + len + 0.05);
            });
        } catch (e) { /* no audio */ }
    }
    const SOUNDS = {
        tick:   () => beep([[1400, 0, 0.03]], 'square', 0.02),
        brown:  () => beep([[110, 0, 0.15]], 'triangle', 0.12),
        pink:   () => beep([[330, 0, 0.12], [392, 0.06, 0.15]], 'triangle', 0.08),
        purple: () => beep([[392, 0, 0.12], [494, 0.06, 0.12], [587, 0.12, 0.2]], 'triangle', 0.08),
        cyan:   () => beep([[587, 0, 0.15], [740, 0.07, 0.15], [880, 0.14, 0.3]], 'square', 0.05),
        blue:   () => beep([[523, 0, 0.12], [659, 0.07, 0.2]], 'sine', 0.1),
        red:    () => beep([[392, 0, 0.15], [523, 0.07, 0.15], [659, 0.14, 0.15], [784, 0.21, 0.4]], 'sawtooth', 0.05),
        orange: () => beep([[440, 0, 0.18], [554, 0.08, 0.18], [659, 0.16, 0.18], [880, 0.24, 0.45]], 'sawtooth', 0.045),
        white:  () => beep([[523, 0, 0.25], [659, 0.08, 0.25], [784, 0.16, 0.25], [1047, 0.24, 0.55]], 'square', 0.06),
        shiny:  () => beep([[784, 0, 0.2], [988, 0.07, 0.2], [1175, 0.14, 0.2], [1568, 0.21, 0.25], [1976, 0.3, 0.7]], 'sine', 0.12)
    };

    // ---------- data ----------
    const norm = s => String(s).toLowerCase().replace(/[’‘`]/g, "'").replace(/\([^)]*\)/g, '').replace(/^the /, '').trim();
    function mapStItems(stData) {
        const REALM = ['realm', 'mid plains', 'dead church', 'haunted hallows'];
        sections.forEach(sec => stBySection.set(sec, []));
        stData.forEach(set => set.items.forEach(item => {
            stImg.set(item.name, item.img);
            const loc = String(item.location || '');
            if (/forge/i.test(loc)) return;                // crafted, not dropped
            const parts = loc.split(',').map(norm).filter(Boolean);
            sections.forEach(sec => {
                const d = norm(sec.dungeon);
                const isRealm = /realm whites/i.test(sec.dungeon);
                if (parts.some(p => p === d || (isRealm && REALM.includes(p)))) stBySection.get(sec).push(item);
            });
        }));
    }

    // ---------- dungeon picker ----------
    function whiteChance(section) {
        const sum = section.items.reduce((s, it) => s + 1 / (WHITE_RATE[it.difficulty] || WHITE_RATE.medium), 0);
        return { scale: sum > MAX_WHITE_CHANCE ? MAX_WHITE_CHANCE / sum : 1, any: Math.min(sum, MAX_WHITE_CHANCE) };
    }
    // dungeon difficulty groups (RealmEye graves)
    const DIFF_GROUPS = ['Realm & easy', 'Medium', 'Hard', 'Very hard', 'Endgame'];
    const diffGroup = sec => { const g = sec.graves || 1; return g <= 2.5 ? 0 : g <= 4.5 ? 1 : g <= 6.5 ? 2 : g <= 8.5 ? 3 : 4; };
    function fillSelect() {
        const sel = $('sim-select');
        const groups = DIFF_GROUPS.map(g => ({ g, list: [] }));
        sections.forEach((sec, i) => groups[diffGroup(sec)].list.push(i));
        sel.innerHTML = groups.filter(x => x.list.length).map(x =>
            '<optgroup label="' + x.g + '">' + x.list.sort((a, b) => (sections[a].graves || 0) - (sections[b].graves || 0))
                .map(i => '<option value="' + i + '">' + esc(sections[i].dungeon) + '</option>').join('') + '</optgroup>').join('');
        let last = parseInt(localStorage.getItem('ui:sim-dungeon'), 10);
        if (isNaN(last) || !sections[last]) last = sections.findIndex(s => /oryx/i.test(s.dungeon));
        if (last < 0) last = 0;
        choose(last);
        sel.addEventListener('change', () => choose(parseInt(sel.value, 10)));
    }
    function choose(i) {
        current = sections[i];
        try { localStorage.setItem('ui:sim-dungeon', String(i)); } catch (e) { /* ignore */ }
        $('sim-select').value = String(i);
        $('sim-boss').src = current.bossImg;
        renderPool();
    }
    // Realm Idle: items sold / fed / lost there are gone, items heroes found there count
    function idleFame() {               // Realm Idle fame minus Loot Boosts it hasn't seen yet
        let idle = {};
        try { idle = JSON.parse(localStorage.getItem('ui:idle')) || {}; } catch (e) {}
        const spent = Number(localStorage.getItem('ui:fame-spent')) || 0;
        return Math.max(0, Math.floor((idle.fame || 0) - Math.max(0, spent - (idle.simSpentSeen || 0))));
    }
    function idleDiff() {
        let idle = {};
        try { idle = JSON.parse(localStorage.getItem('ui:idle')) || {}; } catch (e) {}
        const usedB = {}, foundB = {}, usedR = {}, foundR = {};
        const sumUp = (src, byBase, byKey) => Object.keys(src || {}).forEach(k => {
            const i = k.lastIndexOf('#');
            const base = i < 0 ? k : k.slice(0, i);
            byBase[base] = (byBase[base] || 0) + src[k];
            byKey[i < 0 ? k + '#0' : k] = (byKey[i < 0 ? k + '#0' : k] || 0) + src[k];
        });
        sumUp(idle.used, usedB, usedR);
        sumUp(idle.found, foundB, foundR);
        const left = (key, c) => (c || 0) + (foundB[key] || 0) - (usedB[key] || 0);
        return { usedB, foundB, usedR, foundR, left };
    }

    function missingIn(sec, left) {
        const w = sec.items.filter(it => left(it.name, stats.loot[it.name]) <= 0).length;
        const st = (stBySection.get(sec) || []).filter(it => left('st:' + it.name, stats.stLoot[it.name]) <= 0).length;
        const sh = sec.items.filter(it => shinyImg.has(it.name) && left(it.name + ' (Shiny)', stats.loot[it.name + ' (Shiny)']) <= 0).length;
        return { w, st, sh };
    }
    function missingLabel(sec, left) {
        const m = missingIn(sec, left), parts = [];
        if (m.w) parts.push('⬜ ' + m.w + ' white');
        if (m.st) parts.push('🟧 ' + m.st + ' ST');
        if (m.sh) parts.push('✨ ' + m.sh + ' shiny');
        return parts.length ? '  —  missing: ' + parts.join(' · ') : '  ✓ complete';
    }

    // ---------- item finder: search + "show what I'm missing" ----------
    let finderMode = null;            // null | 'white' | 'st' | 'shiny'
    function allEntries(left) {
        const out = [];
        sections.forEach((sec, i) => {
            sec.items.forEach(it => {
                out.push({ kind: 'white', name: it.name, img: it.img, i, dungeon: sec.dungeon, have: left(it.name, stats.loot[it.name]) > 0 });
                if (shinyImg.has(it.name)) out.push({ kind: 'shiny', name: it.name + ' (Shiny)', img: shinyImg.get(it.name), i, dungeon: sec.dungeon,
                    have: left(it.name + ' (Shiny)', stats.loot[it.name + ' (Shiny)']) > 0 });
            });
            (stBySection.get(sec) || []).forEach(it => out.push({ kind: 'st', name: it.name, img: it.img, i, dungeon: sec.dungeon,
                have: left('st:' + it.name, stats.stLoot[it.name]) > 0 }));
        });
        return out;
    }
    function renderFinder() {
        const box = $('finder-results');
        if (!box || !sections.length) return;
        const { left } = idleDiff();
        const all = allEntries(left);
        const miss = k => new Set(all.filter(e => e.kind === k && !e.have).map(e => e.name)).size;
        $('find-miss-white').textContent = '⬜ Missing whites (' + miss('white') + ')';
        $('find-miss-st').textContent = '🟧 Missing ST (' + miss('st') + ')';
        $('find-miss-shiny').textContent = '✨ Missing shinies (' + miss('shiny') + ')';
        ['white', 'st', 'shiny'].forEach(k => $('find-miss-' + k).classList.toggle('active', finderMode === k));
        const q = $('finder-input').value.trim().toLowerCase();
        let list = [];
        if (q.length >= 2) list = all.filter(e => e.name.toLowerCase().includes(q) || e.dungeon.toLowerCase().includes(q));
        else if (finderMode) list = all.filter(e => e.kind === finderMode && !e.have);
        else { box.innerHTML = ''; box.hidden = true; return; }
        // same item in several dungeons → one row, all dungeons listed
        const rows = new Map();
        list.forEach(e => {
            const k = e.kind + '|' + e.name;
            const r = rows.get(k) || rows.set(k, Object.assign({}, e, { where: [] })).get(k);
            if (!r.where.some(w => w.i === e.i)) r.where.push({ i: e.i, d: e.dungeon });
        });
        const arr = Array.from(rows.values()).sort((a, b) => a.have - b.have || a.name.localeCompare(b.name)).slice(0, 60);
        box.hidden = false;
        box.innerHTML = arr.length ? arr.map(r =>
            '<div class="finder-row ' + (r.have ? 'have' : 'miss') + '"><img src="' + esc(r.img) + '" alt=""><div class="finder-name"><b class="' +
            (r.kind === 'shiny' ? 'shiny-word' : r.kind === 'st' ? 'orange-word' : '') + '">' + esc(r.name) + (r.kind === 'st' ? ' (ST)' : '') + '</b>' +
            '<span>' + (r.have ? '✓ you have it' : '✕ missing') + ' · drops in ' + r.where.map(w => '<a href="#" data-go="' + w.i + '">' + esc(w.d) + '</a>').join(', ') + '</span></div></div>').join('') +
            (rows.size > 60 ? '<div class="sim-muted">…and ' + (rows.size - 60) + ' more, type to narrow it down</div>' : '')
            : '<div class="sim-muted">Nothing found.</div>';
    }

    function renderPool() {
        const ch = whiteChance(current);
        const st = stBySection.get(current) || [];
        const { left } = idleDiff();
        const hasShiny = n => left(n + ' (Shiny)', stats.loot[n + ' (Shiny)']) > 0;
        const shinies = current.items.filter(it => shinyImg.has(it.name));
        const shinyGot = shinies.filter(it => hasShiny(it.name)).length;
        $('sim-dungeon-meta').innerHTML =
            current.items.length + ' white' + (current.items.length === 1 ? '' : 's') +
            (st.length ? ' · <span class="orange-word">' + st.length + ' ST</span>' : '') +
            (shinies.length ? ' · <span class="shiny-word">✨ ' + shinyGot + '/' + shinies.length + ' shiny</span>' : '') +
            ' · UT ~1 in ' + Math.max(1, Math.round(1 / ch.any));
        $('sim-pool').innerHTML =
            current.items.map(it => '<img src="' + esc(it.img) + '" title="' + esc(it.name) + '" alt=""' + (left(it.name, stats.loot[it.name]) > 0 ? ' class="have"' : '') + '>').join('') +
            st.map(it => '<img src="' + esc(it.img) + '" title="' + esc(it.name) + ' (ST)" alt="" class="is-st' + (left('st:' + it.name, stats.stLoot[it.name]) > 0 ? ' have' : '') + '">').join('') +
            (shinies.length ? '<span class="pool-break"></span>' + shinies.map(it => '<img src="' + esc(shinyImg.get(it.name)) + '" title="' + esc(it.name) + ' (Shiny)' + (hasShiny(it.name) ? '' : ' — missing') + '" alt="" class="is-shiny' + (hasShiny(it.name) ? ' have' : '') + '">').join('') : '');
        // dropdown: what is still missing in each dungeon
        const sel = $('sim-select');
        Array.from(sel.options).forEach(opt => {
            const sec = sections[+opt.value];
            if (!sec) return;
            const label = sec.dungeon + missingLabel(sec, left);
            if (opt.textContent !== label) opt.textContent = label;
        });
        renderFinder();
    }

    // ---------- one run ----------
    function runOnce() {
        const boosted = stats.boost > 0;
        const mult = boosted ? BOOST_MULT : 1;
        if (boosted) stats.boost--;
        const ch = whiteChance(current);
        const st = stBySection.get(current) || [];
        stats.runs++;
        stats.pity++;

        // whites (each item rolls)
        const whites = [];
        current.items.forEach(it => {
            const p = (1 / (WHITE_RATE[it.difficulty] || WHITE_RATE.medium)) * ch.scale * mult;
            if (Math.random() < p) whites.push(it);
        });
        let stPiece = st.length && Math.random() < ST_CHANCE * mult ? pick(st) : null;

        // pity: guaranteed white (or ST if the dungeon has no whites)
        let pityHit = false;
        if (stats.pity >= PITY_MAX && !whites.length && !stPiece) {
            pityHit = true;
            if (current.items.length) whites.push(pick(current.items));
            else if (st.length) stPiece = pick(st);
        }

        let res;
        if (whites.length) {
            const it = whites[0];
            const shiny = shinyImg.has(it.name) && Math.random() < SHINY_CHANCE;
            res = { kind: shiny ? 'shiny' : utBagFor(it), name: it.name, img: shiny ? shinyImg.get(it.name) : it.img, extra: whites.length - 1 };
            whites.forEach((w, i) => {
                const isShiny = i === 0 && shiny;
                const key = isShiny ? w.name + ' (Shiny)' : w.name;
                const r = rollRarity(isShiny ? shinyMinR(w.name) : 0);   // shinies always drop at Rare or higher (2 exceptions: Divine)
                stats.loot[key] = (stats.loot[key] || 0) + 1;
                addR(stats.lootR, key, r);
                if (r === 4) stats.divine++;
                if (i === 0) res.rarity = r;
            });
            stats.whites += whites.length;
            if (shiny) stats.shinies++;
            stats.dry = 0;
        } else {
            stats.dry++;
            stats.worst = Math.max(stats.worst, stats.dry);
            if (stPiece) res = { kind: 'orange', name: stPiece.name, img: stPiece.img };
            else if (Math.random() < RED_CHANCE * mult) res = Object.assign({ kind: 'red' }, lootFor('red'));
            else if (Math.random() < CYAN_EXTRA_CHANCE * mult) res = Object.assign({ kind: 'cyan' }, lootFor('cyan'));
            else if (Math.random() < BLUE_CHANCE * mult) res = Object.assign({ kind: 'blue' }, lootFor('blue'));
            if (res && res.kind === 'blue' && /Potion of|Mystery Stat/.test(res.name)) {      // saved for Realm Idle (drink to max heroes)
                stats.pots = stats.pots || {};
                stats.pots[res.name] = (stats.pots[res.name] || 0) + 1;
            }
            else if (Math.random() < PURPLE_CHANCE * mult) res = Object.assign({ kind: 'purple' }, lootFor('purple'));
            else if (Math.random() < PINK_CHANCE * mult) res = Object.assign({ kind: 'pink' }, lootFor('pink'));
            else res = Object.assign({ kind: 'brown' }, lootFor('brown'));
        }
        if (stPiece && res.kind !== 'orange') {            // ST dropped alongside a white
            stats.stLoot[stPiece.name] = (stats.stLoot[stPiece.name] || 0) + 1;
            const r = rollRarity(0);
            addR(stats.stLootR, stPiece.name, r);
            if (r === 4) stats.divine++;
            stats.st++;
            res.alsoST = stPiece;
        } else if (res.kind === 'orange') {
            stats.stLoot[res.name] = (stats.stLoot[res.name] || 0) + 1;
            res.rarity = rollRarity(0);
            addR(stats.stLootR, res.name, res.rarity);
            if (res.rarity === 4) stats.divine++;
            stats.st++;
        }
        if (res.kind === 'red' || (res.kind === 'cyan' && !whites.length)) {   // red / extra cyan go into the loot grid too
            const x = stats.xLoot[res.name] || (stats.xLoot[res.name] = { k: res.kind, img: res.img, c: 0 });
            x.c++;
        }
        if (res.kind === 'orange' || res.kind === 'white' || res.kind === 'shiny' || res.alsoST) stats.pity = 0;   // only ST / white bags reset pity (not red)
        res.pity = pityHit;
        res.boosted = boosted;
        stats.bags[res.kind] = (stats.bags[res.kind] || 0) + 1;

        if (RANK(res.kind) >= RANK('orange') && (!stats.best || RANK(res.kind) > RANK(stats.best.kind))) {
            stats.best = { kind: res.kind, name: res.name, img: res.img, dungeon: current.dungeon, run: stats.runs, date: new Date().toISOString().slice(0, 10) };
        }
        return res;
    }

    // ---------- result card ----------
    function resultHTML(r, wishes) {
        let title;
        if (r.kind === 'shiny') title = '<span class="shiny-word">✨ SHINY ' + esc(r.name) + '!</span>';
        else if (r.kind === 'white') title = '<b>White bag!</b> ' + esc(r.name);
        else if (r.kind === 'cyan') title = '<span class="bag-name cyan">Cyan bag · UT!</span> ' + esc(r.name);
        else if (r.kind === 'orange') title = '<span class="orange-word">ST drop!</span> ' + esc(r.name);
        else if (r.kind === 'red') title = '<span class="bag-name red">Red bag!</span> ' + esc(r.name);
        else title = '<span class="bag-name ' + r.kind + '">' + BAGS[r.kind].label + '</span> · ' + esc(r.name);
        if (r.rarity > 0) title = '<span class="rar-chip rar-' + r.rarity + '"><img src="rotmg sheet/rarity/' + RARITIES[r.rarity].toLowerCase() + '.png" alt="">' + RARITIES[r.rarity] + '</span> ' + title;
        return '<div class="sim-result ' + r.kind + (r.rarity === 4 ? ' divine' : '') + '">' +
            '<div class="sim-bag big ' + r.kind + '">' +
            (r.img ? '<img class="sim-drop" src="' + esc(r.img) + '" alt="">' : '') +
            bagImgTag(r.kind, 'sim-bag-img') + '</div>' +
            '<div class="sim-caption">' + title +
            (r.extra ? '<div class="sim-sub">+' + r.extra + ' more white' + (r.extra > 1 ? 's' : '') + ' in the same run!</div>' : '') +
            (r.alsoST ? '<div class="sim-sub">+ <span class="orange-word">ST</span> ' + esc(r.alsoST.name) + '</div>' : '') +
            (r.pity ? '<div class="sim-sub">🛡️ Pity meter was full — guaranteed drop!</div>' : '') +
            (wishes && wishes.has(r.name) ? '<div class="sim-wish">★ It\'s on your wishlist!</div>' : '') +
            '</div></div>';
    }
    function celebrate(kind) {
        const stage = $('sim-stage');
        stage.classList.remove('flash-white', 'flash-shiny', 'flash-orange');
        void stage.offsetWidth;
        if (kind === 'shiny') stage.classList.add('flash-shiny');
        else if (kind === 'white' || kind === 'cyan') stage.classList.add('flash-white');
        else if (kind === 'orange' || kind === 'red') stage.classList.add('flash-orange');
    }

    // On phones the stage can be below the screen — bring it into view
    function showStage() {
        const r = $('sim-stage').getBoundingClientRect();
        if (r.top < 0 || r.bottom > window.innerHeight) $('sim-stage').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    // ---------- Open ×1: CS:GO style reel ----------
    const TILE = 84;                 // px, tile width incl. gap
    const SHOW_WEIGHTS = { brown: 37, pink: 21, purple: 14, cyan: 6, blue: 8, orange: 6, red: 3, white: 4, shiny: 1 }; // looks only
    function randomShowKind() {
        let r = Math.random() * 100;
        for (const k of ORDER) { r -= SHOW_WEIGHTS[k]; if (r <= 0) return k; }
        return 'brown';
    }
    // Spins the reel for one result, then calls done()
    function spin(result, DURATION, done) {
        busy = true;
        setButtons();
        const COUNT = 46, WIN = 38;
        const kinds = [];
        for (let i = 0; i < COUNT; i++) kinds.push(randomShowKind());
        kinds[WIN] = result.kind;
        if (RANK(result.kind) < RANK('orange') && Math.random() < 0.4) kinds[WIN + (Math.random() < 0.5 ? 1 : -1)] = Math.random() < 0.25 ? 'shiny' : 'white'; // near miss
        const stage = $('sim-stage');
        stage.innerHTML = '<div class="sim-reel"><div class="sim-marker"></div><div class="sim-strip">' +
            kinds.map((k, i) => '<div class="sim-tile ' + k + (i === WIN ? ' win' : '') + '">' + bagImgTag(k, 'sim-tile-img') + '</div>').join('') +
            '</div></div><div class="sim-reel-result"></div>';
        const reel = stage.querySelector('.sim-reel');
        const strip = stage.querySelector('.sim-strip');
        const width = reel.clientWidth;
        const tiles = strip.children;
        const pitch = tiles.length > 1 ? tiles[1].offsetLeft - tiles[0].offsetLeft : TILE;   // real tile size (smaller on phones)
        const tileW = tiles[0].offsetWidth;
        const jitter = (Math.random() - 0.5) * (tileW * 0.7);
        const target = tiles[WIN].offsetLeft + tileW / 2 - width / 2 + jitter;
        strip.style.transform = 'translateX(0px)';
        void strip.offsetWidth;
        strip.style.transition = 'transform ' + DURATION + 'ms cubic-bezier(0.08, 0.62, 0.12, 1)';
        strip.style.transform = 'translateX(' + (-target) + 'px)';

        // ticking sound while tiles pass the marker
        let lastTile = -1;
        const startT = performance.now();
        const tickLoop = () => {
            const m = new DOMMatrixReadOnly(getComputedStyle(strip).transform);
            const idx = Math.floor((-m.m41 + width / 2) / pitch);
            if (idx !== lastTile) { lastTile = idx; SOUNDS.tick(); }
            if (performance.now() - startT < DURATION) requestAnimationFrame(tickLoop);
        };
        requestAnimationFrame(tickLoop);

        setTimeout(() => {
            stage.querySelector('.sim-tile.win').classList.add('landed');
            stage.querySelector('.sim-reel-result').innerHTML = resultHTML(result, wishNames());
            SOUNDS[result.kind]();
            celebrate(result.kind);
            if (result.rarity >= 3) {
                $('sim-stage').classList.add(result.rarity === 4 ? 'flash-divine' : 'flash-legend');
                setTimeout(() => $('sim-stage').classList.remove('flash-divine', 'flash-legend'), 1600);
                if (result.rarity === 4) { SOUNDS.shiny(); toast('🌟 DIVINE ' + result.name + '!'); }
            }
            afterRuns([result]);
            busy = false;
            setButtons();
            if (done) done();
        }, DURATION + 150);
    }
    function openOne() {
        if (busy || auto || !current) return;
        const result = runOnce();
        save();
        showStage();
        spin(result, 4200);
    }

    // ---------- Auto spin: one reel spin after another ----------
    const SPEEDS = { normal: 4200, fast: 1600 };   // spin time in ms
    function startAuto() {
        if (busy || auto || !current) return;
        const total = parseInt($('auto-count').value, 10) || 0;     // 0 = endless
        auto = { total, done: 0, timer: null };
        setButtons();
        showStage();
        countEvent('sim-auto');
        autoStep();
    }
    function stopAuto(reason) {
        if (!auto) return;
        clearTimeout(auto.timer);
        const a = auto;
        auto = null;
        save(true);
        setButtons();
        $('auto-status').textContent = a.done.toLocaleString() + ' spins' + (reason ? ' · ' + reason : '');
    }
    function autoStep() {
        if (!auto) return;
        const r = runOnce();
        auto.done++;
        save();
        $('auto-status').textContent = auto.done.toLocaleString() + (auto.total ? ' / ' + auto.total.toLocaleString() : '');
        spin(r, SPEEDS[$('auto-speed').value] || SPEEDS.fast, () => {
            if (!auto) return;
            if (auto.total && auto.done >= auto.total) { stopAuto('done'); return; }
            const good = r.kind === 'cyan' || RANK(r.kind) >= RANK('orange') || r.alsoST;
            auto.timer = setTimeout(autoStep, good ? 1800 : 500);     // a short look at the item, then the next spin
        });
    }

    // ---------- shared after-run updates ----------
    function afterRuns(results) {
        const wishes = wishNames();
        if (results.length === 1 && wishes.has(results[0].name)) setTimeout(() => toast('★ ' + results[0].name + ' dropped — it\'s on your wishlist!'), 400);
        renderStats();
        renderPool();
    }

    function setButtons() {
        const locked = busy || !!auto;
        document.querySelectorAll('.sim-run').forEach(b => { b.disabled = locked; });
        $('sim-select').disabled = !!auto;
        $('sim-random').disabled = !!auto;
        $('boost-btn').disabled = !!auto && false;
        const ab = $('auto-btn');
        ab.textContent = auto ? '■ Stop' : '▶ Start';
        ab.classList.toggle('running', !!auto);
        ab.disabled = busy && !auto;
    }

    // ---------- stats panels ----------
    let totals = { whites: 0, st: 0, shiny: 0 };
    function renderStats() {
        $('st-runs').textContent = stats.runs.toLocaleString();
        $('st-whites').textContent = stats.whites.toLocaleString();
        $('st-st').textContent = stats.st.toLocaleString();
        $('st-shinies').textContent = stats.shinies.toLocaleString();
        $('st-dry').textContent = stats.dry.toLocaleString();
        $('st-worst').textContent = stats.worst.toLocaleString();

        // pity + boost
        const pct = Math.min(100, stats.pity / PITY_MAX * 100);
        $('pity-fill').style.width = pct + '%';
        $('pity-fill').classList.toggle('full', pct >= 90);
        $('pity-text').textContent = stats.pity + ' / ' + PITY_MAX + (pct >= 100 ? ' — next run is guaranteed!' : '');
        const bb = $('boost-btn');
        bb.textContent = stats.boost > 0 ? '🍀 Boost active: ' + stats.boost + ' runs left' : '🍀 Loot Boost · ' + BOOST_RUNS + ' runs · ' + BOOST_COST + ' fame';
        bb.title = 'You have ' + idleFame().toLocaleString() + ' fame in Realm Idle';
        bb.classList.toggle('active', stats.boost > 0);

        // bag counters
        $('sim-bagcounts').innerHTML = ORDER.map(k =>
            '<div class="bagcount ' + k + '" title="' + BAGS[k].label + '">' + bagImgTag(k, 'bagcount-img') +
            '<b>' + (stats.bags[k] || 0).toLocaleString() + '</b><span>' + (k === 'shiny' ? 'Shiny' : BAGS[k].label.replace(' bag', '')) + '</span></div>').join('');

        // best drop
        const best = stats.best;
        $('sim-best').innerHTML = best
            ? 'Best drop: <img src="' + esc(best.img || '') + '" alt=""> <b class="' + (best.kind === 'shiny' ? 'shiny-word' : best.kind === 'orange' ? 'orange-word' : '') + '">' +
              (best.kind === 'shiny' ? 'Shiny ' : '') + esc(best.name) + '</b> <span class="sim-muted">run #' + best.run.toLocaleString() + ' · ' + esc(best.dungeon) + ' · ' + esc(best.date) + '</span>'
            : '<span class="sim-muted">Best drop: nothing yet</span>';

        const { usedB, foundB, usedR, foundR, left } = idleDiff();

        // collection = what you OWN right now (sell it and it drops out)
        const whiteKeys = new Set(Object.keys(stats.loot).concat(Object.keys(foundB).filter(k => !/^(st|x):/.test(k))));
        let gotWhites = 0, gotShiny = 0, gotST = 0, gotDivine = 0;
        whiteKeys.forEach(k => { if (left(k, stats.loot[k]) > 0) { if (/ \(Shiny\)$/.test(k)) gotShiny++; else gotWhites++; } });
        Object.keys(stats.stLoot).forEach(k => { if (left('st:' + k, stats.stLoot[k]) > 0) gotST++; });
        const divLeft = (key, simCount) => (simCount || 0) + (foundR[key + '#4'] || 0) - (usedR[key + '#4'] || 0) > 0;
        whiteKeys.forEach(k => { if (divLeft(k, ((stats.lootR || {})[k] || [])[4])) gotDivine++; });
        Object.keys(stats.stLoot).forEach(k => { if (divLeft('st:' + k, ((stats.stLootR || {})[k] || [])[4])) gotDivine++; });
        const bar = (got, total, cls) => '<div class="coll-row"><span>' + cls + '</span><div class="coll-bar"><div class="' + cls.toLowerCase() + '" style="width:' + (total ? Math.min(100, got / total * 100) : 0) + '%"></div></div><b>' + got + ' / ' + total + '</b></div>';
        $('sim-collection').innerHTML = bar(gotWhites, totals.whites, 'UTs') + bar(gotST, totals.st, 'ST') + bar(gotShiny, totals.shiny, 'Shiny') +
            bar(gotDivine, totals.whites + totals.st + totals.shiny, 'Divine') +
            '<div class="sim-muted coll-note">Only items you still own count. Sell them in <a href="idle.html">Realm Idle</a> for fame, then grind them back with better rarity!</div>';

        // loot grid (what you still own)
        const items = [];
        whiteKeys.forEach(n => {
            const shiny = / \(Shiny\)$/.test(n), base = n.replace(/ \(Shiny\)$/, '');
            items.push({ n, kind: shiny ? 'shiny' : (easyNames.has(base) ? 'cyan' : 'white'), img: shiny ? shinyImg.get(base) : whiteImg.get(base), c: left(n, stats.loot[n]) });
        });
        Object.keys(stats.stLoot).forEach(n => items.push({ n: n + ' (ST)', kind: 'orange', img: stImg.get(n), c: left('st:' + n, stats.stLoot[n]) }));
        Object.keys(stats.xLoot || {}).forEach(n => { const x = stats.xLoot[n]; items.push({ n, kind: x.k, img: x.img, c: left('x:' + n, x.c) }); });
        for (let i = items.length - 1; i >= 0; i--) if (items[i].c <= 0 || !items[i].img) items.splice(i, 1);
        items.sort((a, b) => RANK(b.kind) - RANK(a.kind) || b.c - a.c || a.n.localeCompare(b.n));
        $('sim-loot').innerHTML = items.length ? items.map(it =>
            '<div class="sim-loot-item ' + it.kind + '" title="' + esc(it.n) + '"><img src="' + esc(it.img || '') + '" alt="">' +
            (it.c > 1 ? '<span>×' + it.c + '</span>' : '') + '</div>').join('') : '<span class="sim-muted">Nothing yet.</span>';
    }

    // ---------- buttons ----------
    function countEvent(name) {
        if (localStorage.getItem('ui:skip-count') === 'true') return;
        if (countEvent.sent && countEvent.sent[name]) return;
        countEvent.sent = countEvent.sent || {};
        countEvent.sent[name] = true;
        if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: name, title: name, event: true });
    }
    $('sim-open').addEventListener('click', () => { openOne(); countEvent('sim-open'); });
    $('auto-btn').addEventListener('click', () => { auto ? stopAuto() : startAuto(); });
    $('sim-random').addEventListener('click', () => choose(Math.floor(Math.random() * sections.length)));
    $('boost-btn').addEventListener('click', () => {
        if (stats.boost > 0) { toast('Boost already active'); return; }
        if (idleFame() < BOOST_COST) { toast('Loot Boost costs ' + BOOST_COST + ' fame. Earn fame in Realm Idle!'); return; }
        try { localStorage.setItem('ui:fame-spent', String((Number(localStorage.getItem('ui:fame-spent')) || 0) + BOOST_COST)); } catch (e) { return; }
        stats.boost = BOOST_RUNS;
        save(true);
        renderStats();
        toast('🍀 Loot Boost bought (−' + BOOST_COST + ' fame): better odds for the next ' + BOOST_RUNS + ' runs');
    });
    function soundLabel() { $('sim-sound').textContent = soundOn ? '🔊 Sound on' : '🔇 Sound off'; }
    $('sim-sound').addEventListener('click', () => {
        soundOn = !soundOn;
        try { localStorage.setItem(SOUND_KEY, soundOn ? 'on' : 'off'); } catch (e) { /* ignore */ }
        soundLabel();
    });
    soundLabel();
    $('sim-reset').addEventListener('click', () => {
        if (auto) stopAuto();
        if (!confirm('Reset your simulator luck and sim collection? (Your real tracker is not touched.)')) return;
        stats = fresh();
        save(true);
        renderStats();
        renderPool();
        $('auto-status').textContent = '';
        $('sim-stage').innerHTML = '<div class="sim-stage-empty">Press <b>Open</b> to spin</div>';
    });
    window.addEventListener('beforeunload', () => save(true));
    $('finder-input').addEventListener('input', () => { if ($('finder-input').value.trim()) finderMode = null; renderFinder(); });
    ['white', 'st', 'shiny'].forEach(k => $('find-miss-' + k).addEventListener('click', () => {
        finderMode = finderMode === k ? null : k;
        $('finder-input').value = '';
        renderFinder();
    }));
    $('finder-results').addEventListener('click', e => {
        const a = e.target.closest('[data-go]');
        if (!a) return;
        e.preventDefault();
        choose(+a.dataset.go);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    // selling in Realm Idle (other tab) updates what you own here
    window.addEventListener('storage', e => { if (e.key === 'ui:idle' && current) { renderStats(); renderPool(); } });
    window.addEventListener('focus', () => { if (current) { renderStats(); renderPool(); } });

    // ---------- go ----------
    Promise.all([
        window.loadTrackerData('script_wb.js'),
        window.loadTrackerData('script_s.js').catch(() => []),
        window.loadTrackerData('script.js').catch(() => []),
        prepareBags()
    ]).then(([wb, sh, st]) => {
        sections = wb.filter(s => s.items && s.items.length);
        sections.forEach(s => s.items.forEach(it => { if (!whiteImg.has(it.name)) whiteImg.set(it.name, it.img); if (utBagFor(it) === 'cyan') easyNames.add(it.name); }));
        sh.forEach(s => s.items.forEach(it => { if (whiteImg.has(it.name) && !shinyImg.has(it.name)) shinyImg.set(it.name, it.img); }));
        mapStItems(st);
        const stNames = new Set();
        stBySection.forEach(list => list.forEach(it => stNames.add(it.name)));
        totals = { whites: whiteImg.size, st: stNames.size, shiny: shinyImg.size };
        fillSelect();
        renderStats();
        setButtons();
    }).catch(err => {
        const e = $('dg-error');
        e.hidden = false;
        e.textContent = "Couldn't load the items. If you opened this file directly, use Live Server or the real site instead. (" + err.message + ')';
    });
})();
