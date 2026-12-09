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
    const SLOT_COST = [0, 500, 2000, 6000, 15000, 40000];               // character slots
    const YARD_COST = [0, 0, 400, 1200, 3000, 8000, 20000];             // pet yard slots
    const EGG_COST = 150;
    const FORGE_COST = [1000, 2500, 5000, 10000];                       // upgrade rarity: → Uncommon, Rare, Legendary, Divine
    const CHEST = [{ id: 'legend', name: 'Legendary Chest', r: 3, cost: 5000 }, { id: 'divine', name: 'Divine Chest', r: 4, cost: 10000 }];
    const SPEED_COST = [500, 1500, 4000, 10000, 25000];                 // each −10% run time
    const LUCK_COST = [800, 3000, 9000];                                // each +2% find chance
    const STAR_FAME = [20, 150, 400, 800, 2000];                        // base fame for class stars 1–5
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
        { name: "Zodiac Rat", img: "rotmg sheet/pets/farm/Zodiac Rat.png", fam: "Farm" }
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
        ['max_slots', 'Full Roster', 'Buy every character slot', 1000, s => s.slots >= SLOT_COST.length],
        ['max_speed', 'Speedrunner', 'Max out Faster runs', 1000, s => s.up.speed >= SPEED_COST.length],
        ['lvl20', 'Level 20', 'Get a hero to level 20', 100, s => s.totals.lvl20 >= 1],
        ['max8', '8/8!', 'Max all 8 stats on a hero', 1500, s => s.totals.max8 >= 1],
        ['pots_100', 'Potion Chugger', 'Drink 100 potions', 500, s => s.totals.drank >= 100],
        ['forge', 'Blacksmith', 'Upgrade an item in the Forge', 300, s => s.totals.forged >= 1],
        ['chest', 'Big Spender', 'Open a Divine Chest', 1000, s => s.totals.chests >= 1],
        ['tier4', 'Endgame', 'Unlock Endgame dungeons', 2000, s => tierUnlockedS(s, 4)]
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
            heroes: [], slots: 1, nextId: 1, heroesMade: 0,
            pets: [], activePet: null, yard: 2, petTop: 0, skinsSeen: [],
            up: { speed: 0, luck: 0 },
            grave: [], log: [], classBest: {}, ach: {},
            totals: { sold: 0, fed: 0, deaths: 0, runs: 0, enchants: 0, fused: 0, lost: 0, ench5: 0, fullSet: 0, angry: 0, finds: 0, findDivine: 0, lvl20: 0, max8: 0, drank: 0, forged: 0, chests: 0, soldFame: 0 },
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
    function blockReason(h, d) {
        const t = tierOf(d);
        if (!tierUnlocked(t)) return '🔒 ' + TIER_NAMES[t] + ' unlock after ' + TIER_UNLOCK[t] + ' ' + TIER_NAMES[t - 1] + ' clears';
        if (t > 0 && h.level < MAX_LEVEL) return '🔒 Needs level ' + MAX_LEVEL + ' (level up in the Realm)';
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
        return p + levelPower(h) + statPower(h);
    }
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
    function deathChance(h, d, t) {
        const base = 0.002 + 0.0025 * d.graves * d.graves;          // Realm is safe-ish, endgame is deadly
        const diff = gearPower(h) - recPower(d);
        let c = diff >= 0 ? base / (1 + diff * 0.12) : base * (1 + (-diff) * 0.15);
        c *= 1 - petBonus().death;
        const ev = eventAt(t || Date.now());
        if (ev && ev.death) c *= ev.death;
        return Math.min(0.75, Math.max(0.005, c));
    }
    function runFame(d, t) {
        const ev = eventAt(t || Date.now());
        return Math.round(8 * Math.pow(d.graves, 1.6) * (1 + petBonus().fame + starFameBonus()) * (ev && ev.fame ? ev.fame : 1));
    }
    function runTime(d) { return Math.round(d.graves * MIN * (1 - 0.1 * S.up.speed)); }
    function findChance(t) {
        const ev = eventAt(t || Date.now());
        return (BASE_FIND + 0.02 * S.up.luck + petBonus().find) * (ev && ev.find ? ev.find : 1);
    }

    function newHero(cls) {
        const h = { id: S.nextId++, cls, level: 1, xp: 0, stats: {}, fame: 0, runs: 0, gear: {}, born: Date.now(), dungeon: (sections[0] || {}).dungeon, run: null, repeat: true };
        S.heroes.push(h);
        S.heroesMade++;
        logEv('🆕 New ' + cls + ' created.');
        return h;
    }
    function startRun(h, at) {
        const d = dungeonByName.get(h.dungeon);
        if (!d || blockReason(h, d)) return;
        const t = at || Date.now();
        h.run = { d: d.dungeon, start: t, end: t + runTime(d) };
        if (fullSet(h)) S.totals.fullSet++;
    }
    function resolveRun(h, when, sum) {
        const d = dungeonByName.get(h.run.d);
        h.run = null;
        if (!d) return;
        S.totals.runs++;
        const ev = eventAt(when);
        if (Math.random() < deathChance(h, d, when)) {
            die(h, 'Killed in ' + d.dungeon, true, when, sum);
            return;
        }
        if (ev && ev.id === 'angry') S.totals.angry++;
        h.runs++;
        S.clears[tierOf(d)] = (S.clears[tierOf(d)] || 0) + 1;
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
        const f = runFame(d, when);
        h.fame += f;
        if (sum) { sum.runs++; sum.fame += f; }
        if (d.items.length && Math.random() < findChance(when)) {           // found a white!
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
        if (h.repeat) startRun(h, when);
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
        S.grave.unshift({ cls: h.cls, base: h.fame, total, bonuses: bonuses.map(b => b[0] + ' +' + Math.round(b[1] * 100) + '%'), reason, runs: h.runs, lost, t: when || Date.now() });
        S.grave = S.grave.slice(0, 100);
        S.heroes = S.heroes.filter(x => x !== h);
        logEv('☠ ' + h.cls + ' ' + reason.toLowerCase() + '. +' + fmt(total) + ' fame' + (lost.length ? ', lost ' + lost.length + ' items' : '') + (newStars > 0 ? ', ⭐ +' + newStars + ' class star' + (newStars > 1 ? 's' : '') : '') + '.');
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
    const FAMILIES = [{id: 'Aquatic', icon: 'rotmg sheet/pets/aquatic.png'}, {id: 'Automaton', icon: 'rotmg sheet/pets/automaton.png'}, {id: 'Avian', icon: 'rotmg sheet/pets/avian.png'}, {id: 'Canine', icon: 'rotmg sheet/pets/canine.png'}, {id: 'Exotic', icon: 'rotmg sheet/pets/exotic.png'}, {id: 'Farm', icon: 'rotmg sheet/pets/farm.png'}];
    function newPet(rarity, level, fam) {
        const pool = PET_SKINS.filter(x => !fam || x.fam === fam);
        const skin = pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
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
                esc(d.dungeon) + ' · ' + Math.round(runTime(d) / MIN * 10) / 10 + 'm</option>';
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

    function renderHeroes() {
        const el = $('tab-heroes');
        let html = tierBar() + potionBar();
        S.heroes.forEach(h => {
            const d = dungeonByName.get(h.dungeon) || sections[0];
            if (!h.dungeon && d) h.dungeon = d.dungeon;
            const pw = gearPower(h);
            const dc = d ? deathChance(h, d) : 0;
            const nextStar = STAR_FAME.find(f => f > (S.classBest[h.cls] || 0));
            html += '<div class="hero-card" data-hero="' + h.id + '">' +
                '<div class="hero-head"><div><b class="hero-cls">' + esc(h.cls) + '</b> <span class="hero-lvl">Lv ' + h.level + '</span> ' +
                (maxedCount(h) === 8 ? '<span class="max-badge">8/8</span> ' : '<span class="hero-sub">' + maxedCount(h) + '/8</span> ') + starsHtml(starsOf(S, h.cls)) +
                '<div class="hero-sub">Power <b>' + pw + '</b> · ' + h.runs + ' runs · <span class="fame-ico">★</span> <b>' + fmt(h.fame) + '</b> base fame' +
                (nextStar ? ' · next star at ' + fmt(nextStar) : '') + '</div></div>' +
                '<button type="button" class="hero-kill" data-act="kill">☠ Kill</button></div>' +
                '<div class="hero-gear">' + SLOTS.map(sl => {
                    const g = h.gear[sl];
                    const it = g && item(g.key);
                    return '<button type="button" class="gear-slot' + (it ? ' t-' + it.tier + ' gr-' + it.r : '') + '" data-act="slot" data-slot="' + sl + '" title="' + (it ? esc((it.r ? RAR[it.r].name + ' ' : '') + it.name) : SLOT_LABEL[sl]) + '">' +
                        (it ? itemImg(it) + (g.ench ? '<span class="ench">' + '◆'.repeat(g.ench) + '</span>' : '') : '<span class="slot-empty">' + SLOT_LABEL[sl] + '</span>') + '</button>';
                }).join('') + (fullSet(h) ? '<span class="set-badge">Full set!</span>' : '') + '</div>' +
                (h.level < MAX_LEVEL ? '<div class="xp-row"><span>XP</span><div class="run-bar"><div class="run-fill xp-fill" style="width:' + Math.min(100, h.xp / lvlNeed(h.level) * 100) + '%"></div></div><small>' + fmt(h.xp) + '/' + fmt(lvlNeed(h.level)) + '</small></div>' : '') +
                '<div class="stat-grid">' + STATS.map(([st]) => {
                    const v = statOf(h, st), need = STAT_NEED[st];
                    return '<div class="stat-cell' + (v >= need ? ' maxed' : '') + '"><span>' + STAT_SHORT[st] + '</span><div class="stat-bar"><i style="width:' + (v / need * 100) + '%"></i></div><small>' + (v >= need ? 'MAX' : v + '/' + need) + '</small></div>';
                }).join('') + '</div>' +
                (maxedCount(h) < 8 ? '<div class="drink-row"><button type="button" class="tool-btn" data-act="drink">🧪 Drink potions</button></div>' : '');
            if (h.run) {
                const total = h.run.end - h.run.start;
                const pct = Math.min(100, (Date.now() - h.run.start) / total * 100);
                html += '<div class="hero-run"><div class="run-label">⚔ ' + esc(h.run.d) + ' <span class="run-left" data-end="' + h.run.end + '">' + timeLeft(h.run.end - Date.now()) + '</span></div>' +
                    '<div class="run-bar"><div class="run-fill" data-start="' + h.run.start + '" data-end="' + h.run.end + '" style="width:' + pct + '%"></div></div>' +
                    '<div class="hero-run-btns"><label class="idle-check"><input type="checkbox" data-act="repeat"' + (h.repeat ? ' checked' : '') + '> Repeat</label>' +
                    '<button type="button" class="tool-btn" data-act="stop">Stop</button></div></div>';
            } else {
                const lock = d ? blockReason(h, d) : '';
                html += '<div class="hero-run"><select data-act="dungeon" aria-label="Dungeon">' + dungeonOptions(h.dungeon, h) + '</select>' +
                    (lock ? '<div class="run-info lock-info">' + esc(lock) + '</div>' : '') +
                    (d && !lock ? '<div class="run-info">Needs power <b>' + recPower(d) + '</b> · <span class="fame-ico">★</span> ' + fmt(runFame(d)) + ' per run · +' + (h.level < MAX_LEVEL ? fmt(runXp(d)) + ' xp · ' : '') + '<span class="' + (dc > 0.2 ? 'risk-high' : dc > 0.08 ? 'risk-mid' : 'risk-low') + '">' + (dc * 100).toFixed(1) + '% death</span></div>' : '') +
                    '<div class="hero-run-btns"><label class="idle-check"><input type="checkbox" data-act="repeat"' + (h.repeat ? ' checked' : '') + '> Repeat</label>' +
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
        let html = '<div class="vault-head"><div><b>' + fmt(totalItems) + '</b> items · <b>' + fmt(dn) + '</b> duplicates</div>' +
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
                (partner && nextR ? '<button type="button" class="fuse-btn" data-act="fuse" data-with="' + partner.id + '">Fuse → ' + nextR.name + ' (' + fmt(nextR.fuse) + ' ★)</button>' : '') +
                '<button type="button" class="hero-kill" data-act="release">Release</button></div></div>';
        }).join('') + '</div>';
        if (S.pets.length < S.yard) html += '<div class="egg-row">' + FAMILIES.map(f => '<button type="button" class="sim-run sim-open egg-btn" data-act="egg" data-fam="' + f.id + '"><img src="' + esc(f.icon) + '" alt=""> ' + f.id + ' egg (' + EGG_COST + ' ★)</button>').join('') + '</div>';
        else html += '<div class="hero-sub">Pet yard full (' + S.yard + '). Upgrade it in the Shop.</div>';
        if (PET_SKINS.length) {
            html += '<h3 class="idle-h3">Pet skins · ' + S.skinsSeen.length + ' / ' + PET_SKINS.length + '</h3>' + FAMILIES.map(f => {
                const list = PET_SKINS.filter(x => x.fam === f.id);
                return '<div class="skin-fam"><img src="' + esc(f.icon) + '" alt=""> ' + f.id + ' · ' + list.filter(x => S.skinsSeen.includes(x.name)).length + ' / ' + list.length + '</div><div class="skin-grid">' +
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
        let html = '<div class="shop-list">';
        html += shopRow('Character slot', 'Have ' + S.slots + '. More heroes running at once.', SLOT_COST[S.slots] || 0, 'buy-slot', S.slots >= SLOT_COST.length);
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
        const done = ACH.filter(a => S.ach[a[0]]).length;
        html += '<h3 class="idle-h3">Achievements · ' + done + ' / ' + ACH.length + '</h3><div class="ach-list">' +
            ACH.map(a => '<div class="ach' + (S.ach[a[0]] ? ' done' : '') + '"><span class="ach-ico">' + (S.ach[a[0]] ? '🏆' : '🔒') + '</span><div><b>' + esc(a[1]) + '</b><div class="hero-sub">' + esc(a[2]) + '</div></div><span class="ach-rew">+' + fmt(a[3]) + ' ★</span></div>').join('') + '</div>';
        el.innerHTML = html;
    }

    function renderGrave() {
        const el = $('tab-grave');
        if (!S.grave.length) { el.innerHTML = '<div class="hero-sub">No graves yet. Every hero dies eventually…</div>'; return; }
        el.innerHTML = '<div class="grave-list">' + S.grave.map(g =>
            '<div class="grave-row"><div class="grave-top"><b>🪦 ' + esc(g.cls) + '</b> <span class="fame-ico">★</span> <b>' + fmt(g.total) + '</b> <small>(' + fmt(g.base) + ' base)</small> <small class="grave-when">' + ago(g.t) + '</small></div>' +
            '<div class="hero-sub">' + esc(g.reason) + ' · ' + g.runs + ' runs' + (g.bonuses.length ? ' · ' + esc(g.bonuses.join(', ')) : '') + '</div>' +
            (g.lost.length ? '<div class="hero-sub">Lost: ' + esc(g.lost.join(', ')) + '</div>' : '') + '</div>').join('') + '</div>';
    }

    function render() {
        countCache = null;
        checkAch();
        renderTop();
        if (tab === 'heroes') renderHeroes();
        if (tab === 'vault') renderVault();
        if (tab === 'pet') renderPets();
        if (tab === 'shop') renderShop();
        if (tab === 'awards') renderAwards();
        if (tab === 'grave') renderGrave();
        if (modalOpen) modalOpen();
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

    // ---------- events ----------
    function heroOf(el) { const c = el.closest('[data-hero]'); return c && S.heroes.find(h => h.id === +c.dataset.hero); }
    $('tab-heroes').addEventListener('click', e => {
        const b = e.target.closest('[data-act]');
        if (!b || b.tagName === 'SELECT' || b.tagName === 'INPUT') return;
        const act = b.dataset.act;
        if (act === 'new') { if (S.heroes.length < S.slots) newHero(b.dataset.cls); }
        else {
            const h = heroOf(b);
            if (!h) return;
            if (act === 'run') { startRun(h); }
            else if (act === 'drink') { const n = drinkAll(h); toast(n ? '🧪 Drank ' + n + ' potions' : 'No potions for the stats that are left. Run dungeons or open blue bags!'); }
            else if (act === 'stop') { h.run = null; toast('Run stopped. No fame for unfinished runs.'); }
            else if (act === 'kill') {
                if (!confirm('Kill your ' + h.cls + '?\nYou get its fame (with bonuses), but all equipped items are lost.')) return;
                die(h, 'Killed by you', false);
            } else if (act === 'slot') { openSlot(h, b.dataset.slot); return; }
        }
        save();
        render();
    });
    $('tab-heroes').addEventListener('change', e => {
        const h = heroOf(e.target);
        if (!h) return;
        if (e.target.dataset.act === 'dungeon') h.dungeon = e.target.value;
        if (e.target.dataset.act === 'repeat') h.repeat = e.target.checked;
        save();
        render();
    });
    $('tab-vault').addEventListener('click', e => {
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
        } else {
            const p = S.pets.find(x => x.id === +b.closest('[data-pet]').dataset.pet);
            if (!p) return;
            if (act === 'activate') S.activePet = p.id;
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
        if (act === 'buy-slot' && S.slots < SLOT_COST.length) buy(SLOT_COST[S.slots], () => S.slots++);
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
        sections = wb.filter(s => s.items && s.items.length).sort((a, b) => (a.graves || 1) - (b.graves || 1));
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
