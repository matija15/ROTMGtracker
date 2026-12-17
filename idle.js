// =====================================================================
// REALM IDLE — an AFK fan game built on top of the Bag Sim
//  - Items = everything you got in the Bag Sim (plus what heroes find in runs)
//  - Items have rarity like the real game: Common, Uncommon, Rare, Legendary, Divine
//  - Heroes run dungeons in real time (1–10 min), also while you're away
//  - A hero only banks fame when it dies (killed in a dungeon or by you)
//  - Sell items for fame, feed them to pets, fuse max pets, enchant gear
//  - Class stars, pet abilities, achievements and Oryx events
//  Save: localStorage 'ui:idle'. The Bag Sim save is only READ, never changed:
//  used items are counted in S.used, so your Bag Sim collection stays complete.
// =====================================================================
(function () {
    const $ = id => document.getElementById(id);
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmt = n => Math.round(n).toLocaleString();
    const SAVE_KEY = 'ui:idle';
    const SIM_KEY = 'ui:sim';
    const OFFLINE_CAP = 12 * 3600 * 1000;      // runs only catch up 12 hours while away
    const MIN = 60000;

    // ---------- balance ----------
    const CLASSES = ['Rogue', 'Archer', 'Wizard', 'Priest', 'Warrior', 'Knight', 'Paladin', 'Assassin', 'Necromancer',
        'Huntress', 'Mystic', 'Trickster', 'Sorcerer', 'Ninja', 'Samurai', 'Bard', 'Summoner', 'Kensei', 'Druid'];
    const SLOTS = ['weapon', 'ability', 'armor', 'ring'];
    const SLOT_LABEL = { weapon: 'Weapon', ability: 'Ability', armor: 'Armor', ring: 'Ring' };
    const TIERS = {   // power, sell price (fame), pet food (xp)
        cyan:  { label: 'Cyan UT', power: 3, sell: 20, food: 20 },
        white: { label: 'White',   power: 4, sell: 25, food: 40 },
        red:   { label: 'Red bag', power: 0, sell: 20, food: 30 },
        st:    { label: 'ST',      power: 5, sell: 25, food: 100 },
        shiny: { label: 'Shiny',   power: 6, sell: 30, food: 150 }
    };
    // Item rarity (same 4 tiers as the real game, + Common). Rarity = extra power, value, and max enchant level.
    // Enchant slots = rarity, like the real game (Common 0, Uncommon 1, Rare 2, Legendary 3, Divine 4)
    const RAR = [
        { name: 'Common',    power: 0, mult: 1,   maxEnch: 0, icon: null },
        { name: 'Uncommon',  power: 1, mult: 1.2, maxEnch: 1, icon: 'rotmg sheet/rarity/uncommon.png' },
        { name: 'Rare',      power: 2, mult: 1.5, maxEnch: 2, icon: 'rotmg sheet/rarity/rare.png' },
        { name: 'Legendary', power: 3, mult: 2,   maxEnch: 3, icon: 'rotmg sheet/rarity/legendary.png' },
        { name: 'Divine',    power: 5, mult: 3,  maxEnch: 4, icon: 'rotmg sheet/rarity/divine.png' }
    ];
    const ENCH_POWER = 2;                                                // power per filled enchant slot
    const RARITY_UP = [0.5, 0.375, 0.25, 0.125];
    // like the game: shinies are always Rare or better; Kendo Stick & Jewel Eye Katana shinies are always Divine
    const DIVINE_SHINY = new Set(['Kendo Stick (Shiny)', 'Jewel Eye Katana (Shiny)']);
    const minRarity = base => / \(Shiny\)$/.test(base) ? (DIVINE_SHINY.has(base) ? 4 : 2) : 0;
    function fixKeyRarity(k) {
        const i = k.lastIndexOf('#');
        if (i < 0) return k;
        const base = k.slice(0, i), r = +k.slice(i + 1), lo = minRarity(base);
        return r < lo ? base + '#' + lo : k;
    }
    function rollRarity(start) { let r = start || 0; while (r < 4 && Math.random() < RARITY_UP[r]) r++; return r; }
    const DIFF_BONUS = { easy: 0, medium: 0, hard: 1, exalt: 2 };      // whites from harder dungeons are stronger
    const DIFF_SELL = { easy: 0, medium: 0, hard: 0, exalt: 0 };      // selling is cheap on purpose
    const ENCHANT_COST = [150, 600, 2000, 6000];                        // fame for enchant slot 1 … 4
    const SLOT_COST = [0, 500, 2000, 6000, 15000, 40000, 80000, 150000, 250000, 400000];   // character slots (10); VIP adds 5 more
    const VIP_SLOTS = 5;
    const isVipNow = () => { try { return !!(window.rotmgIsVip && window.rotmgIsVip()); } catch (e) { return false; } };
    const YARD_COST = [0, 0, 400, 1200, 3000, 8000, 20000];             // pet yard slots
    const EGG_COST = 150;
    const FORGE_COST = [1000, 2500, 5000, 20000];                       // upgrade rarity: → Uncommon, Rare, Legendary, Divine
    // casino
    const GAMBLE_UP = [0.6, 0.45, 0.3, 0.15];                           // Upgrade or Bust: chance to go Common→Unc, Unc→Rare, Rare→Leg, Leg→Divine
    const TRADE_N = 5;                                                  // Trade-up: 5 items → 1 of the next rarity
    // Tinkerer: 3 daily quests (bring items, get rewards)
    const TINKER = [{ n: 3, r: 1, fame: 1500, bonus: 'pots' }, { n: 2, r: 2, fame: 3000, bonus: 'gpots' }, { n: 1, r: 3, fame: 6000, bonus: 'egg' }];
    // Mystery boxes (odds add up to 1)
    const BOXES = [
        { id: 'oryx', name: 'Oryx Box', cost: 2500, odds: [['fame', 0.40, 400, 1500], ['skin', 0.06], ['pet', 0.04], ['r2', 0.3], ['r3', 0.15], ['r4', 0.04], ['shiny', 0.01]] },
        { id: 'divine', name: 'Divine Box', cost: 10000, odds: [['fame', 0.26, 3000, 7000], ['skin', 0.08], ['pet', 0.06], ['r3', 0.42], ['r4', 0.15], ['shiny', 0.03]] }
    ];
    // Dungeon modifiers: when a hero has them on, each run rolls one at random (or none)
    const MODS = [
        { id: 'speed', icon: '⚡', name: 'Speedrun', time: 0.6, fame: 0.8, loot: 0.8, death: 1 },
        { id: 'long', icon: '🐢', name: 'Long Haul', time: 1.6, fame: 1.5, loot: 1.4, death: 1 },
        { id: 'hoard', icon: '💰', name: 'Treasure Hoard', time: 1.1, fame: 1, loot: 2, death: 1.5 },
        { id: 'enraged', icon: '😡', name: 'Enraged Boss', time: 1.2, fame: 1.8, loot: 1.5, death: 2 },
        { id: 'fog', icon: '🌫', name: 'Thick Fog', time: 1.3, fame: 1.1, loot: 1.2, death: 1 },
        { id: 'weak', icon: '🪶', name: 'Weak Enemies', time: 0.8, fame: 0.7, loot: 0.8, death: 0.5 },
        { id: 'cursed', icon: '🔥', name: 'Cursed Halls', time: 0.9, fame: 1.3, loot: 1.3, death: 1.5 },
        { id: 'empty', icon: '🕸', name: 'Picked Clean', time: 0.7, fame: 1, loot: 0.5, death: 1 }
    ];
    const MOD_NONE = 0.25;                                               // 25% of runs have no modifier
    const modOf = id => MODS.find(m => m.id === id) || null;
    function modText(m) {
        const pc = (x, lbl, good) => x === 1 ? '' : (x > 1 === good ? '+' : '−') + Math.round(Math.abs(x - 1) * 100) + '% ' + lbl;
        return [m.time === 1 ? '' : (m.time < 1 ? 'shorter' : 'longer') + ' (' + Math.round(m.time * 100) + '% time)', pc(m.fame, 'fame', true), pc(m.loot, 'loot', true), m.death === 1 ? '' : (m.death > 1 ? 'more' : 'less') + ' danger']
            .filter(Boolean).join(', ');
    }
    // Tombstones: 8 levels by the fame a hero had when it died (pictures: rotmg sheet/graves/grave1.png … grave8.png)
    // Like the real game: brown graves below level 20, a small grey one at level 20, then 8 sizes by fame
    const GRAVE_FAME = [100, 400, 1000, 2500, 6000, 15000, 40000, 100000];
    const graveLvl = fame => { let l = 0; GRAVE_FAME.forEach((f, i) => { if (fame >= f) l = i + 1; }); return l; };
    // Character skins (real game): class sprite by default, ST set skin with a full set, other skins from Mystery Boxes
    const SKINS = window.RT_SKINS || {}, ST_SKINS = window.RT_ST_SKINS || {};
    const skinPath = (cls, name, st) => 'rotmg sheet/skins/' + cls.toLowerCase() + '/' + (st ? 'st/' : '') + encodeURIComponent(name) + '.png';
    const classSprite = cls => 'rotmg sheet/class/' + cls.toLowerCase() + '.png';
    const skinCount = () => Object.values(SKINS).reduce((a, l) => a + l.length, 0);
    // Umi raid: sometimes shows up after a Moonlight Village clear; send 3–5 heroes together
    const UMI = { chance: 0.2, maxTokens: 3, need: 400, minHeroes: 3, maxHeroes: 5, mins: 45, fame: 15000 };
    // Oryx chain (like the real game): Oryx's Castle drops the Wine Cellar Incantation → it opens the Wine Cellar (Oryx 2)
    // → Oryx 2 drops runes → Helm + Sword + Shield Rune open Oryx's Sanctuary (Oryx 3). Keys stack, every run uses them up.
    const KEYS = {
        inc: { name: 'Wine Cellar Incantation', short: 'Inc', img: 'rotmg sheet/loot/wine-cellar-incantation.png' },
        helm: { name: 'Helm Rune', short: 'Helm', img: 'rotmg sheet/loot/helmet-rune.png' },
        sword: { name: 'Sword Rune', short: 'Sword', img: 'rotmg sheet/loot/sword-rune.png' },
        shield: { name: 'Shield Rune', short: 'Shield', img: 'rotmg sheet/loot/shield-rune.png' }
    };
    const RUNES = ['helm', 'sword', 'shield'];
    const DUNGEON_COST = { 'Wine Cellar': { inc: 1 }, "Oryx's Sanctuary": { helm: 1, sword: 1, shield: 1 } };
    const EXTRA_DUNGEONS = [                                            // no white bags here, but they are part of the Oryx chain
        { dungeon: "Oryx's Castle", bossImg: 'rotmg sheet/dung/oryxch.png', graves: 8, items: [] },
        { dungeon: 'Wine Cellar', bossImg: 'rotmg sheet/mini/otmg.png', graves: 9, items: [] }
    ];
    const INC_CASTLE = 0.6, INC_HARD = 0.02, RUNE_EXTRA = 0.3, RUNE_ENDGAME = 0.04;
    // Exaltations: every 5 Endgame clears with a class = 1 exaltation for that class (max 40, kept forever)
    const EXALT_EVERY = 5, EXALT_MAX = 40;
    const CHEST = [{ id: 'legend', name: 'Legendary Chest', r: 3, cost: 10000 }, { id: 'divine', name: 'Divine Chest', r: 4, cost: 30000 }];
    const SPEED_COST = [500, 1500, 4000, 10000, 25000];                 // each −10% run time
    const LUCK_COST = [800, 3000, 9000];                                // each +2% find chance
    const STAR_FAME = [150, 1000, 4000, 12000, 30000];                  // base fame for class stars 1–5 (5★ = a long life in Hard/Endgame)
    const TIER_FAME = [0, 0.5, 1, 1.5, 2];                             // fame per run by tier: starter dungeons give no fame (leveling only)
    const PET_RAR = [
        { id: 'common',    name: 'Common',    max: 30,  feed: 2,  fuse: 0 },
        { id: 'uncommon',  name: 'Uncommon',  max: 50,  feed: 4,  fuse: 500 },
        { id: 'rare',      name: 'Rare',      max: 70,  feed: 8,  fuse: 3000 },
        { id: 'legendary', name: 'Legendary', max: 90,  feed: 15, fuse: 15000 },
        { id: 'divine',    name: 'Divine',    max: 100, feed: 25, fuse: 50000 }
    ];
    // Pet abilities. Slot 1 works from Common, slot 2 from Uncommon, slot 3 from Legendary (like the real game).
    const ABIL = {
        heal:     { name: 'Heal',       desc: lv => '−' + (lv * 0.25).toFixed(1) + '% death', death: 0.0025 },
        magic:    { name: 'Magic Heal', desc: lv => '+' + (lv * 0.4).toFixed(0) + '% fame', fame: 0.004 },
        electric: { name: 'Electric',   desc: lv => '+' + (lv * 0.03).toFixed(1) + '% find', find: 0.0003 },
        decoy:    { name: 'Decoy',      desc: lv => '−' + (lv * 0.15).toFixed(1) + '% death', death: 0.0015 },
        savage:   { name: 'Savage',     desc: lv => '+' + (lv * 0.25).toFixed(0) + '% fame', fame: 0.0025 },
        fury:     { name: 'Rising Fury', desc: lv => '+' + (lv * 0.6).toFixed(0) + '% fame, +' + (lv * 0.05).toFixed(1) + '% death', fame: 0.006, death: -0.0005 }
    };
    const ABIL_UNLOCK = [0, 1, 3];       // pet rarity index needed for ability slot 1, 2, 3
    const PET_NAMES = ['Mini Oryx', 'Baby Dragon', 'Tiny Cube', 'Pixel Pup', 'Lil Golem', 'Kogbold', 'Snek', 'Mini Djinn',
        'Fluffy', 'Sprite', 'Bones', 'Shroom', 'Ghosty', 'Chirp', 'Gelato', 'Crab', 'Turtle', 'Frosty'];
    // Pet skins: drop pictures in "rotmg sheet/pets/" and list them here ({ name, img }).
    const PET_SKINS = [
        { name: "Blue Landfish", img: "rotmg sheet/pets/aquatic/Blue Landfish.png", fam: "Aquatic" },
        { name: "Blue Snail", img: "rotmg sheet/pets/aquatic/Blue Snail.png", fam: "Aquatic" },
        { name: "Calamity Crab", img: "rotmg sheet/pets/aquatic/Calamity Crab.png", fam: "Aquatic" },
        { name: "Candy Snail", img: "rotmg sheet/pets/aquatic/Candy Snail.png", fam: "Aquatic" },
        { name: "Crab", img: "rotmg sheet/pets/aquatic/Crab.png", fam: "Aquatic" },
        { name: "Demon Frog", img: "rotmg sheet/pets/aquatic/Demon Frog.png", fam: "Aquatic" },
        { name: "Enchanted Sea Turtle", img: "rotmg sheet/pets/aquatic/Enchanted Sea Turtle.png", fam: "Aquatic" },
        { name: "Festive Slurp", img: "rotmg sheet/pets/aquatic/Festive Slurp.png", fam: "Aquatic" },
        { name: "Golden Crab", img: "rotmg sheet/pets/aquatic/Golden Crab.png", fam: "Aquatic" },
        { name: "Goldfish", img: "rotmg sheet/pets/aquatic/Goldfish.png", fam: "Aquatic" },
        { name: "Great Shark", img: "rotmg sheet/pets/aquatic/Great Shark.png", fam: "Aquatic" },
        { name: "Green Frog", img: "rotmg sheet/pets/aquatic/Green Frog.png", fam: "Aquatic" },
        { name: "Green Whale", img: "rotmg sheet/pets/aquatic/Green Whale.png", fam: "Aquatic" },
        { name: "Ivory Narwhal", img: "rotmg sheet/pets/aquatic/Ivory Narwhal.png", fam: "Aquatic" },
        { name: "Mini Whale", img: "rotmg sheet/pets/aquatic/Mini Whale.png", fam: "Aquatic" },
        { name: "Octopus", img: "rotmg sheet/pets/aquatic/Octopus.png", fam: "Aquatic" },
        { name: "Peppermint Snail", img: "rotmg sheet/pets/aquatic/Peppermint Snail.png", fam: "Aquatic" },
        { name: "Platypus", img: "rotmg sheet/pets/aquatic/Platypus.png", fam: "Aquatic" },
        { name: "Prince Frog", img: "rotmg sheet/pets/aquatic/Prince Frog.png", fam: "Aquatic" },
        { name: "Purple Frog", img: "rotmg sheet/pets/aquatic/Purple Frog.png", fam: "Aquatic" },
        { name: "Purple Snail", img: "rotmg sheet/pets/aquatic/Purple Snail.png", fam: "Aquatic" },
        { name: "Scallywag Slurp", img: "rotmg sheet/pets/aquatic/Scallywag Slurp.png", fam: "Aquatic" },
        { name: "Sea Slurp", img: "rotmg sheet/pets/aquatic/Sea Slurp.png", fam: "Aquatic" },
        { name: "Seal", img: "rotmg sheet/pets/aquatic/Seal.png", fam: "Aquatic" },
        { name: "Snail of the Juggernaut", img: "rotmg sheet/pets/aquatic/Snail of the Juggernaut.png", fam: "Aquatic" },
        { name: "Turtle", img: "rotmg sheet/pets/aquatic/Turtle.png", fam: "Aquatic" },
        { name: "Twilight Angler", img: "rotmg sheet/pets/aquatic/Twilight Angler.png", fam: "Aquatic" },
        { name: "Vibrant Seadragon", img: "rotmg sheet/pets/aquatic/Vibrant Seadragon.png", fam: "Aquatic" },
        { name: "Walrus", img: "rotmg sheet/pets/aquatic/Walrus.png", fam: "Aquatic" },
        { name: "Android Companion", img: "rotmg sheet/pets/automaton/Android Companion.png", fam: "Automaton" },
        { name: "Arthro-bot", img: "rotmg sheet/pets/automaton/Arthro-bot.png", fam: "Automaton" },
        { name: "Battlebot MK1", img: "rotmg sheet/pets/automaton/Battlebot MK1.png", fam: "Automaton" },
        { name: "Celestial Construct", img: "rotmg sheet/pets/automaton/Celestial Construct.png", fam: "Automaton" },
        { name: "Compact Enforcer", img: "rotmg sheet/pets/automaton/Compact Enforcer.png", fam: "Automaton" },
        { name: "Cylindron", img: "rotmg sheet/pets/automaton/Cylindron.png", fam: "Automaton" },
        { name: "Egg-bot", img: "rotmg sheet/pets/automaton/Egg-bot.png", fam: "Automaton" },
        { name: "Floating Eye Bot", img: "rotmg sheet/pets/automaton/Floating Eye Bot.png", fam: "Automaton" },
        { name: "Foraxian Saucer", img: "rotmg sheet/pets/automaton/Foraxian Saucer.png", fam: "Automaton" },
        { name: "Funkatron", img: "rotmg sheet/pets/automaton/Funkatron.png", fam: "Automaton" },
        { name: "Fusion Golem", img: "rotmg sheet/pets/automaton/Fusion Golem.png", fam: "Automaton" },
        { name: "Gutsbot", img: "rotmg sheet/pets/automaton/Gutsbot.png", fam: "Automaton" },
        { name: "Healbot", img: "rotmg sheet/pets/automaton/Healbot.png", fam: "Automaton" },
        { name: "Helmbot", img: "rotmg sheet/pets/automaton/Helmbot.png", fam: "Automaton" },
        { name: "Honey-bot Ant", img: "rotmg sheet/pets/automaton/Honey-bot Ant.png", fam: "Automaton" },
        { name: "Hoverbot", img: "rotmg sheet/pets/automaton/Hoverbot.png", fam: "Automaton" },
        { name: "Katalonian Saucer", img: "rotmg sheet/pets/automaton/Katalonian Saucer.png", fam: "Automaton" },
        { name: "Malogian Saucer", img: "rotmg sheet/pets/automaton/Malogian Saucer.png", fam: "Automaton" },
        { name: "Nurse Wheelie", img: "rotmg sheet/pets/automaton/Nurse Wheelie.png", fam: "Automaton" },
        { name: "Redbot", img: "rotmg sheet/pets/automaton/Redbot.png", fam: "Automaton" },
        { name: "Robo Brain", img: "rotmg sheet/pets/automaton/Robo Brain.png", fam: "Automaton" },
        { name: "Robobuddy", img: "rotmg sheet/pets/automaton/Robobuddy.png", fam: "Automaton" },
        { name: "Spiderbot", img: "rotmg sheet/pets/automaton/Spiderbot.png", fam: "Automaton" },
        { name: "Titanium Rex", img: "rotmg sheet/pets/automaton/Titanium Rex.png", fam: "Automaton" },
        { name: "Tricycle Bot", img: "rotmg sheet/pets/automaton/Tricycle Bot.png", fam: "Automaton" },
        { name: "UFO Bot", img: "rotmg sheet/pets/automaton/UFO Bot.png", fam: "Automaton" },
        { name: "Untarian Saucer", img: "rotmg sheet/pets/automaton/Untarian Saucer.png", fam: "Automaton" },
        { name: "Biard", img: "rotmg sheet/pets/avian/Biard.png", fam: "Avian" },
        { name: "Blue Jay", img: "rotmg sheet/pets/avian/Blue Jay.png", fam: "Avian" },
        { name: "Blue Parrot", img: "rotmg sheet/pets/avian/Blue Parrot.png", fam: "Avian" },
        { name: "Bluebird", img: "rotmg sheet/pets/avian/Bluebird.png", fam: "Avian" },
        { name: "Cardinal", img: "rotmg sheet/pets/avian/Cardinal.png", fam: "Avian" },
        { name: "Chill Chickey", img: "rotmg sheet/pets/avian/Chill Chickey.png", fam: "Avian" },
        { name: "Cockatoo", img: "rotmg sheet/pets/avian/Cockatoo.png", fam: "Avian" },
        { name: "Eagle", img: "rotmg sheet/pets/avian/Eagle.png", fam: "Avian" },
        { name: "Goldfinch", img: "rotmg sheet/pets/avian/Goldfinch.png", fam: "Avian" },
        { name: "Griffin", img: "rotmg sheet/pets/avian/Griffin.png", fam: "Avian" },
        { name: "Heron", img: "rotmg sheet/pets/avian/Heron.png", fam: "Avian" },
        { name: "Longtailed Tit", img: "rotmg sheet/pets/avian/Longtailed Tit.png", fam: "Avian" },
        { name: "Lovebird", img: "rotmg sheet/pets/avian/Lovebird.png", fam: "Avian" },
        { name: "Oriole", img: "rotmg sheet/pets/avian/Oriole.png", fam: "Avian" },
        { name: "Party Crow", img: "rotmg sheet/pets/avian/Party Crow.png", fam: "Avian" },
        { name: "Peacock", img: "rotmg sheet/pets/avian/Peacock.png", fam: "Avian" },
        { name: "Phoenix", img: "rotmg sheet/pets/avian/Phoenix.png", fam: "Avian" },
        { name: "Pigeon", img: "rotmg sheet/pets/avian/Pigeon.png", fam: "Avian" },
        { name: "Raven", img: "rotmg sheet/pets/avian/Raven.png", fam: "Avian" },
        { name: "Shadow Stormbird", img: "rotmg sheet/pets/avian/Shadow Stormbird.png", fam: "Avian" },
        { name: "Tree Sparrow", img: "rotmg sheet/pets/avian/Tree Sparrow.png", fam: "Avian" },
        { name: "Tuxedo Bird", img: "rotmg sheet/pets/avian/Tuxedo Bird.png", fam: "Avian" },
        { name: "USA Eagle", img: "rotmg sheet/pets/avian/USA Eagle.png", fam: "Avian" },
        { name: "Vulture", img: "rotmg sheet/pets/avian/Vulture.png", fam: "Avian" },
        { name: "White Eyed", img: "rotmg sheet/pets/avian/White Eyed.png", fam: "Avian" },
        { name: "Black Hellhound", img: "rotmg sheet/pets/canine/Black Hellhound.png", fam: "Canine" },
        { name: "Black Wolf", img: "rotmg sheet/pets/canine/Black Wolf.png", fam: "Canine" },
        { name: "Brown Bulldog", img: "rotmg sheet/pets/canine/Brown Bulldog.png", fam: "Canine" },
        { name: "Brown Fox", img: "rotmg sheet/pets/canine/Brown Fox.png", fam: "Canine" },
        { name: "Brown Pup", img: "rotmg sheet/pets/canine/Brown Pup.png", fam: "Canine" },
        { name: "Dingo", img: "rotmg sheet/pets/canine/Dingo.png", fam: "Canine" },
        { name: "Gold Bulldog", img: "rotmg sheet/pets/canine/Gold Bulldog.png", fam: "Canine" },
        { name: "Golden Hyena", img: "rotmg sheet/pets/canine/Golden Hyena.png", fam: "Canine" },
        { name: "Golden Pup", img: "rotmg sheet/pets/canine/Golden Pup.png", fam: "Canine" },
        { name: "Golden Sheepdog", img: "rotmg sheet/pets/canine/Golden Sheepdog.png", fam: "Canine" },
        { name: "Grey Fox", img: "rotmg sheet/pets/canine/Grey Fox.png", fam: "Canine" },
        { name: "Grey Pup", img: "rotmg sheet/pets/canine/Grey Pup.png", fam: "Canine" },
        { name: "Grey Wolf", img: "rotmg sheet/pets/canine/Grey Wolf.png", fam: "Canine" },
        { name: "Husky", img: "rotmg sheet/pets/canine/Husky.png", fam: "Canine" },
        { name: "Little Fox", img: "rotmg sheet/pets/canine/Little Fox.png", fam: "Canine" },
        { name: "Sentinel Watchdog", img: "rotmg sheet/pets/canine/Sentinel Watchdog.png", fam: "Canine" },
        { name: "Shadow Wolf", img: "rotmg sheet/pets/canine/Shadow Wolf.png", fam: "Canine" },
        { name: "Sheepdog", img: "rotmg sheet/pets/canine/Sheepdog.png", fam: "Canine" },
        { name: "Shiba Inu", img: "rotmg sheet/pets/canine/Shiba Inu.png", fam: "Canine" },
        { name: "Void Hound", img: "rotmg sheet/pets/canine/Void Hound.png", fam: "Canine" },
        { name: "White Bulldog", img: "rotmg sheet/pets/canine/White Bulldog.png", fam: "Canine" },
        { name: "Zodiac Dog", img: "rotmg sheet/pets/canine/Zodiac Dog.png", fam: "Canine" },
        { name: "Zombie Dog", img: "rotmg sheet/pets/canine/Zombie Dog.png", fam: "Canine" },
        { name: "Amazon", img: "rotmg sheet/pets/exotic/Amazon.png", fam: "Exotic" },
        { name: "Axolotl", img: "rotmg sheet/pets/exotic/Axolotl.png", fam: "Exotic" },
        { name: "Chinchilla", img: "rotmg sheet/pets/exotic/Chinchilla.png", fam: "Exotic" },
        { name: "Cracked Egg", img: "rotmg sheet/pets/exotic/Cracked Egg.png", fam: "Exotic" },
        { name: "Elephant", img: "rotmg sheet/pets/exotic/Elephant.png", fam: "Exotic" },
        { name: "Evil Mask Spirit", img: "rotmg sheet/pets/exotic/Evil Mask Spirit.png", fam: "Exotic" },
        { name: "Flamingo", img: "rotmg sheet/pets/exotic/Flamingo.png", fam: "Exotic" },
        { name: "Gazelle", img: "rotmg sheet/pets/exotic/Gazelle.png", fam: "Exotic" },
        { name: "Good Mask Spirit", img: "rotmg sheet/pets/exotic/Good Mask Spirit.png", fam: "Exotic" },
        { name: "King Gorilla", img: "rotmg sheet/pets/exotic/King Gorilla.png", fam: "Exotic" },
        { name: "Kiwi", img: "rotmg sheet/pets/exotic/Kiwi.png", fam: "Exotic" },
        { name: "Koala", img: "rotmg sheet/pets/exotic/Koala.png", fam: "Exotic" },
        { name: "Monkey", img: "rotmg sheet/pets/exotic/Monkey.png", fam: "Exotic" },
        { name: "Orangutan", img: "rotmg sheet/pets/exotic/Orangutan.png", fam: "Exotic" },
        { name: "Panda", img: "rotmg sheet/pets/exotic/Panda.png", fam: "Exotic" },
        { name: "Polar Bear", img: "rotmg sheet/pets/exotic/Polar Bear.png", fam: "Exotic" },
        { name: "Red Panda", img: "rotmg sheet/pets/exotic/Red Panda.png", fam: "Exotic" },
        { name: "Red Parrot", img: "rotmg sheet/pets/exotic/Red Parrot.png", fam: "Exotic" },
        { name: "Toucan", img: "rotmg sheet/pets/exotic/Toucan.png", fam: "Exotic" },
        { name: "War Elephant", img: "rotmg sheet/pets/exotic/War Elephant.png", fam: "Exotic" },
        { name: "Brown Bounsheep", img: "rotmg sheet/pets/farm/Brown Bounsheep.png", fam: "Farm" },
        { name: "Capricorn", img: "rotmg sheet/pets/farm/Capricorn.png", fam: "Farm" },
        { name: "Chick", img: "rotmg sheet/pets/farm/Chick.png", fam: "Farm" },
        { name: "Chocolate Bunny", img: "rotmg sheet/pets/farm/Chocolate Bunny.png", fam: "Farm" },
        { name: "Cow", img: "rotmg sheet/pets/farm/Cow.png", fam: "Farm" },
        { name: "Duck", img: "rotmg sheet/pets/farm/Duck.png", fam: "Farm" },
        { name: "Enraged Yak", img: "rotmg sheet/pets/farm/Enraged Yak.png", fam: "Farm" },
        { name: "Fire Rooster", img: "rotmg sheet/pets/farm/Fire Rooster.png", fam: "Farm" },
        { name: "Flying Pig", img: "rotmg sheet/pets/farm/Flying Pig.png", fam: "Farm" },
        { name: "Glorious Pegasus", img: "rotmg sheet/pets/farm/Glorious Pegasus.png", fam: "Farm" },
        { name: "Golden Capricorn", img: "rotmg sheet/pets/farm/Golden Capricorn.png", fam: "Farm" },
        { name: "Green Hat Bunny", img: "rotmg sheet/pets/farm/Green Hat Bunny.png", fam: "Farm" },
        { name: "Grey Bounsheep", img: "rotmg sheet/pets/farm/Grey Bounsheep.png", fam: "Farm" },
        { name: "Mallard", img: "rotmg sheet/pets/farm/Mallard.png", fam: "Farm" },
        { name: "Mini Biff", img: "rotmg sheet/pets/farm/Mini Biff.png", fam: "Farm" },
        { name: "Mini Pegasus", img: "rotmg sheet/pets/farm/Mini Pegasus.png", fam: "Farm" },
        { name: "Moon Bunny", img: "rotmg sheet/pets/farm/Moon Bunny.png", fam: "Farm" },
        { name: "Newborn Chick", img: "rotmg sheet/pets/farm/Newborn Chick.png", fam: "Farm" },
        { name: "Nexus Sheep", img: "rotmg sheet/pets/farm/Nexus Sheep.png", fam: "Farm" },
        { name: "Night Mare", img: "rotmg sheet/pets/farm/Night Mare.png", fam: "Farm" },
        { name: "Nightray Pegasus", img: "rotmg sheet/pets/farm/Nightray Pegasus.png", fam: "Farm" },
        { name: "Pig", img: "rotmg sheet/pets/farm/Pig.png", fam: "Farm" },
        { name: "Rooster of Good Fortune", img: "rotmg sheet/pets/farm/Rooster of Good Fortune.png", fam: "Farm" },
        { name: "Swan", img: "rotmg sheet/pets/farm/Swan.png", fam: "Farm" },
        { name: "Turkey", img: "rotmg sheet/pets/farm/Turkey.png", fam: "Farm" },
        { name: "White Bounsheep", img: "rotmg sheet/pets/farm/White Bounsheep.png", fam: "Farm" },
        { name: "White Duck", img: "rotmg sheet/pets/farm/White Duck.png", fam: "Farm" },
        { name: "Zodiac Ox", img: "rotmg sheet/pets/farm/Zodiac Ox.png", fam: "Farm" },
        { name: "Zodiac Pig", img: "rotmg sheet/pets/farm/Zodiac Pig.png", fam: "Farm" },
        { name: "Zodiac Rat", img: "rotmg sheet/pets/farm/Zodiac Rat.png", fam: "Farm" },
        { name: "Black Cat", img: "rotmg sheet/pets/feline/Black Cat.png", fam: "Feline" },
        { name: "Blizzard", img: "rotmg sheet/pets/feline/Blizzard.png", fam: "Feline" },
        { name: "Cheetah", img: "rotmg sheet/pets/feline/Cheetah.png", fam: "Feline" },
        { name: "Demon Cat", img: "rotmg sheet/pets/feline/Demon Cat.png", fam: "Feline" },
        { name: "Great Tiger", img: "rotmg sheet/pets/feline/Great Tiger.png", fam: "Feline" },
        { name: "Grey Cat", img: "rotmg sheet/pets/feline/Grey Cat.png", fam: "Feline" },
        { name: "House Cat", img: "rotmg sheet/pets/feline/House Cat.png", fam: "Feline" },
        { name: "Jaguar", img: "rotmg sheet/pets/feline/Jaguar.png", fam: "Feline" },
        { name: "Lion", img: "rotmg sheet/pets/feline/Lion.png", fam: "Feline" },
        { name: "Little Tiger", img: "rotmg sheet/pets/feline/Little Tiger.png", fam: "Feline" },
        { name: "Maneki-neko", img: "rotmg sheet/pets/feline/Maneki-neko.png", fam: "Feline" },
        { name: "Manticore", img: "rotmg sheet/pets/feline/Manticore.png", fam: "Feline" },
        { name: "Ninja Cat", img: "rotmg sheet/pets/feline/Ninja Cat.png", fam: "Feline" },
        { name: "Orange Cat", img: "rotmg sheet/pets/feline/Orange Cat.png", fam: "Feline" },
        { name: "Pink Lion", img: "rotmg sheet/pets/feline/Pink Lion.png", fam: "Feline" },
        { name: "Royal Void Cat", img: "rotmg sheet/pets/feline/Royal Void Cat.png", fam: "Feline" },
        { name: "Tan Cat", img: "rotmg sheet/pets/feline/Tan Cat.png", fam: "Feline" },
        { name: "White Cat", img: "rotmg sheet/pets/feline/White Cat.png", fam: "Feline" },
        { name: "White Lion", img: "rotmg sheet/pets/feline/White Lion.png", fam: "Feline" },
        { name: "Yellow Cat", img: "rotmg sheet/pets/feline/Yellow Cat.png", fam: "Feline" },
        { name: "Aquarius", img: "rotmg sheet/pets/humanoid/Aquarius.png", fam: "Humanoid" },
        { name: "Armored Orc", img: "rotmg sheet/pets/humanoid/Armored Orc.png", fam: "Humanoid" },
        { name: "Autumn Guide", img: "rotmg sheet/pets/humanoid/Autumn Guide.png", fam: "Humanoid" },
        { name: "Baby", img: "rotmg sheet/pets/humanoid/Baby.png", fam: "Humanoid" },
        { name: "Battle God", img: "rotmg sheet/pets/humanoid/Battle God.png", fam: "Humanoid" },
        { name: "Centaur", img: "rotmg sheet/pets/humanoid/Centaur.png", fam: "Humanoid" },
        { name: "Corrupted Login Seer", img: "rotmg sheet/pets/humanoid/Corrupted Login Seer.png", fam: "Humanoid" },
        { name: "Corrupted Tinkerer", img: "rotmg sheet/pets/humanoid/Corrupted Tinkerer.png", fam: "Humanoid" },
        { name: "Cured Login Seer", img: "rotmg sheet/pets/humanoid/Cured Login Seer.png", fam: "Humanoid" },
        { name: "Cured Tinkerer", img: "rotmg sheet/pets/humanoid/Cured Tinkerer.png", fam: "Humanoid" },
        { name: "Daeva Oryx", img: "rotmg sheet/pets/humanoid/Daeva Oryx.png", fam: "Humanoid" },
        { name: "Elf", img: "rotmg sheet/pets/humanoid/Elf.png", fam: "Humanoid" },
        { name: "Fallen Protector", img: "rotmg sheet/pets/humanoid/Fallen Protector.png", fam: "Humanoid" },
        { name: "Forest Fairy", img: "rotmg sheet/pets/humanoid/Forest Fairy.png", fam: "Humanoid" },
        { name: "Forest Harpy", img: "rotmg sheet/pets/humanoid/Forest Harpy.png", fam: "Humanoid" },
        { name: "Fountain Child", img: "rotmg sheet/pets/humanoid/Fountain Child.png", fam: "Humanoid" },
        { name: "Golden Aquarius", img: "rotmg sheet/pets/humanoid/Golden Aquarius.png", fam: "Humanoid" },
        { name: "Golden Sagittarius", img: "rotmg sheet/pets/humanoid/Golden Sagittarius.png", fam: "Humanoid" },
        { name: "Leprechaun", img: "rotmg sheet/pets/humanoid/Leprechaun.png", fam: "Humanoid" },
        { name: "Lil\u2019 Forest Harpy", img: "rotmg sheet/pets/humanoid/Lil\u2019 Forest Harpy.png", fam: "Humanoid" },
        { name: "Lil\u2019 Keyper", img: "rotmg sheet/pets/humanoid/Lil\u2019 Keyper.png", fam: "Humanoid" },
        { name: "Malus", img: "rotmg sheet/pets/humanoid/Malus.png", fam: "Humanoid" },
        { name: "Marid", img: "rotmg sheet/pets/humanoid/Marid.png", fam: "Humanoid" },
        { name: "Mermaid", img: "rotmg sheet/pets/humanoid/Mermaid.png", fam: "Humanoid" },
        { name: "Mini Beer God", img: "rotmg sheet/pets/humanoid/Mini Beer God.png", fam: "Humanoid" },
        { name: "Mini Candy Gnome", img: "rotmg sheet/pets/humanoid/Mini Candy Gnome.png", fam: "Humanoid" },
        { name: "Mini Djinn", img: "rotmg sheet/pets/humanoid/Mini Djinn.png", fam: "Humanoid" },
        { name: "Mini Guill", img: "rotmg sheet/pets/humanoid/Mini Guill.png", fam: "Humanoid" },
        { name: "Muddy Tidechaser", img: "rotmg sheet/pets/humanoid/Muddy Tidechaser.png", fam: "Humanoid" },
        { name: "Old Nexus Orc", img: "rotmg sheet/pets/humanoid/Old Nexus Orc.png", fam: "Humanoid" },
        { name: "Oryx the Baby God", img: "rotmg sheet/pets/humanoid/Oryx the Baby God.png", fam: "Humanoid" },
        { name: "Phantom Ghost", img: "rotmg sheet/pets/humanoid/Phantom Ghost.png", fam: "Humanoid" },
        { name: "Rainbow Rocketeer", img: "rotmg sheet/pets/humanoid/Rainbow Rocketeer.png", fam: "Humanoid" },
        { name: "Redeemed Void Shade", img: "rotmg sheet/pets/humanoid/Redeemed Void Shade.png", fam: "Humanoid" },
        { name: "Sagittarius", img: "rotmg sheet/pets/humanoid/Sagittarius.png", fam: "Humanoid" },
        { name: "Sir Wumple", img: "rotmg sheet/pets/humanoid/Sir Wumple.png", fam: "Humanoid" },
        { name: "Stone Brothers", img: "rotmg sheet/pets/humanoid/Stone Brothers.png", fam: "Humanoid" },
        { name: "Summer Guide", img: "rotmg sheet/pets/humanoid/Summer Guide.png", fam: "Humanoid" },
        { name: "Surfing Bro", img: "rotmg sheet/pets/humanoid/Surfing Bro.png", fam: "Humanoid" },
        { name: "Voided Oryx", img: "rotmg sheet/pets/humanoid/Voided Oryx.png", fam: "Humanoid" },
        { name: "Warrior Duck", img: "rotmg sheet/pets/humanoid/Warrior Duck.png", fam: "Humanoid" },
        { name: "Winter Guide", img: "rotmg sheet/pets/humanoid/Winter Guide.png", fam: "Humanoid" },
        { name: "Bee", img: "rotmg sheet/pets/insect/Bee.png", fam: "Insect" },
        { name: "Beetleman", img: "rotmg sheet/pets/insect/Beetleman.png", fam: "Insect" },
        { name: "Black Ant", img: "rotmg sheet/pets/insect/Black Ant.png", fam: "Insect" },
        { name: "Blue Ant", img: "rotmg sheet/pets/insect/Blue Ant.png", fam: "Insect" },
        { name: "Blue Butterfly", img: "rotmg sheet/pets/insect/Blue Butterfly.png", fam: "Insect" },
        { name: "Desert Scorpion", img: "rotmg sheet/pets/insect/Desert Scorpion.png", fam: "Insect" },
        { name: "Dragonfly", img: "rotmg sheet/pets/insect/Dragonfly.png", fam: "Insect" },
        { name: "Eggshell Spider", img: "rotmg sheet/pets/insect/Eggshell Spider.png", fam: "Insect" },
        { name: "Giant Centipede", img: "rotmg sheet/pets/insect/Giant Centipede.png", fam: "Insect" },
        { name: "Giant Monarch", img: "rotmg sheet/pets/insect/Giant Monarch.png", fam: "Insect" },
        { name: "Giant Worm", img: "rotmg sheet/pets/insect/Giant Worm.png", fam: "Insect" },
        { name: "Green Ant", img: "rotmg sheet/pets/insect/Green Ant.png", fam: "Insect" },
        { name: "Killer Bee Queen", img: "rotmg sheet/pets/insect/Killer Bee Queen.png", fam: "Insect" },
        { name: "Ladybug", img: "rotmg sheet/pets/insect/Ladybug.png", fam: "Insect" },
        { name: "Mantis", img: "rotmg sheet/pets/insect/Mantis.png", fam: "Insect" },
        { name: "Morpho", img: "rotmg sheet/pets/insect/Morpho.png", fam: "Insect" },
        { name: "Pillbug", img: "rotmg sheet/pets/insect/Pillbug.png", fam: "Insect" },
        { name: "Pink Butterfly", img: "rotmg sheet/pets/insect/Pink Butterfly.png", fam: "Insect" },
        { name: "Purple Ant", img: "rotmg sheet/pets/insect/Purple Ant.png", fam: "Insect" },
        { name: "Red Ant", img: "rotmg sheet/pets/insect/Red Ant.png", fam: "Insect" },
        { name: "Son of the Son of Arachna", img: "rotmg sheet/pets/insect/Son of the Son of Arachna.png", fam: "Insect" },
        { name: "Ultrawasp", img: "rotmg sheet/pets/insect/Ultrawasp.png", fam: "Insect" },
        { name: "Verdant Larva", img: "rotmg sheet/pets/insect/Verdant Larva.png", fam: "Insect" },
        { name: "Violet Larva", img: "rotmg sheet/pets/insect/Violet Larva.png", fam: "Insect" },
        { name: "Worm", img: "rotmg sheet/pets/insect/Worm.png", fam: "Insect" },
        { name: "Zebra Spider", img: "rotmg sheet/pets/insect/Zebra Spider.png", fam: "Insect" },
        { name: "Aerodynamical Penguin", img: "rotmg sheet/pets/penguin/Aerodynamical Penguin.png", fam: "Penguin" },
        { name: "Aeronautical Penguin", img: "rotmg sheet/pets/penguin/Aeronautical Penguin.png", fam: "Penguin" },
        { name: "Ascended Guardian", img: "rotmg sheet/pets/penguin/Ascended Guardian.png", fam: "Penguin" },
        { name: "Battle P.", img: "rotmg sheet/pets/penguin/Battle P..png", fam: "Penguin" },
        { name: "Big Pingus", img: "rotmg sheet/pets/penguin/Big Pingus.png", fam: "Penguin" },
        { name: "Bulldozer Penguin", img: "rotmg sheet/pets/penguin/Bulldozer Penguin.png", fam: "Penguin" },
        { name: "Cherubic Penguin", img: "rotmg sheet/pets/penguin/Cherubic Penguin.png", fam: "Penguin" },
        { name: "Corrupted Penguin Explorer", img: "rotmg sheet/pets/penguin/Corrupted Penguin Explorer.png", fam: "Penguin" },
        { name: "Crowned Penguin", img: "rotmg sheet/pets/penguin/Crowned Penguin.png", fam: "Penguin" },
        { name: "Cyberpenguin", img: "rotmg sheet/pets/penguin/Cyberpenguin.png", fam: "Penguin" },
        { name: "Excavator Penguin", img: "rotmg sheet/pets/penguin/Excavator Penguin.png", fam: "Penguin" },
        { name: "Flying Penguin", img: "rotmg sheet/pets/penguin/Flying Penguin.png", fam: "Penguin" },
        { name: "Fool's Penguin", img: "rotmg sheet/pets/penguin/Fool's Penguin.png", fam: "Penguin" },
        { name: "Grape Penguin", img: "rotmg sheet/pets/penguin/Grape Penguin.png", fam: "Penguin" },
        { name: "Grass Penguin", img: "rotmg sheet/pets/penguin/Grass Penguin.png", fam: "Penguin" },
        { name: "Green Penguin", img: "rotmg sheet/pets/penguin/Green Penguin.png", fam: "Penguin" },
        { name: "Helicopter Penguin", img: "rotmg sheet/pets/penguin/Helicopter Penguin.png", fam: "Penguin" },
        { name: "Holiday Penguin", img: "rotmg sheet/pets/penguin/Holiday Penguin.png", fam: "Penguin" },
        { name: "Karate B.", img: "rotmg sheet/pets/penguin/Karate B..png", fam: "Penguin" },
        { name: "Karate P.", img: "rotmg sheet/pets/penguin/Karate P..png", fam: "Penguin" },
        { name: "Karate R.", img: "rotmg sheet/pets/penguin/Karate R..png", fam: "Penguin" },
        { name: "Karate Y.", img: "rotmg sheet/pets/penguin/Karate Y..png", fam: "Penguin" },
        { name: "Mobile Crane Penguin", img: "rotmg sheet/pets/penguin/Mobile Crane Penguin.png", fam: "Penguin" },
        { name: "Penguin", img: "rotmg sheet/pets/penguin/Penguin.png", fam: "Penguin" },
        { name: "Reticulated Longuin", img: "rotmg sheet/pets/penguin/Reticulated Longuin.png", fam: "Penguin" },
        { name: "Road Roller Penguin", img: "rotmg sheet/pets/penguin/Road Roller Penguin.png", fam: "Penguin" },
        { name: "Santa's Penguin", img: "rotmg sheet/pets/penguin/Santa's Penguin.png", fam: "Penguin" },
        { name: "Skelly Penguin", img: "rotmg sheet/pets/penguin/Skelly Penguin.png", fam: "Penguin" },
        { name: "Sphenisciform Entity", img: "rotmg sheet/pets/penguin/Sphenisciform Entity.png", fam: "Penguin" },
        { name: "Tank Penguin", img: "rotmg sheet/pets/penguin/Tank Penguin.png", fam: "Penguin" },
        { name: "Traffic Controller Penguin", img: "rotmg sheet/pets/penguin/Traffic Controller Penguin.png", fam: "Penguin" },
        { name: "Transcendent Penguin", img: "rotmg sheet/pets/penguin/Transcendent Penguin.png", fam: "Penguin" },
        { name: "Void Cleanser Penguin", img: "rotmg sheet/pets/penguin/Void Cleanser Penguin.png", fam: "Penguin" },
        { name: "Abyss Goliath", img: "rotmg sheet/pets/reptile/Abyss Goliath.png", fam: "Reptile" },
        { name: "Angelic Drake", img: "rotmg sheet/pets/reptile/Angelic Drake.png", fam: "Reptile" },
        { name: "Baby Basilisk", img: "rotmg sheet/pets/reptile/Baby Basilisk.png", fam: "Reptile" },
        { name: "Baby Blue Drake", img: "rotmg sheet/pets/reptile/Baby Blue Drake.png", fam: "Reptile" },
        { name: "Baby Dragon", img: "rotmg sheet/pets/reptile/Baby Dragon.png", fam: "Reptile" },
        { name: "Baby Green Drake", img: "rotmg sheet/pets/reptile/Baby Green Drake.png", fam: "Reptile" },
        { name: "Baby Orange Drake", img: "rotmg sheet/pets/reptile/Baby Orange Drake.png", fam: "Reptile" },
        { name: "Baby Purple Drake", img: "rotmg sheet/pets/reptile/Baby Purple Drake.png", fam: "Reptile" },
        { name: "Baby White Drake", img: "rotmg sheet/pets/reptile/Baby White Drake.png", fam: "Reptile" },
        { name: "Baby Yellow Drake", img: "rotmg sheet/pets/reptile/Baby Yellow Drake.png", fam: "Reptile" },
        { name: "Chameleon", img: "rotmg sheet/pets/reptile/Chameleon.png", fam: "Reptile" },
        { name: "Chinese Dragon", img: "rotmg sheet/pets/reptile/Chinese Dragon.png", fam: "Reptile" },
        { name: "Crystal Cobra", img: "rotmg sheet/pets/reptile/Crystal Cobra.png", fam: "Reptile" },
        { name: "Cultured Bookwyrm", img: "rotmg sheet/pets/reptile/Cultured Bookwyrm.png", fam: "Reptile" },
        { name: "Deerigator", img: "rotmg sheet/pets/reptile/Deerigator.png", fam: "Reptile" },
        { name: "Demonic Drake", img: "rotmg sheet/pets/reptile/Demonic Drake.png", fam: "Reptile" },
        { name: "Desert Cobra", img: "rotmg sheet/pets/reptile/Desert Cobra.png", fam: "Reptile" },
        { name: "Dino", img: "rotmg sheet/pets/reptile/Dino.png", fam: "Reptile" },
        { name: "Double Viper", img: "rotmg sheet/pets/reptile/Double Viper.png", fam: "Reptile" },
        { name: "Floomp", img: "rotmg sheet/pets/reptile/Floomp.png", fam: "Reptile" },
        { name: "Frilled Lizard", img: "rotmg sheet/pets/reptile/Frilled Lizard.png", fam: "Reptile" },
        { name: "Gargantua", img: "rotmg sheet/pets/reptile/Gargantua.png", fam: "Reptile" },
        { name: "Horned Wyrm", img: "rotmg sheet/pets/reptile/Horned Wyrm.png", fam: "Reptile" },
        { name: "Infernal Archdragon", img: "rotmg sheet/pets/reptile/Infernal Archdragon.png", fam: "Reptile" },
        { name: "Lambeosaurus", img: "rotmg sheet/pets/reptile/Lambeosaurus.png", fam: "Reptile" },
        { name: "Mini Flying Stheno", img: "rotmg sheet/pets/reptile/Mini Flying Stheno.png", fam: "Reptile" },
        { name: "Mini Leviathan", img: "rotmg sheet/pets/reptile/Mini Leviathan.png", fam: "Reptile" },
        { name: "Mini Medusa", img: "rotmg sheet/pets/reptile/Mini Medusa.png", fam: "Reptile" },
        { name: "Parasaurolophus", img: "rotmg sheet/pets/reptile/Parasaurolophus.png", fam: "Reptile" },
        { name: "Poison Drake", img: "rotmg sheet/pets/reptile/Poison Drake.png", fam: "Reptile" },
        { name: "Red Dragon", img: "rotmg sheet/pets/reptile/Red Dragon.png", fam: "Reptile" },
        { name: "Silver Sky Serpent", img: "rotmg sheet/pets/reptile/Silver Sky Serpent.png", fam: "Reptile" },
        { name: "Skeleton Drake", img: "rotmg sheet/pets/reptile/Skeleton Drake.png", fam: "Reptile" },
        { name: "Tandem Cobra", img: "rotmg sheet/pets/reptile/Tandem Cobra.png", fam: "Reptile" },
        { name: "Tomb Snake", img: "rotmg sheet/pets/reptile/Tomb Snake.png", fam: "Reptile" },
        { name: "Vermilion Dragon", img: "rotmg sheet/pets/reptile/Vermilion Dragon.png", fam: "Reptile" },
        { name: "World Turtles", img: "rotmg sheet/pets/reptile/World Turtles.png", fam: "Reptile" },
        { name: "Zombie Drake", img: "rotmg sheet/pets/reptile/Zombie Drake.png", fam: "Reptile" },
        { name: "Bat", img: "rotmg sheet/pets/spooky/Bat.png", fam: "Spooky" },
        { name: "Blue Flaming Pumpkin", img: "rotmg sheet/pets/spooky/Blue Flaming Pumpkin.png", fam: "Spooky" },
        { name: "Cauldron", img: "rotmg sheet/pets/spooky/Cauldron.png", fam: "Spooky" },
        { name: "Champion Spirit", img: "rotmg sheet/pets/spooky/Champion Spirit.png", fam: "Spooky" },
        { name: "Doom's Steed", img: "rotmg sheet/pets/spooky/Doom's Steed.png", fam: "Spooky" },
        { name: "Egg Monster", img: "rotmg sheet/pets/spooky/Egg Monster.png", fam: "Spooky" },
        { name: "Evil Ghost", img: "rotmg sheet/pets/spooky/Evil Ghost.png", fam: "Spooky" },
        { name: "Eye of the Void", img: "rotmg sheet/pets/spooky/Eye of the Void.png", fam: "Spooky" },
        { name: "Fiery Phylactery", img: "rotmg sheet/pets/spooky/Fiery Phylactery.png", fam: "Spooky" },
        { name: "Flying Eyeball", img: "rotmg sheet/pets/spooky/Flying Eyeball.png", fam: "Spooky" },
        { name: "Gargoyle", img: "rotmg sheet/pets/spooky/Gargoyle.png", fam: "Spooky" },
        { name: "Giant Vampire Bat", img: "rotmg sheet/pets/spooky/Giant Vampire Bat.png", fam: "Spooky" },
        { name: "Giant Zombie Feet", img: "rotmg sheet/pets/spooky/Giant Zombie Feet.png", fam: "Spooky" },
        { name: "Glowing Skull", img: "rotmg sheet/pets/spooky/Glowing Skull.png", fam: "Spooky" },
        { name: "Hollow Wendigo", img: "rotmg sheet/pets/spooky/Hollow Wendigo.png", fam: "Spooky" },
        { name: "Hungry Pumpkin", img: "rotmg sheet/pets/spooky/Hungry Pumpkin.png", fam: "Spooky" },
        { name: "Jaco", img: "rotmg sheet/pets/spooky/Jaco.png", fam: "Spooky" },
        { name: "Krampus", img: "rotmg sheet/pets/spooky/Krampus.png", fam: "Spooky" },
        { name: "Lichwyrm", img: "rotmg sheet/pets/spooky/Lichwyrm.png", fam: "Spooky" },
        { name: "Lil' Cyclops", img: "rotmg sheet/pets/spooky/Lil' Cyclops.png", fam: "Spooky" },
        { name: "Lil' Ghost", img: "rotmg sheet/pets/spooky/Lil' Ghost.png", fam: "Spooky" },
        { name: "Lil' Mummy", img: "rotmg sheet/pets/spooky/Lil' Mummy.png", fam: "Spooky" },
        { name: "Mini Beholder", img: "rotmg sheet/pets/spooky/Mini Beholder.png", fam: "Spooky" },
        { name: "Mini Cauldron", img: "rotmg sheet/pets/spooky/Mini Cauldron.png", fam: "Spooky" },
        { name: "Mini Flying Brain", img: "rotmg sheet/pets/spooky/Mini Flying Brain.png", fam: "Spooky" },
        { name: "Mini Ghost God", img: "rotmg sheet/pets/spooky/Mini Ghost God.png", fam: "Spooky" },
        { name: "Mini Ghost King", img: "rotmg sheet/pets/spooky/Mini Ghost King.png", fam: "Spooky" },
        { name: "Mini Void Entity", img: "rotmg sheet/pets/spooky/Mini Void Entity.png", fam: "Spooky" },
        { name: "Mini White Demon", img: "rotmg sheet/pets/spooky/Mini White Demon.png", fam: "Spooky" },
        { name: "Monkey Head", img: "rotmg sheet/pets/spooky/Monkey Head.png", fam: "Spooky" },
        { name: "Monster Eye", img: "rotmg sheet/pets/spooky/Monster Eye.png", fam: "Spooky" },
        { name: "Orange Flaming Pumpkin", img: "rotmg sheet/pets/spooky/Orange Flaming Pumpkin.png", fam: "Spooky" },
        { name: "Pet Wardrobe", img: "rotmg sheet/pets/spooky/Pet Wardrobe.png", fam: "Spooky" },
        { name: "Possessed Lantern", img: "rotmg sheet/pets/spooky/Possessed Lantern.png", fam: "Spooky" },
        { name: "Pumpkin Head", img: "rotmg sheet/pets/spooky/Pumpkin Head.png", fam: "Spooky" },
        { name: "Pumpking's Head", img: "rotmg sheet/pets/spooky/Pumpking's Head.png", fam: "Spooky" },
        { name: "Reaper", img: "rotmg sheet/pets/spooky/Reaper.png", fam: "Spooky" },
        { name: "Senor Skeleton", img: "rotmg sheet/pets/spooky/Senor Skeleton.png", fam: "Spooky" },
        { name: "Skelephant", img: "rotmg sheet/pets/spooky/Skelephant.png", fam: "Spooky" },
        { name: "Skulking Skull King", img: "rotmg sheet/pets/spooky/Skulking Skull King.png", fam: "Spooky" },
        { name: "Skull", img: "rotmg sheet/pets/spooky/Skull.png", fam: "Spooky" },
        { name: "Snow Monster", img: "rotmg sheet/pets/spooky/Snow Monster.png", fam: "Spooky" },
        { name: "Spectral Skeledragon", img: "rotmg sheet/pets/spooky/Spectral Skeledragon.png", fam: "Spooky" },
        { name: "Spirit", img: "rotmg sheet/pets/spooky/Spirit.png", fam: "Spooky" },
        { name: "Spooky Boi", img: "rotmg sheet/pets/spooky/Spooky Boi.png", fam: "Spooky" },
        { name: "Sugar Skull", img: "rotmg sheet/pets/spooky/Sugar Skull.png", fam: "Spooky" },
        { name: "Vicious Phantom", img: "rotmg sheet/pets/spooky/Vicious Phantom.png", fam: "Spooky" },
        { name: "Walking Grave", img: "rotmg sheet/pets/spooky/Walking Grave.png", fam: "Spooky" },
        { name: "Werewolf Cub", img: "rotmg sheet/pets/spooky/Werewolf Cub.png", fam: "Spooky" },
        { name: "Witch Hat Rat", img: "rotmg sheet/pets/spooky/Witch Hat Rat.png", fam: "Spooky" },
        { name: "Autumn Ent", img: "rotmg sheet/pets/woodland/Autumn Ent.png", fam: "Woodland" },
        { name: "Autumn Hedgehog", img: "rotmg sheet/pets/woodland/Autumn Hedgehog.png", fam: "Woodland" },
        { name: "Bear", img: "rotmg sheet/pets/woodland/Bear.png", fam: "Woodland" },
        { name: "Ferret", img: "rotmg sheet/pets/woodland/Ferret.png", fam: "Woodland" },
        { name: "Hamster", img: "rotmg sheet/pets/woodland/Hamster.png", fam: "Woodland" },
        { name: "King Rarthur", img: "rotmg sheet/pets/woodland/King Rarthur.png", fam: "Woodland" },
        { name: "Living Tree", img: "rotmg sheet/pets/woodland/Living Tree.png", fam: "Woodland" },
        { name: "Lucky Fourleaf", img: "rotmg sheet/pets/woodland/Lucky Fourleaf.png", fam: "Woodland" },
        { name: "Majestic Moose", img: "rotmg sheet/pets/woodland/Majestic Moose.png", fam: "Woodland" },
        { name: "Mini Ent God", img: "rotmg sheet/pets/woodland/Mini Ent God.png", fam: "Woodland" },
        { name: "Moose", img: "rotmg sheet/pets/woodland/Moose.png", fam: "Woodland" },
        { name: "Mouse Prince", img: "rotmg sheet/pets/woodland/Mouse Prince.png", fam: "Woodland" },
        { name: "Pigboot", img: "rotmg sheet/pets/woodland/Pigboot.png", fam: "Woodland" },
        { name: "Raccoon", img: "rotmg sheet/pets/woodland/Raccoon.png", fam: "Woodland" },
        { name: "Rat", img: "rotmg sheet/pets/woodland/Rat.png", fam: "Woodland" },
        { name: "Red Nosed", img: "rotmg sheet/pets/woodland/Red Nosed.png", fam: "Woodland" },
        { name: "Red-Nosed Friend", img: "rotmg sheet/pets/woodland/Red-Nosed Friend.png", fam: "Woodland" },
        { name: "Reindeer", img: "rotmg sheet/pets/woodland/Reindeer.png", fam: "Woodland" },
        { name: "Sakura Deer", img: "rotmg sheet/pets/woodland/Sakura Deer.png", fam: "Woodland" },
        { name: "Sapling Buddy", img: "rotmg sheet/pets/woodland/Sapling Buddy.png", fam: "Woodland" },
        { name: "Silver Doe", img: "rotmg sheet/pets/woodland/Silver Doe.png", fam: "Woodland" },
        { name: "Skunk", img: "rotmg sheet/pets/woodland/Skunk.png", fam: "Woodland" },
        { name: "Snowy Owl", img: "rotmg sheet/pets/woodland/Snowy Owl.png", fam: "Woodland" },
        { name: "Solar Owl", img: "rotmg sheet/pets/woodland/Solar Owl.png", fam: "Woodland" },
        { name: "Squirrel", img: "rotmg sheet/pets/woodland/Squirrel.png", fam: "Woodland" },
        { name: "Young Elk", img: "rotmg sheet/pets/woodland/Young Elk.png", fam: "Woodland" },
        { name: "Air Spirit", img: "rotmg sheet/pets/misc/Air Spirit.png", fam: "Miscellaneous" },
        { name: "Angelic Blossom", img: "rotmg sheet/pets/misc/Angelic Blossom.png", fam: "Miscellaneous" },
        { name: "Auroral Sprite God", img: "rotmg sheet/pets/misc/Auroral Sprite God.png", fam: "Miscellaneous" },
        { name: "Bananalien", img: "rotmg sheet/pets/misc/Bananalien.png", fam: "Miscellaneous" },
        { name: "Bes' Artifact", img: "rotmg sheet/pets/misc/Bes' Artifact.png", fam: "Miscellaneous" },
        { name: "Blessed Blade", img: "rotmg sheet/pets/misc/Blessed Blade.png", fam: "Miscellaneous" },
        { name: "Blue Thing", img: "rotmg sheet/pets/misc/Blue Thing.png", fam: "Miscellaneous" },
        { name: "Blue Turtle Shell", img: "rotmg sheet/pets/misc/Blue Turtle Shell.png", fam: "Miscellaneous" },
        { name: "Bouncing Slime", img: "rotmg sheet/pets/misc/Bouncing Slime.png", fam: "Miscellaneous" },
        { name: "Carnivorous Plant", img: "rotmg sheet/pets/misc/Carnivorous Plant.png", fam: "Miscellaneous" },
        { name: "Christmas Tree", img: "rotmg sheet/pets/misc/Christmas Tree.png", fam: "Miscellaneous" },
        { name: "Corrupted Watering Can", img: "rotmg sheet/pets/misc/Corrupted Watering Can.png", fam: "Miscellaneous" },
        { name: "Crystal Pony", img: "rotmg sheet/pets/misc/Crystal Pony.png", fam: "Miscellaneous" },
        { name: "Cursed Blade", img: "rotmg sheet/pets/misc/Cursed Blade.png", fam: "Miscellaneous" },
        { name: "Dreidel", img: "rotmg sheet/pets/misc/Dreidel.png", fam: "Miscellaneous" },
        { name: "Duality", img: "rotmg sheet/pets/misc/Duality.png", fam: "Miscellaneous" },
        { name: "Earth Spirit", img: "rotmg sheet/pets/misc/Earth Spirit.png", fam: "Miscellaneous" },
        { name: "Easter Island Head", img: "rotmg sheet/pets/misc/Easter Island Head.png", fam: "Miscellaneous" },
        { name: "Enchanted Broom", img: "rotmg sheet/pets/misc/Enchanted Broom.png", fam: "Miscellaneous" },
        { name: "Fire Spirit", img: "rotmg sheet/pets/misc/Fire Spirit.png", fam: "Miscellaneous" },
        { name: "Fizzy Drink", img: "rotmg sheet/pets/misc/Fizzy Drink.png", fam: "Miscellaneous" },
        { name: "Geb's Artifact", img: "rotmg sheet/pets/misc/Geb's Artifact.png", fam: "Miscellaneous" },
        { name: "Gingerbread Man", img: "rotmg sheet/pets/misc/Gingerbread Man.png", fam: "Miscellaneous" },
        { name: "Golden Chess Piece", img: "rotmg sheet/pets/misc/Golden Chess Piece.png", fam: "Miscellaneous" },
        { name: "Goldy", img: "rotmg sheet/pets/misc/Goldy.png", fam: "Miscellaneous" },
        { name: "Graylien", img: "rotmg sheet/pets/misc/Graylien.png", fam: "Miscellaneous" },
        { name: "Great Jelly", img: "rotmg sheet/pets/misc/Great Jelly.png", fam: "Miscellaneous" },
        { name: "Green Turtle Shell", img: "rotmg sheet/pets/misc/Green Turtle Shell.png", fam: "Miscellaneous" },
        { name: "Grub", img: "rotmg sheet/pets/misc/Grub.png", fam: "Miscellaneous" },
        { name: "Guiding Spirit", img: "rotmg sheet/pets/misc/Guiding Spirit.png", fam: "Miscellaneous" },
        { name: "Gummy Bear", img: "rotmg sheet/pets/misc/Gummy Bear.png", fam: "Miscellaneous" },
        { name: "HP Pot Pet", img: "rotmg sheet/pets/misc/HP Pot Pet.png", fam: "Miscellaneous" },
        { name: "Helper Bagston", img: "rotmg sheet/pets/misc/Helper Bagston.png", fam: "Miscellaneous" },
        { name: "Hungry Toolbox", img: "rotmg sheet/pets/misc/Hungry Toolbox.png", fam: "Miscellaneous" },
        { name: "Infested Bagston", img: "rotmg sheet/pets/misc/Infested Bagston.png", fam: "Miscellaneous" },
        { name: "Jalapeno", img: "rotmg sheet/pets/misc/Jalapeno.png", fam: "Miscellaneous" },
        { name: "Janus the Fategazer", img: "rotmg sheet/pets/misc/Janus the Fategazer.png", fam: "Miscellaneous" },
        { name: "Jelly", img: "rotmg sheet/pets/misc/Jelly.png", fam: "Miscellaneous" },
        { name: "King Skin of the Toys", img: "rotmg sheet/pets/misc/King Skin of the Toys.png", fam: "Miscellaneous" },
        { name: "Knight Companion", img: "rotmg sheet/pets/misc/Knight Companion.png", fam: "Miscellaneous" },
        { name: "Leprechaun's Walking Hat", img: "rotmg sheet/pets/misc/Leprechaun's Walking Hat.png", fam: "Miscellaneous" },
        { name: "Lil' Davy", img: "rotmg sheet/pets/misc/Lil' Davy.png", fam: "Miscellaneous" },
        { name: "Lil' Oryx", img: "rotmg sheet/pets/misc/Lil' Oryx.png", fam: "Miscellaneous" },
        { name: "Lil\u2019 Dark Ambrosia", img: "rotmg sheet/pets/misc/Lil\u2019 Dark Ambrosia.png", fam: "Miscellaneous" },
        { name: "Lil\u2019 Ice Cream", img: "rotmg sheet/pets/misc/Lil\u2019 Ice Cream.png", fam: "Miscellaneous" },
        { name: "Lovey Teddy", img: "rotmg sheet/pets/misc/Lovey Teddy.png", fam: "Miscellaneous" },
        { name: "MP Pot Pet", img: "rotmg sheet/pets/misc/MP Pot Pet.png", fam: "Miscellaneous" },
        { name: "Mini Creampuff", img: "rotmg sheet/pets/misc/Mini Creampuff.png", fam: "Miscellaneous" },
        { name: "Mini Crystal Steed", img: "rotmg sheet/pets/misc/Mini Crystal Steed.png", fam: "Miscellaneous" },
        { name: "Mini Desire Troll", img: "rotmg sheet/pets/misc/Mini Desire Troll.png", fam: "Miscellaneous" },
        { name: "Mini Ghost Ship", img: "rotmg sheet/pets/misc/Mini Ghost Ship.png", fam: "Miscellaneous" },
        { name: "Mini Gigacorn", img: "rotmg sheet/pets/misc/Mini Gigacorn.png", fam: "Miscellaneous" },
        { name: "Mini Limon", img: "rotmg sheet/pets/misc/Mini Limon.png", fam: "Miscellaneous" },
        { name: "Mini Lord", img: "rotmg sheet/pets/misc/Mini Lord.png", fam: "Miscellaneous" },
        { name: "Mini Marble Colossus", img: "rotmg sheet/pets/misc/Mini Marble Colossus.png", fam: "Miscellaneous" },
        { name: "Mini Model Ship", img: "rotmg sheet/pets/misc/Mini Model Ship.png", fam: "Miscellaneous" },
        { name: "Mini Nikao", img: "rotmg sheet/pets/misc/Mini Nikao.png", fam: "Miscellaneous" },
        { name: "Mini Paper Lantern", img: "rotmg sheet/pets/misc/Mini Paper Lantern.png", fam: "Miscellaneous" },
        { name: "Mini Polaris", img: "rotmg sheet/pets/misc/Mini Polaris.png", fam: "Miscellaneous" },
        { name: "Mini Pot Of Gold", img: "rotmg sheet/pets/misc/Mini Pot Of Gold.png", fam: "Miscellaneous" },
        { name: "Mini Rototo", img: "rotmg sheet/pets/misc/Mini Rototo.png", fam: "Miscellaneous" },
        { name: "Mini Slime God", img: "rotmg sheet/pets/misc/Mini Slime God.png", fam: "Miscellaneous" },
        { name: "Mini Sphinx", img: "rotmg sheet/pets/misc/Mini Sphinx.png", fam: "Miscellaneous" },
        { name: "Mini Sprite God", img: "rotmg sheet/pets/misc/Mini Sprite God.png", fam: "Miscellaneous" },
        { name: "Mini Stone Oryx", img: "rotmg sheet/pets/misc/Mini Stone Oryx.png", fam: "Miscellaneous" },
        { name: "Mini Tornado", img: "rotmg sheet/pets/misc/Mini Tornado.png", fam: "Miscellaneous" },
        { name: "Mini \u2018Odonna", img: "rotmg sheet/pets/misc/Mini \u2018Odonna.png", fam: "Miscellaneous" },
        { name: "Mr Cactus Jr.", img: "rotmg sheet/pets/misc/Mr Cactus Jr..png", fam: "Miscellaneous" },
        { name: "Mr Cactus", img: "rotmg sheet/pets/misc/Mr Cactus.png", fam: "Miscellaneous" },
        { name: "Music Box", img: "rotmg sheet/pets/misc/Music Box.png", fam: "Miscellaneous" },
        { name: "Mystery Epic Pet", img: "rotmg sheet/pets/misc/Mystery Epic Pet.png", fam: "Miscellaneous" },
        { name: "Mystery Legendary Pet", img: "rotmg sheet/pets/misc/Mystery Legendary Pet.png", fam: "Miscellaneous" },
        { name: "Mystery Rare Pet", img: "rotmg sheet/pets/misc/Mystery Rare Pet.png", fam: "Miscellaneous" },
        { name: "Nut's Artifact", img: "rotmg sheet/pets/misc/Nut's Artifact.png", fam: "Miscellaneous" },
        { name: "Oryx the Exalted", img: "rotmg sheet/pets/misc/Oryx the Exalted.png", fam: "Miscellaneous" },
        { name: "Paper Lantern", img: "rotmg sheet/pets/misc/Paper Lantern.png", fam: "Miscellaneous" },
        { name: "Phantom Tea Set", img: "rotmg sheet/pets/misc/Phantom Tea Set.png", fam: "Miscellaneous" },
        { name: "Pink Heart", img: "rotmg sheet/pets/misc/Pink Heart.png", fam: "Miscellaneous" },
        { name: "Possessed Staff", img: "rotmg sheet/pets/misc/Possessed Staff.png", fam: "Miscellaneous" },
        { name: "Red Bagston", img: "rotmg sheet/pets/misc/Red Bagston.png", fam: "Miscellaneous" },
        { name: "Red Heart", img: "rotmg sheet/pets/misc/Red Heart.png", fam: "Miscellaneous" },
        { name: "Red Helper Bagston", img: "rotmg sheet/pets/misc/Red Helper Bagston.png", fam: "Miscellaneous" },
        { name: "Red Turtle Shell", img: "rotmg sheet/pets/misc/Red Turtle Shell.png", fam: "Miscellaneous" },
        { name: "Searing Soul", img: "rotmg sheet/pets/misc/Searing Soul.png", fam: "Miscellaneous" },
        { name: "Seraphim", img: "rotmg sheet/pets/misc/Seraphim.png", fam: "Miscellaneous" },
        { name: "Shroom", img: "rotmg sheet/pets/misc/Shroom.png", fam: "Miscellaneous" },
        { name: "Sir Bagston", img: "rotmg sheet/pets/misc/Sir Bagston.png", fam: "Miscellaneous" },
        { name: "Snowman", img: "rotmg sheet/pets/misc/Snowman.png", fam: "Miscellaneous" },
        { name: "Sol the Engery Drink", img: "rotmg sheet/pets/misc/Sol the Engery Drink.png", fam: "Miscellaneous" },
        { name: "Sprite Star", img: "rotmg sheet/pets/misc/Sprite Star.png", fam: "Miscellaneous" },
        { name: "Sprout Slime", img: "rotmg sheet/pets/misc/Sprout Slime.png", fam: "Miscellaneous" },
        { name: "Suntanned Snowman", img: "rotmg sheet/pets/misc/Suntanned Snowman.png", fam: "Miscellaneous" },
        { name: "TV Buddy", img: "rotmg sheet/pets/misc/TV Buddy.png", fam: "Miscellaneous" },
        { name: "Time Traveling Phonebox", img: "rotmg sheet/pets/misc/Time Traveling Phonebox.png", fam: "Miscellaneous" },
        { name: "Toaster", img: "rotmg sheet/pets/misc/Toaster.png", fam: "Miscellaneous" },
        { name: "Valentine Cupcake", img: "rotmg sheet/pets/misc/Valentine Cupcake.png", fam: "Miscellaneous" },
        { name: "Water Spirit", img: "rotmg sheet/pets/misc/Water Spirit.png", fam: "Miscellaneous" },
        { name: "Wooden Burrito", img: "rotmg sheet/pets/misc/Wooden Burrito.png", fam: "Miscellaneous" }
    ];
    // ---------- class gear rules (like the real game) ----------
    // [weapon family, ability type, armor type]. Weapon subtypes count as their family
    // (Dual Blades = dagger, Flails = sword, Longbows = bow, Spellblades = staff, Tachi = katana).
    const CLASS_GEAR = {
        Rogue: ['dagger', 'cloak', 'leather'], Archer: ['bow', 'quiver', 'leather'], Wizard: ['staff', 'spell', 'robe'],
        Priest: ['wand', 'tome', 'robe'], Warrior: ['sword', 'helm', 'heavy'], Knight: ['sword', 'shield', 'heavy'],
        Paladin: ['sword', 'seal', 'heavy'], Assassin: ['dagger', 'poison', 'leather'], Necromancer: ['staff', 'skull', 'robe'],
        Huntress: ['bow', 'trap', 'leather'], Mystic: ['staff', 'orb', 'robe'], Trickster: ['dagger', 'prism', 'leather'],
        Sorcerer: ['wand', 'scepter', 'robe'], Ninja: ['katana', 'star', 'leather'], Samurai: ['katana', 'wakizashi', 'heavy'],
        Bard: ['bow', 'lute', 'robe'], Summoner: ['wand', 'mace', 'robe'], Kensei: ['katana', 'sheath', 'heavy'], Druid: ['wand', 'sigil', 'leather']
    };
    const KIND_LABEL = { dagger: 'Dagger', sword: 'Sword', bow: 'Bow', staff: 'Staff', wand: 'Wand', katana: 'Katana',
        cloak: 'Cloak', quiver: 'Quiver', spell: 'Spell', tome: 'Tome', helm: 'Helm', shield: 'Shield', seal: 'Seal', poison: 'Poison',
        skull: 'Skull', trap: 'Trap', orb: 'Orb', prism: 'Prism', scepter: 'Scepter', star: 'Star', wakizashi: 'Wakizashi', lute: 'Lute',
        mace: 'Mace', sheath: 'Sheath', sigil: 'Sigil', leather: 'Leather armor', heavy: 'Heavy armor', robe: 'Robe' };
    const SLOT_IDX = { weapon: 0, ability: 1, armor: 2 };
    // Item types (from RealmEye; newest items guessed from name/picture). Gear without a type can't be equipped.
    const EQUIP_TYPES = {"Bramble Bow":"bow","Cocoon Quiver":"quiver","Poison Fang Dagger":"dagger","Spider Shuriken":"star","Staff of the Crystal Serpent":"staff","Cracked Crystal Skull":"skull","Robe of the Tlatoani":"robe","Orb of Sweet Demise":"orb","Honey Scepter":"scepter","Dirk of Cronus":"dagger","Crystal Sword":"sword","Crystal Wand":"wand","Ray Katana":"katana","Shield of Ogmur":"shield","Helm of the Juggernaut":"helm","Seal of Blasphemous Prayer":"seal","Orb of Conflict":"orb","Trap of the Vile Spirit":"trap","Quiver of Thunder":"quiver","Torrential Staff":"staff","Skull of Restless Souls":"skull","Cloak of the Deep":"cloak","Blue Beehemoth Quiver":"quiver","Red Beehemoth Quiver":"quiver","Yellow Beehemoth Quiver":"quiver","Cloak of Bloody Surprises":"cloak","Rectangular Prism":"prism","Fossilized Skull":"skull","Ravenous Wand":"wand","Frostfall Rod":"staff","Wand of the Bulwark":"wand","Snakeskin Armor":"leather","Snakeskin Shield":"shield","Sprite Wand":"wand","Staff of Extreme Prejudice":"staff","Cloak of the Planewalker":"cloak","Mace of the Celestial Forest":"mace","Jewel Eye Katana":"katana","Amber Encrusted Helmet":"helm","Sandstone Seal":"seal","Spirit Staff":"staff","Enchantment Orb":"orb","Shield of Flowing Clarity":"shield","Woodland Robe":"robe","Doom Bow":"bow","Spectral Sword":"sword","Wandering Souls Spell":"spell","Prism of Dancing Swords":"prism","Harlequin Armor":"leather","Ronin's Wakizashi":"wakizashi","Wand of Hidden Knowledge":"wand","Scholar's Seal":"seal","Conducting Wand":"wand","Scepter of Fulmination":"scepter","Robe of the Mad Scientist":"robe","Volcanic Sheath":"sheath","Bone Dagger":"dagger","St. Abraham's Wand":"wand","Tome of Purification":"tome","Spice Wand":"wand","Dr. Swordsworth":"sword","Evergreen Dagger":"dagger","Garland Bow":"bow","Sleigh Bell Staff":"staff","Candy Katana":"katana","Plague Poison":"poison","Resurrected Warrior's Armor":"heavy","Adamantine Helm":"helm","Sword of Illumination":"sword","Bow of the Morning Star":"bow","Spirit Dagger":"dagger","Ghostly Prism":"prism","Spectral Cloth Armor":"leather","Coral Bow":"bow","Coral Venom Trap":"trap","Coral Silk Armor":"leather","Spider Silk Bow":"bow","Mace of the Depths":"mace","Leaf Bow":"bow","Elder Heartwood Staff":"staff","Wakizashi of Eastern Winds":"wakizashi","Labyrinth Dweller's Sheath":"sheath","Prism of Dire Instability":"prism","Recurring Terror Spell":"spell","Scepter of Devastation":"scepter","Tome of Pain":"tome","Brambletooth Tachi":"katana","Wand of the Fallen":"wand","Orb of Aether":"orb","Leaf Dragon Hide Armor":"leather","Water Dragon Silk Robe":"robe","Fire Dragon Battle Armor":"heavy","Midnight Star":"star","Tome of Holy Protection":"tome","Cloak of Cubic Enigma":"cloak","Seal of Cubic Conundra":"seal","Skull of Endless Torment":"skull","Wakizashi of Crossing Fires":"wakizashi","Igneous Starblossom":"star","Toy Knife":"dagger","Random Spell Extraction Device":"spell","Venerable Ancient Stone Sword":"sword","Venerable Spirit Dagger":"dagger","Venerable Doom Bow":"bow","Venerable Staff of the Crystal Serpent":"staff","Venerable Crystal Wand":"wand","Venerable Resurrected Warrior's Armor":"heavy","Venerable Coral Silk Armor":"leather","Venerable Robe of the Mad Scientist":"robe","Sealed Crystal Skull":"skull","Penetrating Blast Spell":"spell","Staff of Esben":"staff","Skullish Remains of Esben":"skull","Hivemaster Helm":"helm","Hivemind Mace":"mace","Green Beehemoth Quiver":"quiver","Staff of Unholy Sacrifice":"staff","Skull of Corrupted Souls":"skull","Ritual Robe":"robe","Crystal Shield":"shield","Sporous Spray Spell":"spell","Tome of the Mushroom Tribes":"tome","Cave Dweller Trap":"trap","Irradiance Sheath":"sheath","Cloak of Refraction":"cloak","Echoes Prism":"prism","Fractured Gemstone Wakizashi":"wakizashi","Star of Enlightenment":"star","Chain Dagger":"dagger","Kogbold Cower Shield":"shield","Scepter of Rust":"scepter","Sword of the Colossus":"sword","Marble Seal":"seal","Bow of the Void":"bow","Quiver of Shadows":"quiver","Dueling Daggers":"dagger","Snowblind Wand":"wand","Warlord Wand":"wand","Blazon Bow":"bow","Foramite Staff":"staff","Rainbow Rod":"wand","Staff of the Saint":"staff","Sword of the Rainbow's End":"sword","Clover Bow":"bow","Katana of Good Fortune":"katana","Clover Star":"star","Arctic Bow":"bow","Freezing Quiver":"quiver","Heartfind Dagger":"dagger","Cupid's Bow":"bow","Staff of Adoration":"staff","Wand of Budding Romance":"wand","Bunny Ear Tachi":"katana","Pandemic Poison":"poison","Sheath of Thunderous Rites":"sheath","Butter Bow":"bow","Baked Bow":"bow","Mirror Cloak":"cloak","Spelling Spell":"spell","Tome of Moral Support":"tome","Challenger Helm":"helm","Shield of Pogmur":"shield","Seal of Eternal Life":"seal","Epiphany Skull":"skull","Helium Trap":"trap","Karma Orb":"orb","Fool's Prism":"prism","Honey Scepter Supreme":"scepter","Recursion Mace":"mace","Cheater Light Armor":"leather","Cheater Robe":"robe","Cheater Heavy Armor":"heavy","Polarity Poison":"poison","Ancient Stone Sword":"sword","Cloak of the Mad God":"cloak","Tome of Holy Furor":"tome","Genesis Spell":"spell","Diplomatic Robe":"robe","Ballistic Star":"star","Anatis Staff":"staff","Keychain Cutlass":"sword","Celestial Recurve":"bow","Hama Yumi":"bow","Rift Rippers":"katana","Kyuuketsuki Hitogoroshi":"katana","Demon Blade":"sword","Sunshine Shiv":"dagger","Robobow":"bow","Doku No Ken":"katana","Venerable Doku No Ken":"katana","Pirate King's Cutlass":"sword","Thousand Shot":"bow","Celestial Blade":"katana","Morning Square":"wand","Krathana":"katana","Precisely Calibrated Stringstick":"bow","Tezcacoatl's Tail":"staff","B.O.W.":"bow","S.T.A.F.F.":"staff","Queen's Stinger":"dagger","Burial Blades":"katana","Crystallized Worm Spellblade":"staff","Fractal Blades":"dagger","Atavistic Soul Sabre":"sword","Clockwork Repeater":"bow","Vinesword":"sword","Diamond-Bladed Katana":"katana","Caramel Spellblade":"staff","Hatchling Blades":"dagger","Makakoyumi":"bow","Ritual Khopesh":"katana","Frangible Longbow":"bow","FFabulous FFlail":"sword","Obsidian Lyre":"lute","Crystallised Fang's Venom":"poison","Skeletal Sigilpede":"sigil","Snake Charmer Pungi":"lute","Murky Toxin":"poison","Quartermaster Scabbard":"sheath","Sharktooth Sigil":"sigil","Squidver":"quiver","Silken Sigil":"sigil","Wavecrest Concertina":"lute","Double Vision Darts":"quiver","Kaiken":"sheath","Draconic Insignia":"sigil","The Triangle":"lute","Combcutter Kunai":"star","Swarmlord's Sigil":"sigil","Crystalline Sigil":"sigil","Perennial Cranium":"skull","Sinister Syringes":"quiver","Ocular Entrapment":"trap","Huntsman's Volley":"quiver","Unshuriken":"star","NSFWakizashi":"wakizashi","Lullaby":"lute","Sigil of the Rubber Duck":"sigil","Vanguard's Visage":"helm","Peacekeeper":"mace","Noble Mandolin":"lute","Spiteful Scutum":"shield","Chaotic Scripture":"tome","Oryx's Escutcheon":"shield","Archerang":"quiver","Berserker's Breastplate":"heavy","Chasuble of Holy Light":"robe","Fitted Protective Matrix":"leather","Magic Protective Matrix":"robe","Heavy Protective Matrix":"heavy","Fungal Breastplate":"heavy","Breastplate of New Life":"heavy","Heavy Syndicate Attire":"heavy","Mystic Syndicate Attire":"robe","Light Syndicate Attire":"leather","Royal Guard's Cuirass":"heavy","Vest of Abandoned Shadows":"leather","Gladiator Guard":"heavy","Barnacle Basher":"sword","Egg Basher":"sword","Gilded Chain Scythe":"sword","Arcane Rapier":"sword","Silex's Hammer":"sword","Unstable Anomaly":"sword","Cheerful Chipper":"sword","Gaseous Glaive":"sword","Acidic Slasher":"sword","MMace MMurderer":"sword","Divinity":"sword","Apocalypse Feather":"sword","Corruption Cutter":"dagger","The Right Hook":"dagger","Corrosion Cutter":"dagger","Prismatic Slasher":"dagger","Pirate's Sidearms":"dagger","Mister Mango":"dagger","Groovy Mango":"dagger","Avarice":"dagger","Chicken Leg of Doom":"dagger","KoalaPOW":"staff","Bogwood Crook":"staff","Mechanical Kogbold Limb":"staff","Comet of Calamity":"staff","Royal Sekhem":"staff","K.I.D.D. Force":"staff","K.I.D.D. Force 2.0":"staff","Superior":"staff","Steam Pipe":"staff","Brass Chamberstick":"wand","Soul's Guidance":"wand","Laser Pointer":"wand","Caduceus of Current Craziness":"wand","Caduceus Of Enlightened Chaos":"wand","Dusky Catalyst":"wand","Lumiaire":"wand","Lethargic Sentience":"wand","Void Blade":"katana","Arbiter's Wrath":"katana","Socket Blade":"katana","Fire Blade":"katana","Moonbeam Blade":"katana","Blade of Ages":"katana","Blade of Blooming":"katana","Valor":"katana","Enforcer":"katana","Sun's Judgement":"bow","Shard Launcher":"bow","Warmonger":"bow","Crystal Mace":"mace","Mace of the Pumpkin Effigy":"mace","Incubation Mace":"mace","Tablet of the King's Avatar":"spell","Runes of Knowledge":"spell","Vitamine Buster":"spell","Jade Storm":"spell","Kageboshi":"star","Hanagasaku":"star","Deadly Keg":"trap","Sulfuric Stone":"trap","Painbow":"trap","Rain Maker":"trap","Necronomicon":"tome","Bottled Medusozoan":"poison","Rusted Barrel":"poison","Lightning in a Bottle":"poison","Cnidaria Rod":"scepter","Tezutsu Hanabi":"scepter","Storm Caller":"scepter","Tipsy Topper":"helm","Q.U.I.V.E.R.":"quiver","Brain Cube":"skull","Primal Arcana":"orb","Gambler's Fate":"prism","Elegant Parasol":"sheath","Paper Machete":"sheath","S.H.E.A.T.H.":"sheath","Pharaoh's Requiem":"lute","Esben's Shaman Attire":"robe","Armor of Nil":"leather","Vesture of Duality":"robe","Cavalry Lance":"shield","Pirate's Artillery":"sword","Minotaur Mace":"mace","Wrathful Conduit":"scepter","Frozen Whisper":"bow","Icebreaker Maul":"sword","Jailer's Scythe":"staff","Obsidian Macuahuitl":"wand","Beekeeper's Flamethrower":"wand","Scary Stories":"tome","Pollen Incendiary":"poison","Vision of Draconis":"orb","Shadow Serpent Sidearm":"wakizashi","Sentinel's Sidearm":"wakizashi","Motivational Megaphone":"lute","Taiko Drums":"lute","Candy-Coated Armor":"heavy","Cask Corslet":"heavy","Warped Mantle":"heavy","Turncoat Cape":"leather","Centaur's Shielding":"leather","Cold Front":"bow","General's Arsenal":"sword","Barnacle Shell":"heavy","Shifting Shroud":"robe","Bloodbath Blade":"katana","Evolutionary Records":"tome","Greaterhosen":"leather","Winter's Dire Kiss":"katana","Titan's Heart":"orb","Bubblegum Bucket":"helm","Marionette Ravager":"dagger","Spirit's Bane":"poison","Big Berdtha":"mace","Maw of Malignance":"skull","Tlatoani's Shroud":"robe","Esben's Vows":"spell","Ase's Echo":"prism","Esben's Twisted Heart":"wakizashi","Blue Beehemoth Armor":"leather","Red Beehemoth Armor":"leather","Yellow Beehemoth Armor":"leather","Kogbold Multitool":"wakizashi","Chocolate Ovipositor":"wand","Tools of the Tarnished":"katana","Wretched Rags":"robe","Cackling Straitjacket":"leather","Command Cornea":"orb","Overwhelming Axehead":"star","Damnation":"sword","Deliverance":"wand","Boundless Vessel":"heavy","Sage's Wakibiki":"heavy","Ethereal Happi":"leather","Flowering Kimono":"robe","Forbidden Artifact":"orb","Storied Blades":"star","Mantle of the Monarchy":"robe","Corsair's Crown Jewel":"prism","Barely Attuned Magic Thingy":"staff","Doom's Emblem":"seal","Mighty Stein":"poison"};
    const SLOT_FIX = {"Crystal Mace":"ability","Mace of the Pumpkin Effigy":"ability","Incubation Mace":"ability","Steam Pipe":"weapon","Lethargic Sentience":"weapon","Minotaur Mace":"ability","Big Berdtha":"ability","Babel Blocks":"ring","Adventurer's Scarf":"ring","Miniature Alien Generator":"none","Concentrated Soul Fire":"none","General's Arsenal":"weapon","Barely Attuned Magic Thingy":"weapon","Wrathful Conduit":"ability","Cavalry Lance":"ability","Doom's Emblem":"ability","Mighty Stein":"ability","Vial of Soul Extract":"none","Coral Juice Refinery":"none"};    // "none" = not gear (consumable / forge material)
    function fits(it, cls) {
        if (!it.slot || it.slot === 'ring') return true;
        if (!it.kind) return false;
        return CLASS_GEAR[cls] && CLASS_GEAR[cls][SLOT_IDX[it.slot]] === it.kind;
    }
    function whoCanUse(it) {
        if (!it.slot || it.slot === 'ring') return 'Any class';
        if (!it.kind) return 'No class';
        return CLASSES.filter(c => CLASS_GEAR[c][SLOT_IDX[it.slot]] === it.kind).join(', ');
    }

    // ---------- leveling, stats, dungeon tiers (like the real game) ----------
    const MAX_LEVEL = 20;
    const lvlNeed = L => 20 + L * 15;                                    // hero xp to go from level L to L+1
    const runXp = d => Math.round(50 * Math.pow(d.graves, 1.2));
    const STATS = [['life', 'Life'], ['mana', 'Mana'], ['attack', 'Attack'], ['defense', 'Defense'],
        ['speed', 'Speed'], ['dexterity', 'Dexterity'], ['vitality', 'Vitality'], ['wisdom', 'Wisdom']];
    const STAT_NEED = { life: 12, mana: 12, attack: 10, defense: 10, speed: 10, dexterity: 10, vitality: 10, wisdom: 10 };   // potions to max
    const STAT_SHORT = { life: 'HP', mana: 'MP', attack: 'ATT', defense: 'DEF', speed: 'SPD', dexterity: 'DEX', vitality: 'VIT', wisdom: 'WIS' };
    const potImg = (st, greater) => 'rotmg sheet/loot/' + (greater ? 'greater-' : '') + 'potion-of-' + st + '.png';
    const MYSTERY_IMG = 'rotmg sheet/loot/mystery-stat-pot.png';
    const TIER_NAMES = ['Realm & starters', 'Early dungeons', 'Mid dungeons', 'Hard dungeons', 'Endgame'];
    const TIER_UNLOCK = [0, 25, 60, 120, 250];                          // clears in the tier before, to unlock
    const tierOf = d => d.graves <= 2 ? 0 : d.graves <= 4 ? 1 : d.graves <= 6 ? 2 : d.graves <= 8 ? 3 : 4;
    const xpFor = lvl => Math.round(15 * Math.pow(1.06, lvl));       // xp needed to go from lvl to lvl+1
    const BASE_FIND = 0.04;                                              // chance a run finds a white from that dungeon

    // ---------- Oryx events (same for everyone, based on the clock, so they also count while you're away) ----------
    const EVENTS = [
        { id: 'double',   name: 'Double Fame',     icon: '💰', desc: 'Runs give 2× fame', fame: 2 },
        { id: 'angry',    name: 'Oryx is Angry',   icon: '😡', desc: '+50% death chance, 2.5× fame', fame: 2.5, death: 1.5 },
        { id: 'lucky',    name: 'Lucky Realm',     icon: '🍀', desc: '3× chance to find whites, better rarity', find: 3, rarity: 1 },
        { id: 'blessing', name: 'Realm Blessing',  icon: '😇', desc: 'Half death chance', death: 0.5 },
        { id: 'feast',    name: 'Pet Feast',       icon: '🍖', desc: 'Feeding pets costs no fame', freeFeed: true }
    ];
    const EV_SLOT = 60 * MIN, EV_LEN = 25 * MIN;
    function seeded(n) { let x = Math.sin(n * 9301 + 49297) * 233280; return x - Math.floor(x); }
    function eventInSlot(slot) {
        if (seeded(slot) > 0.7) return null;                              // ~70% of hours have an event
        const start = slot * EV_SLOT + Math.floor(seeded(slot + 0.5) * (EV_SLOT - EV_LEN));
        return Object.assign({ start, end: start + EV_LEN }, EVENTS[Math.floor(seeded(slot + 0.25) * EVENTS.length)]);
    }
    function eventAt(t) {
        const e = eventInSlot(Math.floor(t / EV_SLOT));
        return e && t >= e.start && t < e.end ? e : null;
    }
    function nextEvent(t) {
        for (let s = Math.floor(t / EV_SLOT); s < Math.floor(t / EV_SLOT) + 20; s++) {
            const e = eventInSlot(s);
            if (e && e.start > t) return e;
        }
        return null;
    }

    // ---------- achievements ----------
    const ACH = [
        ['first_hero', 'New Blood', 'Create your first hero', 50, s => s.heroesMade >= 1],
        ['first_run', 'First Steps', 'Finish a dungeon run', 50, s => s.totals.runs >= 1],
        ['runs_100', 'Dungeon Crawler', 'Finish 100 runs', 300, s => s.totals.runs >= 100],
        ['runs_1000', 'No Life', 'Finish 1,000 runs', 2000, s => s.totals.runs >= 1000],
        ['first_death', 'Rest in Peace', 'Your first grave', 100, s => s.totals.deaths >= 1],
        ['deaths_50', 'Graveyard Keeper', '50 graves', 1500, s => s.totals.deaths >= 50],
        ['base_1k', 'Famous', 'A hero dies with 1,000+ base fame', 500, s => s.best >= 1000],
        ['base_5k', 'Legend of the Realm', 'A hero dies with 5,000+ base fame', 2500, s => s.best >= 5000],
        ['earned_10k', 'Fame Farmer', 'Earn 10,000 fame', 500, s => s.fameEarned >= 10000],
        ['earned_100k', 'Fame Tycoon', 'Earn 100,000 fame', 3000, s => s.fameEarned >= 100000],
        ['sold_100', 'Merchant', 'Sell 100 items', 100, s => s.totals.sold >= 100],
        ['sold_1000', 'Big Merchant', 'Sell 1,000 items', 500, s => s.totals.sold >= 1000],
        ['sold_10000', 'Market Crasher', 'Sell 10,000 items', 2000, s => s.totals.sold >= 10000],
        ['fed_100', 'Pet Lover', 'Feed 100 items', 200, s => s.totals.fed >= 100],
        ['fed_1000', 'Pet Chef', 'Feed 1,000 items', 1000, s => s.totals.fed >= 1000],
        ['lost_100', 'Easy Come, Easy Go', 'Lose 100 items with dead heroes', 500, s => s.totals.lost >= 100],
        ['ench_5', 'Fully Enchanted', 'Fill all 4 enchant slots on a Divine item', 2000, s => s.totals.ench5 >= 1],
        ['full_set', 'Dressed for the Part', 'A hero wears a full ST set of its class', 500, s => s.totals.fullSet >= 1],
        ['pet_uncommon', 'Fusion!', 'Get an Uncommon pet', 200, s => s.petTop >= 1],
        ['pet_rare', 'Rare Friend', 'Get a Rare pet', 500, s => s.petTop >= 2],
        ['pet_legend', 'Legendary Friend', 'Get a Legendary pet', 1500, s => s.petTop >= 3],
        ['pet_divine', 'Divine Friend', 'Get a Divine pet', 5000, s => s.petTop >= 4],
        ['star_1', 'Rising Star', 'Earn a class star', 100, s => totalStars(s) >= 1],
        ['star_19', 'Jack of All Trades', 'Every class has at least 1 star', 2000, s => CLASSES.every(c => starsOf(s, c) >= 1)],
        ['star_50', 'Star Collector', 'Earn 50 class stars', 3000, s => totalStars(s) >= 50],
        ['star_95', 'White Star', 'Max all 95 class stars', 10000, s => totalStars(s) >= 95],
        ['angry', 'Brave Soul', 'Finish a run while Oryx is Angry', 200, s => s.totals.angry >= 1],
        ['find_white', 'Lucky Find', 'A hero finds a white in a run', 200, s => s.totals.finds >= 1],
        ['find_divine', 'Divine Intervention', 'A hero finds a Divine item', 2000, s => s.totals.findDivine >= 1],
        ['sim_divine', 'Bag Sim: Divine!', 'Get a Divine item in the Bag Sim', 500, () => (simStats().divine || 0) >= 1],
        ['sim_50k', 'Bag Sim Addict', 'Open 50,000 bags in the Bag Sim', 1000, () => (simStats().runs || 0) >= 50000],
        ['max_slots', 'Full Roster', 'Buy every character slot', 1000, s => s.slots - (s.vipSlots || 0) >= SLOT_COST.length],
        ['max_speed', 'Speedrunner', 'Max out Faster runs', 1000, s => s.up.speed >= SPEED_COST.length],
        ['lvl20', 'Level 20', 'Get a hero to level 20', 100, s => s.totals.lvl20 >= 1],
        ['max8', '8/8!', 'Max all 8 stats on a hero', 1500, s => s.totals.max8 >= 1],
        ['pots_100', 'Potion Chugger', 'Drink 100 potions', 500, s => s.totals.drank >= 100],
        ['forge', 'Blacksmith', 'Upgrade an item in the Forge', 300, s => s.totals.forged >= 1],
        ['chest', 'Big Spender', 'Open a Divine Chest', 1000, s => s.totals.chests >= 1],
        ['tier4', 'Endgame', 'Unlock Endgame dungeons', 2000, s => tierUnlockedS(s, 4)],
        ['bust', 'Bust!', 'Lose an item in Upgrade or Bust', 100, s => s.totals.busted >= 1],
        ['bust_100', 'Gambling Problem', 'Lose 100 items in Upgrade or Bust', 2000, s => s.totals.busted >= 100],
        ['jackpot', 'Jackpot', 'Get a Divine from Upgrade or Bust', 3000, s => s.totals.gambleDivine >= 1],
        ['coin_10', 'High Roller', 'Win 10 casino games (Blackjack, Roulette, Mines, Tower)', 500, s => (s.totals.casinoWins || 0) >= 10],
        ['bj_nat', 'Blackjack!', 'Get a natural Blackjack (Ace + 10)', 300, s => (s.totals.bjNat || 0) >= 1],
        ['roul_num', 'Lucky Number', 'Win a Roulette bet on a single number (36×)', 1000, s => (s.totals.roulNum || 0) >= 1],
        ['tower_top', 'Oryx Slayer', 'Climb all 9 floors of the Oryx Tower', 2500, s => (s.totals.towerTop || 0) >= 1],
        ['mines_10x', 'Minesweeper', 'Cash out at 10× or more in Mines', 1500, s => (s.totals.minesBest || 0) >= 10],
        ['tradeup', 'Trade-Up', 'Do a trade-up', 200, s => s.totals.tradeups >= 1],
        ['tinker_1', 'Tinkerer', 'Finish a Tinkerer quest', 200, s => s.totals.quests >= 1],
        ['tinker_50', 'Quest Addict', 'Finish 50 Tinkerer quests', 3000, s => s.totals.quests >= 50],
        ['box_1', 'Unboxing', 'Open a Mystery Box', 200, s => s.totals.boxes >= 1],
        ['box_big', 'Golden Unbox', 'Get a Divine or shiny from a Mystery Box', 2000, s => s.totals.boxBig >= 1],
        ['mods_100', 'Thrill Seeker', 'Finish 100 runs with a modifier', 1000, s => (s.totals.modRuns || 0) >= 100],
        ['grave_8', 'Legendary Grave', 'Get a level 8 tombstone', 10000, s => s.grave.some(g => graveLvl(g.total) >= 8)],
        ['gift_send', 'Generous', 'Send a gift to a friend', 200, s => s.totals.giftsSent >= 1],
        ['gift_get', 'Lucky Friend', 'Redeem a gift', 200, s => s.totals.giftsGot >= 1],
        ['umi_seen', 'A Wild Umi', 'Umi shows up after Moonlight Village', 500, s => s.totals.umiSeen >= 1],
        ['umi_win', 'Moonlight Legend', 'Defeat Umi in a raid', 5000, s => s.totals.umiWins >= 1],
        ['skin_1', 'New Look', 'Unlock a character skin', 300, s => (s.skins || []).length >= 1],
        ['skin_25', 'Fashionista', 'Unlock 25 character skins', 5000, s => (s.skins || []).length >= 25],
        ['skin_100', 'Wardrobe Master', 'Unlock 100 character skins', 20000, s => (s.skins || []).length >= 100],
        ['inc_1', 'The Cellar Awaits', 'Find a Wine Cellar Incantation', 300, s => (s.totals.keysFound || 0) >= 1],
        ['o2_10', 'Wine Taster', 'Open the Wine Cellar 10 times', 2000, s => (s.totals.o2Opened || 0) >= 10],
        ['o3_1', 'Rune Bearer', 'Open Oryx\'s Sanctuary with runes', 1000, s => (s.totals.o3Opened || 0) >= 1],
        ['o3_25', 'Oryx Expedition', 'Open Oryx\'s Sanctuary 25 times', 10000, s => (s.totals.o3Opened || 0) >= 25],
        ['runes_10', 'Rune Hoarder', 'Have 10 of every rune at once', 5000, s => s.keys && ['helm', 'sword', 'shield'].every(k => (s.keys[k] || 0) >= 10)],
        ['umi_wipe', 'Total Wipe', 'Lose a whole team to Umi', 500, s => (s.totals.umiFails || 0) >= 1],
        ['umi_10', 'Umi Hunter', 'Defeat Umi 10 times', 20000, s => s.totals.umiWins >= 10],
        ['exalt_1', 'Exalted', 'Get your first exaltation', 500, s => s.totals.exalts >= 1],
        ['exalt_max', 'Fully Exalted', 'Max out exaltations (40) on a class', 20000, s => CLASSES.some(c => Math.floor(((s.exalt || {})[c] || 0) / EXALT_EVERY) >= EXALT_MAX)]
    ];

    // ---------- state ----------
    let S = null;
    let catalog = new Map();          // base key -> item info
    let sections = [];                // dungeons from White Bags
    let dungeonByName = new Map();
    let modalOpen = null;

    function fresh() {
        return {
            v: 1, fame: 0, fameEarned: 0, used: {}, found: {},
            heroes: [], slots: 1, nextId: 1, heroesMade: 0, exalt: {}, tinker: null, freeBoxes: 0, umiTokens: 0, keys: { inc: 0, helm: 0, sword: 0, shield: 0 }, raid: null, skins: [], notify: false, pid: newPid(), giftsIn: [], giftsOut: 0,
            pets: [], activePet: null, yard: 2, petTop: 0, skinsSeen: [],
            up: { speed: 0, luck: 0 },
            grave: [], log: [], classBest: {}, ach: {},
            totals: { sold: 0, fed: 0, deaths: 0, runs: 0, enchants: 0, fused: 0, lost: 0, ench5: 0, fullSet: 0, angry: 0, finds: 0, findDivine: 0, lvl20: 0, max8: 0, drank: 0, forged: 0, chests: 0, soldFame: 0, busted: 0, gambleUp: 0, gambleDivine: 0, coinWins: 0, coinLosses: 0, coinWon: 0, coinLost: 0, tradeups: 0, autoEq: 0, quests: 0, boxes: 0, boxBig: 0, exalts: 0, umiSeen: 0, umiWins: 0, umiFails: 0, giftsSent: 0, giftsGot: 0 },
            clears: [0, 0, 0, 0, 0], potFound: {}, potUsed: {},
            best: 0, lastSeen: Date.now()
        };
    }
    function load() {
        let s = null;
        try { s = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) {}
        if (!s || s.v !== 1) { const f0 = fresh(); f0.simSpentSeen = simSpent(); return f0; }
        const f = fresh();
        s = Object.assign(f, s);
        s.totals = Object.assign(fresh().totals, s.totals);
        // older saves: items had no rarity → Common
        Object.keys(s.used).forEach(k => { if (k.indexOf('#') < 0) { s.used[k + '#0'] = (s.used[k + '#0'] || 0) + s.used[k]; delete s.used[k]; } });
        Object.keys(s.found).forEach(k => { if (k.indexOf('#') < 0) { s.found[k + '#0'] = (s.found[k + '#0'] || 0) + s.found[k]; delete s.found[k]; } });
        ['used', 'found'].forEach(f => Object.keys(s[f]).forEach(k => {     // shinies saved as Common/Uncommon → Rare (or Divine)
            const nk = fixKeyRarity(k);
            if (nk !== k) { s[f][nk] = (s[f][nk] || 0) + s[f][k]; delete s[f][k]; }
        }));
        s.heroes.forEach(h => { if (!h.level) { h.level = 1; h.xp = 0; h.stats = {}; } });
        if (!s.pid) s.pid = newPid();
        s.heroes.forEach(h => { if (!h.repeatMode) h.repeatMode = h.repeat === false ? 'once' : 'endless'; });
        s.heroes.forEach(h => SLOTS.forEach(sl => {
            const g = h.gear[sl];
            if (!g) return;
            if (g.key.indexOf('#') < 0) g.key += '#0';
            g.key = fixKeyRarity(g.key);
            g.ench = Math.min(g.ench || 0, RAR[+g.key.slice(g.key.lastIndexOf('#') + 1)].maxEnch);
        }));
        s.pets.forEach(p => {
            if (!p.abil) p.abil = rollAbilities();
            if (!p.skin && PET_SKINS.length) {               // pets from before skins existed get one now
                const sk = PET_SKINS[Math.floor(Math.random() * PET_SKINS.length)];
                p.skin = sk.img; p.name = sk.name; p.fam = sk.fam;
                if (!s.skinsSeen.includes(sk.name)) s.skinsSeen.push(sk.name);
            }
        });
        return s;
    }
    // Fame spent in Bag Sim (Loot Boost) is kept in its own key, so the two pages never overwrite each other
    const SPENT_KEY = 'ui:fame-spent';
    const simSpent = () => { try { return Number(localStorage.getItem(SPENT_KEY)) || 0; } catch (e) { return 0; } };
    function syncSimSpent() {
        const L = simSpent(), seen = S.simSpentSeen || 0;
        if (L <= seen) return false;
        S.fame = Math.max(0, S.fame - (L - seen));
        S.simSpentSeen = L;
        return true;
    }
    function save() {
        if (window.RT_NO_SAVE) return;                              // a transfer code is being loaded
        S.lastSeen = Date.now();
        try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) {}
    }
    function simStats() {
        try { return JSON.parse(localStorage.getItem(SIM_KEY)) || {}; } catch (e) { return {}; }
    }

    // ---------- items ----------
    // Base keys: "Name" white, "Name (Shiny)" shiny, "st:Name" ST piece, "x:Name" red bag / extra cyan
    // Owned keys add the rarity: "Name#0" (Common) … "Name#4" (Divine)
    const splitKey = k => { const i = k.lastIndexOf('#'); return [k.slice(0, i), +k.slice(i + 1)]; };
    function item(key) {               // item info for a rarity key
        const [base, r] = splitKey(key);
        const it = catalog.get(base);
        if (!it) return null;
        return { key, base, r, it, name: it.name, img: it.img, slot: it.slot, kind: it.kind, tier: it.tier, cls: it.cls, set: it.set,
            power: it.slot ? it.power + RAR[r].power : 0, sell: Math.round(it.sell * RAR[r].mult), food: Math.round(it.food * [1, 1.5, 2.5, 5, 12][r]) };
    }
    let countCache = null;
    function addSplit(c, base, total, rarr) {
        const r = (rarr || [0, 0, 0, 0, 0]).slice();
        r[0] = Math.max(0, total - (r[1] + r[2] + r[3] + r[4]));
        const lo = minRarity(base);
        for (let i = 0; i < lo; i++) { r[lo] += r[i]; r[i] = 0; }
        for (let i = 0; i <= 4; i++) if (r[i]) c[base + '#' + i] = (c[base + '#' + i] || 0) + r[i];
    }
    function sourceCounts() {
        if (countCache) return countCache;
        const st = simStats();
        const c = {};
        Object.keys(st.loot || {}).forEach(k => addSplit(c, k, st.loot[k] || 0, (st.lootR || {})[k]));
        Object.keys(st.stLoot || {}).forEach(k => addSplit(c, 'st:' + k, st.stLoot[k] || 0, (st.stLootR || {})[k]));
        Object.keys(st.xLoot || {}).forEach(k => {
            const x = st.xLoot[k];
            c['x:' + k + '#0'] = (c['x:' + k + '#0'] || 0) + (x.c || 0);
            if (!catalog.has('x:' + k)) catalog.set('x:' + k, { key: 'x:' + k, name: k, img: x.img, slot: null, tier: x.k === 'red' ? 'red' : 'cyan', power: 0, sell: x.k === 'red' ? TIERS.red.sell : TIERS.cyan.sell, food: x.k === 'red' ? TIERS.red.food : TIERS.cyan.food });
        });
        Object.keys(S.found).forEach(k => { c[k] = (c[k] || 0) + S.found[k]; });
        countCache = c;
        return c;
    }
    function owned() {               // [{...item, n}] that you still have
        const c = sourceCounts();
        const list = [];
        Object.keys(c).forEach(k => {
            const n = c[k] - (S.used[k] || 0);
            if (n <= 0) return;
            const it = item(k);
            if (it) { it.n = n; list.push(it); }
        });
        return list;
    }
    function countOf(key) { return (sourceCounts()[key] || 0) - (S.used[key] || 0); }
    function useItem(key, n) { S.used[key] = (S.used[key] || 0) + (n || 1); }
    function returnItem(key) { S.used[key] = Math.max(0, (S.used[key] || 0) - 1); }

    // ---------- potions & stats ----------
    function potCounts() {                                       // 'pot:life', 'gpot:life', 'mystery'
        const sp = simStats().pots || {};
        const c = {};
        Object.keys(sp).forEach(n => {
            const m = n.match(/^(Greater )?Potion of (\w+)$/);
            const k = m ? (m[1] ? 'gpot:' : 'pot:') + m[2].toLowerCase() : (/Mystery/.test(n) ? 'mystery' : null);
            if (k) c[k] = (c[k] || 0) + sp[n];
        });
        Object.keys(S.potFound).forEach(k => { c[k] = (c[k] || 0) + S.potFound[k]; });
        Object.keys(c).forEach(k => { c[k] -= (S.potUsed[k] || 0); if (c[k] <= 0) delete c[k]; });
        return c;
    }
    const statOf = (h, st) => (h.stats && h.stats[st]) || 0;
    const isMaxed = (h, st) => statOf(h, st) >= STAT_NEED[st];
    const maxedCount = h => STATS.filter(([st]) => isMaxed(h, st)).length;
    function addStat(h, st, pts) {
        const before = maxedCount(h);
        h.stats[st] = Math.min(STAT_NEED[st], statOf(h, st) + pts);
        if (maxedCount(h) === 8 && before < 8) {
            S.totals.max8++;
            logEv('💪 ' + h.cls + ' is 8/8!');
            toast('💪 ' + h.cls + ' is 8/8!');
        }
    }
    function drink(h, st) {                                      // one potion into one stat
        if (isMaxed(h, st)) return false;
        const c = potCounts();
        const key = c['pot:' + st] ? 'pot:' + st : c['gpot:' + st] ? 'gpot:' + st : null;
        if (!key) return false;
        S.potUsed[key] = (S.potUsed[key] || 0) + 1;
        S.totals.drank++;
        addStat(h, st, key[0] === 'g' ? 2 : 1);
        return true;
    }
    function drinkAll(h) {
        let n = 0;
        STATS.forEach(([st]) => { while (drink(h, st)) n++; });
        let c = potCounts();
        while (c.mystery && maxedCount(h) < 8) {                 // mystery potions fill a random stat that isn't maxed
            const open = STATS.map(x => x[0]).filter(st => !isMaxed(h, st));
            S.potUsed.mystery = (S.potUsed.mystery || 0) + 1;
            S.totals.drank++;
            addStat(h, open[Math.floor(Math.random() * open.length)], 1);
            n++;
            c = potCounts();
        }
        return n;
    }
    function statPower(h) {
        let p = 0;
        STATS.forEach(([st]) => { p += statOf(h, st) / STAT_NEED[st] * 2; });
        if (maxedCount(h) === 8) p += 5;
        return Math.round(p);
    }
    const levelPower = h => Math.floor((h.level || 1) / 2);
    function tierUnlockedS(s, t) { for (let i = 1; i <= t; i++) if (((s.clears || [])[i - 1] || 0) < TIER_UNLOCK[i]) return false; return true; }
    const tierUnlocked = t => tierUnlockedS(S, t);
    const keyCount = k => (S.keys && S.keys[k]) || 0;
    const missingKeys = d => Object.keys(DUNGEON_COST[d.dungeon] || {}).filter(k => keyCount(k) < DUNGEON_COST[d.dungeon][k]);
    function addKey(k, n, h, d, sum) {
        S.keys[k] = keyCount(k) + n;
        S.totals.keysFound = (S.totals.keysFound || 0) + n;
        logEv('🔑 ' + h.cls + ' found a ' + KEYS[k].name + ' in ' + d.dungeon + '.');
        if (sum) sum.keys = (sum.keys || 0) + n;
    }
    function blockReason(h, d) {
        const t = tierOf(d);
        if (!tierUnlocked(t)) return '🔒 ' + TIER_NAMES[t] + ' unlock after ' + TIER_UNLOCK[t] + ' ' + TIER_NAMES[t - 1] + ' clears';
        if (t > 0 && h.level < MAX_LEVEL) return '🔒 Needs level ' + MAX_LEVEL + ' (level up in the Realm)';
        const miss = missingKeys(d);
        if (miss.length) return '🔑 Needs ' + miss.map(k => KEYS[k].name).join(' + ') + (d.dungeon === 'Wine Cellar' ? ' (drops in Oryx\'s Castle)' : ' (drop in the Wine Cellar)');
        return '';
    }

    // ---------- class stars ----------
    function starsOf(s, cls) { const b = (s.classBest || {})[cls] || 0; return STAR_FAME.filter(f => b >= f).length; }
    function totalStars(s) { return CLASSES.reduce((a, c) => a + starsOf(s, c), 0); }
    function starColor(n) { return n >= 95 ? '#ffffff' : n >= 76 ? '#ffd84d' : n >= 57 ? '#ff9a2e' : n >= 38 ? '#ff4d4d' : n >= 19 ? '#3c6cff' : '#8ab4ff'; }
    const starFameBonus = () => totalStars(S) * 0.005;              // +0.5% fame per account star

    // ---------- heroes ----------
    function gearItems(h) { return SLOTS.map(sl => h.gear[sl] && item(h.gear[sl].key)).filter(Boolean); }
    function setCount(h) {
        const m = {};
        gearItems(h).forEach(it => { if (it.tier === 'st' && it.cls === h.cls.toLowerCase()) m[it.set] = (m[it.set] || 0) + 1; });
        return Math.max(0, ...Object.values(m));
    }
    const fullSet = h => setCount(h) >= 4;
    function fullSetName(h) {
        const m = {};
        gearItems(h).forEach(it => { if (it.tier === 'st' && it.cls === h.cls.toLowerCase()) m[it.set] = (m[it.set] || 0) + 1; });
        return Object.keys(m).find(k => m[k] >= 4) || null;
    }
    const skinKey = n => n.toLowerCase().replace(/ set( skin)?$/, '').trim();
    function heroSprite(h) {                 // full ST set → set skin (like the game), else the chosen skin, else the class sprite
        const set = fullSetName(h), c = h.cls.toLowerCase();
        if (set) { const st = (ST_SKINS[c] || []).find(n => skinKey(n) === skinKey(set)); if (st) return { src: skinPath(h.cls, st, true), name: st + ' (full set)', st: true }; }
        if (h.skin && S.skins.includes(c + '/' + h.skin)) return { src: skinPath(h.cls, h.skin), name: h.skin };
        return { src: classSprite(h.cls), name: 'Classic ' + h.cls };
    }
    function gearPower(h) {
        let p = 0;
        SLOTS.forEach(sl => {
            const g = h.gear[sl];
            const it = g && item(g.key);
            if (!it) return;
            p += it.power + (g.ench || 0) * ENCH_POWER;
            if (it.tier === 'st' && it.cls === h.cls.toLowerCase()) p += 2;     // class match
        });
        if (fullSet(h)) p += 8;
        return p + levelPower(h) + statPower(h) + Math.floor(exaltLvl(h.cls) / 2);
    }
    const exaltLvl = cls => Math.min(EXALT_MAX, Math.floor(((S.exalt || {})[cls] || 0) / EXALT_EVERY));
    function recPower(d) { return Math.round((d.graves - 1) * 7 + 2); }
    function petBonus() {
        const p = S.pets.find(x => x.id === S.activePet);
        const b = { death: 0, fame: 0, find: 0 };
        if (!p) return b;
        const ri = petRarIndex(p);
        p.abil.forEach((a, i) => {
            if (ri < ABIL_UNLOCK[i]) return;
            const A = ABIL[a];
            b.death += (A.death || 0) * p.level;
            b.fame += (A.fame || 0) * p.level;
            b.find += (A.find || 0) * p.level;
        });
        b.death = Math.min(0.6, b.death);
        return b;
    }
    // Gear grade = average rarity of the 4 equipped items (empty slot counts as Common).
    // Better gear = safer: with a high enough grade (and enough power) a hero can't die in that tier.
    const SAFE_GRADE = [0, 2, 3, 4, 99];                               // Starter: any · Early: Rare+ · Mid: Legendary+ · Hard: full Divine · Endgame: never
    const GRADE_MULT = [1.6, 1.3, 1, 0.7, 0.45];                        // death risk × by grade (Common … Divine)
    function gearGrade(h) {
        let sum = 0;
        SLOTS.forEach(sl => { const g = h.gear[sl], it = g && item(g.key); sum += it ? it.r : 0; });
        return sum / SLOTS.length;
    }
    const fullGear = h => SLOTS.every(sl => h.gear[sl]);
    function isSafe(h, d) {
        const t = tierOf(d);
        return gearPower(h) >= recPower(d) && (t === 0 || (fullGear(h) && gearGrade(h) >= SAFE_GRADE[t]));
    }
    function deathChance(h, d, t) {
        const diff = gearPower(h) - recPower(d);
        if (isSafe(h, d)) return 0;
        if (tierOf(d) === 0) return Math.min(0.02, 0.002 * -diff * (1 - petBonus().death));   // starter dungeons: small risk, max 2%
        const base = 0.002 + 0.0025 * d.graves * d.graves;          // harder dungeons get deadly
        let c = diff >= 0 ? base / (1 + diff * 0.12) : base * (1 + (-diff) * 0.15);
        c *= GRADE_MULT[Math.min(4, Math.floor(gearGrade(h)))];        // cheap gear = more deaths
        c *= 1 - petBonus().death;
        const ev = eventAt(t || Date.now());
        if (ev && ev.death) c *= ev.death;
        return Math.min(0.75, Math.max(0.005, c));
    }
    function runFame(d, t) {
        const ev = eventAt(t || Date.now());
        const low = TIER_FAME[tierOf(d)];
        if (!low) return 0;
        return Math.max(1, Math.round(8 * low * Math.pow(d.graves, 1.6) * (1 + petBonus().fame + starFameBonus()) * (ev && ev.fame ? ev.fame : 1)));
    }
    function runTime(d) { return Math.round(d.graves * MIN * (1 - 0.1 * S.up.speed)); }
    function findChance(t) {
        const ev = eventAt(t || Date.now());
        return (BASE_FIND + 0.02 * S.up.luck + petBonus().find) * (ev && ev.find ? ev.find : 1);
    }

    function newHero(cls) {
        const h = { id: S.nextId++, cls, level: 1, xp: 0, stats: {}, fame: 0, runs: 0, gear: {}, born: Date.now(), dungeon: (sections[0] || {}).dungeon, run: null, repeatMode: 'endless' };
        S.heroes.push(h);
        S.heroesMade++;
        logEv('🆕 New ' + cls + ' created.');
        return h;
    }
    function startRun(h, at) {
        const d = dungeonByName.get(h.dungeon);
        if (!d || blockReason(h, d)) return false;
        const t = at || Date.now();
        const cost = DUNGEON_COST[d.dungeon];
        if (cost) Object.keys(cost).forEach(k => { S.keys[k] -= cost[k]; });
        const m = h.mods && Math.random() >= MOD_NONE ? MODS[Math.floor(Math.random() * MODS.length)] : null;
        h.run = { d: d.dungeon, start: t, end: t + Math.round(runTime(d) * (m ? m.time : 1)) };
        if (m) h.run.mod = m.id;
        if (cost) { h.run.paid = cost; if (d.dungeon === "Oryx's Sanctuary") S.totals.o3Opened = (S.totals.o3Opened || 0) + 1; else S.totals.o2Opened = (S.totals.o2Opened || 0) + 1; }
        if (fullSet(h)) S.totals.fullSet++;
        return true;
    }
    function resolveRun(h, when, sum) {
        if (h.run.raid) { finishRaid(when, sum); return; }
        const d = dungeonByName.get(h.run.d);
        const mod = modOf(h.run.mod) || { fame: 1, loot: 1, death: 1 };
        h.run = null;
        if (!d) return;
        S.totals.runs++;
        if (mod.id) S.totals.modRuns = (S.totals.modRuns || 0) + 1;
        const ev = eventAt(when);
        if (Math.random() < Math.min(0.9, deathChance(h, d, when) * mod.death)) {          // safe stays safe (0 × anything = 0)
            die(h, 'Killed in ' + d.dungeon, true, when, sum);
            return;
        }
        if (ev && ev.id === 'angry') S.totals.angry++;
        h.runs++;
        S.clears[tierOf(d)] = (S.clears[tierOf(d)] || 0) + 1;
        if (tierOf(d) === 4) {                                           // Endgame clear → exaltation progress for this class
            const before = exaltLvl(h.cls);
            S.exalt[h.cls] = (S.exalt[h.cls] || 0) + 1;
            if (exaltLvl(h.cls) > before) {
                S.totals.exalts++;
                logEv('✦ ' + h.cls + ' exaltation ' + exaltLvl(h.cls) + '/' + EXALT_MAX + '!');
                if (!sum) toast('✦ ' + h.cls + ' exaltation ' + exaltLvl(h.cls) + '!');
            }
        }
        if (d.dungeon === 'Moonlight Village' && S.umiTokens < UMI.maxTokens && Math.random() < UMI.chance) {
            S.umiTokens++;
            S.totals.umiSeen++;
            logEv('🌙 Umi appeared after ' + h.cls + '\'s Moonlight Village! The Umi raid is open.');
            if (!sum) toast('🌙 Umi appeared! Start the raid in the Heroes tab.');
            notify('🌙 Umi appeared!', h.cls + ' finished Moonlight Village. The Umi raid is open.');
        }
        if (d.dungeon === "Oryx's Castle") { if (Math.random() < INC_CASTLE) addKey('inc', 1, h, d, sum); }
        else if (d.dungeon === 'Wine Cellar') {                          // Oryx 2: always a rune, sometimes two
            addKey(RUNES[Math.floor(Math.random() * 3)], 1, h, d, sum);
            if (Math.random() < RUNE_EXTRA) addKey(RUNES[Math.floor(Math.random() * 3)], 1, h, d, sum);
        }
        else if (tierOf(d) === 4 && Math.random() < RUNE_ENDGAME) addKey(RUNES[Math.floor(Math.random() * 3)], 1, h, d, sum);
        else if (tierOf(d) === 3 && Math.random() < INC_HARD) addKey('inc', 1, h, d, sum);
        if (h.level < MAX_LEVEL) {                                       // xp & level ups
            h.xp += runXp(d);
            while (h.level < MAX_LEVEL && h.xp >= lvlNeed(h.level)) {
                h.xp -= lvlNeed(h.level);
                h.level++;
                if (h.level === MAX_LEVEL) {
                    h.xp = 0;
                    S.totals.lvl20++;
                    logEv('⬆ ' + h.cls + ' reached level 20! Dungeons are open for it.');
                    if (!sum) toast('⬆ ' + h.cls + ' is level 20!');
                }
            }
        }
        if (Math.random() < 0.12 + d.graves * 0.04) {                    // stat potion drop
            const st = STATS[Math.floor(Math.random() * 8)][0];
            const key = (d.graves >= 5 && Math.random() < 0.3 ? 'gpot:' : 'pot:') + st;
            S.potFound[key] = (S.potFound[key] || 0) + 1;
            if (sum) sum.pots = (sum.pots || 0) + 1;
        }
        const f = runFame(d, when) ? Math.max(1, Math.round(runFame(d, when) * mod.fame)) : 0;
        h.fame += f;
        if (sum) { sum.runs++; sum.fame += f; }
        if (d.items.length && Math.random() < findChance(when) * mod.loot) {           // found a white!
            const w = d.items[Math.floor(Math.random() * d.items.length)];
            const shiny = catalog.has(w.name + ' (Shiny)') && Math.random() < 1 / 30;
            const base = shiny ? w.name + ' (Shiny)' : w.name;
            if (catalog.has(base)) {
                const r = rollRarity(Math.max(minRarity(base), ev && ev.rarity ? ev.rarity : 0));
                const key = base + '#' + r;
                S.found[key] = (S.found[key] || 0) + 1;
                countCache = null;
                S.totals.finds++;
                if (r === 4) S.totals.findDivine++;
                const label = (r ? RAR[r].name + ' ' : '') + catalog.get(base).name;
                logEv('🎁 ' + h.cls + ' found ' + label + ' in ' + d.dungeon + '.');
                if (sum) sum.finds.push(label);
                else if (r >= 3) toast('🎁 ' + h.cls + ' found a ' + label + '!');
            }
        }
        if (repeatAgain(h)) { if (!startRun(h, when) && missingKeys(d).length) logEv('⏹ ' + h.cls + ' stopped: out of ' + missingKeys(d).map(k => KEYS[k].name).join(' + ') + '.'); }
        else if ((h.repeatMode || 'once') !== 'once') logEv('⏹ ' + h.cls + ' stopped: ' + (h.repeatMode === 'lvl20' ? 'reached level ' + MAX_LEVEL : 'finished ' + h.repeatMode + ' runs') + '.');
    }
    // Auto-run: once, a number of runs, until level 20, or endless
    const REPEAT_OPTS = [['once', 'Run once'], ['10', 'Repeat ×10'], ['25', 'Repeat ×25'], ['50', 'Repeat ×50'], ['lvl20', 'Until level 20'], ['endless', 'Endless']];
    function repeatAgain(h) {
        const m = h.repeatMode || 'once';
        if (m === 'endless') return true;
        if (m === 'lvl20') return h.level < MAX_LEVEL;
        if (m === 'once') return false;
        h.repeatLeft = (h.repeatLeft || 0) - 1;
        return h.repeatLeft > 0;
    }
    function safeHint(h, d) {
        const t = tierOf(d);
        if (t === 4) return ' <small class="hero-sub">(Endgame is never safe)</small>';
        const need = [];
        if (gearPower(h) < recPower(d)) need.push('power ' + recPower(d));
        if (t > 0 && (!fullGear(h) || gearGrade(h) < SAFE_GRADE[t])) need.push((t === 3 ? 'full Divine' : RAR[SAFE_GRADE[t]].name + '+') + ' gear');
        return need.length ? ' <small class="hero-sub">(safe with ' + need.join(' + ') + ')</small>' : '';
    }
    const GRADE_NAME = g => RAR[Math.min(4, Math.floor(g))].name;
    let guideOpen = false;
    document.addEventListener('toggle', e => { if (e.target.classList && e.target.classList.contains('gear-guide')) guideOpen = e.target.open; }, true);
    function gearGuide() {
        const ranges = [0, 1, 2, 3, 4].map(t => { const ps = sections.filter(d => tierOf(d) === t).map(recPower); return ps.length ? Math.min(...ps) + '–' + Math.max(...ps) : '—'; });
        return '<details class="gear-guide"' + (guideOpen ? ' open' : '') + '><summary>📖 Gear & power guide</summary><div class="gg-body">' +
            '<b>Item power</b><div class="hero-sub">Cyan UT 3 · White 4 (+1 hard, +2 exalted dungeons) · ST 5 (+2 on its own class, full set +8) · Shiny 6</div>' +
            '<div class="hero-sub">Rarity: Common +0 · <span class="rname-1">Uncommon +1</span> · <span class="rname-2">Rare +2</span> · <span class="rname-3">Legendary +3</span> · <span class="rname-4">Divine +5</span> · each enchant slot +' + ENCH_POWER + '</div>' +
            '<div class="hero-sub">Hero: +1 per 2 levels · up to +21 from 8/8 potions · +1 per 2 exaltations</div>' +
            '<b>Dungeons</b><table class="gg-table"><tr><th>Tier</th><th>Power</th><th>No deaths with</th></tr>' +
            [['Starter', 'enough power, any gear'], ['Early', 'full <span class="rname-2">Rare+</span> gear'], ['Mid', 'full <span class="rname-3">Legendary+</span> gear'], ['Hard', 'full <span class="rname-4">Divine</span> gear'], ['Endgame', 'never safe']]
                .map((r, t) => '<tr><td>' + r[0] + '</td><td>' + ranges[t] + '</td><td>' + r[1] + '</td></tr>').join('') + '</table>' +
            '<b>🎲 Dungeon modifiers</b><div class="hero-sub">Tick "Modifiers" on a hero and every run rolls one at random (25% none). Safe dungeons stay safe.</div>' +
            '<div class="mod-list">' + MODS.map(m => '<span>' + m.icon + ' <b>' + m.name + '</b>: ' + modText(m) + '</span>').join('') + '</div>' +
            '<div class="hero-sub">Gear grade = the average rarity of the 4 items (e.g. 2 Divine + 2 Rare = Legendary). The cheaper the gear, the more often heroes die: Common gear ×1.6 risk, Divine ×0.45.</div></div></details>';
    }
    function repeatSelect(h) {
        const m = h.repeatMode || 'once';
        return '<select class="repeat-sel" data-act="repeatMode" aria-label="Auto-run">' + REPEAT_OPTS.map(o => '<option value="' + o[0] + '"' + (o[0] === m ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>' +
            (h.run && /^\d+$/.test(m) ? ' <small class="hero-sub">' + Math.max(0, h.repeatLeft || 0) + ' left</small>' : '') +
            (h.run && m === 'lvl20' ? ' <small class="hero-sub">Lv ' + h.level + '/' + MAX_LEVEL + '</small>' : '');
    }
    function deathBonuses(h, killedInDungeon) {
        const b = [];
        if (SLOTS.every(sl => h.gear[sl])) b.push(['Well Equipped', 0.2]);
        const ench = SLOTS.reduce((a, sl) => a + ((h.gear[sl] && h.gear[sl].ench) || 0), 0);
        if (ench) b.push(['Enchanter', Math.min(0.8, ench * 0.05)]);
        const rar = gearItems(h).reduce((a, it) => a + it.r, 0);
        if (rar) b.push(['Rare Gear', Math.min(0.8, rar * 0.04)]);
        if (fullSet(h)) b.push(['Full ST Set', 0.25]);
        if (h.runs) b.push(['Veteran', Math.min(0.5, h.runs * 0.01)]);
        const mx = maxedCount(h);
        if (mx === 8) b.push(['Maxed 8/8', 0.6]);
        else if (mx) b.push(['Stats ' + mx + '/8', mx * 0.05]);
        if (h.level >= MAX_LEVEL) b.push(['Level 20', 0.1]);
        if (killedInDungeon) b.push(['Brave', 0.1]);
        if (h.fame > S.best && h.fame > 0) b.push(['First Born', 0.2]);
        return b;
    }
    function die(h, reason, inDungeon, when, sum) {
        const bonuses = deathBonuses(h, inDungeon);
        const mult = 1 + bonuses.reduce((a, b) => a + b[1], 0);
        const total = Math.round(h.fame * mult);
        const starsBefore = starsOf(S, h.cls);
        S.fame += total;
        S.fameEarned += total;
        S.best = Math.max(S.best, h.fame);
        S.classBest[h.cls] = Math.max(S.classBest[h.cls] || 0, h.fame);
        const newStars = starsOf(S, h.cls) - starsBefore;
        S.totals.deaths++;
        const lost = gearItems(h).map(it => (it.r ? RAR[it.r].name + ' ' : '') + it.name);
        S.totals.lost += lost.length;
        S.grave.unshift({ cls: h.cls, lvl: h.level, base: h.fame, total, bonuses: bonuses.map(b => b[0] + ' +' + Math.round(b[1] * 100) + '%'), reason, runs: h.runs, lost, t: when || Date.now() });
        S.grave = S.grave.slice(0, 100);
        S.heroes = S.heroes.filter(x => x !== h);
        logEv('☠ ' + h.cls + ' ' + reason.toLowerCase() + '. +' + fmt(total) + ' fame' + (lost.length ? ', lost ' + lost.length + ' items' : '') + (newStars > 0 ? ', ⭐ +' + newStars + ' class star' + (newStars > 1 ? 's' : '') : '') + '.');
        notify('☠ ' + h.cls + ' died', reason + '. +' + fmt(total) + ' fame' + (lost.length ? ', lost ' + lost.length + ' items' : ''));
        if (sum) sum.deaths.push(h.cls + ' (+' + fmt(total) + ' fame)');
        else toast('☠ ' + h.cls + ' died! +' + fmt(total) + ' fame' + (newStars > 0 ? ' · ⭐ new class star!' : ''));
    }

    // Finish every run whose time is up (also the ones that ended while you were away)
    function tick(limit, sum) {
        const now = limit || Date.now();
        let changed = false;
        S.heroes.slice().forEach(h => {
            let guard = 0;
            while (h.run && h.run.end <= now && guard++ < 5000) { resolveRun(h, h.run.end, sum); changed = true; }
        });
        if (S.raid && S.raid.end <= now) { finishRaid(S.raid.end, sum); changed = true; }      // raid whose heroes are all gone
        return changed;
    }

    // ---------- pets ----------
    const petRarIndex = p => PET_RAR.findIndex(r => r.id === p.rarity);
    const rarityOf = p => PET_RAR[petRarIndex(p)];
    function rollAbilities() {
        const pick = list => list[Math.floor(Math.random() * list.length)];
        const a2 = pick(['magic', 'electric', 'decoy']);
        const a3 = pick(['savage', 'fury', 'electric', 'magic', 'decoy'].filter(x => x !== a2));
        return ['heal', a2, a3];
    }
    const FAMILIES = [{id: 'Aquatic', icon: 'rotmg sheet/pets/aquatic.png'}, {id: 'Automaton', icon: 'rotmg sheet/pets/automaton.png'}, {id: 'Avian', icon: 'rotmg sheet/pets/avian.png'}, {id: 'Canine', icon: 'rotmg sheet/pets/canine.png'}, {id: 'Exotic', icon: 'rotmg sheet/pets/exotic.png'}, {id: 'Farm', icon: 'rotmg sheet/pets/farm.png'}, {id: 'Feline', icon: 'rotmg sheet/pets/feline.png'}, {id: 'Humanoid', icon: 'rotmg sheet/pets/humanoid.png'}, {id: 'Insect', icon: 'rotmg sheet/pets/insect.png'}, {id: 'Penguin', icon: 'rotmg sheet/pets/penguin.png'}, {id: 'Reptile', icon: 'rotmg sheet/pets/reptile.png'}, {id: 'Spooky', icon: 'rotmg sheet/pets/spooky.png'}, {id: 'Woodland', icon: 'rotmg sheet/pets/woodland.png'}, {id: 'Miscellaneous', icon: 'rotmg sheet/pets/misc.png', noEgg: true}];
    function newPet(rarity, level, fam, forced) {
        const pool = PET_SKINS.filter(x => !fam || x.fam === fam);
        const skin = forced || (pool.length ? pool[Math.floor(Math.random() * pool.length)] : null);
        const p = { id: S.nextId++, name: skin ? skin.name : PET_NAMES[Math.floor(Math.random() * PET_NAMES.length)], skin: skin ? skin.img : null,
            rarity: rarity || 'common', level: level || 1, xp: 0, abil: rollAbilities(), fam: skin ? skin.fam : null };
        if (skin && !S.skinsSeen.includes(skin.name)) S.skinsSeen.push(skin.name);
        S.pets.push(p);
        if (!S.activePet) S.activePet = p.id;
        S.petTop = Math.max(S.petTop, petRarIndex(p));
        return p;
    }
    function feedPet(p, key, n) {
        const it = item(key);
        const r = rarityOf(p);
        const ev = eventAt(Date.now());
        const cost = ev && ev.freeFeed ? 0 : r.feed;
        let fed = 0;
        while (fed < n && p.level < r.max && S.fame >= cost && countOf(key) > 0) {
            S.fame -= cost;
            useItem(key);
            p.xp += it.food;
            fed++;
            while (p.level < r.max && p.xp >= xpFor(p.level)) { p.xp -= xpFor(p.level); p.level++; }
            if (p.level >= r.max) p.xp = 0;
        }
        S.totals.fed += fed;
        return fed;
    }
    function feedDupesTo(pet) {
        let n = 0;
        dupeList().sort((a, b) => b.food - a.food).forEach(o => { if (pet.level < rarityOf(pet).max) { n += feedPet(pet, o.key, o.dn); countCache = null; } });
        return n;
    }
    function petIcon(p, cls) {
        return p.skin ? '<img src="' + esc(p.skin) + '" alt="" class="' + (cls || 'pet-img') + '">' : '<span class="' + (cls || 'pet-img') + ' pet-emoji">🐾</span>';
    }

    // ---------- achievements ----------
    function checkAch() {
        let got = 0;
        ACH.forEach(a => {
            if (S.ach[a[0]]) return;
            let ok = false;
            try { ok = a[4](S); } catch (e) {}
            if (ok) {
                S.ach[a[0]] = Date.now();
                S.fame += a[3];
                logEv('🏆 Achievement: ' + a[1] + ' (+' + fmt(a[3]) + ' fame)');
                toast('🏆 ' + a[1] + ' · +' + fmt(a[3]) + ' fame');
                got++;
            }
        });
        return got;
    }

    // ---------- log / toast ----------
    function logEv(t) { S.log.unshift({ t: Date.now(), m: t }); S.log = S.log.slice(0, 40); }
    let toastTimer = null;
    function toast(msg) {
        const t = $('toast');
        if (!t) return;
        t.textContent = msg;
        t.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
    }
    function timeLeft(ms) {
        const s = Math.max(0, Math.ceil(ms / 1000));
        const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
        return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0');
    }
    function ago(t) {
        const m = Math.round((Date.now() - t) / MIN);
        if (m < 1) return 'just now';
        if (m < 60) return m + 'm ago';
        if (m < 1440) return Math.round(m / 60) + 'h ago';
        return Math.round(m / 1440) + 'd ago';
    }

    // ---------- rendering ----------
    let tab = 'heroes';
    const itemImg = it => '<span class="item-wrap"><img src="' + esc(it.img) + '" alt="" loading="lazy"' + (it.r === 4 ? ' class="divine-img"' : '') + '>' +
        (it.r ? '<img class="rar-ico" src="' + esc(RAR[it.r].icon) + '" alt="' + RAR[it.r].name + '">' : '') + '</span>';
    const tierChip = it => '<span class="tier-chip t-' + it.tier + '">' + TIERS[it.tier].label + '</span>';
    const rarChip = it => it.r ? ' <span class="rar-chip rar-' + it.r + '"><img src="' + esc(RAR[it.r].icon) + '" alt="">' + RAR[it.r].name + '</span>' : '';
    const nameCls = it => it.r ? ' class="rname-' + it.r + '"' : '';
    const slotBoxes = (it, ench) => RAR[it.r].maxEnch ? '<span class="ench-slots">' + Array.from({ length: 4 }, (_, i) => '<i class="' + (i < (ench || 0) ? 'on' : i < RAR[it.r].maxEnch ? 'open' : 'none') + '"></i>').join('') + '</span>' : '';
    const starsHtml = n => '<span class="cls-stars">' + '★'.repeat(n) + '<span class="dim">' + '★'.repeat(5 - n) + '</span></span>';

    function renderTop() {
        $('idle-fame').textContent = fmt(S.fame);
        const ts = totalStars(S);
        $('idle-stars').innerHTML = '<span style="color:' + starColor(ts) + '">★</span> ' + ts + '<small>/95</small>';
        const p = S.pets.find(x => x.id === S.activePet);
        $('idle-pet-mini').innerHTML = p ? petIcon(p, 'pet-mini-img') + ' ' + esc(p.name) + ' <span class="r-' + p.rarity + '">' + rarityOf(p).name + '</span> Lv ' + p.level : '🐾 No pet yet';
        const now = Date.now();
        const ev = eventAt(now);
        const nx = nextEvent(now);
        $('idle-event').innerHTML = ev
            ? '<div class="ev-on ev-' + ev.id + '"><b>' + ev.icon + ' ' + ev.name + '</b> · ' + ev.desc + ' · ends in <span class="ev-left" data-end="' + ev.end + '">' + timeLeft(ev.end - now) + '</span></div>'
            : (nx ? '<div class="ev-off">Next Oryx event in <span class="ev-left" data-end="' + nx.start + '">' + timeLeft(nx.start - now) + '</span></div>' : '');
    }

    function dungeonOptions(sel, h) {
        let html = '', lastT = -1;
        sections.forEach(d => {
            const t = tierOf(d);
            if (t !== lastT) { if (lastT >= 0) html += '</optgroup>'; html += '<optgroup label="' + TIER_NAMES[t] + (tierUnlocked(t) ? '' : ' 🔒') + '">'; lastT = t; }
            const lock = blockReason(h, d);
            html += '<option value="' + esc(d.dungeon) + '"' + (d.dungeon === sel ? ' selected' : '') + '>' + (lock ? '🔒 ' : '') +
                esc(d.dungeon) + ' · ' + Math.round(runTime(d) / MIN * 10) / 10 + 'm' + (DUNGEON_COST[d.dungeon] ? ' · 🔑 ' + Object.keys(DUNGEON_COST[d.dungeon]).map(k => KEYS[k].short).join('+') : '') + '</option>';
        });
        return html + '</optgroup>';
    }
    function tierBar() {
        return '<div class="tier-bar">' + TIER_NAMES.map((n, t) => {
            const open = tierUnlocked(t);
            const next = t + 1 < TIER_NAMES.length && open && !tierUnlocked(t + 1) ? ' <small>' + fmt(Math.min(S.clears[t] || 0, TIER_UNLOCK[t + 1])) + '/' + TIER_UNLOCK[t + 1] + ' to unlock next</small>' : '';
            return '<span class="tier-chip-' + (open ? 'open' : 'locked') + '">' + (open ? '' : '🔒 ') + n + next + '</span>';
        }).join('') + '</div>';
    }
    function potionBar() {
        const c = potCounts();
        const cells = STATS.map(([st, name]) => {
            const n = c['pot:' + st] || 0, g = c['gpot:' + st] || 0;
            return '<span class="pot-cell' + (n + g ? '' : ' empty') + '" title="' + name + '"><img src="' + esc(potImg(st)) + '" alt="">' + n + (g ? '<small>+' + g + 'G</small>' : '') + '</span>';
        }).join('') + '<span class="pot-cell' + (c.mystery ? '' : ' empty') + '" title="Mystery Stat Pot"><img src="' + MYSTERY_IMG + '" alt="">' + (c.mystery || 0) + '</span>';
        return '<div class="pot-bar"><b>Potions</b> ' + cells + '</div>';
    }

    function keyBar() {
        const cells = Object.keys(KEYS).map(k => '<span class="pot-cell' + (keyCount(k) ? '' : ' empty') + '" title="' + KEYS[k].name + '"><img src="' + esc(KEYS[k].img) + '" alt="">' + fmt(keyCount(k)) + '</span>').join('');
        const o3 = Math.min(...RUNES.map(keyCount));
        return '<div class="pot-bar key-bar" title="Oryx\'s Castle drops the Incantation. The Inc opens the Wine Cellar (Oryx 2), which drops runes. 1 Helm + 1 Sword + 1 Shield Rune open Oryx\'s Sanctuary."><b>Keys</b> ' + cells +
            '<small class="hero-sub">' + fmt(keyCount('inc')) + ' Wine Cellar · ' + fmt(o3) + ' Oryx 3 run' + (o3 === 1 ? '' : 's') + '</small></div>';
    }
    function renderHeroes() {
        const el = $('tab-heroes');
        let html = tierBar() + potionBar() + keyBar() + raidPanel() + gearGuide();
        S.heroes.forEach(h => {
            const d = dungeonByName.get(h.dungeon) || sections[0];
            if (!h.dungeon && d) h.dungeon = d.dungeon;
            const pw = gearPower(h);
            const dc = d ? deathChance(h, d) : 0;
            const nextStar = STAR_FAME.find(f => f > (S.classBest[h.cls] || 0));
            html += '<div class="hero-card" data-hero="' + h.id + '">' +
                '<div class="hero-head"><button type="button" class="hero-sprite' + (heroSprite(h).st ? ' st-skin' : '') + '" data-act="wardrobe" title="' + esc(heroSprite(h).name) + ' · tap to change skin"><img src="' + esc(heroSprite(h).src) + '" alt=""></button><div class="hero-head-main"><b class="hero-cls">' + esc(h.cls) + '</b> <span class="hero-lvl">Lv ' + h.level + '</span> ' +
                (maxedCount(h) === 8 ? '<span class="max-badge">8/8</span> ' : '<span class="hero-sub">' + maxedCount(h) + '/8</span> ') + starsHtml(starsOf(S, h.cls)) +
                '<div class="hero-sub">Power <b>' + pw + '</b> · gear <span class="rname-' + Math.min(4, Math.floor(gearGrade(h))) + '">' + GRADE_NAME(gearGrade(h)) + '</span>' + (exaltLvl(h.cls) ? ' · <span class="exalt-tag">✦ ' + exaltLvl(h.cls) + '</span>' : '') + ' · ' + h.runs + ' runs · <span class="fame-ico">★</span> <b>' + fmt(h.fame) + '</b> base fame' +
                (nextStar ? ' · next star at ' + fmt(nextStar) : '') + '</div></div>' +
                '<button type="button" class="hero-kill" data-act="kill">☠ Kill</button></div>' +
                '<div class="hero-gear">' + SLOTS.map(sl => {
                    const g = h.gear[sl];
                    const it = g && item(g.key);
                    return '<button type="button" class="gear-slot' + (it ? ' t-' + it.tier + ' gr-' + it.r : '') + '" data-act="slot" data-slot="' + sl + '" title="' + (it ? esc((it.r ? RAR[it.r].name + ' ' : '') + it.name) : SLOT_LABEL[sl]) + '">' +
                        (it ? itemImg(it) + (g.ench ? '<span class="ench">' + '◆'.repeat(g.ench) + '</span>' : '') : '<span class="slot-empty">' + SLOT_LABEL[sl] + '</span>') + '</button>';
                }).join('') + (fullSet(h) ? '<span class="set-badge">Full set!</span>' : '') +
                (!h.run && SLOTS.some(sl => !h.gear[sl]) ? '<button type="button" class="tool-btn auto-eq" data-act="autoeq" title="Fills empty slots: spare copies first, then your best non-shiny item">⚡ Auto-equip</button>' : '') + '</div>' +
                (h.level < MAX_LEVEL ? '<div class="xp-row"><span>XP</span><div class="run-bar"><div class="run-fill xp-fill" style="width:' + Math.min(100, h.xp / lvlNeed(h.level) * 100) + '%"></div></div><small>' + fmt(h.xp) + '/' + fmt(lvlNeed(h.level)) + '</small></div>' : '') +
                '<div class="stat-grid">' + STATS.map(([st]) => {
                    const v = statOf(h, st), need = STAT_NEED[st];
                    return '<div class="stat-cell' + (v >= need ? ' maxed' : '') + '"><span>' + STAT_SHORT[st] + '</span><div class="stat-bar"><i style="width:' + (v / need * 100) + '%"></i></div><small>' + (v >= need ? 'MAX' : v + '/' + need) + '</small></div>';
                }).join('') + '</div>' +
                (maxedCount(h) < 8 ? '<div class="drink-row"><button type="button" class="tool-btn" data-act="drink">🧪 Drink potions</button></div>' : '');
            if (h.run) {
                const total = h.run.end - h.run.start;
                const pct = Math.min(100, (Date.now() - h.run.start) / total * 100);
                html += '<div class="hero-run' + (h.run.raid ? ' raid-run' : '') + '"><div class="run-label">' + (h.run.raid ? '🌙 ' : '⚔ ') + esc(h.run.d) + (modOf(h.run.mod) ? ' <span class="mod-tag" title="' + esc(modText(modOf(h.run.mod))) + '">' + modOf(h.run.mod).icon + ' ' + modOf(h.run.mod).name + '</span>' : '') + ' <span class="run-left" data-end="' + h.run.end + '">' + timeLeft(h.run.end - Date.now()) + '</span></div>' +
                    '<div class="run-bar"><div class="run-fill" data-start="' + h.run.start + '" data-end="' + h.run.end + '" style="width:' + pct + '%"></div></div>' +
                    (h.run.raid ? '</div>' : '') + (h.run.raid ? '' : 
                    '<div class="hero-run-btns"><span class="repeat-wrap">' + repeatSelect(h) + '<label class="idle-check mod-check" title="Each run gets a random modifier: shorter or longer, more or less loot, more or less danger"><input type="checkbox" data-act="mods"' + (h.mods ? ' checked' : '') + '> 🎲 Modifiers</label></span>' +
                    '<button type="button" class="tool-btn" data-act="stop">Stop</button></div></div>');
            } else {
                const lock = d ? blockReason(h, d) : '';
                html += '<div class="hero-run"><select data-act="dungeon" aria-label="Dungeon">' + dungeonOptions(h.dungeon, h) + '</select>' +
                    (lock ? '<div class="run-info lock-info">' + esc(lock) + '</div>' : '') +
                    (d && !lock ? '<div class="run-info">Needs power <b>' + recPower(d) + '</b> · ' + (runFame(d) ? '<span class="fame-ico">★</span> ' + fmt(runFame(d)) + ' per run · ' : 'no fame (leveling only) · ') + (h.level < MAX_LEVEL ? '+' + fmt(runXp(d)) + ' xp · ' : '') + (dc === 0 ? '<span class="risk-low">🛡 safe, no death</span>' : '<span class="' + (dc > 0.2 ? 'risk-high' : dc > 0.08 ? 'risk-mid' : 'risk-low') + '">' + (dc * 100).toFixed(1) + '% death</span>' + safeHint(h, d)) + '</div>' : '') +
                    '<div class="hero-run-btns"><span class="repeat-wrap">' + repeatSelect(h) + '<label class="idle-check mod-check" title="Each run gets a random modifier: shorter or longer, more or less loot, more or less danger"><input type="checkbox" data-act="mods"' + (h.mods ? ' checked' : '') + '> 🎲 Modifiers</label></span>' +
                    '<button type="button" class="sim-run sim-open" data-act="run"' + (lock ? ' disabled' : '') + '>▶ Run</button></div></div>';
            }
            html += '</div>';
        });
        const free = S.slots - S.heroes.length;
        if (free > 0) {
            html += '<div class="hero-card hero-new"><b>New character</b> <span class="hero-sub">(' + free + ' free slot' + (free > 1 ? 's' : '') + ')</span>' +
                '<div class="class-grid">' + CLASSES.map(c => '<button type="button" class="class-btn" data-act="new" data-cls="' + c + '">' + c + '<br>' + starsHtml(starsOf(S, c)) + '</button>').join('') + '</div></div>';
        } else {
            html += '<div class="hero-card hero-new"><span class="hero-sub">All character slots used. Buy more in the Shop, or let someone die. ☠</span></div>';
        }
        html += '<div class="idle-log"><b>Recent</b>' + (S.log.length ? S.log.slice(0, 8).map(l => '<div>' + esc(l.m) + ' <small>' + ago(l.t) + '</small></div>').join('') : '<div class="hero-sub">Nothing yet. Make a character and send it into a dungeon!</div>') + '</div>';
        el.innerHTML = html;
    }

    let vaultFilter = 'all', rarFilter = -1;
    // "Duplicates" = extra copies; Legendary and Divine are never counted, so bulk buttons never touch them
    function dupeList() {
        const best = {};
        owned().forEach(o => { if (!best[o.base] || o.r > best[o.base]) best[o.base] = o.r; });
        return owned().map(o => {
            if (o.r >= 3) return null;
            const keep = o.r === best[o.base] ? 1 : 0;
            const n = o.n - keep;
            return n > 0 ? Object.assign(o, { dn: n }) : null;
        }).filter(Boolean);
    }
    function renderVault() {
        const el = $('tab-vault');
        const all = owned();
        const list = all.filter(o => (vaultFilter === 'all' || o.tier === vaultFilter) && (rarFilter < 0 || o.r === rarFilter))
            .sort((a, b) => b.r - a.r || b.sell - a.sell || a.name.localeCompare(b.name));
        const totalItems = all.reduce((a, o) => a + o.n, 0);
        const dupes = dupeList();
        const dn = dupes.reduce((a, o) => a + o.dn, 0);
        const dv = dupes.reduce((a, o) => a + o.dn * o.sell, 0);
        let html = '<div class="gift-box"><div><b>🎁 Gifts</b> <span class="hero-sub">Your gift ID: <b class="gift-id">' + S.pid + '</b> — give it to a friend so they can send you items.</span></div>' +
            '<div class="vault-bulk"><button type="button" class="tool-btn" data-act="gift-send">🎁 Send an item</button><button type="button" class="tool-btn" data-act="gift-get">📥 Redeem a gift</button></div></div>' +
            '<div class="vault-head"><div><b>' + fmt(totalItems) + '</b> items · <b>' + fmt(dn) + '</b> duplicates</div>' +
            '<div class="vault-bulk"><button type="button" class="tool-btn" data-act="sell-dupes"' + (dn ? '' : ' disabled') + '>Sell all duplicates (+' + fmt(dv) + ')</button>' +
            '<button type="button" class="tool-btn" data-act="feed-dupes"' + (dn && S.activePet ? '' : ' disabled') + '>Feed duplicates to pet</button>' +
            '<button type="button" class="tool-btn sell-all-btn" data-act="sell-common"' + (all.some(o => o.r === 0) ? '' : ' disabled') + '>Sell ALL Common (+' + fmt(all.filter(o => o.r === 0).reduce((a, o) => a + o.n * o.sell, 0)) + ')</button></div></div>' +
            '<div class="hero-sub vault-note">Duplicates keep your best copy of each item. Legendary and Divine items are never sold or fed in bulk.</div>' +
            '<div class="vault-filter">' + [['all', 'All'], ['st', 'ST'], ['shiny', 'Shiny'], ['white', 'White'], ['cyan', 'Cyan'], ['red', 'Red']].map(f =>
                '<button type="button" data-filter="' + f[0] + '" class="' + (vaultFilter === f[0] ? 'active' : '') + '">' + f[1] + '</button>').join('') + '</div>' +
            '<div class="vault-filter">' + [[-1, 'Any rarity']].concat(RAR.map((r, i) => [i, r.name])).map(f =>
                '<button type="button" data-rar="' + f[0] + '" class="' + (rarFilter === f[0] ? 'active' : '') + (f[0] > 0 ? ' rf-' + f[0] : '') + '">' + f[1] + '</button>').join('') + '</div>';
        if (!list.length) {
            html += '<div class="hero-sub vault-empty">' + (all.length ? 'Nothing here.' : 'Your vault is empty. Open bags in the <a href="sim.html">Bag Sim</a> to get items!') + '</div>';
        } else {
            html += '<div class="vault-list">' + list.slice(0, 400).map(o =>
                '<div class="vault-row' + (o.r === 4 ? ' divine-row' : '') + '" data-key="' + esc(o.key) + '">' + itemImg(o) +
                '<div class="vault-name"><span' + nameCls(o) + '>' + esc(o.name) + '</span> <small>×' + o.n + '</small><div class="hero-sub">' + tierChip(o) + rarChip(o) +
                (o.slot ? ' ' + (o.kind ? KIND_LABEL[o.kind] : SLOT_LABEL[o.slot]) + ' · power ' + o.power + ' · <span class="who">' + esc(whoCanUse(o)) + '</span>' : ' feed / sell only') + '</div></div>' +
                '<div class="vault-btns"><button type="button" data-act="sell">Sell +' + fmt(o.sell) + '</button>' +
                '<button type="button" data-act="feed"' + (S.activePet ? '' : ' disabled') + '>Feed</button></div></div>').join('') + '</div>' +
                (list.length > 400 ? '<div class="hero-sub">Showing 400 of ' + list.length + '.</div>' : '');
        }
        el.innerHTML = html;
    }

    function renderPets() {
        const el = $('tab-pet');
        const ev = eventAt(Date.now());
        let html = '<div class="pet-help hero-sub">Feed items to level your pet (costs a little fame per item' + (ev && ev.freeFeed ? ', <b>free right now: Pet Feast!</b>' : '') + '). Two <b>max level</b> pets of the same rarity can <b>fuse</b> into the next rarity; the pet you press Fuse on keeps its look and abilities. Abilities unlock at Common, Uncommon and Legendary.</div>';
        const pb = petBonus();
        html += '<div class="pet-bonus">Active pet: <b>−' + (pb.death * 100).toFixed(1) + '%</b> death · <b>+' + (pb.fame * 100).toFixed(1) + '%</b> fame · <b>+' + (pb.find * 100).toFixed(1) + '%</b> find</div>';
        const dupN = dupeList().reduce((a, o) => a + o.dn, 0);
        const hungry = S.pets.filter(p => p.level < rarityOf(p).max).length;
        html += '<div class="pet-feedbar"><div><b>🍖 ' + fmt(dupN) + '</b> duplicate items to feed<div class="hero-sub">Uses spare copies only. Your best copy of each item and all Legendary / Divine items are kept.</div></div>' +
            '<button type="button" class="tool-btn" data-act="feed-all"' + (dupN && hungry ? '' : ' disabled') + '>🍖 Feed all pets</button></div>';
        html += '<div class="pet-list">' + S.pets.map(p => {
            const r = rarityOf(p);
            const ri = petRarIndex(p);
            const maxed = p.level >= r.max;
            const need = xpFor(p.level);
            const partner = maxed && S.pets.find(o => o !== p && o.rarity === p.rarity && o.level >= rarityOf(o).max);
            const nextR = PET_RAR[ri + 1];
            return '<div class="pet-card r-border-' + p.rarity + (p.id === S.activePet ? ' active' : '') + '" data-pet="' + p.id + '">' +
                '<div class="pet-top">' + petIcon(p) + '<div><b>' + esc(p.name) + '</b> <span class="r-' + p.rarity + '">' + r.name + '</span>' +
                '<div class="pet-lvl">Lv <b>' + p.level + '</b> / ' + r.max + '</div></div></div>' +
                '<div class="run-bar"><div class="run-fill pet-fill" style="width:' + (maxed ? 100 : Math.min(100, p.xp / need * 100)) + '%"></div></div>' +
                '<div class="hero-sub">' + (maxed ? 'MAX' : fmt(p.xp) + ' / ' + fmt(need) + ' xp') + ' · feeding costs ' + r.feed + ' fame/item</div>' +
                '<div class="pet-abils">' + p.abil.map((a, i) => {
                    const on = ri >= ABIL_UNLOCK[i];
                    return '<div class="abil' + (on ? '' : ' locked') + '"><b>' + ABIL[a].name + '</b> ' + (on ? ABIL[a].desc(p.level) : '🔒 ' + PET_RAR[ABIL_UNLOCK[i]].name) + '</div>';
                }).join('') + '</div>' +
                '<div class="pet-btns">' + (p.id === S.activePet ? '<span class="active-tag">Active</span>' : '<button type="button" data-act="activate">Make active</button>') +
                (maxed ? '' : '<button type="button" class="pet-feed-btn" data-act="pet-feed"' + (dupN ? '' : ' disabled') + '>🍖 Feed duplicates</button>') +
                (partner && nextR ? '<button type="button" class="fuse-btn" data-act="fuse" data-with="' + partner.id + '">Fuse → ' + nextR.name + ' (' + fmt(nextR.fuse) + ' ★)</button>' : '') +
                '<button type="button" class="hero-kill" data-act="release">Release</button></div></div>';
        }).join('') + '</div>';
        if (S.pets.length < S.yard) html += '<div class="egg-row">' + FAMILIES.filter(f => !f.noEgg).map(f => '<button type="button" class="sim-run sim-open egg-btn" data-act="egg" data-fam="' + f.id + '"><img src="' + esc(f.icon) + '" alt=""> ' + f.id + ' egg (' + EGG_COST + ' ★)</button>').join('') + '</div>';
        else html += '<div class="hero-sub">Pet yard full (' + S.yard + '). Upgrade it in the Shop.</div>';
        if (PET_SKINS.length) {
            html += '<h3 class="idle-h3">Pet skins · ' + S.skinsSeen.length + ' / ' + PET_SKINS.length + '</h3>' + FAMILIES.map(f => {
                const list = PET_SKINS.filter(x => x.fam === f.id);
                return '<div class="skin-fam"><img src="' + esc(f.icon) + '" alt=""> ' + f.id + ' · ' + list.filter(x => S.skinsSeen.includes(x.name)).length + ' / ' + list.length + (f.noEgg ? ' <small class="hero-sub">(no egg: from Mystery Boxes)</small>' : '') + '</div><div class="skin-grid">' +
                    list.map(x => '<div class="skin' + (S.skinsSeen.includes(x.name) ? '' : ' unseen') + '" title="' + (S.skinsSeen.includes(x.name) ? esc(x.name) : '???') + '"><img src="' + esc(x.img) + '" alt=""></div>').join('') + '</div>';
            }).join('');
        }
        el.innerHTML = html;
    }

    function shopRow(name, desc, cost, act, maxed) {
        return '<div class="shop-row"><div><b>' + name + '</b><div class="hero-sub">' + desc + '</div></div>' +
            (maxed ? '<span class="active-tag">MAX</span>' : '<button type="button" data-act="' + act + '"' + (S.fame >= cost ? '' : ' disabled') + '>' + fmt(cost) + ' ★</button>') + '</div>';
    }
    function renderShop() {
        const el = $('tab-shop');
        let html = '';
        html += '<div class="shop-list">';
        const bought = S.slots - (S.vipSlots || 0);
        html += shopRow('Character slot', 'Have ' + S.slots + (S.vipSlots ? ' (' + S.vipSlots + ' from VIP ⭐)' : '') + '. More heroes running at once. Max ' + SLOT_COST.length + (S.vipSlots ? ' + ' + S.vipSlots + ' VIP' : ', VIPs get ' + VIP_SLOTS + ' more') + '.',
            SLOT_COST[bought] || 0, 'buy-slot', bought >= SLOT_COST.length);
        html += shopRow('Pet yard', 'Holds ' + S.yard + ' pets. You need room for 2 pets to fuse.', YARD_COST[S.yard] || 0, 'buy-yard', S.yard >= YARD_COST.length);
        html += shopRow('Random pet egg', 'A new Common pet from any family, with random abilities.', EGG_COST, 'buy-egg', false);
        html += shopRow('Faster runs', 'Level ' + S.up.speed + '/5 · each level −10% run time.', SPEED_COST[S.up.speed] || 0, 'buy-speed', S.up.speed >= SPEED_COST.length);
        html += shopRow('Lucky finds', 'Level ' + S.up.luck + '/3 · ' + (findChance() * 100).toFixed(1) + '% chance a run finds a white.', LUCK_COST[S.up.luck] || 0, 'buy-luck', S.up.luck >= LUCK_COST.length);
        html += '</div><h3 class="idle-h3">⚒ Oryx\'s Forge</h3><div class="shop-list">' +
            '<div class="shop-row"><div><b>Upgrade rarity</b><div class="hero-sub">Common → Uncommon ' + fmt(FORGE_COST[0]) + ' · → Rare ' + fmt(FORGE_COST[1]) + ' · → Legendary ' + fmt(FORGE_COST[2]) + ' · → Divine ' + fmt(FORGE_COST[3]) + ' ★</div></div><button type="button" data-act="forge">Choose item</button></div>' +
            CHEST.map(c => '<div class="shop-row"><div><b><img class="chest-ico" src="' + esc(RAR[c.r].icon) + '" alt=""> ' + c.name + '</b><div class="hero-sub">A random ' + RAR[c.r].name + ' white from a dungeon tier you unlocked.</div></div><button type="button" data-act="chest" data-chest="' + c.id + '"' + (S.fame >= c.cost ? '' : ' disabled') + '>' + fmt(c.cost) + ' ★</button></div>').join('') +
            '</div><div class="hero-sub shop-tip">Need fame? Sell your old items in the Vault. They sell cheap, so sell a lot!</div><div class="hero-sub shop-tip">Enchant gear by tapping an equipped item on a hero. Enchant slots depend on rarity, like the real game: Uncommon 1, Rare 2, Legendary 3, Divine 4 (Common has none). Each slot is +' + ENCH_POWER + ' power. Enchants are lost when the hero dies.</div>';
        html += '<div class="idle-stats">' +
            [['Fame earned', fmt(S.fameEarned)], ['Best base fame', fmt(S.best)], ['Runs', fmt(S.totals.runs)], ['Deaths', fmt(S.totals.deaths)],
             ['Items sold', fmt(S.totals.sold)], ['Items fed', fmt(S.totals.fed)], ['Items lost', fmt(S.totals.lost)], ['Pets fused', fmt(S.totals.fused)]]
                .map(s => '<div><small>' + s[0] + '</small><b>' + s[1] + '</b></div>').join('') + '</div>';
        el.innerHTML = html;
    }

    function renderAwards() {
        const el = $('tab-awards');
        const ts = totalStars(S);
        let html = '<h3 class="idle-h3">Class stars <span style="color:' + starColor(ts) + '">★</span> ' + ts + ' / 95</h3>' +
            '<div class="hero-sub">A hero that dies with ' + STAR_FAME.join(', ') + ' base fame earns that class a star. Every account star gives +0.5% fame (now +' + (starFameBonus() * 100).toFixed(1) + '%).</div>' +
            '<div class="star-grid">' + CLASSES.map(c => '<div class="star-cell"><b>' + c + '</b>' + starsHtml(starsOf(S, c)) + '<small>best ' + fmt(S.classBest[c] || 0) + '</small></div>').join('') + '</div>';
        html += '<h3 class="idle-h3">✦ Exaltations</h3><div class="hero-sub">Every ' + EXALT_EVERY + ' Endgame clears with a class = 1 exaltation (max ' + EXALT_MAX + '). Every 2 exaltations give all heroes of that class +1 power, forever.</div>' +
            '<div class="star-grid">' + CLASSES.map(c => { const lv = exaltLvl(c), cl = (S.exalt || {})[c] || 0;
                return '<div class="star-cell"><b>' + c + '</b><span class="exalt-tag">✦ ' + lv + '/' + EXALT_MAX + '</span><div class="run-bar"><div class="run-fill" style="width:' + (lv / EXALT_MAX * 100) + '%"></div></div><small>' +
                    (lv >= EXALT_MAX ? 'MAX' : 'next in ' + (EXALT_EVERY - cl % EXALT_EVERY) + ' clears') + '</small></div>'; }).join('') + '</div>';
        const done = ACH.filter(a => S.ach[a[0]]).length;
        html += '<h3 class="idle-h3">Achievements · ' + done + ' / ' + ACH.length + '</h3><div class="ach-list">' +
            ACH.map(a => '<div class="ach' + (S.ach[a[0]] ? ' done' : '') + '"><span class="ach-ico">' + (S.ach[a[0]] ? '🏆' : '🔒') + '</span><div><b>' + esc(a[1]) + '</b><div class="hero-sub">' + esc(a[2]) + '</div></div><span class="ach-rew">+' + fmt(a[3]) + ' ★</span></div>').join('') + '</div>';
        el.innerHTML = html;
    }

    function graveImg(g) {                   // shows the picture; if it is missing, a 🪦 with the level number
        const lvl = g.lvl || MAX_LEVEL, l = graveLvl(g.total);
        const file = lvl < 2 ? 'lvl1' : lvl < MAX_LEVEL ? 'lvl2' : l ? 'grave' + l : 'lvl20';
        const tip = lvl < MAX_LEVEL ? 'Died at level ' + lvl : l ? 'Tombstone ' + l + '/8' : 'Level 20 grave';
        return '<img class="tombstone' + (l >= 2 && lvl >= MAX_LEVEL ? ' tomb-big' : '') + '" src="rotmg sheet/graves/' + file + '.png" alt="" title="' + tip + '" onerror="this.classList.add(\'tomb-miss\')">' +
            '<span class="tomb-fb tomb-' + l + '" title="' + tip + '">🪦<small>' + l + '</small></span>';
    }
    function renderGrave() {
        const el = $('tab-grave');
        if (!S.grave.length) { el.innerHTML = '<div class="hero-sub">No graves yet. Every hero dies eventually…</div>'; return; }
        el.innerHTML = '<div class="grave-list">' + S.grave.map(g =>
            '<div class="grave-row"><div class="grave-stone">' + graveImg(g) + '</div><div class="grave-main"><div class="grave-top"><b>' + esc(g.cls) + '</b> <span class="fame-ico">★</span> <b>' + fmt(g.total) + '</b> <small>(' + fmt(g.base) + ' base)</small> <small class="grave-when">' + ago(g.t) + '</small></div>' +
            '<div class="hero-sub">' + esc(g.reason) + ' · ' + g.runs + ' runs' + (g.bonuses.length ? ' · ' + esc(g.bonuses.join(', ')) : '') + '</div>' +
            (g.lost.length ? '<div class="hero-sub">Lost: ' + esc(g.lost.join(', ')) + '</div>' : '') + '</div></div>').join('') + '</div>';
    }

    // Background refreshes wait while a dropdown is open or you are typing, so nothing closes under your finger.
    let selHold = false, pendingRender = false;
    document.addEventListener('pointerdown', e => { selHold = !!(e.target.closest && e.target.closest('select')); }, true);
    document.addEventListener('change', e => { if (e.target.tagName === 'SELECT') selHold = false; }, true);
    document.addEventListener('focusout', e => { if (e.target.tagName === 'SELECT') selHold = false; }, true);
    function uiBusy() {
        if (selHold) return true;
        const a = document.activeElement;
        return !!(a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|range)$/.test(a.type))) && a.closest('.idle-tab, #idle-modal'));
    }
    function render(force) {
        if (!force && uiBusy()) { pendingRender = true; renderTop(); return; }
        pendingRender = false;
        countCache = null;
        checkAch();
        renderTop();
        if (tab === 'heroes') renderHeroes();
        if (tab === 'vault') renderVault();
        if (tab === 'pet') renderPets();
        if (tab === 'shop') renderShop();
        if (tab === 'casino') renderCasino();
        if (tab === 'quests') renderQuests();
        if (tab === 'awards') renderAwards();
        if (tab === 'grave') renderGrave();
        if (modalOpen) modalOpen();
    }

    // ---------- auto-equip ----------
    // Fills empty slots: spare copies (×2 or more) first, else the best non-shiny item. Single shinies are left alone.
    function autoEquip(h) {
        if (h.run) return 0;
        let n = 0;
        SLOTS.forEach(sl => {
            if (h.gear[sl]) return;
            const c = owned().filter(o => o.slot === sl && fits(o, h.cls));
            const best = arr => arr.sort((a, b) => b.power - a.power || b.r - a.r || a.name.localeCompare(b.name))[0];
            const pick = best(c.filter(o => o.n >= 2)) || best(c.filter(o => o.tier !== 'shiny'));
            if (!pick) return;
            useItem(pick.key);
            h.gear[sl] = { key: pick.key, ench: 0 };
            n++;
        });
        S.totals.autoEq += n;
        return n;
    }

    // ---------- casino ----------
    // The roll is decided right away (and saved), the bar only shows it
    function rollReveal(title, sub, chance, roll, resultHtml) {
        modalOpen = null;
        $('idle-modal-body').onclick = null;
        $('idle-modal-body').innerHTML = '<div class="gb-reveal"><h3>' + title + '</h3><div class="hero-sub">' + sub + '</div>' +
            '<div class="gb-bar"><div class="gb-win" style="width:' + (chance * 100) + '%"></div><div class="gb-needle" id="gb-needle"></div></div>' +
            '<div class="gb-legend"><span class="gb-l-win">WIN ' + Math.round(chance * 100) + '%</span><span class="gb-l-lose">LOSE</span></div>' +
            '<div class="gb-result" id="gb-result"></div></div>';
        $('idle-modal').hidden = false;
        const nd = $('gb-needle');
        requestAnimationFrame(() => requestAnimationFrame(() => { nd.style.left = (roll * 100) + '%'; }));
        setTimeout(() => { const r = $('gb-result'); if (r) r.innerHTML = resultHtml; }, 1700);
    }
    function renderCasino() {
        const el = $('tab-casino');
        let html = '<div class="casino-head">🎰 <b>Oryx Casino</b><div class="hero-sub">The house always wins… usually. Everything here is final!</div></div>';
        html += '<h3 class="idle-h3">🎁 Mystery Boxes</h3><div class="shop-list">' + BOXES.map(bx =>
            '<div class="shop-row"><div><b>' + bx.name + '</b><div class="hero-sub">' + bx.odds.map(o => oddsLabel(o)).join(' · ') + '</div></div>' +
            '<div class="bet-btns">' + (S.freeBoxes && bx.id === 'oryx' ? '<button type="button" data-act="box" data-box="oryx" data-free="1">FREE<small>' + S.freeBoxes + ' left</small></button>' : '') +
            '<button type="button" data-act="box" data-box="' + bx.id + '"' + (S.fame >= bx.cost ? '' : ' disabled') + '>Open<small>' + fmt(bx.cost) + ' ★</small></button></div></div>').join('') + '</div>';
        const live = g => S.cg && S.cg.g === g && !S.cg.done;
        html += '<h3 class="idle-h3">🎲 Table Games</h3><div class="shop-list">' + [
            ['bj', '🃏 Blackjack', 'Beat the dealer to 21. Win pays 2×, Blackjack 2.5×.'],
            ['roul', '🎡 Roulette', 'A real table: put chips on as many numbers and spots as you like.'],
            ['mines', '💣 Mines', 'Find white bags, dodge Oryx. Cash out any time.'],
            ['tower', '🗼 Oryx Tower', 'Climb 9 floors of white bags. Pick wrong and Oryx gets you!']
        ].map(g => '<div class="shop-row"><div><b>' + g[1] + '</b><div class="hero-sub">' + g[2] + '</div></div><button type="button" data-act="game" data-game="' + g[0] + '"' + (live(g[0]) ? ' class="cg-live"' : '') + '>' + (live(g[0]) ? '▶ Continue' : 'Play') + '</button></div>').join('') + '</div>';
        html += '<h3 class="idle-h3">💥 Upgrade or Bust</h3><div class="shop-list"><div class="shop-row"><div><b>Risk an item for a better rarity</b><div class="hero-sub">' +
            GAMBLE_UP.map((c, r) => RAR[r].name + ' → ' + RAR[r + 1].name + ' <b>' + Math.round(c * 100) + '%</b>').join(' · ') + '. Fail = the item is gone.</div></div><button type="button" data-act="bust">Choose item</button></div></div>';
        html += '<h3 class="idle-h3">📦 Trade-up</h3><div class="shop-list">';
        for (let r = 0; r < 4; r++) {
            const n = tradePool(r).length;
            html += '<div class="shop-row"><div><b>' + TRADE_N + ' ' + RAR[r].name + ' → 1 ' + RAR[r + 1].name + '</b><div class="hero-sub">Pick ' + TRADE_N + ' spare ' + RAR[r].name + ' copies yourself. You get a random ' + RAR[r + 1].name + ' white from a tier you unlocked. Spares: <b>' + fmt(n) + '</b></div></div>' +
                '<button type="button" data-act="trade" data-r="' + r + '"' + (n >= TRADE_N ? '' : ' disabled') + '>Choose ' + TRADE_N + '</button></div>';
        }
        html += '</div><div class="hero-sub shop-tip">Trade-up only uses spare copies (it always leaves you 1 of each item) and never uses shinies.</div>';
        html += '<div class="idle-stats">' + [['Items busted', fmt(S.totals.busted)], ['Upgrades won', fmt(S.totals.gambleUp)], ['Trade-ups', fmt(S.totals.tradeups)], ['Fame won', fmt(S.totals.coinWon)], ['Fame lost', fmt(S.totals.coinLost)]]
            .map(x => '<div><small>' + x[0] + '</small><b>' + x[1] + '</b></div>').join('') + '</div>';
        el.innerHTML = html;
    }
    function tradePool(r) {                // spare non-shiny copies of rarity r, cheapest first (keeps 1 of each)
        const out = [];
        owned().filter(o => o.r === r && o.slot && o.tier !== 'shiny' && o.n >= 2).sort((a, b) => a.sell - b.sell || a.name.localeCompare(b.name))
            .forEach(o => { for (let i = 1; i < o.n; i++) out.push(o.key); });
        return out;
    }
    function whitePool() {
        const pool = [];
        sections.forEach(d => { if (tierUnlocked(tierOf(d))) d.items.forEach(w => { if (catalog.has(w.name) && catalog.get(w.name).slot) pool.push(w.name); }); });
        return pool;
    }
    function openBust() {
        modalOpen = () => {
            const opts = owned().filter(o => o.r < 4 && o.slot).sort((a, b) => b.r - a.r || b.power - a.power || a.name.localeCompare(b.name));
            $('idle-modal-body').innerHTML = '<h3>💥 Upgrade or Bust</h3><div class="hero-sub">Pick an item to risk.</div>' +
                '<div class="vault-list modal-list">' + opts.slice(0, 250).map(o =>
                    '<div class="vault-row">' + itemImg(o) + '<div class="vault-name"><span' + nameCls(o) + '>' + esc(o.name) + '</span> <small>×' + o.n + '</small><div class="hero-sub">' + tierChip(o) + rarChip(o) + ' → <span class="rname-' + (o.r + 1) + '">' + RAR[o.r + 1].name + '</span> · <b>' + Math.round(GAMBLE_UP[o.r] * 100) + '%</b></div></div>' +
                    '<div class="vault-btns"><button type="button" data-act="gamble" data-key="' + esc(o.key) + '">Gamble</button></div></div>').join('') + '</div>';
            $('idle-modal-body').onclick = e => {
                const b = e.target.closest('button[data-act="gamble"]');
                if (!b) return;
                const it = item(b.dataset.key);
                if (!it || it.r >= 4 || countOf(it.key) <= 0) return;
                const chance = GAMBLE_UP[it.r], roll = Math.random(), win = roll < chance;
                useItem(it.key);
                if (win) {
                    const nk = it.base + '#' + (it.r + 1);
                    S.found[nk] = (S.found[nk] || 0) + 1;
                    S.totals.gambleUp++;
                    if (it.r + 1 === 4) S.totals.gambleDivine++;
                    logEv('💥 Upgrade or Bust: ' + it.name + ' is now ' + RAR[it.r + 1].name + '!');
                } else {
                    S.totals.busted++;
                    logEv('💥 Upgrade or Bust: lost ' + RAR[it.r].name + ' ' + it.name + '.');
                }
                countCache = null;
                save();
                rollReveal('💥 ' + esc(it.name), RAR[it.r].name + ' → ' + RAR[it.r + 1].name, chance, roll,
                    (win ? '<div class="gb-win-txt">⬆ UPGRADED!</div>' + itemImg(item(it.base + '#' + (it.r + 1))) + '<div><span class="rname-' + (it.r + 1) + '">' + RAR[it.r + 1].name + ' ' + esc(it.name) + '</span></div>'
                         : '<div class="gb-lose-txt">💥 BUST!</div><div class="hero-sub">' + esc(it.name) + ' is gone.</div>') +
                    '<button type="button" class="tool-btn" data-act="again">Gamble again</button>');
                $('idle-modal-body').onclick = ev => { if (ev.target.closest('[data-act="again"]')) openBust(); };
                render();
            };
        };
        $('idle-modal').hidden = false;
        modalOpen();
    }
    $('tab-casino').addEventListener('click', e => {
        const b = e.target.closest('button[data-act]');
        if (!b) return;
        const act = b.dataset.act;
        if (act === 'bust') { openBust(); return; }
        if (act === 'box') { openBox(BOXES.find(x => x.id === b.dataset.box), !!b.dataset.free); return; }
        if (act === 'game') { openGame(b.dataset.game); return; }
        if (act === 'trade') { openTrade(+b.dataset.r); return; }
        render();
    });
    function openTrade(r) {
        const sel = {};
        modalOpen = () => {
            const spares = owned().filter(o => o.r === r && o.slot && o.tier !== 'shiny' && o.n >= 2).sort((a, b) => a.sell - b.sell || a.name.localeCompare(b.name));
            Object.keys(sel).forEach(k => { const o = spares.find(x => x.key === k); sel[k] = o ? Math.min(sel[k], o.n - 1) : 0; if (!sel[k]) delete sel[k]; });
            const total = Object.values(sel).reduce((a, x) => a + x, 0);
            let html = '<h3>📦 Trade-up: ' + TRADE_N + ' ' + RAR[r].name + ' → 1 ' + RAR[r + 1].name + '</h3><div class="hero-sub">Pick ' + TRADE_N + ' spare copies to trade. You always keep 1 of each item, and shinies can\'t be traded.</div>' +
                '<div class="trade-bar"><b>' + total + ' / ' + TRADE_N + ' picked</b><button type="button" data-tr="auto">Auto-pick cheapest</button><button type="button" data-tr="clear"' + (total ? '' : ' disabled') + '>Clear</button>' +
                '<button type="button" class="trade-go" data-tr="go"' + (total === TRADE_N ? '' : ' disabled') + '>📦 Trade</button>' +
                (Math.floor(tradePool(r).length / TRADE_N) >= 2 ? '<button type="button" class="trade-all" data-tr="everything">⚡ Trade all spares ×' + Math.floor(tradePool(r).length / TRADE_N) + '</button>' : '') + '</div>';
            html += spares.length ? '<div class="vault-list modal-list">' + spares.map(o => {
                const n = sel[o.key] || 0, max = o.n - 1;
                return '<div class="vault-row' + (n ? ' trade-on' : '') + '">' + itemImg(o) + '<div class="vault-name"><span' + nameCls(o) + '>' + esc(o.name) + '</span><div class="hero-sub">' + tierChip(o) + ' spare ×' + max + ' · sells for ' + fmt(o.sell) + ' ★</div></div>' +
                    '<div class="trade-step"><button type="button" data-tr="minus" data-key="' + esc(o.key) + '"' + (n ? '' : ' disabled') + '>−</button><b>' + n + '</b><button type="button" data-tr="plus" data-key="' + esc(o.key) + '"' + (n < max && total < TRADE_N ? '' : ' disabled') + '>+</button>' +
                    (Math.floor(max / TRADE_N) >= 1 ? '<button type="button" class="trade-max" data-tr="all" data-key="' + esc(o.key) + '" title="Trade ' + (Math.floor(max / TRADE_N) * TRADE_N) + ' of these at once">⚡ ×' + Math.floor(max / TRADE_N) + '</button>' : '') + '</div></div>';
            }).join('') + '</div>' : '<p class="hero-sub">No spare ' + RAR[r].name + ' copies right now.</p>';
            setBody(html);
        };
        $('idle-modal-body').onclick = e => {
            const b = e.target.closest('[data-tr]');
            if (!b || b.disabled) return;
            const a = b.dataset.tr, k = b.dataset.key;
            if (a === 'plus') sel[k] = (sel[k] || 0) + 1;
            if (a === 'minus') { sel[k]--; if (!sel[k]) delete sel[k]; }
            if (a === 'clear') Object.keys(sel).forEach(x => delete sel[x]);
            if (a === 'auto') { Object.keys(sel).forEach(x => delete sel[x]); tradePool(r).slice(0, TRADE_N).forEach(x => { sel[x] = (sel[x] || 0) + 1; }); }
            if (a === 'go') { doTrade(r, sel); return; }
            if (a === 'all') {                                       // this item only, as many times as its spares allow
                const o = owned().find(x => x.key === k), times = o ? Math.floor((o.n - 1) / TRADE_N) : 0;
                if (!times) return;
                if (times >= 5 && !confirm('Trade ' + (times * TRADE_N) + '× ' + o.name + ' into ' + times + ' ' + RAR[r + 1].name + ' whites?')) return;
                tradeBulk(r, Array.from({ length: times }, () => Array(TRADE_N).fill(k)));
                return;
            }
            if (a === 'everything') {                                // every spare of this rarity, cheapest first
                const pool = tradePool(r), times = Math.floor(pool.length / TRADE_N);
                if (!times) return;
                if (!confirm('Trade ' + (times * TRADE_N) + ' spare ' + RAR[r].name + ' copies (cheapest first) into ' + times + ' ' + RAR[r + 1].name + ' whites?\nYou keep 1 of every item.')) return;
                tradeBulk(r, Array.from({ length: times }, (_, i) => pool.slice(i * TRADE_N, i * TRADE_N + TRADE_N)));
                return;
            }
            modalOpen();
        };
        $('idle-modal').hidden = false;
        modalOpen();
    }
    function tradeBulk(r, batches) {         // batches: arrays of TRADE_N keys each; all checked, then done at once
        const wp = whitePool();
        if (!batches.length || !wp.length) return;
        const need = {};
        batches.forEach(b => b.forEach(k => { need[k] = (need[k] || 0) + 1; }));
        const pool = tradePool(r), have = {};
        pool.forEach(k => { have[k] = (have[k] || 0) + 1; });
        if (Object.keys(need).some(k => (have[k] || 0) < need[k])) { toast('Those items are not available anymore.'); return; }
        const got = {};
        batches.forEach(b => {
            b.forEach(k => useItem(k));
            const key = wp[Math.floor(Math.random() * wp.length)] + '#' + (r + 1);
            S.found[key] = (S.found[key] || 0) + 1;
            got[key] = (got[key] || 0) + 1;
            S.totals.tradeups++;
        });
        countCache = null;
        const used = Object.keys(need).reduce((a, k) => a + need[k], 0);
        logEv('📦 Trade-up ×' + batches.length + ': ' + used + ' ' + RAR[r].name + ' → ' + batches.length + ' ' + RAR[r + 1].name + '.');
        save();
        const gotList = Object.keys(got).sort((a, b) => got[b] - got[a] || a.localeCompare(b));
        modalOpen = null;
        $('idle-modal-body').onclick = e => { const b = e.target.closest('[data-tr="again"]'); if (b) openTrade(r); };
        $('idle-modal-body').innerHTML = '<div class="chest-reveal"><h3>📦 Trade-up ×' + batches.length + '</h3>' +
            '<div class="hero-sub">Traded ' + used + ' ' + RAR[r].name + ' copies:</div><div class="trade-in">' + Object.keys(need).map(k => '<span class="trade-cnt">' + itemImg(item(k)) + '<b>×' + need[k] + '</b></span>').join('') + '</div>' +
            '<div class="hero-sub">↓ you got ' + batches.length + ' ' + RAR[r + 1].name + ' white' + (batches.length === 1 ? '' : 's') + '</div>' +
            '<div class="trade-out">' + gotList.map(k => '<div class="trade-got">' + itemImg(item(k)) + '<span class="rname-' + (r + 1) + '">' + esc(item(k).name) + '</span>' + (got[k] > 1 ? ' <b>×' + got[k] + '</b>' : '') + '</div>').join('') + '</div>' +
            '<div class="cg-btns"><button type="button" data-tr="again">📦 Trade more</button></div></div>';
        $('idle-modal').hidden = false;
        render(true);
    }
    function doTrade(r, sel) {
        const used = [];
        Object.keys(sel).forEach(k => { for (let i = 0; i < sel[k]; i++) used.push(k); });
        if (used.length !== TRADE_N) return;
        tradeBulk(r, [used]);
    }

    // ---------- gifts: send an item to a friend as a one-time code ----------
    // No server: the code holds the item, who it is for (their gift ID) and a check so it can't be faked or changed.
    const PID_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    function newPid() { let p = ''; for (let i = 0; i < 6; i++) p += PID_ABC[Math.floor(Math.random() * PID_ABC.length)]; return p; }
    function giftHash(str) {
        let h1 = 0x811c9dc5, h2 = 0x1b873593;
        const t = 'rotmgtracker-gift-v1|' + str;
        for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822507) + (h1 >>> 7); }
        return ((h1 >>> 0).toString(36) + (h2 >>> 0).toString(36)).toUpperCase();
    }
    const b64e = str => btoa(unescape(encodeURIComponent(str))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const b64d = str => decodeURIComponent(escape(atob(str.replace(/-/g, '+').replace(/_/g, '/'))));
    function makeGift(key, to) {
        const body = JSON.stringify({ k: key, to, from: S.pid, n: newPid() + Date.now().toString(36) });
        return 'GIFT.' + b64e(body) + '.' + giftHash(body);
    }
    function readGift(code) {
        const m = String(code).trim().replace(/\s+/g, '').match(/^GIFT\.([A-Za-z0-9_-]+)\.([A-Z0-9]+)$/i);
        if (!m) return { err: 'That is not a gift code.' };
        let body;
        try { body = b64d(m[1]); } catch (e) { return { err: 'That code is broken.' }; }
        if (giftHash(body) !== m[2].toUpperCase()) return { err: 'That code was changed or is broken.' };
        let g;
        try { g = JSON.parse(body); } catch (e) { return { err: 'That code is broken.' }; }
        if (g.from === S.pid) return { err: 'You can\'t redeem your own gift.' };
        if (g.to !== S.pid) return { err: 'This gift is for ID ' + g.to + ', not you (' + S.pid + ').' };
        if (S.giftsIn.includes(g.n)) return { err: 'You already redeemed this gift.' };
        if (!item(g.k)) return { err: 'That item doesn\'t exist on this site anymore.' };
        return { g };
    }
    function openGiftSend() {
        modalOpen = null;
        let q = '';
        const body = $('idle-modal-body');
        body.innerHTML = '<h3>🎁 Send an item</h3><div class="hero-sub">The item leaves your vault right away. Only your friend (their gift ID) can redeem the code, once.</div>' +
            '<input type="text" id="gift-to" class="gift-input" placeholder="Friend\'s gift ID (e.g. ' + newPid() + ')" maxlength="6" autocomplete="off">' +
            '<input type="search" id="gift-q" class="gift-input" placeholder="Search your items…" autocomplete="off"><div class="vault-list modal-list" id="gift-list"></div>';
        const list = () => {
            const items = owned().filter(o => !q || o.name.toLowerCase().includes(q)).sort((a, b) => b.r - a.r || b.sell - a.sell || a.name.localeCompare(b.name)).slice(0, 80);
            $('gift-list').innerHTML = items.map(o => '<div class="vault-row">' + itemImg(o) + '<div class="vault-name"><span' + nameCls(o) + '>' + esc(o.name) + '</span> <small>×' + o.n + '</small><div class="hero-sub">' + tierChip(o) + rarChip(o) + '</div></div>' +
                '<div class="vault-btns"><button type="button" data-act="gift-this" data-key="' + esc(o.key) + '">Send</button></div></div>').join('') || '<div class="hero-sub">No items found.</div>';
        };
        list();
        $('gift-q').addEventListener('input', e => { q = e.target.value.trim().toLowerCase(); list(); });
        body.onclick = e => {
            const b = e.target.closest('[data-act="gift-this"]');
            if (b) {
                const to = $('gift-to').value.trim().toUpperCase();
                const it = item(b.dataset.key);
                if (!/^[A-Z0-9]{6}$/.test(to)) { toast('Type your friend\'s 6-letter gift ID first.'); $('gift-to').focus(); return; }
                if (to === S.pid) { toast('That is your own ID!'); return; }
                if (!it || countOf(it.key) <= 0) return;
                if (!confirm('Send ' + RAR[it.r].name + ' ' + it.name + ' to ' + to + '?\nIt leaves your vault now.')) return;
                useItem(it.key);
                countCache = null;
                S.totals.giftsSent++;
                const code = makeGift(it.key, to);
                logEv('🎁 Sent ' + RAR[it.r].name + ' ' + it.name + ' to ' + to + '.');
                save();
                body.innerHTML = '<h3>🎁 Gift ready!</h3>' + itemImg(it) + '<p><span class="rname-' + it.r + '">' + esc(RAR[it.r].name + ' ' + it.name) + '</span> for <b>' + to + '</b></p>' +
                    '<div class="hero-sub">Send this code to your friend (Discord, WhatsApp…). They open Vault → Redeem a gift.</div>' +
                    '<textarea class="gift-code" readonly id="gift-code">' + code + '</textarea><button type="button" class="tool-btn" data-act="gift-copy">📋 Copy code</button>';
                render();
                return;
            }
            if (e.target.closest('[data-act="gift-copy"]')) {
                const ta = $('gift-code');
                ta.select();
                (navigator.clipboard ? navigator.clipboard.writeText(ta.value) : Promise.reject()).then(() => toast('📋 Copied!'), () => { document.execCommand('copy'); toast('📋 Copied!'); });
            }
        };
        $('idle-modal').hidden = false;
    }
    function openGiftGet() {
        modalOpen = null;
        const body = $('idle-modal-body');
        body.innerHTML = '<h3>📥 Redeem a gift</h3><div class="hero-sub">Paste the code your friend sent you. Your gift ID is <b>' + S.pid + '</b>.</div>' +
            '<textarea class="gift-code" id="gift-in" placeholder="GIFT.…"></textarea><button type="button" class="rb-btn" data-act="gift-redeem">Redeem</button><div class="sup-msg" id="gift-msg"></div>';
        body.onclick = e => {
            if (!e.target.closest('[data-act="gift-redeem"]')) return;
            const r = readGift($('gift-in').value);
            if (r.err) { $('gift-msg').textContent = r.err; $('gift-msg').className = 'sup-msg bad'; return; }
            S.giftsIn.push(r.g.n);
            if (S.giftsIn.length > 1000) S.giftsIn = S.giftsIn.slice(-1000);
            S.found[r.g.k] = (S.found[r.g.k] || 0) + 1;
            countCache = null;
            S.totals.giftsGot++;
            const it = item(r.g.k);
            logEv('📥 Got ' + RAR[it.r].name + ' ' + it.name + ' from ' + r.g.from + '!');
            save();
            body.innerHTML = '<div class="chest-reveal"><h3>📥 Gift from ' + esc(r.g.from) + '!</h3>' + itemImg(it) + '<p><span class="rname-' + it.r + '">' + esc(RAR[it.r].name + ' ' + it.name) + '</span></p><div class="hero-sub">It\'s in your vault now.</div></div>';
            render();
        };
        $('idle-modal').hidden = false;
    }

    // ---------- notifications (only after the player says yes) ----------
    function notify(title, body) {
        try {
            if (!S || !S.notify || !('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
            new Notification(title, { body, icon: 'rotmg sheet/whbaic.png', tag: 'realm-idle' });
        } catch (e) {}
    }
    function askNotify() {
        if (!('Notification' in window)) { toast('Your browser can\'t show notifications.'); return; }
        if (S.notify) { S.notify = false; toast('🔕 Notifications off'); save(); render(); return; }
        Notification.requestPermission().then(p => {
            S.notify = p === 'granted';
            toast(S.notify ? '🔔 You\'ll get a notification when a hero dies (while this tab is open).' : 'Notifications are blocked. Allow them in your browser settings.');
            save();
            render();
        });
    }

    // ---------- Umi raid ----------
    const raidHeroes = () => S.raid ? S.heroes.filter(h => S.raid.ids.includes(h.id)) : [];
    function raidOdds(team) {
        const power = team.reduce((a, h) => a + gearPower(h), 0);
        const win = Math.min(0.95, Math.max(0.05, 0.5 + (power - UMI.need) / 200));
        return { power, win };
    }
    const raidDeath = (h, win) => Math.min(0.9, 0.25 * GRADE_MULT[Math.min(4, Math.floor(gearGrade(h)))] * (win >= 0.5 ? 0.6 : 1.4) * (1 - petBonus().death));
    function raidPanel() {
        let html = '<div class="raid-box"><div class="raid-head"><b>🌙 Umi Raid</b>' +
            '<button type="button" class="tool-btn" data-act="notify">' + (S.notify ? '🔔 Notifications on' : '🔕 Notify me when a hero dies') + '</button></div>';
        if (S.raid) {
            html += '<div class="hero-sub">Raid in progress with ' + raidHeroes().map(h => esc(h.cls)).join(', ') + ' · ends in <span class="run-left" data-end="' + S.raid.end + '">' + timeLeft(S.raid.end - Date.now()) + '</span></div>';
        } else if (S.umiTokens > 0) {
            html += '<div class="hero-sub">Umi is waiting! (' + S.umiTokens + ' raid' + (S.umiTokens > 1 ? 's' : '') + ' open) Send ' + UMI.minHeroes + '–' + UMI.maxHeroes + ' heroes together. Team power ' + UMI.need + ' = 50% win. Heroes can die!</div>' +
                '<button type="button" class="rb-btn raid-btn" data-act="raid">🌙 Start Umi raid</button>';
        } else {
            html += '<div class="hero-sub">Umi only shows up sometimes (' + Math.round(UMI.chance * 100) + '%) after a hero beats Moonlight Village. Then you can raid her with ' + UMI.minHeroes + '–' + UMI.maxHeroes + ' heroes for big rewards.</div>';
        }
        return html + '</div>';
    }
    function openRaid() {
        let pick = [];
        modalOpen = () => {
            const idle = S.heroes.filter(h => !h.run);
            pick = pick.filter(id => idle.some(h => h.id === id));
            const team = idle.filter(h => pick.includes(h.id));
            const o = raidOdds(team);
            $('idle-modal-body').innerHTML = '<h3>🌙 Umi Raid</h3><div class="hero-sub">Pick ' + UMI.minHeroes + '–' + UMI.maxHeroes + ' heroes (not running). Takes ' + UMI.mins + ' min.</div>' +
                '<div class="vault-list modal-list">' + (idle.length ? idle.map(h =>
                    '<label class="vault-row raid-pick"><input type="checkbox" data-id="' + h.id + '"' + (pick.includes(h.id) ? ' checked' : '') + '><div class="vault-name"><b>' + esc(h.cls) + '</b> Lv ' + h.level +
                    '<div class="hero-sub">Power ' + gearPower(h) + ' · gear <span class="rname-' + Math.min(4, Math.floor(gearGrade(h))) + '">' + GRADE_NAME(gearGrade(h)) + '</span> · death risk if you win ' + Math.round(raidDeath(h, o.win) * 100) + '%</div></div></label>').join('')
                    : '<div class="hero-sub">No free heroes. Stop some runs first.</div>') + '</div>' +
                '<div class="raid-sum">Team power <b>' + o.power + '</b> / ' + UMI.need + ' · win chance <b class="' + (o.win >= 0.5 ? 'risk-low' : 'risk-high') + '">' + Math.round(o.win * 100) + '%</b></div>' +
                '<div class="hero-sub">Win: ' + fmt(UMI.fame) + ' fame + a Divine Moonlight Village white (15% shiny!). <b class="risk-high">Lose: the whole team dies</b> and loses its gear. Even a win can cost a hero.</div>' +
                '<button type="button" class="rb-btn raid-btn" data-act="go"' + (team.length >= UMI.minHeroes && team.length <= UMI.maxHeroes ? '' : ' disabled') + '>⚔ Fight Umi (' + team.length + ')</button>';
            $('idle-modal-body').onclick = e => {
                const cb = e.target.closest('input[data-id]');
                if (cb) { const id = +cb.dataset.id; pick = cb.checked ? pick.concat(id).slice(-UMI.maxHeroes) : pick.filter(x => x !== id); modalOpen(); return; }
                if (e.target.closest('[data-act="go"]')) { startRaid(team); closeModal(); save(); render(); }
            };
        };
        $('idle-modal').hidden = false;
        modalOpen();
    }
    function startRaid(team) {
        if (S.raid || S.umiTokens <= 0 || team.length < UMI.minHeroes || team.length > UMI.maxHeroes || team.some(h => h.run)) return;
        const o = raidOdds(team);
        const now = Date.now(), end = now + Math.round(UMI.mins * MIN * (1 - 0.1 * S.up.speed));
        S.umiTokens--;
        S.raid = { ids: team.map(h => h.id), end, win: Math.random() < o.win, dead: [] };
        S.raid.dead = S.raid.win ? team.filter(h => Math.random() < raidDeath(h, o.win)).map(h => h.id) : team.map(h => h.id);   // lose = the whole team dies
        team.forEach(h => { h.run = { d: 'Umi Raid', start: now, end, raid: true }; });
        logEv('🌙 ' + team.map(h => h.cls).join(', ') + ' went to fight Umi!');
    }
    function finishRaid(when, sum) {
        const R = S.raid;
        S.raid = null;
        S.heroes.forEach(h => { if (h.run && h.run.raid) h.run = null; });
        if (!R) return;
        S.heroes.filter(h => R.dead.includes(h.id)).forEach(h => die(h, 'Killed by Umi', true, when, sum));
        if (R.win) {
            S.totals.umiWins++;
            const mv = sections.find(d => d.dungeon === 'Moonlight Village');
            const pool = mv ? mv.items.map(w => w.name).filter(n => catalog.has(n) && catalog.get(n).slot) : [];
            const shiny = pool.filter(n => catalog.has(n + ' (Shiny)'));
            let key = null;
            if (shiny.length && Math.random() < 0.15) { const b = shiny[Math.floor(Math.random() * shiny.length)] + ' (Shiny)'; key = b + '#' + rollRarity(minRarity(b)); }
            else if (pool.length) key = pool[Math.floor(Math.random() * pool.length)] + '#4';
            if (key) { S.found[key] = (S.found[key] || 0) + 1; countCache = null; }
            S.fame += UMI.fame;
            S.fameEarned += UMI.fame;
            const it = key && item(key);
            const msg = '🌙 Umi defeated! +' + fmt(UMI.fame) + ' fame' + (it ? ' + ' + RAR[it.r].name + ' ' + it.name : '') + '!';
            logEv(msg);
            if (!sum) toast(msg);
            notify('🌙 Umi defeated!', '+' + fmt(UMI.fame) + ' fame' + (it ? ' + ' + RAR[it.r].name + ' ' + it.name : ''));
        } else {
            S.totals.umiFails++;
            logEv('🌙 Umi wiped the team… all ' + R.ids.length + ' heroes died.');
            if (!sum) toast('🌙 Umi wiped your team!');
            notify('🌙 The Umi raid failed', 'Umi wiped the whole team.');
        }
    }

    // ---------- mystery boxes ----------
    function oddsLabel(o) {
        const pct = (o[1] * 100 < 1 ? (o[1] * 100).toFixed(1) : Math.round(o[1] * 100)) + '%';
        if (o[0] === 'fame') return pct + ' ' + fmt(o[2]) + '–' + fmt(o[3]) + ' ★';
        if (o[0] === 'shiny') return '<span class="shiny-word">' + pct + ' Shiny</span>';
        if (o[0] === 'skin') return '<span class="skin-word">' + pct + ' Skin</span>';
        if (o[0] === 'pet') return '<span class="skin-word">' + pct + ' Misc pet</span>';
        const r = +o[0].slice(1);
        return '<span class="rname-' + r + '">' + pct + ' ' + RAR[r].name + '</span>';
    }
    function shinyPool() {
        const out = [];
        catalog.forEach((it, k) => { if (/ \(Shiny\)$/.test(k) && it.slot) out.push(k); });
        return out;
    }
    function rollBox(bx) {                  // → { type: 'fame', amt } or { type: 'item', key }
        let x = Math.random(), o = bx.odds[bx.odds.length - 1];
        for (const od of bx.odds) { if (x < od[1]) { o = od; break; } x -= od[1]; }
        const wp = whitePool();
        if (o[0] === 'fame') return { type: 'fame', amt: Math.round(o[2] + Math.random() * (o[3] - o[2])) };
        if (o[0] === 'skin') { const k = randomSkin(); if (k) return { type: 'skin', key: k }; o = ['r3']; }
        if (o[0] === 'pet') {                                        // Miscellaneous pets only come from boxes (event pets), unseen ones first
            const all = PET_SKINS.filter(x => x.fam === 'Miscellaneous'), fresh = all.filter(x => !S.skinsSeen.includes(x.name)), pool = fresh.length ? fresh : all;
            if (pool.length) return { type: 'pet', skin: pool[Math.floor(Math.random() * pool.length)] };
            o = ['r3'];
        }
        if (o[0] === 'shiny') {
            const sp = shinyPool();
            if (sp.length) { const base = sp[Math.floor(Math.random() * sp.length)]; return { type: 'item', key: base + '#' + rollRarity(minRarity(base)) }; }
            o = ['r4'];
        }
        const base = wp[Math.floor(Math.random() * wp.length)];
        return { type: 'item', key: base + '#' + (+o[0].slice(1)) };
    }
    function reelTile(res) {
        if (res.type === 'fame') return '<div class="reel-tile rt-fame"><span>★</span><small>' + fmt(res.amt) + '</small></div>';
        if (res.type === 'skin') { const [c, n] = res.key.split(/\/(.+)/); return '<div class="reel-tile rt-skin"><img src="' + esc(skinPath(c, n)) + '" alt=""></div>'; }
        if (res.type === 'pet') return '<div class="reel-tile rt-skin"><img src="' + esc(res.skin.img) + '" alt=""></div>';
        const it = item(res.key);
        return '<div class="reel-tile rt-r' + it.r + (it.tier === 'shiny' ? ' rt-shiny' : '') + '"><img src="' + esc(it.img) + '" alt=""></div>';
    }
    function openBox(bx, free) {
        if (!bx || !whitePool().length) return;
        if (free) { if (!S.freeBoxes) return; S.freeBoxes--; }
        else { if (S.fame < bx.cost) return; S.fame -= bx.cost; }
        const res = rollBox(bx);                                  // decided now (and saved), the reel only shows it
        S.totals.boxes++;
        let txt;
        if (res.type === 'fame') { S.fame += res.amt; txt = '+' + fmt(res.amt) + ' fame'; }
        else if (res.type === 'skin') {
            const [c, n] = res.key.split(/\/(.+)/), cls = CLASSES.find(x => x.toLowerCase() === c) || c;
            if (S.skins.includes(res.key)) { res.dupe = bx.cost >= 10000 ? 3000 : 800; S.fame += res.dupe; txt = cls + ' skin ' + n + ' (duplicate, +' + fmt(res.dupe) + ' fame)'; }
            else { S.skins.push(res.key); S.totals.skinsGot = (S.totals.skinsGot || 0) + 1; txt = 'new ' + cls + ' skin: ' + n; }
        }
        else if (res.type === 'pet') {
            const newSeen = !S.skinsSeen.includes(res.skin.name);
            if (newSeen) S.skinsSeen.push(res.skin.name);
            if (S.pets.length < S.yard) {
                newPet(null, null, 'Miscellaneous', res.skin);
                txt = 'pet ' + res.skin.name + (newSeen ? ' (new!)' : '');
            } else { res.dupe = bx.cost >= 10000 ? 3000 : 800; S.fame += res.dupe; txt = 'pet ' + res.skin.name + ' (pet yard full, +' + fmt(res.dupe) + ' fame)'; }
        }
        else {
            S.found[res.key] = (S.found[res.key] || 0) + 1;
            countCache = null;
            const it = item(res.key);
            if (it.r === 4 || it.tier === 'shiny') S.totals.boxBig++;
            txt = RAR[it.r].name + ' ' + it.name;
        }
        logEv('🎁 ' + bx.name + ': ' + txt);
        save();
        const WIN = 32, tiles = [];
        for (let i = 0; i < 40; i++) tiles.push(i === WIN ? res : rollBox(bx));
        modalOpen = null;
        $('idle-modal-body').onclick = null;
        $('idle-modal-body').innerHTML = '<div class="gb-reveal"><h3>🎁 ' + bx.name + '</h3><div class="reel-win"><div class="reel-strip" id="reel-strip">' + tiles.map(reelTile).join('') +
            '</div><div class="reel-mark"></div></div><div class="gb-result" id="gb-result"></div></div>';
        $('idle-modal').hidden = false;
        const strip = $('reel-strip'), W = 84;
        const off = WIN * W + W / 2 - strip.parentNode.clientWidth / 2 + (Math.random() * 50 - 25);
        requestAnimationFrame(() => requestAnimationFrame(() => { strip.style.transform = 'translateX(' + (-off) + 'px)'; }));
        setTimeout(() => {
            const r = $('gb-result');
            if (!r) return;
            const sk = res.type === 'skin' ? res.key.split(/\/(.+)/) : null;
            r.innerHTML = (res.type === 'fame' ? '<div class="gb-win-txt">+' + fmt(res.amt) + ' ★</div>'
                : res.type === 'pet' ? '<span class="item-wrap"><img src="' + esc(res.skin.img) + '" alt=""></span><div><b class="skin-word">' + esc(res.skin.name) + '</b> <small>(Miscellaneous pet' + (res.dupe ? ', pet yard full: +' + fmt(res.dupe) + ' ★' : ', it joined your pets!') + ')</small></div>'
                : sk ? '<span class="item-wrap"><img src="' + esc(skinPath(sk[0], sk[1])) + '" alt=""></span><div><b class="skin-word">' + esc(sk[1]) + '</b> <small>(' + esc(CLASSES.find(x => x.toLowerCase() === sk[0]) || sk[0]) + ' skin' + (res.dupe ? ', duplicate +' + fmt(res.dupe) + ' ★' : ', new!') + ')</small></div>'
                : itemImg(item(res.key)) + '<div><span class="rname-' + item(res.key).r + '">' + esc(RAR[item(res.key).r].name + ' ' + item(res.key).name) + '</span></div>') +
                '<button type="button" class="tool-btn" data-act="again">Open another (' + fmt(bx.cost) + ' ★)</button>';
            $('idle-modal-body').onclick = ev => { if (ev.target.closest('[data-act="again"]')) { openBox(bx, false); render(); } };
        }, 4300);
        render();
    }

    // ---------- casino games: Blackjack, Roulette, Mines ----------
    // The bet is taken when a game starts and every result is saved right away, so reloading the page can't undo a loss.
    const MIN_BET = 10;
    let betAmt = 100, cgSpin = false, curGame = null;
    function betBar(off) {
        betAmt = Math.max(MIN_BET, Math.floor(betAmt) || MIN_BET);
        return '<div class="cg-bet"><b>Bet</b><input type="number" id="cg-bet" min="' + MIN_BET + '" step="10" value="' + betAmt + '"' + (off ? ' disabled' : '') + '>' +
            [['½', 'half'], ['×2', 'dbl'], ['10%', 'p10'], ['25%', 'p25'], ['MAX', 'max']].map(c => '<button type="button" class="cg-chip" data-chip="' + c[1] + '"' + (off ? ' disabled' : '') + '>' + c[0] + '</button>').join('') +
            '<span class="hero-sub">You have <b>' + fmt(S.fame) + '</b> ★</span></div>';
    }
    function chip(k) {
        if (k === 'half') betAmt = Math.floor(betAmt / 2);
        if (k === 'dbl') betAmt = betAmt * 2;
        if (k === 'p10') betAmt = Math.floor(S.fame * 0.1);
        if (k === 'p25') betAmt = Math.floor(S.fame * 0.25);
        if (k === 'max') betAmt = Math.floor(S.fame);
        betAmt = Math.max(MIN_BET, Math.min(betAmt, Math.max(MIN_BET, Math.floor(S.fame))));
    }
    function takeBet() {
        const i = $('cg-bet');
        if (i) betAmt = Math.floor(+i.value || 0);
        if (betAmt < MIN_BET) { toast('The minimum bet is ' + MIN_BET + ' fame.'); return 0; }
        if (betAmt > S.fame) { toast('Not enough fame for that bet.'); return 0; }
        S.fame -= betAmt;
        return betAmt;
    }
    function settle(game, bet, back, note) {     // back = everything paid back (0 = lost)
        S.fame += back;
        const net = back - bet;
        if (net > 0) S.totals.coinWon += net; else if (net < 0) S.totals.coinLost += -net;
        S.totals.casinoGames = (S.totals.casinoGames || 0) + 1;
        if (net > 0) S.totals.casinoWins = (S.totals.casinoWins || 0) + 1;
        logEv(game + ': ' + (net > 0 ? 'won +' + fmt(net) : net < 0 ? 'lost −' + fmt(-net) : 'push, bet back') + ' fame' + (note ? ' (' + note + ')' : '') + '.');
        save();
    }
    const netHtml = (bet, back) => back > bet ? '<div class="gb-win-txt">+' + fmt(back - bet) + ' ★</div>' : back === bet ? '<div class="cg-push">Push: bet back</div>' : '<div class="gb-lose-txt">−' + fmt(bet - back) + ' ★</div>';
    const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

    function openGame(g) {
        curGame = g;
        if (S.cg && !S.cg.done && S.cg.g !== g) { toast('Finish your ' + ({ bj: 'Blackjack hand', mines: 'Mines game', tower: 'Oryx Tower climb' })[S.cg.g] + ' first.'); g = S.cg.g; }
        modalOpen = () => {
            if (cgSpin || bjBusy) return;
            setBody(g === 'bj' ? bjView() : g === 'roul' ? rlView() : g === 'tower' ? towerView() : minesView());
        };
        $('idle-modal-body').onclick = e => {
            const c = e.target.closest('[data-chip]');
            if (c) { const i = $('cg-bet'); if (i) betAmt = Math.floor(+i.value || 0); chip(c.dataset.chip); modalOpen(); return; }
            const b = e.target.closest('[data-cg]');
            if (!b || b.disabled) return;
            if (g === 'bj') { if (bjBusy) return; bjAct(b.dataset.cg); }
            if (g === 'roul') rlAct(b.dataset.cg, b.dataset.v);
            if (g === 'tower') towerAct(b.dataset.cg, b.dataset.v);
            if (g === 'mines') {
                if (b.dataset.cg === 'tile') {
                    const G = S.cg, t = +b.dataset.v;
                    minesAct('tile', b.dataset.v);
                    if (G && !G.done && S.cg === G) { minesTileInPlace(b, G); return; }   // safe bag: flip just this tile, no redraw
                } else minesAct(b.dataset.cg, b.dataset.v);
            }
            if (!cgSpin && !bjBusy) { modalOpen(); render(); } else render();
        };
        $('idle-modal-body').oninput = e => { if (e.target.id === 'cg-bet') betAmt = Math.floor(+e.target.value || 0); };
        $('idle-modal').hidden = false;
        modalOpen();
    }

    // ---- 🃏 Blackjack (6 decks, dealer stands on 17, Blackjack pays 3:2) ----
    const SUIT = ['♠', '♥', '♦', '♣'], RANK = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    function bjValue(h) {
        let v = 0, aces = 0;
        h.forEach(c => { const r = Math.floor(c / 4); if (r === 0) { aces++; v += 11; } else v += Math.min(10, r + 1); });
        while (v > 21 && aces) { v -= 10; aces--; }
        return v;
    }
    const bjNatural = h => h.length === 2 && bjValue(h) === 21;
    const cardHtml = (c, hide, anim) => hide ? '<span class="cg-card back' + (anim ? ' ' + anim : '') + '"></span>' :
        '<span class="cg-card' + (c % 4 === 1 || c % 4 === 2 ? ' red' : '') + (anim ? ' ' + anim : '') + '"><b>' + RANK[Math.floor(c / 4)] + '</b><i>' + SUIT[c % 4] + '</i></span>';
    let bjVis = null, bjBusy = false, bjNew = '';              // what is shown while the cards are being dealt
    function bjSnap() { const G = S.cg && S.cg.g === 'bj' ? S.cg : null; return G ? { p: G.p.length, d: G.d.length, hole: G.done, res: G.done } : { p: 0, d: 0, hole: false, res: false }; }
    function bjAnimate(v) {                  // the result is already decided and saved; this only shows it step by step
        const G = S.cg, st = [];
        if (v.p === 0 && v.d === 0) st.push('p', 'd', 'p', 'd');
        let p = st.length ? 2 : v.p, d = st.length ? 2 : v.d;
        while (p < G.p.length) { st.push('p'); p++; }
        if (G.done) { if (!v.hole) st.push('hole'); while (d < G.d.length) { st.push('d'); d++; } st.push('res'); }
        bjVis = v; bjBusy = true;
        const paint = () => { if (modalOpen && curGame === 'bj') { const b = $('idle-modal-body'); b.innerHTML = bjView(); b.__html = null; } };
        const next = () => {
            if (!st.length) { bjBusy = false; bjVis = null; bjNew = ''; paint(); render(); return; }
            const x = st.shift();
            if (x === 'p') v.p++; else if (x === 'd') v.d++; else if (x === 'hole') v.hole = true; else v.res = true;
            bjNew = x; paint();
            setTimeout(next, x === 'res' ? 0 : x === 'hole' ? 650 : x === 'd' && v.hole ? 800 : 480);
        };
        next();
    }
    function bjDraw() {
        const G = S.cg;
        if (!G.deck.length) G.deck = shuffle(Array.from({ length: 312 }, (_, i) => i % 52));
        return G.deck.pop();
    }
    function bjFinish() {                        // dealer plays, then pay out
        const G = S.cg, pv = bjValue(G.p);
        if (pv <= 21 && !bjNatural(G.p)) while (bjValue(G.d) < 17) G.d.push(bjDraw());
        const dv = bjValue(G.d), pn = bjNatural(G.p), dn = bjNatural(G.d);
        let back = 0, res;
        if (pv > 21) res = 'Bust!';
        else if (pn && dn) { back = G.bet; res = 'Both Blackjack'; }
        else if (pn) { back = Math.floor(G.bet * 2.5); res = 'BLACKJACK!'; S.totals.bjNat = (S.totals.bjNat || 0) + 1; }
        else if (dn) res = 'Dealer Blackjack';
        else if (dv > 21) { back = G.bet * 2; res = 'Dealer busts!'; }
        else if (pv > dv) { back = G.bet * 2; res = 'You win!'; }
        else if (pv === dv) { back = G.bet; res = 'Push'; }
        else res = 'Dealer wins';
        G.done = true; G.res = res; G.back = back;
        settle('🃏 Blackjack', G.bet, back, res);
    }
    function bjAct(a) {
        const before = bjSnap(), old = S.cg;
        bjActNow(a);
        const after = S.cg && S.cg.g === 'bj' ? S.cg : null;
        if (!after) return;
        if (after !== old) { before.p = 0; before.d = 0; before.hole = false; before.res = false; }   // a new hand was dealt
        if (after.p.length !== before.p || after.d.length !== before.d || after.done !== before.res) bjAnimate(before);
    }
    function bjActNow(a) {
        const G = S.cg && S.cg.g === 'bj' ? S.cg : null;
        if (a === 'deal' && (!G || G.done)) {
            const bet = takeBet();
            if (!bet) return;
            S.cg = { g: 'bj', bet, deck: G && G.deck && G.deck.length > 60 ? G.deck : shuffle(Array.from({ length: 312 }, (_, i) => i % 52)), p: [], d: [], done: false };
            S.cg.p.push(bjDraw()); S.cg.d.push(bjDraw()); S.cg.p.push(bjDraw()); S.cg.d.push(bjDraw());
            if (bjNatural(S.cg.p) || bjNatural(S.cg.d)) bjFinish(); else save();
            return;
        }
        if (!G || G.done) return;
        if (a === 'hit') { G.p.push(bjDraw()); if (bjValue(G.p) >= 21) bjFinish(); else save(); }
        if (a === 'stand') bjFinish();
        if (a === 'double' && G.p.length === 2 && S.fame >= G.bet) { S.fame -= G.bet; G.bet *= 2; G.doubled = true; G.p.push(bjDraw()); bjFinish(); }
    }
    function bjView() {
        const G = S.cg && S.cg.g === 'bj' ? S.cg : null, v = bjVis || bjSnap(), playing = G && !G.done;
        let html = '<h3>🃏 Blackjack</h3><div class="hero-sub">Get closer to 21 than the dealer without going over. Dealer stands on 17. Win 2× · Blackjack 2.5× · tie = bet back.</div>';
        if (G) {
            const dv = G.d.slice(0, v.d), pv = G.p.slice(0, v.p);
            const dVal = !dv.length ? '' : v.hole ? bjValue(dv) : bjValue([dv[0]]) + ' + ?';
            html += '<div class="cg-table"><div class="cg-hand"><small>Dealer' + (dVal !== '' ? ' · ' + dVal : '') + '</small><div class="cg-cards">' +
                dv.map((c, i) => cardHtml(c, i === 1 && !v.hole, bjBusy && ((bjNew === 'd' && i === dv.length - 1) ? 'deal-in' : (bjNew === 'hole' && i === 1) ? 'flip-in' : ''))).join('') + '</div></div>' +
                '<div class="cg-hand"><div class="cg-cards">' + pv.map((c, i) => cardHtml(c, false, bjBusy && bjNew === 'p' && i === pv.length - 1 ? 'deal-in' : '')).join('') + '</div>' +
                '<small>You · ' + (pv.length ? bjValue(pv) : '') + (G.doubled ? ' · doubled' : '') + ' · bet ' + fmt(G.bet) + ' ★</small></div></div>';
            if (G.done && v.res) html += '<div class="cg-result cg-pop"><b>' + esc(G.res) + '</b>' + netHtml(G.bet, G.back) + '</div>';
        }
        html += betBar(playing || bjBusy);
        if (bjBusy) return html + '<div class="cg-btns"><button type="button" disabled>Dealing…</button></div>';
        html += '<div class="cg-btns">' + (playing
            ? '<button type="button" data-cg="hit">Hit</button><button type="button" data-cg="stand">Stand</button>' + (G.p.length === 2 ? '<button type="button" data-cg="double"' + (S.fame >= G.bet ? '' : ' disabled') + '>Double (' + fmt(G.bet) + ' ★)</button>' : '')
            : '<button type="button" class="cg-go" data-cg="deal">' + (G ? 'Deal again' : 'Deal') + '</button>') + '</div>';
        return html;
    }

    // ---- 🎡 Roulette (European, one zero): place chips on any spots, like a real table ----
    const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
    const REDS = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
    const rlColor = n => n === 0 ? 'green' : REDS.includes(n) ? 'red' : 'black';
    const RL_BETS = { red: ['Red', 2, n => rlColor(n) === 'red'], black: ['Black', 2, n => rlColor(n) === 'black'], even: ['Even', 2, n => n && n % 2 === 0], odd: ['Odd', 2, n => n % 2 === 1],
        low: ['1–18', 2, n => n >= 1 && n <= 18], high: ['19–36', 2, n => n >= 19], d1: ['1st 12', 3, n => n >= 1 && n <= 12], d2: ['2nd 12', 3, n => n >= 13 && n <= 24], d3: ['3rd 12', 3, n => n >= 25],
        c1: ['Column 1', 3, n => n && n % 3 === 1], c2: ['Column 2', 3, n => n && n % 3 === 2], c3: ['Column 3', 3, n => n && n % 3 === 0] };
    const rlBet = k => RL_BETS[k] || [String(+k.slice(1)), 36, n => n === +k.slice(1)];
    const CHIPS = [10, 50, 100, 500, 1000, 5000, 25000];
    let rlChip = 100, rlTable = {}, rlHistory = [];             // rlTable: spot → fame on it; rlHistory: for Undo
    const rlTotal = () => Object.values(rlTable).reduce((a, x) => a + x, 0);
    const chipFmt = x => x >= 1e6 ? (Math.round(x / 1e5) / 10) + 'm' : x >= 1000 ? (Math.round(x / 100) / 10) + 'k' : String(x);
    function rlAct(a, v) {
        if (cgSpin) return;
        if (a === 'chip') { rlChip = +v; return; }
        if (a === 'spot') {
            if (rlTotal() + rlChip > S.fame) { toast('Not enough fame for another ' + fmt(rlChip) + ' chip.'); return; }
            rlTable[v] = (rlTable[v] || 0) + rlChip; rlHistory.push([v, rlChip]); return;
        }
        if (a === 'undo') { const h = rlHistory.pop(); if (h) { rlTable[h[0]] -= h[1]; if (rlTable[h[0]] <= 0) delete rlTable[h[0]]; } return; }
        if (a === 'clear') { rlTable = {}; rlHistory = []; return; }
        if (a === 'double') {
            if (rlTotal() * 2 > S.fame) { toast('Not enough fame to double.'); return; }
            Object.keys(rlTable).forEach(k => { rlHistory.push([k, rlTable[k]]); rlTable[k] *= 2; }); return;
        }
        if (a === 'rebet') {
            const last = S.rlLast && S.rlLast.table;
            if (!last) return;
            const t = Object.values(last).reduce((x, y) => x + y, 0);
            if (t > S.fame) { toast('Not enough fame to repeat that bet (' + fmt(t) + ' ★).'); return; }
            rlTable = Object.assign({}, last); rlHistory = Object.keys(rlTable).map(k => [k, rlTable[k]]); return;
        }
        if (a !== 'spin') return;
        const bet = rlTotal();
        if (bet < MIN_BET) { toast('Place some chips first (min ' + MIN_BET + ' fame).'); return; }
        if (bet > S.fame) { toast('Not enough fame.'); return; }
        S.fame -= bet;
        const n = Math.floor(Math.random() * 37), table = Object.assign({}, rlTable);
        const wins = Object.keys(table).filter(k => rlBet(k)[2](n));
        const back = wins.reduce((x, k) => x + table[k] * rlBet(k)[1], 0);
        S.rlHist = [n].concat(S.rlHist || []).slice(0, 12);
        if (wins.some(k => k[0] === 'n')) S.totals.roulNum = (S.totals.roulNum || 0) + 1;
        settle('🎡 Roulette', bet, back, Object.keys(table).length + ' spot' + (Object.keys(table).length === 1 ? '' : 's') + ', ball on ' + n);
        S.rlLast = { n, bet, back, table, wins }; save();
        rlTable = {}; rlHistory = [];
        cgSpin = true;
        const tile = x => '<div class="reel-tile rl-' + rlColor(x) + '"><b>' + x + '</b></div>';
        const WIN = 32, tiles = [];
        const st = (WHEEL.indexOf(n) - WIN + 37 * 4) % 37;
        for (let k = 0; k < 40; k++) tiles.push(tile(WHEEL[(st + k) % 37]));
        const b = $('idle-modal-body');
        b.innerHTML = '<h3>🎡 Roulette</h3><div class="hero-sub">Bet ' + fmt(bet) + ' ★ on ' + Object.keys(table).length + ' spot' + (Object.keys(table).length === 1 ? '' : 's') + '. No more bets!</div>' +
            '<div class="reel-win"><div class="reel-strip" id="reel-strip">' + tiles.join('') + '</div><div class="reel-mark"></div></div>';
        b.__html = null;
        const strip = $('reel-strip'), W = 84;
        const off = WIN * W + W / 2 - strip.parentNode.clientWidth / 2 + (Math.random() * 40 - 20);
        requestAnimationFrame(() => requestAnimationFrame(() => { strip.style.transform = 'translateX(' + (-off) + 'px)'; }));
        render();
        setTimeout(() => { cgSpin = false; rlFlash = true; render(true); setTimeout(() => { rlFlash = false; }, 1500); }, 4300);
    }
    let rlFlash = false;
    function rlView() {
        const L = S.rlLast, show = L && L.table;                // after a spin: show where the ball landed until new chips go down
        const onTable = rlTotal() ? rlTable : show ? L.table : {};
        const ghost = !rlTotal() && show;
        const spot = (k, label, cls) => {
            const amt = onTable[k], won = ghost && L.wins.includes(k);
            return '<button type="button" class="rl-spot ' + (cls || '') + (won ? ' rl-won' : '') + (ghost && L.n === +k.slice(1) && k[0] === 'n' ? ' rl-hit' : '') + '" data-cg="spot" data-v="' + k + '">' +
                '<span>' + label + '</span>' + (amt ? '<i class="rl-coin' + (ghost ? ' ghost' : '') + '">' + chipFmt(amt) + '</i>' : '') + '</button>';
        };
        let html = '<h3>🎡 Roulette</h3><div class="hero-sub">Pick a chip, then tap any spots, as many as you like. Numbers pay 36× · dozens & columns 3× · red/black, even/odd, 1–18/19–36 pay 2×.</div>';
        if (L && L.table) html += '<div class="cg-result' + (rlFlash ? ' cg-pop' : '') + '"><span class="rl-ball rl-' + rlColor(L.n) + '">' + L.n + '</span><span>' + (L.wins.length ? L.wins.map(k => rlBet(k)[0]).join(', ') + ' won' : 'No winning spots') + '</span>' + netHtml(L.bet, L.back) + '</div>';
        else if (L) html += '<div class="cg-result"><span class="rl-ball rl-' + rlColor(L.n) + '">' + L.n + '</span>' + netHtml(L.bet, L.back) + '</div>';
        if (S.rlHist && S.rlHist.length) html += '<div class="rl-hist">Last: ' + S.rlHist.map(x => '<span class="rl-ball sm rl-' + rlColor(x) + '">' + x + '</span>').join('') + '</div>';
        // the table: 0 on top, then 12 rows of 3, column bets at the bottom
        html += '<div class="rl-table">' + spot('n0', '0', 'rl-green rl-zero');
        for (let r = 0; r < 12; r++) for (let c = 1; c <= 3; c++) { const n = r * 3 + c; html += spot('n' + n, n, 'rl-' + rlColor(n)); }
        html += spot('c1', '2:1', 'rl-out') + spot('c2', '2:1', 'rl-out') + spot('c3', '2:1', 'rl-out') + '</div>';
        html += '<div class="rl-outside">' + ['d1', 'd2', 'd3'].map(k => spot(k, RL_BETS[k][0], 'rl-out')).join('') + '</div>';
        html += '<div class="rl-outside rl-six">' + [['low', '1–18', ''], ['even', 'Even', ''], ['red', '◆', 'rl-red'], ['black', '◆', 'rl-black'], ['odd', 'Odd', ''], ['high', '19–36', '']].map(x => spot(x[0], x[1], 'rl-out ' + x[2])).join('') + '</div>';
        const affordable = CHIPS.filter(c => c <= Math.max(S.fame, 10));
        if (!affordable.includes(rlChip)) rlChip = affordable[affordable.length - 1] || 10;
        html += '<div class="rl-chips">' + CHIPS.map(c => '<button type="button" class="rl-chip c' + c + (c === rlChip ? ' on' : '') + '" data-cg="chip" data-v="' + c + '"' + (c > S.fame ? ' disabled' : '') + '>' + chipFmt(c) + '</button>').join('') + '</div>';
        const tot = rlTotal();
        html += '<div class="rl-bar"><span>On table: <b>' + fmt(tot) + '</b> ★ · you have ' + fmt(S.fame) + ' ★</span>' +
            '<button type="button" data-cg="undo"' + (rlHistory.length ? '' : ' disabled') + '>↶ Undo</button><button type="button" data-cg="clear"' + (tot ? '' : ' disabled') + '>Clear</button>' +
            '<button type="button" data-cg="double"' + (tot && tot * 2 <= S.fame ? '' : ' disabled') + '>×2</button>' +
            (L && L.table && !tot ? '<button type="button" data-cg="rebet">↻ Same bet (' + chipFmt(Object.values(L.table).reduce((x, y) => x + y, 0)) + ')</button>' : '') + '</div>';
        html += '<div class="cg-btns"><button type="button" class="cg-go" data-cg="spin"' + (tot >= MIN_BET ? '' : ' disabled') + '>🎡 Spin' + (tot ? ' (' + fmt(tot) + ' ★)' : '') + '</button></div>';
        return html;
    }

    // ---- 💣 Mines (5×5, white bag = safe, Oryx = mine) ----
    const MINE_OPTS = [1, 3, 5, 10, 15, 20, 24];
    let mineCount = 3, minesFlip = -1, minesFlipT = 0;
    function minesMult(k, m) { let x = 0.97; for (let i = 0; i < k; i++) x *= (25 - i) / (25 - m - i); return Math.floor(x * 100) / 100; }
    function minesAct(a, v) {
        const G = S.cg && S.cg.g === 'mines' ? S.cg : null;
        if (a === 'count' && (!G || G.done)) { mineCount = +v; return; }
        if (a === 'start' && (!G || G.done)) {
            const bet = takeBet();
            if (!bet) return;
            S.cg = { g: 'mines', bet, m: mineCount, mines: shuffle(Array.from({ length: 25 }, (_, i) => i)).slice(0, mineCount), open: [], done: false };
            save();
            return;
        }
        if (!G || G.done) return;
        if (a === 'tile') {
            const t = +v;
            if (G.open.includes(t)) return;
            minesFlip = t; minesFlipT = Date.now();
            if (G.mines.includes(t)) { G.boom = t; G.done = true; G.back = 0; settle('💣 Mines', G.bet, 0, 'hit Oryx after ' + G.open.length + ' bags'); return; }
            G.open.push(t);
            if (G.open.length === 25 - G.m) a = 'cash'; else { save(); return; }
        }
        if (a === 'cash' && G.open.length) {
            if (minesFlip !== G.open[G.open.length - 1]) { minesFlip = -2; minesFlipT = Date.now(); }
            const mult = minesMult(G.open.length, G.m);
            G.done = true; G.back = Math.floor(G.bet * mult); G.mult = mult;
            S.totals.minesBest = Math.max(S.totals.minesBest || 0, mult);
            settle('💣 Mines', G.bet, G.back, 'cashed out at ' + mult + '×');
        }
    }
    function minesTileInPlace(b, G) {
        b.removeAttribute('data-cg'); b.disabled = true;
        b.className = 'mine-t open flip';
        b.innerHTML = '<img src="rotmg sheet/bags/white.png" alt="">';
        const k = G.open.length, mult = minesMult(k, G.m);
        const res = document.querySelector('#idle-modal-body .cg-result');
        if (res) res.innerHTML = '<b>' + k + ' bag' + (k === 1 ? '' : 's') + ' · ' + mult + '×</b><span class="hero-sub">next bag: ' + minesMult(k + 1, G.m) + '× · bet ' + fmt(G.bet) + ' ★</span>';
        const cash = document.querySelector('#idle-modal-body [data-cg="cash"]');
        if (cash) { cash.disabled = false; cash.textContent = '💰 Cash out ' + fmt(Math.floor(G.bet * mult)) + ' ★'; }
        $('idle-modal-body').__html = null;
    }
    function minesView() {
        const G = S.cg && S.cg.g === 'mines' ? S.cg : null, playing = G && !G.done;
        const m = playing ? G.m : mineCount;
        let html = '<h3>💣 Mines</h3><div class="hero-sub">25 tiles, ' + m + ' hide Oryx. Every white bag raises your win. Cash out before you find Oryx!</div>';
        if (G && G.done) html += '<div class="cg-result"><b>' + (G.boom !== undefined ? 'Oryx got you!' : 'Cashed out at ' + G.mult + '×') + '</b>' + netHtml(G.bet, G.back) + '</div>';
        else if (playing) html += '<div class="cg-result"><b>' + G.open.length + ' bag' + (G.open.length === 1 ? '' : 's') + ' · ' + (G.open.length ? minesMult(G.open.length, G.m) : 1) + '×</b><span class="hero-sub">next bag: ' + minesMult(G.open.length + 1, G.m) + '× · bet ' + fmt(G.bet) + ' ★</span></div>';
        html += '<div class="mines-grid">';
        for (let t = 0; t < 25; t++) {
            const open = G && G.open.includes(t), mine = G && G.mines.includes(t), show = G && G.done;
            const inner = open ? '<img src="rotmg sheet/bags/white.png" alt="">' : show && mine ? '<img src="rotmg sheet/mini/otmg.png" alt="">' : show ? '<img class="dim" src="rotmg sheet/bags/white.png" alt="">' : '';
            const fresh = Date.now() - minesFlipT < 900;
            const anim = fresh && t === minesFlip && (open || G.boom === t) ? ' flip' : fresh && show && !open && G.boom !== t ? ' reveal' : '';
            html += '<button type="button" class="mine-t' + (open ? ' open' : '') + (show && mine ? ' mine' + (G.boom === t ? ' boom' : '') : '') + anim + '"' + (anim === ' reveal' ? ' style="animation-delay:' + (250 + t * 25) + 'ms"' : '') +
                (playing && !open ? ' data-cg="tile" data-v="' + t + '"' : ' disabled') + '>' + inner + '</button>';
        }
        html += '</div>';
        if (playing) html += '<div class="cg-btns"><button type="button" class="cg-go" data-cg="cash"' + (G.open.length ? '' : ' disabled') + '>💰 Cash out ' + (G.open.length ? fmt(Math.floor(G.bet * minesMult(G.open.length, G.m))) + ' ★' : '') + '</button></div>';
        else html += '<div class="cg-mines">Oryx count: ' + MINE_OPTS.map(n => '<button type="button" class="cg-chip' + (n === mineCount ? ' on' : '') + '" data-cg="count" data-v="' + n + '">' + n + '</button>').join('') + '</div>' +
            betBar(false) + '<div class="cg-btns"><button type="button" class="cg-go" data-cg="start">💣 Start</button></div>';
        return html;
    }

    // ---- 🗼 Oryx Tower (9 floors; pick a white bag on each floor, dodge Oryx) ----
    const TOWER_ROWS = 9;
    const TOWER_D = [
        { id: 'easy',   name: 'Easy',   cols: 4, safe: 3 },
        { id: 'medium', name: 'Medium', cols: 3, safe: 2 },
        { id: 'hard',   name: 'Hard',   cols: 3, safe: 1 }
    ];
    const DRAGON_IMG = 'rotmg sheet/mini/otmg.png', BAG_IMG = 'rotmg sheet/bags/white.png';
    let towerDiff = 0, towerFx = null;      // towerFx = { row, col, t, kind: 'safe' | 'boom' | 'cash' | 'top' }
    function towerMult(k, d) {
        if (k <= 0) return 1;
        const D = TOWER_D[d];
        return Math.floor(0.97 * Math.pow(D.cols / D.safe, k) * 100) / 100;
    }
    function towerAct(a, v) {
        const G = S.cg && S.cg.g === 'tower' ? S.cg : null;
        if (a === 'diff' && (!G || G.done)) { towerDiff = +v; return; }
        if (a === 'start' && (!G || G.done)) {
            const bet = takeBet();
            if (!bet) return;
            const D = TOWER_D[towerDiff];
            const rows = Array.from({ length: TOWER_ROWS }, () => shuffle(Array.from({ length: D.cols }, (_, i) => i)).slice(0, D.cols - D.safe));
            S.cg = { g: 'tower', bet, d: towerDiff, rows, pick: [], done: false };
            towerFx = { row: -1, t: Date.now(), kind: 'start' };
            save();
            return;
        }
        if (!G || G.done) return;
        if (a === 'random') { a = 'tile'; v = Math.floor(Math.random() * TOWER_D[G.d].cols); }
        if (a === 'tile') {
            const row = G.pick.length, col = +v;
            G.pick.push(col);
            if (G.rows[row].includes(col)) {
                G.done = true; G.boom = row; G.back = 0;
                towerFx = { row, col, t: Date.now(), kind: 'boom' };
                settle('🗼 Oryx Tower', G.bet, 0, 'Oryx on floor ' + (row + 1));
                return;
            }
            towerFx = { row, col, t: Date.now(), kind: 'safe' };
            if (G.pick.length < TOWER_ROWS) { save(); return; }
            a = 'cash';
        }
        if (a === 'cash' && G.pick.length) {
            const mult = towerMult(G.pick.length, G.d);
            G.done = true; G.mult = mult; G.back = Math.floor(G.bet * mult);
            const top = G.pick.length === TOWER_ROWS;
            if (top) S.totals.towerTop = (S.totals.towerTop || 0) + 1;
            S.totals.towerBest = Math.max(S.totals.towerBest || 0, mult);
            if (!top) towerFx = { row: -1, t: Date.now(), kind: 'cash' };
            settle('🗼 Oryx Tower', G.bet, G.back, (top ? 'reached the top' : 'cashed out on floor ' + G.pick.length) + ' at ' + mult + '×');
        }
    }
    function towerView() {
        const G = S.cg && S.cg.g === 'tower' ? S.cg : null, playing = G && !G.done;
        const d = G ? G.d : towerDiff, D = TOWER_D[d];
        const fx = towerFx && Date.now() - towerFx.t < 1500 ? towerFx : null;
        const cur = playing ? G.pick.length : -1;
        let html = '<h3>🗼 Oryx Tower</h3><div class="hero-sub">Each floor has ' + D.cols + ' spots: <b>' + D.safe + ' white bag' + (D.safe > 1 ? 's' : '') + '</b> and <b>' + (D.cols - D.safe) + ' Oryx' + '</b>. Pick a bag to climb. Cash out any time, or reach the top for <b>' + fmt(towerMult(TOWER_ROWS, d)) + '×</b>!</div>';
        if (G && G.done) {
            const top = G.boom === undefined && G.pick.length === TOWER_ROWS;
            html += '<div class="cg-result' + (G.boom !== undefined ? ' tw-lost' : top ? ' tw-top' : '') + '"><b>' + (G.boom !== undefined ? '💀 Oryx got you on floor ' + (G.boom + 1) + '!' : top ? '🏆 You reached the top! ' + G.mult + '×' : 'Cashed out on floor ' + G.pick.length + ' at ' + G.mult + '×') + '</b>' + netHtml(G.bet, G.back) + '</div>';
        } else if (playing) {
            const k = G.pick.length;
            html += '<div class="cg-result"><b>Floor ' + k + ' / ' + TOWER_ROWS + ' · ' + towerMult(k, d) + '×</b><span class="hero-sub">next floor: ' + towerMult(k + 1, d) + '× · bet ' + fmt(G.bet) + ' ★</span></div>';
        }
        html += '<div class="tw-tower tw-c' + D.cols + (fx && fx.kind === 'boom' ? ' tw-shake' : '') + (G && G.done && G.boom === undefined && G.pick.length === TOWER_ROWS ? ' tw-won' : '') + '">' +
            '<div class="tw-roof"><img src="' + esc(DRAGON_IMG) + '" alt=""' + (G && G.boom !== undefined ? ' class="tw-awake"' : '') + '></div>';
        for (let r = TOWER_ROWS - 1; r >= 0; r--) {
            const picked = G && r < G.pick.length ? G.pick[r] : -1;
            const isCur = r === cur, passed = G && r < G.pick.length, show = G && G.done;
            const cls = isCur ? ' cur' : passed ? (G.boom === r ? ' lost' : ' done') : '';
            html += '<div class="tw-row' + cls + (isCur && fx && fx.row === r - 1 ? ' tw-rise' : '') + '"><span class="tw-mult">' + towerMult(r + 1, d) + '×</span><div class="tw-tiles">';
            for (let c = 0; c < D.cols; c++) {
                const dragon = G && G.rows[r].includes(c);
                const mine = picked === c;
                const fresh = fx && fx.row === r && fx.col === c;
                let inner = '', tcls = 'tw-t';
                if (mine) { inner = '<img src="' + esc(dragon ? DRAGON_IMG : BAG_IMG) + '" alt="">'; tcls += dragon ? ' boom' : ' open'; if (fresh) tcls += ' flip'; }
                else if (show) { inner = '<img class="dim" src="' + esc(dragon ? DRAGON_IMG : BAG_IMG) + '" alt="">'; tcls += ' shown' + (dragon ? ' drg' : ''); }
                const delay = show && !mine && fx ? ' style="animation-delay:' + (350 + (TOWER_ROWS - 1 - r) * 60 + c * 25) + 'ms"' : '';
                if (show && !mine && fx) tcls += ' reveal';
                html += '<button type="button" class="' + tcls + '"' + delay + (isCur ? ' data-cg="tile" data-v="' + c + '"' : ' disabled') + '>' + inner + '</button>';
            }
            html += '</div></div>';
        }
        html += '</div>';
        if (playing) {
            const k = G.pick.length;
            html += '<div class="cg-btns"><button type="button" data-cg="random">🎲 Random</button><button type="button" class="cg-go" data-cg="cash"' + (k ? '' : ' disabled') + '>💰 Cash out' + (k ? ' ' + fmt(Math.floor(G.bet * towerMult(k, d))) + ' ★' : '') + '</button></div>';
        } else {
            html += '<div class="cg-mines">Difficulty: ' + TOWER_D.map((x, i) => '<button type="button" class="cg-chip' + (i === towerDiff ? ' on' : '') + '" data-cg="diff" data-v="' + i + '">' + x.name + ' <small>' + x.safe + '/' + x.cols + '</small></button>').join('') + '</div>' +
                betBar(false) + '<div class="cg-btns"><button type="button" class="cg-go" data-cg="start">🗼 Start climbing</button></div>';
        }
        return html;
    }

    // ---------- Tinkerer (daily quests) ----------
    const dayKey = (t) => { const d = new Date(t || Date.now()); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
    function seeded(str) {                  // same quests all day, new ones tomorrow
        let h = 2166136261;
        for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
        return () => { h += 0x6D2B79F5; let t = h; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    }
    function tinkerToday() {
        const day = dayKey();
        if (S.tinker && S.tinker.day === day) return S.tinker;
        const rnd = seeded('tinker' + day);
        const kinds = Object.keys(KIND_LABEL).concat(['ring', 'ring']);
        S.tinker = { day, quests: TINKER.map(t => ({ kind: kinds[Math.floor(rnd() * kinds.length)], n: t.n, r: t.r, fame: t.fame, bonus: t.bonus, done: false })), bonusTaken: false };
        return S.tinker;
    }
    const questFits = (q, o) => o.slot && o.tier !== 'shiny' && o.r >= q.r && (q.kind === 'ring' ? o.slot === 'ring' : o.kind === q.kind);
    function questPick(q) {                 // spare copies first, then the weakest
        const list = [];
        owned().filter(o => questFits(q, o)).sort((a, b) => (b.n >= 2) - (a.n >= 2) || a.r - b.r || a.power - b.power || a.name.localeCompare(b.name))
            .forEach(o => { for (let i = 0; i < o.n; i++) list.push(o.key); });
        return list.slice(0, q.n);
    }
    const kindName = q => q.kind === 'ring' ? 'Ring' : KIND_LABEL[q.kind];
    function bonusText(b) { return b === 'pots' ? '+ 2 potions' : b === 'gpots' ? '+ 2 Greater potions' : '+ a pet egg'; }
    function renderQuests() {
        const el = $('tab-quests');
        const T = tinkerToday();
        const mid = new Date(); mid.setHours(24, 0, 0, 0);
        let html = '<div class="casino-head">🛠 <b>The Tinkerer</b><div class="hero-sub">Bring me items, get rewards! New quests in ' + timeLeft(mid - Date.now()) + '. Shinies are never taken.</div></div><div class="shop-list">';
        T.quests.forEach((q, i) => {
            const have = owned().filter(o => questFits(q, o)).reduce((a, o) => a + o.n, 0);
            html += '<div class="shop-row' + (q.done ? ' quest-done' : '') + '"><div><b>Bring ' + q.n + ' ' + RAR[q.r].name + '+ ' + esc(kindName(q)) + (q.n > 1 ? 's' : '') + '</b>' +
                '<div class="hero-sub">Reward: <b>' + fmt(q.fame) + ' ★</b> ' + bonusText(q.bonus) + ' · you have ' + have + '</div></div>' +
                (q.done ? '<span class="active-tag">✓ Done</span>' : '<button type="button" data-act="quest" data-q="' + i + '"' + (have >= q.n ? '' : ' disabled') + '>Turn in</button>') + '</div>';
        });
        const all = T.quests.every(q => q.done);
        html += '<div class="shop-row"><div><b>🎁 All 3 done</b><div class="hero-sub">Finish every quest today for a free Oryx Box (open it in the Casino).</div></div>' +
            (T.bonusTaken ? '<span class="active-tag">✓ Got it</span>' : '<span class="hero-sub">' + T.quests.filter(q => q.done).length + '/3</span>') + '</div></div>';
        html += '<div class="idle-stats">' + [['Quests done', fmt(S.totals.quests)], ['Free boxes', fmt(S.freeBoxes)]].map(x => '<div><small>' + x[0] + '</small><b>' + x[1] + '</b></div>').join('') + '</div>';
        el.innerHTML = html;
    }
    function turnIn(i) {
        const T = tinkerToday(), q = T.quests[i];
        if (!q || q.done) return;
        const pick = questPick(q);
        if (pick.length < q.n) return;
        if (!confirm('Give the Tinkerer:\n' + pick.map(k => '• ' + RAR[item(k).r].name + ' ' + item(k).name).join('\n') + '\n\nYou get ' + fmt(q.fame) + ' fame ' + bonusText(q.bonus) + '.')) return;
        pick.forEach(k => useItem(k));
        q.done = true;
        S.fame += q.fame;
        S.fameEarned += q.fame;
        S.totals.quests++;
        if (q.bonus === 'egg') { if (S.pets.length < S.yard) newPet(); else S.freeBoxes++; }
        else for (let k = 0; k < 2; k++) { const st = STATS[Math.floor(Math.random() * 8)][0]; const key = (q.bonus === 'gpots' ? 'gpot:' : 'pot:') + st; S.potFound[key] = (S.potFound[key] || 0) + 1; }
        if (T.quests.every(x => x.done) && !T.bonusTaken) { T.bonusTaken = true; S.freeBoxes++; toast('🛠 All quests done! Free Oryx Box in the Casino 🎁'); }
        else toast('🛠 Quest done! +' + fmt(q.fame) + ' fame ' + bonusText(q.bonus) + (q.bonus === 'egg' && S.pets.length >= S.yard ? ' (pet yard full → free box instead)' : ''));
        logEv('🛠 Tinkerer quest done: +' + fmt(q.fame) + ' fame.');
        countCache = null;
    }
    $('tab-quests').addEventListener('click', e => {
        const b = e.target.closest('button[data-act="quest"]');
        if (!b) return;
        turnIn(+b.dataset.q);
        save();
        render();
    });

    // ---------- wardrobe (character skins) ----------
    let wardLockedOpen = false;
    function openWardrobe(h) {
        wardLockedOpen = false;
        modalOpen = () => {
            if (!S.heroes.includes(h)) { closeModal(); return; }
            const c = h.cls.toLowerCase(), all = SKINS[c] || [], mine = all.filter(n => S.skins.includes(c + '/' + n));
            const tile = (src, name, val, on, locked) => '<button type="button" class="skin-tile' + (on ? ' on' : '') + (locked ? ' locked' : '') + '"' + (locked ? ' disabled' : ' data-skin="' + esc(val) + '"') + ' title="' + esc(name) + '"><img src="' + esc(src) + '" alt="" loading="lazy"><small>' + esc(name) + '</small></button>';
            const set = fullSetName(h);
            let html = '<h3>👕 ' + esc(h.cls) + ' wardrobe</h3><div class="hero-sub">' + mine.length + ' / ' + all.length + ' ' + esc(h.cls) + ' skins unlocked. New skins come from Mystery Boxes in the Casino.' +
                (set ? ' <b>Full ' + esc(set) + ' equipped: the set skin is showing.</b>' : ' A full ST set shows its set skin.') + '</div>' +
                '<div class="skin-pick">' + tile(classSprite(h.cls), 'Classic', '', !h.skin, false) + mine.map(n => tile(skinPath(h.cls, n), n, n, h.skin === n, false)).join('') + '</div>';
            const locked = all.filter(n => !S.skins.includes(c + '/' + n));
            if (locked.length) html += '<details class="gear-guide" id="ward-locked"' + (wardLockedOpen ? ' open' : '') + '><summary>🔒 Not unlocked yet (' + locked.length + ')</summary><div class="skin-pick">' + locked.map(n => tile(skinPath(h.cls, n), n, n, false, true)).join('') + '</div></details>';
            setBody(html);
            const dl = $('ward-locked');
            if (dl) dl.ontoggle = () => { wardLockedOpen = dl.open; };
            $('idle-modal-body').onclick = e => {
                const b = e.target.closest('[data-skin]');
                if (!b) return;
                h.skin = b.dataset.skin || null;
                save(); render(); modalOpen();
            };
        };
        $('idle-modal').hidden = false;
        modalOpen();
    }
    function randomSkin() {                  // a random skin of any class (unowned ones first)
        const all = [];
        Object.keys(SKINS).forEach(c => SKINS[c].forEach(n => all.push(c + '/' + n)));
        const fresh = all.filter(k => !S.skins.includes(k));
        const pool = fresh.length ? fresh : all;
        return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
    }

    // ---------- gear modal ----------
    function openSlot(h, sl) {
        modalOpen = () => {
            if (!S.heroes.includes(h)) { closeModal(); return; }
            const g = h.gear[sl];
            const cur = g && item(g.key);
            let html = '<h3>' + esc(h.cls) + ' · ' + SLOT_LABEL[sl] + '</h3>';
            if (cur) {
                const lvl = g.ench || 0;
                const max = RAR[cur.r].maxEnch;
                html += '<div class="vault-row">' + itemImg(cur) + '<div class="vault-name"><span' + nameCls(cur) + '>' + esc(cur.name) + '</span> ' + slotBoxes(cur, lvl) +
                    '<div class="hero-sub">' + tierChip(cur) + rarChip(cur) + ' power ' + (cur.power + lvl * ENCH_POWER) + ' · ' + (max ? lvl + '/' + max + ' enchant slots' : 'Common: no enchant slots') + '</div></div>' +
                    '<div class="vault-btns">' + (lvl < max ? '<button type="button" data-act="enchant"' + (S.fame >= ENCHANT_COST[lvl] ? '' : ' disabled') + '>Enchant slot ' + (lvl + 1) + ' (' + fmt(ENCHANT_COST[lvl]) + ' ★)</button>' : (max ? '<span class="active-tag">All slots filled</span>' : '')) +
                    (!h.run ? '<button type="button" data-act="unequip">Unequip</button>' : '') + '</div></div>' +
                    (lvl && !h.run ? '<div class="hero-sub">Unequipping keeps the item but the enchant is lost.</div>' : '');
            }
            if (h.run) {
                html += '<div class="hero-sub">Gear can\'t be changed during a run.</div>';
            } else {
                const opts = owned().filter(o => o.slot === sl && fits(o, h.cls)).sort((a, b) => b.power - a.power || b.r - a.r || a.name.localeCompare(b.name));
                const need = sl === 'ring' ? 'any ring' : (CLASS_GEAR[h.cls][SLOT_IDX[sl]] ? KIND_LABEL[CLASS_GEAR[h.cls][SLOT_IDX[sl]]] : 'its own ' + SLOT_LABEL[sl].toLowerCase());
                html += '<div class="modal-sub">' + esc(h.cls) + ' uses: <b>' + esc(need) + '</b>. ' + (opts.length ? 'Equip from your vault:' : 'Nothing that fits in your vault.') + '</div>' +
                    '<div class="vault-list modal-list">' + opts.slice(0, 200).map(o => {
                        const match = o.tier === 'st' && o.cls === h.cls.toLowerCase();
                        return '<div class="vault-row">' + itemImg(o) + '<div class="vault-name"><span' + nameCls(o) + '>' + esc(o.name) + '</span> <small>×' + o.n + '</small><div class="hero-sub">' + tierChip(o) + rarChip(o) + ' power ' + o.power + (match ? ' <b class="match">+2 class</b>' : '') + '</div></div>' +
                            '<div class="vault-btns"><button type="button" data-act="equip" data-key="' + esc(o.key) + '">Equip</button></div></div>';
                    }).join('') + '</div>';
            }
            $('idle-modal-body').innerHTML = html;
            $('idle-modal-body').onclick = e => {
                const b = e.target.closest('button');
                if (!b) return;
                const act = b.dataset.act;
                if (act === 'equip') {
                    if (h.run || countOf(b.dataset.key) <= 0 || !fits(item(b.dataset.key), h.cls)) return;
                    if (h.gear[sl]) returnItem(h.gear[sl].key);
                    useItem(b.dataset.key);
                    h.gear[sl] = { key: b.dataset.key, ench: 0 };
                } else if (act === 'unequip') {
                    if (h.run || !h.gear[sl]) return;
                    returnItem(h.gear[sl].key);
                    delete h.gear[sl];
                } else if (act === 'enchant') {
                    const it = item(h.gear[sl].key);
                    const lvl = h.gear[sl].ench || 0;
                    if (lvl >= RAR[it.r].maxEnch || S.fame < ENCHANT_COST[lvl]) return;
                    S.fame -= ENCHANT_COST[lvl];
                    h.gear[sl].ench = lvl + 1;
                    S.totals.enchants++;
                    if (lvl + 1 === 4) S.totals.ench5++;
                    toast('✨ Enchant slot ' + (lvl + 1) + ' filled! +' + ENCH_POWER + ' power');
                }
                save();
                render();
            };
        };
        $('idle-modal').hidden = false;
        modalOpen();
    }
    function closeModal() { modalOpen = null; $('idle-modal').hidden = true; }
    function setBody(html) {                 // re-render the open window only when something changed (keeps open lists, animations, scroll)
        const b = $('idle-modal-body');
        if (b.__html === html && b.__first === b.firstChild) return;
        b.innerHTML = html;
        b.__html = html; b.__first = b.firstChild;
    }

    // ---------- events ----------
    function heroOf(el) { const c = el.closest('[data-hero]'); return c && S.heroes.find(h => h.id === +c.dataset.hero); }
    $('tab-heroes').addEventListener('click', e => {
        const b = e.target.closest('[data-act]');
        if (!b || b.tagName === 'SELECT' || b.tagName === 'INPUT') return;
        const act = b.dataset.act;
        if (act === 'raid') { openRaid(); return; }
        if (act === 'notify') { askNotify(); return; }
        if (act === 'new') { if (S.heroes.length < S.slots) newHero(b.dataset.cls); }
        else {
            const h = heroOf(b);
            if (!h) return;
            if (act === 'run') { h.repeatLeft = +(h.repeatMode || 0) || 0; startRun(h); }
            else if (act === 'autoeq') { const n = autoEquip(h); toast(n ? '⚡ Equipped ' + n + ' item' + (n > 1 ? 's' : '') + '. Tap a slot to change it.' : 'Nothing in your vault fits the empty slots.'); }
            else if (act === 'drink') { const n = drinkAll(h); toast(n ? '🧪 Drank ' + n + ' potions' : 'No potions for the stats that are left. Run dungeons or open blue bags!'); }
            else if (act === 'stop') { if (h.run && h.run.raid) { toast('You can\'t leave a raid!'); return; } if (h.run && h.run.paid) Object.keys(h.run.paid).forEach(k => { S.keys[k] = keyCount(k) + h.run.paid[k]; }); h.run = null; toast('Run stopped. No fame for unfinished runs.'); }
            else if (act === 'kill') {
                if (!confirm('Kill your ' + h.cls + '?\nYou get its fame (with bonuses), but all equipped items are lost.')) return;
                die(h, 'Killed by you', false);
            } else if (act === 'slot') { openSlot(h, b.dataset.slot); return; }
            else if (act === 'wardrobe') { openWardrobe(h); return; }
        }
        save();
        render();
    });
    $('tab-heroes').addEventListener('change', e => {
        const h = heroOf(e.target);
        if (!h) return;
        if (e.target.dataset.act === 'dungeon') h.dungeon = e.target.value;
        if (e.target.dataset.act === 'mods') h.mods = e.target.checked;
        if (e.target.dataset.act === 'repeatMode') {
            h.repeatMode = e.target.value;
            if (/^\d+$/.test(h.repeatMode)) h.repeatLeft = +h.repeatMode;      // counts the run that is going now
        }
        save();
        render();
    });
    $('tab-vault').addEventListener('click', e => {
        const gb = e.target.closest('[data-act="gift-send"],[data-act="gift-get"]');
        if (gb) { if (gb.dataset.act === 'gift-send') openGiftSend(); else openGiftGet(); return; }
        const f = e.target.closest('[data-filter]');
        if (f) { vaultFilter = f.dataset.filter; renderVault(); return; }
        const rf = e.target.closest('[data-rar]');
        if (rf) { rarFilter = +rf.dataset.rar; renderVault(); return; }
        const b = e.target.closest('button[data-act]');
        if (!b) return;
        const act = b.dataset.act;
        const pet = S.pets.find(p => p.id === S.activePet);
        if (act === 'sell-dupes') {
            const dup = dupeList();
            const n = dup.reduce((a, o) => a + o.dn, 0);
            const fame = dup.reduce((a, o) => a + o.dn * o.sell, 0);
            if (!n || !confirm('Sell ' + fmt(n) + ' duplicate items for ' + fmt(fame) + ' fame?\nYou keep your best copy of each item, and all Legendary / Divine items.')) return;
            dup.forEach(o => useItem(o.key, o.dn));
            S.fame += fame; S.totals.sold += n;
            toast('Sold ' + fmt(n) + ' items for ' + fmt(fame) + ' fame');
        } else if (act === 'sell-common') {
            const com = owned().filter(o => o.r === 0);
            const n = com.reduce((a, o) => a + o.n, 0);
            const fame = com.reduce((a, o) => a + o.n * o.sell, 0);
            if (!n || !confirm('Sell ALL ' + fmt(n) + ' Common items for ' + fmt(fame) + ' fame?\nThey disappear from your Bag Sim collection too. Grind them back with better rarity!')) return;
            com.forEach(o => useItem(o.key, o.n));
            S.fame += fame; S.totals.sold += n;
            toast('Sold ' + fmt(n) + ' items for ' + fmt(fame) + ' fame');
        } else if (act === 'feed-dupes') {
            if (!pet) return;
            let n = 0;
            dupeList().sort((a, b) => b.food - a.food).forEach(o => { n += feedPet(pet, o.key, o.dn); countCache = null; });
            toast(n ? 'Fed ' + fmt(n) + ' items to ' + pet.name : (pet.level >= rarityOf(pet).max ? pet.name + ' is max level, fuse it!' : 'Not enough fame to feed'));
        } else {
            const key = b.closest('[data-key]').dataset.key;
            const it = item(key);
            if (act === 'sell') {
                if (countOf(key) > 0 && (it.r < 3 || confirm('Sell this ' + RAR[it.r].name + ' ' + it.name + ' for ' + fmt(it.sell) + ' fame?'))) { useItem(key); S.fame += it.sell; S.totals.sold++; }
            }
            if (act === 'feed' && pet) {
                const n = feedPet(pet, key, 1);
                if (!n) toast(pet.level >= rarityOf(pet).max ? pet.name + ' is max level, fuse it!' : 'Not enough fame to feed');
            }
        }
        save();
        render();
    });
    $('tab-pet').addEventListener('click', e => {
        const b = e.target.closest('button[data-act]');
        if (!b) return;
        const act = b.dataset.act;
        if (act === 'egg') {
            if (S.fame < EGG_COST || S.pets.length >= S.yard) return;
            S.fame -= EGG_COST;
            const p = newPet(null, null, b.dataset.fam);
            toast('🥚 Hatched ' + p.name + '!');
        } else if (act === 'feed-all') {
            const order = S.pets.slice().sort((a, b) => (b.id === S.activePet) - (a.id === S.activePet) || petRarIndex(b) - petRarIndex(a));
            let n = 0, got = 0;
            order.forEach(p => { const k = feedDupesTo(p); if (k) { n += k; got++; } });
            toast(n ? 'Fed ' + fmt(n) + ' items to ' + got + ' pet' + (got > 1 ? 's' : '') : 'Nothing to feed (no duplicates, pets max level, or not enough fame)');
        } else {
            const p = S.pets.find(x => x.id === +b.closest('[data-pet]').dataset.pet);
            if (!p) return;
            if (act === 'activate') S.activePet = p.id;
            else if (act === 'pet-feed') {
                const lv = p.level;
                const n = feedDupesTo(p);
                toast(n ? 'Fed ' + fmt(n) + ' items to ' + p.name + (p.level > lv ? ' · Lv ' + lv + ' → ' + p.level : '') + (p.level >= rarityOf(p).max ? ' · MAX!' : '') : (p.level >= rarityOf(p).max ? p.name + ' is max level, fuse it!' : 'Nothing to feed (no duplicates or not enough fame)'));
            }
            else if (act === 'release') {
                if (!confirm('Release ' + p.name + '? It is gone forever.')) return;
                S.pets = S.pets.filter(x => x !== p);
                if (S.activePet === p.id) S.activePet = S.pets[0] ? S.pets[0].id : null;
            } else if (act === 'fuse') {
                const o = S.pets.find(x => x.id === +b.dataset.with);
                const r = rarityOf(p);
                const next = PET_RAR[petRarIndex(p) + 1];
                if (!o || !next || S.fame < next.fuse) { toast('Not enough fame to fuse'); return; }
                if (!confirm('Fuse ' + p.name + ' + ' + o.name + ' into a ' + next.name + ' pet for ' + fmt(next.fuse) + ' fame?\n' + p.name + ' keeps its look and abilities.')) return;
                S.fame -= next.fuse;
                S.pets = S.pets.filter(x => x !== p && x !== o);
                const np = newPet(next.id, r.max);
                np.name = p.name; np.skin = p.skin; np.abil = p.abil;
                S.activePet = np.id;
                S.totals.fused++;
                logEv('✨ Fused into a ' + next.name + ' ' + np.name + '!');
                toast('✨ ' + next.name + ' ' + np.name + '!');
            }
        }
        save();
        render();
    });
    function openForge() {
        modalOpen = () => {
            const opts = owned().filter(o => o.r < 4 && o.slot).sort((a, b) => b.r - a.r || b.power - a.power || a.name.localeCompare(b.name));
            $('idle-modal-body').innerHTML = '<h3>⚒ Oryx\'s Forge</h3><div class="hero-sub">Pick an item to upgrade its rarity. You have <b>' + fmt(S.fame) + '</b> fame.</div>' +
                '<div class="vault-list modal-list">' + opts.slice(0, 200).map(o => {
                    const cost = FORGE_COST[o.r];
                    return '<div class="vault-row">' + itemImg(o) + '<div class="vault-name"><span' + nameCls(o) + '>' + esc(o.name) + '</span> <small>×' + o.n + '</small><div class="hero-sub">' + tierChip(o) + rarChip(o) + ' → <span class="rname-' + (o.r + 1) + '">' + RAR[o.r + 1].name + '</span></div></div>' +
                        '<div class="vault-btns"><button type="button" data-act="up" data-key="' + esc(o.key) + '"' + (S.fame >= cost ? '' : ' disabled') + '>' + fmt(cost) + ' ★</button></div></div>';
                }).join('') + '</div>';
            $('idle-modal-body').onclick = e => {
                const b = e.target.closest('button[data-act="up"]');
                if (!b) return;
                const it = item(b.dataset.key);
                const cost = FORGE_COST[it.r];
                if (!it || it.r >= 4 || S.fame < cost || countOf(it.key) <= 0) return;
                S.fame -= cost;
                useItem(it.key);
                const nk = it.base + '#' + (it.r + 1);
                S.found[nk] = (S.found[nk] || 0) + 1;
                countCache = null;
                S.totals.forged++;
                logEv('⚒ Forged ' + it.name + ' into ' + RAR[it.r + 1].name + '!');
                toast('⚒ ' + it.name + ' is now ' + RAR[it.r + 1].name + '!');
                save();
                render();
            };
        };
        $('idle-modal').hidden = false;
        modalOpen();
    }
    function openChest(c) {
        if (S.fame < c.cost) return;
        const pool = [];
        sections.forEach(d => { if (tierUnlocked(tierOf(d))) d.items.forEach(w => { if (catalog.has(w.name) && catalog.get(w.name).slot) pool.push(w.name); }); });
        if (!pool.length) return;
        if (!confirm('Open a ' + c.name + ' for ' + fmt(c.cost) + ' fame?')) return;
        S.fame -= c.cost;
        const base = pool[Math.floor(Math.random() * pool.length)];
        const key = base + '#' + c.r;
        S.found[key] = (S.found[key] || 0) + 1;
        countCache = null;
        S.totals.chests++;
        logEv('🎁 ' + c.name + ': ' + RAR[c.r].name + ' ' + base + '!');
        $('idle-modal-body').innerHTML = '<div class="chest-reveal"><h3>' + c.name + '</h3>' + itemImg(item(key)) + '<p><span class="rname-' + c.r + '">' + RAR[c.r].name + ' ' + esc(base) + '</span></p></div>';
        $('idle-modal-body').onclick = null;
        modalOpen = null;
        $('idle-modal').hidden = false;
    }
    $('tab-shop').addEventListener('click', e => {
        const b = e.target.closest('button[data-act]');
        if (!b) return;
        if (b.dataset.act === 'forge') { openForge(); return; }
        if (b.dataset.act === 'chest') { openChest(CHEST.find(c => c.id === b.dataset.chest)); save(); render(); return; }
        const buy = (cost, fn) => { if (S.fame >= cost) { S.fame -= cost; fn(); toast('Bought!'); } };
        const act = b.dataset.act;
        if (act === 'buy-slot' && S.slots - (S.vipSlots || 0) < SLOT_COST.length) buy(SLOT_COST[S.slots - (S.vipSlots || 0)], () => S.slots++);
        if (act === 'buy-yard' && S.yard < YARD_COST.length) buy(YARD_COST[S.yard], () => S.yard++);
        if (act === 'buy-egg') { if (S.pets.length >= S.yard) { toast('Pet yard full'); return; } buy(EGG_COST, () => { const p = newPet(); toast('🥚 Hatched ' + p.name + '!'); }); }
        if (act === 'buy-speed' && S.up.speed < SPEED_COST.length) buy(SPEED_COST[S.up.speed], () => S.up.speed++);
        if (act === 'buy-luck' && S.up.luck < LUCK_COST.length) buy(LUCK_COST[S.up.luck], () => S.up.luck++);
        save();
        render();
    });
    $('idle-tabs').addEventListener('click', e => {
        const b = e.target.closest('button[data-tab]');
        if (!b) return;
        tab = b.dataset.tab;
        document.querySelectorAll('#idle-tabs button').forEach(x => x.classList.toggle('active', x === b));
        document.querySelectorAll('.idle-tab').forEach(s => { s.hidden = s.id !== 'tab-' + tab; });
        render();
    });
    $('idle-modal-x').addEventListener('click', closeModal);
    $('idle-modal').addEventListener('click', e => { if (e.target.id === 'idle-modal') closeModal(); });

    (function keepSameHtml() {
        const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
        document.querySelectorAll('.idle-tab, #idle-modal-body').forEach(el => {
            Object.defineProperty(el, 'innerHTML', {
                configurable: true,
                get() { return desc.get.call(this); },
                set(v) {
                    if (v === this.__html && this.__first === this.firstChild && this.firstChild) return;
                    desc.set.call(this, v); this.__html = v; this.__first = this.firstChild;
                }
            });
        });
    })();
    function vipGift() {
        if (!S || !isVipNow()) return;
        const d = new Date(), m = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
        if (S.vipGiftMonth === m) return;
        S.vipGiftMonth = m;
        const got = [];
        S.fame += 20000; got.push('<div class="gb-win-txt">+20,000 ★</div>');
        let slotTxt = '';
        if (!S.vipSlots) { S.vipSlots = VIP_SLOTS; S.slots += VIP_SLOTS; slotTxt = '<p>🧙 <b>+' + VIP_SLOTS + ' character slots</b> (now ' + S.slots + ')</p>'; }
        const sp = shinyPool(), wp = whitePool(), keys = [];
        if (sp.length) { const base = sp[Math.floor(Math.random() * sp.length)]; keys.push(base + '#' + rollRarity(minRarity(base))); }
        for (let i = 0; i < 3 && wp.length; i++) keys.push(wp[Math.floor(Math.random() * wp.length)] + '#4');
        keys.forEach(k => { S.found[k] = (S.found[k] || 0) + 1; });
        countCache = null;
        logEv('⭐ VIP gift: 20,000 fame' + (slotTxt ? ', +' + VIP_SLOTS + ' slots' : '') + ', ' + keys.length + ' items.');
        save();
        modalOpen = null;
        $('idle-modal-body').onclick = null;
        $('idle-modal-body').innerHTML = '<div class="chest-reveal"><h3>⭐ Thank you for supporting!</h3><div class="hero-sub">Your VIP gift for this month:</div>' + got.join('') + slotTxt +
            '<div class="trade-in">' + keys.map(k => itemImg(item(k))).join('') + '</div><p>' + keys.map(k => { const it = item(k); return '<span' + nameCls(it) + '>' + esc(it.name) + '</span>'; }).join(' · ') + '</p>' +
            '<p class="hero-sub">A new gift waits every month you are VIP.</p></div>';
        $('idle-modal').hidden = false;
        render(true);
    }
    // live timers: progress bars every second, finish runs when time is up
    let lastEv = null;
    setInterval(() => {
        if (!S) return;
        if (syncSimSpent()) { save(); render(); }
        const ev = eventAt(Date.now());
        const evId = ev ? ev.id + ev.start : null;
        if (evId !== lastEv) {                                  // an Oryx event started or ended
            if (ev && lastEv !== null) toast(ev.icon + ' Oryx event: ' + ev.name + '!');
            lastEv = evId;
            render();
        }
        if (tick()) { save(); render(); return; }
        if (pendingRender && !uiBusy()) render();
        if (S.vipGiftMonth !== undefined || isVipNow()) vipGift();
        document.querySelectorAll('.run-fill[data-end]').forEach(f => {
            const st = +f.dataset.start, en = +f.dataset.end;
            f.style.width = Math.min(100, (Date.now() - st) / (en - st) * 100) + '%';
        });
        document.querySelectorAll('.run-left[data-end], .ev-left[data-end]').forEach(s => { s.textContent = timeLeft(+s.dataset.end - Date.now()); });
    }, 1000);
    // another tab (Bag Sim) may have added items
    window.addEventListener('storage', e => { if (e.key === SIM_KEY && S) render(); });
    window.addEventListener('beforeunload', () => { if (S) save(); });

    // ---------- go ----------
    Promise.all([
        window.loadTrackerData('script_wb.js'),
        window.loadTrackerData('script_s.js').catch(() => []),
        window.loadTrackerData('script.js').catch(() => [])
    ]).then(([wb, sh, st]) => {
        sections = wb.filter(s => s.items && s.items.length).concat(EXTRA_DUNGEONS).sort((a, b) => (a.graves || 1) - (b.graves || 1));
        sections.forEach(s => { s.graves = s.graves || 1; dungeonByName.set(s.dungeon, s); });
        sections.forEach(s => s.items.forEach(it => {
            if (catalog.has(it.name)) return;
            const tier = it.difficulty === 'easy' ? 'cyan' : 'white';
            catalog.set(it.name, { key: it.name, name: it.name, img: it.img, slot: SLOT_FIX[it.name] === 'none' ? null : (SLOT_FIX[it.name] || (SLOTS.includes(it.type) ? it.type : null)), tier, kind: EQUIP_TYPES[it.name] || null,
                power: TIERS[tier].power + (DIFF_BONUS[it.difficulty] || 0), sell: TIERS[tier].sell + (DIFF_SELL[it.difficulty] || 0), food: TIERS[tier].food + (DIFF_BONUS[it.difficulty] || 0) * 20 });
        }));
        sh.forEach(s => s.items.forEach(it => {
            const base = catalog.get(it.name);
            if (!base || catalog.has(it.name + ' (Shiny)')) return;
            catalog.set(it.name + ' (Shiny)', { key: it.name + ' (Shiny)', name: it.name + ' (Shiny)', img: it.img, slot: base.slot, kind: base.kind, tier: 'shiny',
                power: base.power + 2, sell: TIERS.shiny.sell, food: TIERS.shiny.food });
        }));
        st.forEach(set => set.items.forEach(it => {
            const key = 'st:' + it.name;
            if (catalog.has(key)) return;
            const stCls = CLASSES.find(c => c.toLowerCase() === (it.class || '').toLowerCase());
            catalog.set(key, { key, name: it.name, img: it.img, slot: SLOTS.includes(it.type) ? it.type : null, tier: 'st', cls: (it.class || '').toLowerCase(), set: set.dungeon,
                kind: stCls && SLOT_IDX[it.type] !== undefined ? CLASS_GEAR[stCls][SLOT_IDX[it.type]] : null,
                power: TIERS.st.power, sell: TIERS.st.sell, food: TIERS.st.food });
        }));

        S = load();
        syncSimSpent();                                               // Loot Boosts bought in Bag Sim
        S.heroes.forEach(h => SLOTS.forEach(sl => {                    // gear a class can't use goes back to the vault
            const g = h.gear[sl];
            const it = g && item(g.key);
            if (it && (it.slot !== sl || !fits(it, h.cls))) { returnItem(g.key); delete h.gear[sl]; }
        }));
        if (!S.pets.length && !S.totals.runs) newPet();          // everyone starts with a small pet
        // catch up on runs that finished while you were away
        const away = Date.now() - (S.lastSeen || Date.now());
        const sum = { runs: 0, fame: 0, deaths: [], finds: [], pots: 0 };
        tick(Math.min(Date.now(), (S.lastSeen || Date.now()) + OFFLINE_CAP), sum);
        S.heroes.forEach(h => { if (h.run && h.run.end < Date.now() - 1000) startRun(h); });   // past the 12h cap: restart now
        render();
        save();
        if (away > MIN && (sum.runs || sum.deaths.length)) {
            $('idle-modal-body').innerHTML = '<h3>While you were away</h3>' +
                '<p>' + fmt(sum.runs) + ' runs done · <span class="fame-ico">★</span> ' + fmt(sum.fame) + ' base fame earned</p>' +
                (sum.pots ? '<p>🧪 ' + sum.pots + ' potions dropped</p>' : '') +
                (sum.keys ? '<p>🔑 ' + sum.keys + ' Inc' + (sum.keys === 1 ? '' : 's') + ' / runes found</p>' : '') +
                (sum.finds.length ? '<p>🎁 Found: ' + esc(sum.finds.slice(0, 10).join(', ')) + (sum.finds.length > 10 ? ' …' : '') + '</p>' : '') +
                (sum.deaths.length ? '<p>☠ Died: ' + esc(sum.deaths.join(', ')) + '</p>' : '');
            $('idle-modal-body').onclick = null;
            $('idle-modal').hidden = false;
        }
    }).catch(err => {
        const e = $('dg-error');
        e.hidden = false;
        e.textContent = "Couldn't load the items. If you opened this file directly, use Live Server or the real site instead. (" + err.message + ')';
    });
})();
