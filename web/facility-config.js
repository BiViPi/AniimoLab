// Shared facility configuration, used by app.js for both the facility input cards and the
// facility recipe reference modal, so the two stay in sync automatically.

// Facility configuration. `name` must exactly match the facility string used throughout the
// Rust data model (ProductionItem.facility / FacilityCounts keys) since it's sent verbatim as
// the JSON key for each facility's count/level. Add new facilities here only; cards and input
// handling are generated dynamically, no other file needs to change. `category` groups the cards
// in the UI (see `FACILITY_CATEGORIES` below for display order). `hasLevels: false` hides the
// Level input entirely for facilities that don't level up in-game; omit the field (defaults to
// leveled) for any facility that does. `hasWorker: true` marks facilities an Aniimo works;
// `ability` is the Aniimo ability the facility uses and `personality` the personality that gets
// its +20% speed bonus (omitted if not known), shown in the plan's Aniimo recommendations.
// `unlocks` maps each facility level to the RV (Homeland) level that unlocks it. `counts[i]` is how
// many of the facility you can place at RV level i + 1; an RV level past the end of the list keeps
// the last count. Simple mode uses both (see `simpleSetup`). Values follow the game placement
// and upgrade tables through RV25.
//
// Harvest element/ability for every crop in Farmland & Woodland:
// - Reaping (Reap) -> Dark
// - Logging (Log) -> Dark (including Maple Syrup, Natural Rubber, Bamboo, Trees)
// - Collecting (Collect) -> Grass (berries, nuts, flowers, cotton, beans, citrus)
export const CROP_HARVEST_ABILITY = {
    // Farmland - Reaping (Dark)
    'wheat': 'Dark',
    'quick_wheat': 'Dark',
    'potato': 'Dark',
    'quick_potato': 'Dark',
    'premium_potato': 'Dark',
    'sorghum': 'Dark',
    'rice': 'Dark',
    'quick_rice': 'Dark',
    'premium_wheat': 'Dark',
    'lavender': 'Dark',
    'sugarcane': 'Dark',
    'ginseng': 'Dark',
    'moondew_radish': 'Dark',
    'waxing_moon_pepper': 'Dark',
    'baby_ginger': 'Dark',

    // Farmland - Collecting (Grass)
    'magic_pumpkin': 'Grass',
    'memory_lanternfruit': 'Grass',
    'soybean': 'Grass',
    'rose': 'Grass',
    'cotton': 'Grass',
    'strawberry': 'Grass',
    'quick_strawberry': 'Grass',
    'grape': 'Grass',
    'cranberry': 'Grass',
    'agave': 'Grass',
    'quick_agave': 'Grass',

    // Woodland - Logging (Dark)
    'willow_wood': 'Dark',
    'bamboo': 'Dark',
    'quick_bamboo': 'Dark',
    'cherry_blossom': 'Dark',
    'apple': 'Dark',
    'maple_syrup': 'Dark',
    'quick_maple_syrup': 'Dark',
    'natural_rubber': 'Dark',

    // Woodland - Collecting (Grass)
    'frostpine_needles': 'Grass',
    'lemon': 'Grass',
    'quick_lemon': 'Grass',
    'palm_bark': 'Grass',
    'chestnut': 'Grass',
    'walnut': 'Grass',
    'coconut': 'Grass',
    'quick_coconut': 'Grass',
    'cocoa': 'Grass',
    'orange_flower': 'Grass',
    'starfruit': 'Grass',
    'coffee_cherries': 'Grass',
    'quick_cocoa': 'Grass',
};

export function getCropHarvestAbility(itemName, baseFac = null) {
    if (itemName && CROP_HARVEST_ABILITY[itemName]) {
        return CROP_HARVEST_ABILITY[itemName];
    }
    return baseFac === 'Woodland' ? 'Dark' : (baseFac === 'Farmland' ? 'Dark' : 'Dark');
}

// Base wattage per level for E-mode facilities:
// - Heavy & resource facilities: 30W * level (Mine, Well, Aniipod Maker, Dance Pad Polisher)
// - Regular processors: 15W * level (Crafting Table, Cooker, Stove, Mill, etc.)
export const FACILITY_BASE_WATTS = {
    'Mine': 30,
    'Well': 30,
    'Aniipod Maker': 30,
    'Dance Pad Polisher': 30,
    'Carousel Mill': 15,
    'Crafting Table': 15,
    'Claw Game Cooker': 15,
    'Jukebox Dryer': 15,
    'Simmering Pot': 15,
    'Phonolfactory Table': 15,
    'Bouncy Brew Keg': 15,
    'Blazing Stove': 15,
    'Pickling Jar': 15,
    'Joy Wheel Loom': 15,
    'Woodworking Bench': 15,
    'Chimney Kiln': 15,
};

export function getFacilityUnitWatts(facilityName, facilityLevel = null, homeLevel = null) {
    const base = FACILITY_BASE_WATTS[facilityName] || 0;
    if (base === 0) return 0;
    if (typeof facilityLevel === 'number' && facilityLevel > 0) {
        return base * facilityLevel;
    }
    let rv = homeLevel;
    if (!rv && typeof window !== 'undefined') {
        if (typeof window.selectedHomeLevel === 'function') {
            rv = window.selectedHomeLevel();
        } else {
            const el = document.getElementById('home-level');
            if (el) rv = parseInt(el.value, 10) || 13;
        }
    }
    if (!rv) rv = 13;
    const facDef = FACILITIES.find(f => f.name === facilityName);
    if (facDef && facDef.unlocks) {
        const unlocked = Object.entries(facDef.unlocks)
            .filter(([, need]) => need <= rv)
            .map(([lvl]) => Number(lvl));
        if (unlocked.length > 0) {
            return base * Math.max(...unlocked);
        }
    }
    return base;
}

export const FACILITIES = [
    {
        name: 'Farmland', slug: 'farmland', defaultCount: 1, category: 'Materials',
        unlocks: { 1: 1, 2: 2, 3: 5, 4: 7, 5: 9, 6: 12, 7: 16, 8: 21 },
        counts: [4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 40, 40, 42, 42, 44, 44],
        tooltip: "Lv.1: Wheat&#10;Lv.2: Potato, Quick Wheat&#10;Lv.3: Rice, Soybean&#10;Lv.4: Rose, Cotton, Quick Potato&#10;Lv.5: Strawberry, Lavender, Sugarcane&#10;Lv.6: Ginseng, Grape, Premium Wheat, Quick Rice&#10;Lv.7: Cranberry, Agave, Quick Strawberry&#10;Lv.8: Premium Potato, Sorghum, Quick Agave"
    },
    {
        name: 'Woodland', slug: 'woodland', defaultCount: 1, category: 'Materials',
        unlocks: { 1: 2, 2: 4, 3: 7, 4: 11, 5: 14, 6: 18, 7: 23 },
        counts: [0, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 20, 20, 21, 21, 22, 22],
        tooltip: "Lv.1: Willow Wood&#10;Lv.2: Bamboo, Lemon&#10;Lv.3: Cherry Blossom, Apple, Maple Syrup, Quick Bamboo&#10;Lv.4: Palm Bark, Chestnut, Walnut, Quick Lemon&#10;Lv.5: Natural Rubber, Coconut, Quick Maple Syrup&#10;Lv.6: Cocoa, Orange Flower, Quick Coconut&#10;Lv.7: Starfruit, Coffee Cherries, Quick Cocoa&#10;Also yields Wood Blocks."
    },
    {
        name: 'Mine', slug: 'mine', defaultCount: 1, category: 'Materials', hasWorker: true, ability: 'Earth', personality: 'Playful', supportsEmode: true, baseWatts: 30, get powerWatts() { return getFacilityUnitWatts(this.name); },
        specialist: { ability: 'Earth', minLevel: 4, personality: 'Playful', cycleSeconds: 1125, item: 'quartz_ore', label: 'Prismana Thổ Lv.4 Playful (18p45s)' },
        unlocks: { 1: 3, 2: 6, 3: 9, 4: 12, 5: 15, 6: 18, 7: 21 },
        counts: [0, 0, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 10, 10, 10, 10, 10],
        tooltip: "Lv.1: Rock&#10;Lv.2: Clay&#10;Lv.3: Shell&#10;Lv.4: Copper Ore&#10;Lv.5: Quartz Ore&#10;Lv.6: Gem&#10;Lv.7: Silver Ore&#10;Also yields Mineral Sand."
    },
    {
        name: 'Well', slug: 'well', defaultCount: 0, category: 'Materials', hasWorker: true, ability: 'Water', personality: 'Faithful', supportsEmode: true, baseWatts: 30, get powerWatts() { return getFacilityUnitWatts(this.name); },
        specialist: { ability: 'Water', minLevel: 4, personality: 'Faithful', cycleSeconds: 1125, item: 'deep_rock_spring_water', label: 'Prismana Thủy Lv.4 Faithful (18p45s)' },
        unlocks: { 1: 4, 2: 8, 3: 11, 4: 13, 5: 17, 6: 21 },
        counts: [0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4],
        tooltip: "Lv.1: Well Water, Quick Well Water&#10;Lv.2: Fresh Water&#10;Lv.3: Quick Fresh Water&#10;Lv.4: Deep Rock Spring Water, Quick Deep Rock Spring Water&#10;Lv.5: Natural Mineral Spring Water, Quick Natural Mineral Spring Water&#10;Lv.6: Snowmelt Cold Spring, Quick Snowmelt Cold Spring"
    },
    {
        name: 'Tidewhisper Sandcastle', slug: 'tidewhisper-sandcastle', defaultCount: 0, category: 'Aniimo Materials', hasWorker: true, ability: 'Leisure', personality: 'Judicious',
        unlocks: { 1: 5, 2: 8, 3: 13, 4: 20, 5: 22, 6: 23, 7: 24, 8: 25 },
        counts: [0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3],
        tooltip: "Lv.1: Sea Salt&#10;Lv.2: Quick Sea Salt (Panpanta)&#10;Lv.3: Pearl (Sherro - cần Ấm Áp)&#10;Lv.4: Quick Pearl&#10;Lv.5: Sweet Cone (Sugarfish - cần Băng Giá)&#10;Lv.6: Quick Sweet Cone&#10;Lv.7: Shimmering Conch Shards&#10;Lv.8: Quick Shimmering Conch Shards"
    },
    {
        name: 'Dewy House', slug: 'dewy-house', defaultCount: 0, category: 'Aniimo Materials', hasWorker: true, ability: 'Leisure', personality: 'Instinctive',
        unlocks: { 1: 6, 2: 11, 3: 24 },
        counts: [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2],
        tooltip: "Lv.1: Aromathyst (Fragrancier)&#10;Lv.2: Quick Aromathyst (Fragrancier)&#10;Lv.3: Honey"
    },
    {
        name: 'Nimbus Bed', slug: 'nimbus-bed', defaultCount: 0, category: 'Aniimo Materials', hasWorker: true, ability: 'Leisure', personality: 'Judicious',
        unlocks: { 1: 10, 2: 13, 3: 16, 4: 24 },
        counts: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3],
        tooltip: "Lv.1: Wool (Turbo)&#10;Lv.2: Quick Wool (Turbo)&#10;Lv.3: Petals (Irisal)&#10;Lv.4: Quick Petals"
    },
    {
        name: 'Starfall Hammock', slug: 'starfall-hammock', defaultCount: 0, category: 'Aniimo Materials', hasWorker: true, ability: 'Leisure', personality: 'Faithful',
        unlocks: { 1: 12, 2: 21 },
        counts: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2],
        tooltip: "Lv.1: Star (cần Cool)&#10;Lv.2: Gold-Speck Cap (Coinwisp - cần Warm)"
    },
    {
        name: 'Floral Windmill', slug: 'floral-windmill', defaultCount: 0, category: 'Aniimo Materials', hasLevels: false, hasWorker: true, ability: 'Leisure', personality: 'Nimble',
        unlocks: { 1: 18 },
        counts: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2],
        tooltip: "Scales, Quick Scales (need Adequate)"
    },
    {
        name: 'Heat Furnace', slug: 'heat-furnace', defaultCount: 0, category: 'Environment', hasLevels: false,
        unlocks: { 1: 7 },
        counts: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3],
        tooltip: "Provides Warm or Scorching growing conditions for crops that need one&#10;The calculator picks whichever mode is more profitable.&#10;Covers a 9x9 area around itself; how many plots fit depends on what shares it."
    },
    {
        name: 'Cooling Unit', slug: 'cooling-unit', defaultCount: 0, category: 'Environment', hasLevels: false,
        unlocks: { 1: 7 },
        counts: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3],
        tooltip: "Provides Cool or Freeze growing conditions for crops that need one&#10;The calculator picks whichever mode is more profitable.&#10;Covers a 9x9 area around itself; how many plots fit depends on what shares it."
    },
    {
        name: 'Sunlamp', slug: 'sunlamp', defaultCount: 0, category: 'Environment', hasLevels: false,
        unlocks: { 1: 9 },
        counts: [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3],
        tooltip: "Provides Adequate growing conditions for crops that need one&#10;Covers a 9x9 area around itself; how many plots fit depends on what shares it."
    },
    {
        name: 'Carousel Mill', slug: 'carousel-mill', defaultCount: 1, category: 'Materials Processing', hasWorker: true, ability: 'Wind', personality: 'Tenacious', supportsEmode: true, baseWatts: 15, get powerWatts() { return getFacilityUnitWatts(this.name); },
        unlocks: { 1: 2, 2: 5, 3: 9, 4: 13, 5: 16, 6: 18, 7: 21, 8: 23 },
        counts: [0, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
        tooltip: "Lv.1: Wheatmeal&#10;Lv.2: Tofu, Milled Rice&#10;Lv.3: Lavender Powder&#10;Lv.4: Rice Drink, Ginseng Powder&#10;Lv.5: Refined Flour, Coconut Oil&#10;Lv.6: Cocoa Powder, Coconut Milk, Pearl Powder&#10;Lv.7: Bright Silver Powder, Gold Dust, Sorghum Flour&#10;Lv.8: Ground Coffee, Shimmering Conch Sand"
    },
    {
        name: 'Crafting Table', slug: 'crafting-table', defaultCount: 1, category: 'Materials Processing', hasWorker: true, ability: 'Artisanship', personality: 'Judicious', supportsEmode: true, baseWatts: 15, get powerWatts() { return getFacilityUnitWatts(this.name); },
        unlocks: { 1: 3, 2: 5, 3: 7, 4: 9, 5: 12, 6: 15, 7: 18, 8: 20, 9: 22 },
        counts: [0, 0, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
        tooltip: "Lv.1: Wood Sculpture&#10;Lv.2: Bamboo Ware, River-Washed Stones, Premium River-Washed Stones&#10;Lv.3: Rose Freshener, Pottery, Premium Rose Freshener&#10;Lv.4: Bouquet, Shell Ornament, Lavender Sachet&#10;Lv.5: Wind Chime, Star Wish Lantern, Dream Catcher, Advanced Wind Chime&#10;Lv.6: Rubber Duck, Pearl Necklace, Woven Toy, Porcelain&#10;Lv.7: Dye, Gemstone Dust, Flowers in a Bottle, Advanced Gemstone Dust&#10;Lv.8: Doll, Star Diamond, Pearl Face Cream&#10;Lv.9: Quicksilver Springstone, Premium Quicksilver Springstone, Orange Flower Scented Mat, Glitter Powder"
    },
    {
        name: 'Claw Game Cooker', slug: 'claw-game-cooker', defaultCount: 1, category: 'Materials Processing', hasWorker: true, ability: 'Fire', personality: 'Practical', supportsEmode: true, baseWatts: 15, get powerWatts() { return getFacilityUnitWatts(this.name); },
        unlocks: { 1: 4, 2: 5, 3: 7, 4: 9, 5: 12, 6: 16, 7: 19, 8: 23 },
        counts: [0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
        tooltip: "Lv.1: Bread, Premium Bread&#10;Lv.2: Roasted Soybeans&#10;Lv.3: Maple Candy Roasted Potatoes, Apple Tart, Rose Shortbread&#10;Lv.4: Lavender Cookies, Apple Candy&#10;Lv.5: Grape Candy, Caramel Nut Chips&#10;Lv.6: Maple Candy Star, Coconut Cookie&#10;Lv.7: Flower Bread, Berry Chocolate Coconut Pudding, Premium Berry Chocolate Coconut Pudding&#10;Lv.8: Sorghum Flatbread, Cocoa Sorghum Cookies, Starfruit Bread, Honey Coffee Bread"
    },
    {
        name: 'Jukebox Dryer', slug: 'jukebox-dryer', defaultCount: 1, category: 'Materials Processing', hasWorker: true, ability: 'Dark', personality: 'Nimble', supportsEmode: true, baseWatts: 15, get powerWatts() { return getFacilityUnitWatts(this.name); },
        unlocks: { 1: 4, 2: 5, 3: 7, 4: 10, 5: 12, 6: 14, 7: 18, 8: 21, 9: 23 },
        counts: [0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
        tooltip: "Lv.1: Potato Chips&#10;Lv.2: Dried Lemon Slices&#10;Lv.3: Dried Cherry Blossom, Dried Bean Curd&#10;Lv.4: Dried Apple Slices, Dried Strawberries&#10;Lv.5: Nuts, Dried Ginseng&#10;Lv.6: Dried Grapes, Shredded Coconut&#10;Lv.7: Dried Cranberries, Dried Flowers&#10;Lv.8: Agave Fiber, Dried Orange Flower&#10;Lv.9: Dried Starfruit, Coffee Beans"
    },
    {
        name: 'Simmering Pot', slug: 'simmering-pot', defaultCount: 0, category: 'Materials Processing', hasWorker: true, ability: 'Fire', personality: 'Tenacious', supportsEmode: true, baseWatts: 15, get powerWatts() { return getFacilityUnitWatts(this.name); },
        unlocks: { 1: 5, 2: 7, 3: 9, 4: 12, 5: 15, 6: 18, 7: 21, 8: 23 },
        counts: [0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
        tooltip: "Lv.1: Plain Rice Porridge&#10;Lv.2: Rose Concentrate&#10;Lv.3: Rock Candy, Strawberry Jam, Maple Candy Apple Jam&#10;Lv.4: Chestnut Puree, Grape Jam, Ginseng Porridge&#10;Lv.5: Maple Sugar Chunk, Malt Sugar&#10;Lv.6: Cocoa Spread, Cranberry Jam, Agave Syrup&#10;Lv.7: Potato Starch, Sorghum Porridge, Orange Flower Syrup&#10;Lv.8: Starfruit Jam, Mocha Sauce, Crystal Jelly"
    },
    {
        name: 'Phonolfactory Table', slug: 'phonolfactory-table', defaultCount: 0, category: 'Materials Processing', hasWorker: true, ability: 'Perfumery', personality: 'Instinctive', supportsEmode: true, baseWatts: 15, get powerWatts() { return getFacilityUnitWatts(this.name); },
        unlocks: { 1: 6, 2: 7, 3: 10, 4: 14, 5: 17, 6: 19, 7: 22, 8: 24 },
        counts: [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
        tooltip: "Lv.1: Bamboo Joss Stick&#10;Lv.2: Rose Incense, Cherry Incense&#10;Lv.3: Lavender Incense, Lemon Incense, Advanced Lemon Incense&#10;Lv.4: Herbal Ginseng Aroma&#10;Lv.5: Soap, Premium Soap&#10;Lv.6: Orange Flower Incense, Mixed Perfume, Lotion, Premium Mixed Perfume&#10;Lv.7: Gold Dust Sachet, Coconut Milk Lotion, Orange Flower Skin Balm&#10;Lv.8: Honey Balm, Shimmering Conch Powder"
    },
    {
        name: 'Bouncy Brew Keg', slug: 'bouncy-brew-keg', defaultCount: 0, category: 'Materials Processing', hasWorker: true, ability: 'Water', personality: 'Energetic', supportsEmode: true, baseWatts: 15, get powerWatts() { return getFacilityUnitWatts(this.name); },
        unlocks: { 1: 6, 2: 9, 3: 13, 4: 17, 5: 19, 6: 22, 7: 25 },
        counts: [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
        tooltip: "Lv.1: Wheat Tea, Toasted Rice Green Tea&#10;Lv.2: Potato Kvass, Strawberry Juice, Apple Juice, Sugarcane Juice&#10;Lv.3: Grape Juice, Ginseng Water, Grape Lemon Drink, Walnut Milk&#10;Lv.4: Cranberry Juice, Coconut Cooler&#10;Lv.5: Agave Drink, Hot Cocoa, Coconut Cocoa, Orange Flower Dew&#10;Lv.6: Red Sorghum Rice Drink, Sugar Core Sweet Cone, Cocoa Sweet Cone&#10;Lv.7: Honey Starfruit Juice, Iced Americano, Mocha Cone"
    },
    {
        name: 'Blazing Stove', slug: 'blazing-stove', defaultCount: 0, category: 'Materials Processing', hasWorker: true, ability: 'Fire', personality: 'Nimble', supportsEmode: true, baseWatts: 15, get powerWatts() { return getFacilityUnitWatts(this.name); },
        unlocks: { 1: 8, 2: 10, 3: 13, 4: 16, 5: 18, 6: 22, 7: 24 },
        counts: [0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
        tooltip: "Lv.1: Soy Sauce Fried Rice, Creamy Potato Soup, Cherry Blossom Rice Ball, Premium Potato Soup&#10;Lv.2: Tanghulu, Soy Sauce Tofu, Sugar-Roasted Chestnuts&#10;Lv.3: Steamed Vermicelli Roll, Ginseng Chestnut Cake, Walnut Cake&#10;Lv.4: Jello, Strawberry Candy, Rich Grape Compote, Premium Jello&#10;Lv.5: Strawberry Cream Puff, Cranberry Chocolate&#10;Lv.6: Cranberry Soft Cake, Shredded Coconut Cake, Orange Flower Rice Drink&#10;Lv.7: Sweet-and-Savory Mashed Potatoes, Savory Crystal Jelly Salad"
    },
    {
        name: 'Pickling Jar', slug: 'pickling-jar', defaultCount: 0, category: 'Materials Processing', hasWorker: true, ability: 'Dark', personality: 'Playful', supportsEmode: true, baseWatts: 15, get powerWatts() { return getFacilityUnitWatts(this.name); },
        unlocks: { 1: 8, 2: 10, 3: 13, 4: 16, 5: 19, 6: 21, 7: 24 },
        counts: [0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
        tooltip: "Lv.1: Soy Sauce, Salted Cherry Blossom&#10;Lv.2: Sweet Rice Drink, Cider Vinegar, Premium Sweet Rice Wine&#10;Lv.3: Rice Vinegar, Salted Lemon, Premium Salted Lemon&#10;Lv.4: Candied Strawberries&#10;Lv.5: Candied Orange Flower&#10;Lv.6: Sorghum Fermented Mash&#10;Lv.7: Salt-Preserved Starfruit, Coffee Honey"
    },
    {
        name: 'Joy Wheel Loom', slug: 'joy-wheel-loom', defaultCount: 0, category: 'Materials Processing', hasWorker: true, ability: 'Wind', personality: 'Faithful', supportsEmode: true, baseWatts: 15, get powerWatts() { return getFacilityUnitWatts(this.name); },
        unlocks: { 1: 7, 2: 10, 3: 15, 4: 19, 5: 21, 6: 25 },
        counts: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
        tooltip: "Lv.1: Cotton Thread&#10;Lv.2: Woolen Yarn, Cotton Fabric&#10;Lv.3: Palm Rope, Wool Fabric&#10;Lv.4: Dyed Cotton Fabric&#10;Lv.5: Sisal Plush Mat&#10;Lv.6: Shimmering Conch Cushion, Shimmering Conch Shawl, Premium Shimmering Conch Shawl"
    },
    {
        name: 'Dance Pad Polisher', slug: 'dance-pad-polisher', defaultCount: 0, category: 'Materials Processing', hasWorker: true, ability: 'Lightning', supportsEmode: true, baseWatts: 30, get powerWatts() { return getFacilityUnitWatts(this.name); },
        unlocks: { 1: 2, 2: 5, 3: 7 },
        counts: [0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
        tooltip: "Lv.1: Growth Bud&#10;Lv.2: Growth Flower&#10;Lv.3: Growth Fruit&#10;Makes Aniimo EXP, not Home Coins."
    },
    {
        name: 'Aniipod Maker', slug: 'aniipod-maker', defaultCount: 0, category: 'Materials Processing', hasWorker: true, ability: 'Lightning', supportsEmode: true, baseWatts: 30, get powerWatts() { return getFacilityUnitWatts(this.name); },
        unlocks: { 1: 3, 2: 6, 3: 9 },
        counts: [0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
        tooltip: "Lv.1: Aniipod&#10;Lv.2: Aniipod Pro&#10;Lv.3: Aniipod Mega&#10;Aniipods are for catching Aniimo, not for selling."
    },
    {
        name: 'Woodworking Bench', slug: 'woodworking-bench', defaultCount: 0, category: 'Wood & Ore Processing', hasWorker: true, ability: 'Artisanship', personality: 'Energetic', supportsEmode: true, baseWatts: 15, get powerWatts() { return getFacilityUnitWatts(this.name); },
        unlocks: { 1: 6, 2: 10, 3: 14, 4: 18, 5: 22 },
        counts: [0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 5, 5, 5],
        tooltip: "Lv.1: Rough Lumber&#10;Lv.2: Standard Planks&#10;Lv.3: Laminated Beams&#10;Lv.4: Densified Timber Component&#10;Lv.5: Faux Wood Frame&#10;Turns Wood Blocks into RV level-up materials."
    },
    {
        name: 'Chimney Kiln', slug: 'chimney-kiln', defaultCount: 0, category: 'Wood & Ore Processing', hasWorker: true, ability: 'Fire', personality: 'Practical', supportsEmode: true, baseWatts: 15, get powerWatts() { return getFacilityUnitWatts(this.name); },
        unlocks: { 1: 6, 2: 10, 3: 14, 4: 18, 5: 22 },
        counts: [0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 5, 5, 5],
        tooltip: "Lv.1: Coarse-Sifted Ore&#10;Lv.2: Sintered Ore Brick&#10;Lv.3: Refined Ore&#10;Lv.4: Microcrystalline Ore Plate&#10;Lv.5: Ceramoclast Component&#10;Turns Mineral Sand into RV level-up materials."
    },
];

export const FACILITY_POWER_WATTS = new Proxy(FACILITY_BASE_WATTS, {
    get(target, prop) {
        if (typeof prop === 'string' && prop in target) {
            return getFacilityUnitWatts(prop);
        }
        return target[prop];
    },
    has(target, prop) {
        return prop in target;
    },
    ownKeys(target) {
        return Reflect.ownKeys(target);
    },
    getOwnPropertyDescriptor(target, prop) {
        if (typeof prop === 'string' && prop in target) {
            return {
                value: getFacilityUnitWatts(prop),
                writable: false,
                enumerable: true,
                configurable: true
            };
        }
        return Reflect.getOwnPropertyDescriptor(target, prop);
    }
});

export const DEFAULT_GENERATOR_WATTS = 600;

export const POWER_PROFILES_BY_RV = {
    12: { rv: 12, capacity: 600, poleCount: 1, moduleLevel: 1, wattsPerPole: 600, status: 'verified', guardSkillRequired: null, guardSkillStatus: 'unverified' },
    13: { rv: 13, capacity: 600, poleCount: 1, moduleLevel: 1, wattsPerPole: 600, status: 'verified', guardSkillRequired: null, guardSkillStatus: 'unverified' },
    14: { rv: 14, capacity: 800, poleCount: 1, moduleLevel: 2, wattsPerPole: 800, status: 'verified', guardSkillRequired: null, guardSkillStatus: 'unverified' },
    15: { rv: 15, capacity: 1600, poleCount: 2, moduleLevel: 2, wattsPerPole: 800, status: 'confirmed_user', guardSkillRequired: null, guardSkillStatus: 'unverified' },
    16: { rv: 16, capacity: 2000, poleCount: 2, moduleLevel: 3, wattsPerPole: 1000, status: 'confirmed_user', guardSkillRequired: 'Lightning Lv.3', guardSkillStatus: 'unverified' },
    17: { rv: 17, capacity: 2000, poleCount: 2, moduleLevel: 3, wattsPerPole: 1000, status: 'repo_derived', guardSkillRequired: null, guardSkillStatus: 'unverified' },
    18: { rv: 18, capacity: 3600, poleCount: 3, moduleLevel: 4, wattsPerPole: 1200, status: 'repo_derived', guardSkillRequired: null, guardSkillStatus: 'unverified' },
    19: { rv: 19, capacity: 3600, poleCount: 3, moduleLevel: 4, wattsPerPole: 1200, status: 'repo_derived', guardSkillRequired: null, guardSkillStatus: 'unverified' },
    20: { rv: 20, capacity: 4500, poleCount: 3, moduleLevel: 5, wattsPerPole: 1500, status: 'confirmed_user', guardSkillRequired: null, guardSkillStatus: 'unverified' },
    21: { rv: 21, capacity: 4500, poleCount: 3, moduleLevel: 5, wattsPerPole: 1500, status: 'confirmed_user', guardSkillRequired: null, guardSkillStatus: 'unverified' },
    22: { rv: 22, capacity: 4500, poleCount: 3, moduleLevel: 5, wattsPerPole: 1500, status: 'confirmed_user', guardSkillRequired: null, guardSkillStatus: 'unverified' },
    23: { rv: 23, capacity: 5400, poleCount: 3, moduleLevel: 6, wattsPerPole: 1800, status: 'game_data', guardSkillRequired: null, guardSkillStatus: 'unverified' },
    24: { rv: 24, capacity: 5400, poleCount: 3, moduleLevel: 6, wattsPerPole: 1800, status: 'game_data', guardSkillRequired: null, guardSkillStatus: 'unverified' },
    25: { rv: 25, capacity: 5400, poleCount: 3, moduleLevel: 6, wattsPerPole: 1800, status: 'game_data', guardSkillRequired: null, guardSkillStatus: 'unverified' },
};

export function getPowerProfile(homeLevel) {
    const rv = Math.max(12, Math.min(MAX_HOME_LEVEL, Number(homeLevel) || 12));
    return POWER_PROFILES_BY_RV[rv] || POWER_PROFILES_BY_RV[12];
}

export const GENERATOR_WATTS_BY_HOME_LEVEL = {
    12: 600,
    13: 600,
    14: 800,
    15: 1600,
    16: 2000,
    17: 2000,
    18: 3600,
    19: 3600,
    20: 4500,
    21: 4500,
    22: 4500,
    23: 5400,
    24: 5400,
    25: 5400,
};

export const GENERATOR_CAPACITY_OPTIONS = [
    { watts: 600, level: 1, minHomeLevel: 12, label: '600W (Lv.1: RV 12–13, 1 trụ)' },
    { watts: 800, level: 2, minHomeLevel: 14, label: '800W (Lv.2: RV 14, 1 trụ)' },
    { watts: 1600, level: 2, minHomeLevel: 15, label: '1600W (Lv.2: RV 15, 2 trụ)' },
    { watts: 2000, level: 3, minHomeLevel: 16, label: '2000W (Lv.3: RV 16–17, 2 trụ)' },
    { watts: 3600, level: 4, minHomeLevel: 18, label: '3600W (Lv.4: RV 18–19, 3 trụ)' },
    { watts: 4500, level: 5, minHomeLevel: 20, label: '4500W (Lv.5: RV 20–22, 3 trụ)' },
    { watts: 5400, level: 6, minHomeLevel: 23, label: '5400W (Lv.6: RV 23–25, 3 trụ)' },
];


// Aniipod tiers in Aniipod Maker level order: each level adds a better one for catching Aniimo.
// The "Most Aniipods" strategy makes only the best tier the player's Maker can reach.
export const ANIIPOD_TIERS = ['aniipod', 'aniipod_pro', 'aniipod_mega'];

// Recipes unlocked with a rare currency (a few come from RV level-ups or from collecting one of
// every product). Plans leave them out until the player says they have them.
export const SPECIAL_RECIPES = [
    { name: 'rose_shortbread', facility: 'Claw Game Cooker', unlockRV: 7 },
    { name: 'potato_kvass', facility: 'Bouncy Brew Keg', unlockRV: 9 },
    { name: 'ginseng_porridge', facility: 'Simmering Pot', unlockRV: 12 },
    { name: 'strawberry_candy', facility: 'Blazing Stove', unlockRV: 16 },
    { name: 'flowers_in_a_bottle', facility: 'Crafting Table', unlockRV: 18 },
    { name: 'lotion', facility: 'Phonolfactory Table', unlockRV: 19 },
    { name: 'orange_flower_rice_drink', facility: 'Blazing Stove', unlockRV: 22 },
    { name: 'honey_coffee_bread', facility: 'Claw Game Cooker', unlockRV: 23 },
];

// Starfrost Ode (Season 3), from RV 10: season crops' seeds cost Frostbell Fruit,
// and every season item sold counts Joy Points on top of Home Coins.
// Frostpine Needles grow on Woodland (Adequate); Baby Ginger grows on Farmland (Warm).
// The recipes and seed costs are in data/starfrost_ode.csv.
export const SEASON = {
    id: 'starfrost_ode',
    dataVerified: true,
    name: 'Starfrost Ode',
    nameVi: 'Khúc Ca Tinh Sương',
    currency: 'Frostbell Fruit',
    currencyVi: 'Quả Chuông Sương',
    points: 'Joy Points',
    pointsVi: 'Điểm Vui Vẻ',
    endTime: '2027-01-20T23:59:59Z',
    minHomeLevel: 10,
    crops: {
        radish: {
            slug: 'frostpine_needles',
            facility: 'Woodland',
            nameEn: 'Frostpine Needles',
            nameVi: 'Lá Thông Sương Tuyết',
            shortEn: 'Frostpine',
            shortVi: 'Lá Thông',
            seedCost: 4,
            sellValue: 82,
            points: 1,
            cycleTime: 1800,
            yieldPerHarvest: 8,
            environment: 'Adequate',
            facilityLevel: 1,
        },
        pepper: {
            slug: 'baby_ginger',
            facility: 'Farmland',
            nameEn: 'Baby Ginger',
            nameVi: 'Gừng Non',
            shortEn: 'Baby Ginger',
            shortVi: 'Gừng Non',
            seedCost: 4,
            sellValue: 98,
            points: 1,
            cycleTime: 1800,
            yieldPerHarvest: 8,
            environment: 'Warm',
            facilityLevel: 1,
        }
    },
    notesStartUnlocked: true,
    recipeNotes: [
        { name: 'ginger_dye' },
        { name: 'cedarwood_incense' },
        { name: 'pine_needle_wreath' },
        { name: 'pine_needle_ginger_tea' },
        { name: 'pine_needle_ginger_candy' },
        { name: 'pine_needle_gingerbread_house' },
        { name: 'gingerbread_man' },
        { name: 'pine_needle_coaster' },
        { name: 'ginger_yellow_scarf' },
        { name: 'gingerbread_man_stocking' },
    ],
};

// Full list of Starfrost Ode festival recipes with facilities, points, and unlock info
export const SEASON_RECIPES = [
    { name: 'pine_needle_dye', facility: 'Carousel Mill', points: 8, unlockRV: 10, note: false },
    { name: 'ginger_dye', facility: 'Carousel Mill', points: 8, unlockRV: 10, note: true },
    { name: 'gingerbread_base', facility: 'Blazing Stove', points: 8, unlockRV: 10, note: false },
    { name: 'cedarwood_incense', facility: 'Phonolfactory Table', points: 10, unlockRV: 10, note: true },
    { name: 'pine_needle_wreath', facility: 'Crafting Table', points: 20, unlockRV: 10, note: true },
    { name: 'pine_needle_ginger_tea', facility: 'Bouncy Brew Keg', points: 20, unlockRV: 10, note: true },
    { name: 'pine_needle_ginger_candy', facility: 'Blazing Stove', points: 20, unlockRV: 10, note: true },
    { name: 'pine_needle_gingerbread_house', facility: 'Crafting Table', points: 12, unlockRV: 10, note: true },
    { name: 'gingerbread_man', facility: 'Claw Game Cooker', points: 2, unlockRV: 10, note: true },
    { name: 'pine_needle_coaster', facility: 'Joy Wheel Loom', points: 2, unlockRV: 10, note: true },
    { name: 'ginger_yellow_scarf', facility: 'Joy Wheel Loom', points: 2, unlockRV: 10, note: true },
    { name: 'gingerbread_man_stocking', facility: 'Joy Wheel Loom', points: 4, unlockRV: 10, note: true },
];

export const SEASON_DISH_DATA = {
    pine_needle_dye: {
        name: 'pine_needle_dye',
        facility: 'Carousel Mill',
        radish: 8,
        pepper: 0,
        sellValue: 2090,
        points: 8,
        cycleTime: 108,
        secondaryRawCost: 782,
        utilityDemand: { Well: 17 },
        facilityUsage: { 'Carousel Mill': 1, 'Well': 1 },
        requiresFreshWater: true,
        protectedItems: ['fresh_water', 'quick_fresh_water'],
    },
    ginger_dye: {
        name: 'ginger_dye',
        facility: 'Carousel Mill',
        radish: 0,
        pepper: 8,
        sellValue: 2210,
        points: 8,
        cycleTime: 108,
        secondaryRawCost: 782,
        utilityDemand: { Well: 17 },
        facilityUsage: { 'Carousel Mill': 1, 'Well': 1 },
        requiresFreshWater: true,
        protectedItems: ['fresh_water', 'quick_fresh_water'],
    },
    gingerbread_base: {
        name: 'gingerbread_base',
        facility: 'Blazing Stove',
        radish: 0,
        pepper: 8,
        sellValue: 1500,
        points: 8,
        cycleTime: 108,
        secondaryRawCost: 50,
        extraFarmlandPlots: [{ item: 'wheat', count: 1, environment: null }],
        facilityUsage: { 'Blazing Stove': 1, 'Carousel Mill': 1 },
        protectedItems: ['wheatmeal', 'wheat', 'quick_wheat'],
        prepChain: [
            {
                facility: 'Carousel Mill',
                item_name: 'wheatmeal',
                cycleTime: 54,
                reasonVi: 'Sơ chế Bột Lúa Mì cho Phôi Bánh Gừng',
                reasonEn: 'Prep Wheatmeal for Gingerbread Base',
            },
        ],
    },
    cedarwood_incense: {
        name: 'cedarwood_incense',
        facility: 'Phonolfactory Table',
        radish: 8,
        pepper: 0,
        sellValue: 2080,
        points: 10,
        cycleTime: 108,
        secondaryRawCost: 672,
        utilityDemand: { 'Dewy House': 12 },
        facilityUsage: { 'Phonolfactory Table': 1, 'Dewy House': 1 },
        requiresAromathyst: true,
        protectedItems: ['aromathyst', 'quick_aromathyst'],
    },
    pine_needle_wreath: {
        name: 'pine_needle_wreath',
        facility: 'Crafting Table',
        radish: 8,
        pepper: 8,
        sellValue: 2590,
        points: 20,
        cycleTime: 162,
        secondaryRawCost: 312,
        extraFarmlandPlots: [{ item: 'rose', count: 1, environment: 'Cool' }],
        facilityUsage: { 'Crafting Table': 1 },
        protectedItems: ['rose'],
    },
    pine_needle_ginger_tea: {
        name: 'pine_needle_ginger_tea',
        facility: 'Bouncy Brew Keg',
        radish: 8,
        pepper: 8,
        sellValue: 3190,
        points: 20,
        cycleTime: 162,
        secondaryRawCost: 782,
        utilityDemand: { Well: 17 },
        facilityUsage: { 'Bouncy Brew Keg': 1, 'Well': 1 },
        requiresFreshWater: true,
        protectedItems: ['fresh_water', 'quick_fresh_water'],
    },
    pine_needle_ginger_candy: {
        name: 'pine_needle_ginger_candy',
        facility: 'Blazing Stove',
        radish: 8,
        pepper: 8,
        sellValue: 3920,
        points: 20,
        cycleTime: 216,
        secondaryRawCost: 854,
        utilityDemand: { Well: 8 },
        extraFarmlandPlots: [{ item: 'sugarcane', count: 1, environment: 'Scorching' }],
        facilityUsage: { 'Blazing Stove': 1, 'Simmering Pot': 1, 'Well': 1 },
        requiresRockCandy: true,
        requiresFreshWater: true,
        protectedItems: ['rock_candy', 'sugarcane', 'fresh_water', 'quick_fresh_water'],
        prepChain: [
            {
                facility: 'Simmering Pot',
                item_name: 'rock_candy',
                cycleTime: 108,
                is_emode: true,
                reasonVi: 'Sơ chế Đường Phèn cho Kẹo Gừng Lá Thông',
                reasonEn: 'Prep Rock Candy for Pine Needle Ginger Candy',
            },
        ],
    },
    pine_needle_gingerbread_house: {
        name: 'pine_needle_gingerbread_house',
        facility: 'Crafting Table',
        radish: 8,
        pepper: 8,
        sellValue: 2990,
        points: 12,
        cycleTime: 162,
        secondaryRawCost: 50,
        extraFarmlandPlots: [{ item: 'wheat', count: 1, environment: null }],
        facilityUsage: { 'Crafting Table': 1, 'Blazing Stove': 1, 'Carousel Mill': 1 },
        protectedItems: ['gingerbread_base', 'wheatmeal', 'wheat', 'quick_wheat'],
        prepChain: [
            {
                facility: 'Carousel Mill',
                item_name: 'wheatmeal',
                cycleTime: 54,
                reasonVi: 'Sơ chế Bột Lúa Mì cho Phôi Bánh Gừng',
                reasonEn: 'Prep Wheatmeal for Gingerbread Base',
            },
            {
                facility: 'Blazing Stove',
                item_name: 'gingerbread_base',
                cycleTime: 108,
                reasonVi: 'Sơ chế Phôi Bánh Gừng cho Nhà Bánh Gừng Lá Thông',
                reasonEn: 'Prep Gingerbread Base for Pine Needle Gingerbread House',
            },
        ],
    },
    gingerbread_man: {
        name: 'gingerbread_man',
        facility: 'Claw Game Cooker',
        radish: 0,
        pepper: 8,
        sellValue: 3800,
        points: 2,
        cycleTime: 216,
        secondaryRawCost: 904,
        utilityDemand: { Well: 8 },
        extraFarmlandPlots: [
            { item: 'wheat', count: 1, environment: null },
            { item: 'sugarcane', count: 1, environment: 'Scorching' },
        ],
        facilityUsage: { 'Claw Game Cooker': 1, 'Blazing Stove': 1, 'Carousel Mill': 1, 'Simmering Pot': 1, 'Well': 1 },
        requiresRockCandy: true,
        requiresFreshWater: true,
        protectedItems: ['gingerbread_base', 'wheatmeal', 'wheat', 'quick_wheat', 'rock_candy', 'sugarcane', 'fresh_water', 'quick_fresh_water'],
        prepChain: [
            {
                facility: 'Carousel Mill',
                item_name: 'wheatmeal',
                cycleTime: 54,
                reasonVi: 'Sơ chế Bột Lúa Mì cho Phôi Bánh Gừng',
                reasonEn: 'Prep Wheatmeal for Gingerbread Base',
            },
            {
                facility: 'Blazing Stove',
                item_name: 'gingerbread_base',
                cycleTime: 108,
                reasonVi: 'Sơ chế Phôi Bánh Gừng cho Bánh Gừng Hình Người',
                reasonEn: 'Prep Gingerbread Base for Gingerbread Man',
            },
            {
                facility: 'Simmering Pot',
                item_name: 'rock_candy',
                cycleTime: 108,
                is_emode: true,
                reasonVi: 'Sơ chế Đường Phèn cho Bánh Gừng Hình Người',
                reasonEn: 'Prep Rock Candy for Gingerbread Man',
            },
        ],
    },
    pine_needle_coaster: {
        name: 'pine_needle_coaster',
        facility: 'Joy Wheel Loom',
        radish: 8,
        pepper: 0,
        sellValue: 3090,
        points: 2,
        cycleTime: 162,
        secondaryRawCost: 1090,
        utilityDemand: { Well: 17 },
        extraFarmlandPlots: [{ item: 'cotton', count: 1, environment: null }],
        facilityUsage: { 'Joy Wheel Loom': 2, 'Carousel Mill': 1, 'Well': 1 },
        requiresFreshWater: true,
        protectedItems: ['pine_needle_dye', 'fresh_water', 'quick_fresh_water', 'cotton_thread', 'cotton'],
        prepChain: [
            {
                facility: 'Carousel Mill',
                item_name: 'pine_needle_dye',
                cycleTime: 108,
                reasonVi: 'Sơ chế Thuốc Nhuộm Lá Thông cho Lót Cốc Lá Thông',
                reasonEn: 'Prep Pine Needle Dye for Pine Needle Coaster',
            },
            {
                facility: 'Joy Wheel Loom',
                item_name: 'cotton_thread',
                cycleTime: 54,
                reasonVi: 'Sơ chế Sợi Bông cho Lót Cốc Lá Thông',
                reasonEn: 'Prep Cotton Thread for Pine Needle Coaster',
            },
        ],
    },
    ginger_yellow_scarf: {
        name: 'ginger_yellow_scarf',
        facility: 'Joy Wheel Loom',
        radish: 0,
        pepper: 8,
        sellValue: 3550,
        points: 2,
        cycleTime: 162,
        secondaryRawCost: 1342,
        utilityDemand: { Well: 17, 'Nimbus Bed': 4 },
        facilityUsage: { 'Joy Wheel Loom': 2, 'Carousel Mill': 1, 'Well': 1, 'Nimbus Bed': 1 },
        requiresFreshWater: true,
        requiresWool: true,
        protectedItems: ['ginger_dye', 'fresh_water', 'quick_fresh_water', 'woolen_yarn', 'wool', 'quick_wool'],
        prepChain: [
            {
                facility: 'Carousel Mill',
                item_name: 'ginger_dye',
                cycleTime: 108,
                reasonVi: 'Sơ chế Thuốc Nhuộm Vàng Nghệ cho Khăn Quàng Vàng Nghệ',
                reasonEn: 'Prep Ginger Dye for Ginger Yellow Scarf',
            },
            {
                facility: 'Joy Wheel Loom',
                item_name: 'woolen_yarn',
                cycleTime: 54,
                reasonVi: 'Sơ chế Sợi Len cho Khăn Quàng Vàng Nghệ',
                reasonEn: 'Prep Woolen Yarn for Ginger Yellow Scarf',
            },
        ],
    },
    gingerbread_man_stocking: {
        name: 'gingerbread_man_stocking',
        facility: 'Joy Wheel Loom',
        radish: 8,
        pepper: 8,
        sellValue: 5900,
        points: 4,
        cycleTime: 270,
        secondaryRawCost: 1872,
        utilityDemand: { Well: 34 },
        extraFarmlandPlots: [{ item: 'cotton', count: 1, environment: null }],
        facilityUsage: { 'Joy Wheel Loom': 2, 'Carousel Mill': 2, 'Well': 2 },
        requiresFreshWater: true,
        protectedItems: ['pine_needle_dye', 'ginger_dye', 'fresh_water', 'quick_fresh_water', 'cotton_fabric', 'cotton_thread', 'cotton'],
        prepChain: [
            {
                facility: 'Carousel Mill',
                item_name: 'pine_needle_dye',
                cycleTime: 108,
                reasonVi: 'Sơ chế Thuốc Nhuộm Lá Thông cho Tất Bánh Gừng Hình Người',
                reasonEn: 'Prep Pine Needle Dye for Gingerbread Man Stocking',
            },
            {
                facility: 'Carousel Mill',
                item_name: 'ginger_dye',
                cycleTime: 108,
                reasonVi: 'Sơ chế Thuốc Nhuộm Vàng Nghệ cho Tất Bánh Gừng Hình Người',
                reasonEn: 'Prep Ginger Dye for Gingerbread Man Stocking',
            },
            {
                facility: 'Joy Wheel Loom',
                item_name: 'cotton_thread',
                cycleTime: 54,
                reasonVi: 'Sơ chế Sợi Bông cho Vải Bông (Tất Bánh Gừng Hình Người)',
                reasonEn: 'Prep Cotton Thread for Cotton Fabric (Gingerbread Man Stocking)',
            },
            {
                facility: 'Joy Wheel Loom',
                item_name: 'cotton_fabric',
                cycleTime: 54,
                reasonVi: 'Sơ chế Vải Bông cho Tất Bánh Gừng Hình Người',
                reasonEn: 'Prep Cotton Fabric for Gingerbread Man Stocking',
            },
        ],
    },
};

export const HARVEST_MOON_RECIPES = [
    { name: 'harvest_platter', facility: 'Crafting Table', points: 8, unlockRV: 10, note: true },
    { name: 'umbral_hot_pot', facility: 'Blazing Stove', points: 8, unlockRV: 10, note: true },
    { name: 'umbral_pickle', facility: 'Pickling Jar', points: 8, unlockRV: 10, note: true },
    { name: 'umbral_sweet_and_spicy_sauce', facility: 'Simmering Pot', points: 8, unlockRV: 10, note: true },
    { name: 'roasted_waxing_moon_pepper', facility: 'Claw Game Cooker', points: 4, unlockRV: 10, note: false },
    { name: 'moondew_radish_slices', facility: 'Blazing Stove', points: 4, unlockRV: 10, note: false },
];

// What reaching each RV level costs: coins, plus raw Wood Blocks and Mineral Sand up to RV 6 and
// one Woodworking Bench item and one Chimney Kiln item from RV 7.
export const LEVEL_UP_COSTS = {
    2: { coins: 140, items: [['wood_block', 3]] },
    3: { coins: 800, items: [['wood_block', 25]] },
    4: { coins: 2900, items: [['wood_block', 100], ['mineral_sand', 120]] },
    5: { coins: 7300, items: [['wood_block', 550], ['mineral_sand', 250]] },
    6: { coins: 32000, items: [['wood_block', 1300], ['mineral_sand', 700]] },
    7: { coins: 69000, items: [['rough_lumber', 290], ['coarse_sifted_ore', 360]] },
    8: { coins: 180000, items: [['rough_lumber', 1100], ['coarse_sifted_ore', 640]] },
    9: { coins: 260000, items: [['rough_lumber', 1520], ['coarse_sifted_ore', 800]] },
    10: { coins: 510000, items: [['rough_lumber', 2000], ['coarse_sifted_ore', 2400]] },
    11: { coins: 680000, items: [['standard_planks', 320], ['sintered_ore_brick', 350]] },
    12: { coins: 1060000, items: [['standard_planks', 910], ['sintered_ore_brick', 480]] },
    13: { coins: 1930000, items: [['standard_planks', 1230], ['sintered_ore_brick', 760]] },
    14: { coins: 2620000, items: [['standard_planks', 1590], ['sintered_ore_brick', 1060]] },
    15: { coins: 3760000, items: [['laminated_beams', 390], ['refined_ore', 150]] },
    16: { coins: 4900000, items: [['laminated_beams', 480], ['refined_ore', 310]] },
    17: { coins: 8630000, items: [['laminated_beams', 630], ['refined_ore', 380]] },
    18: { coins: 11600000, items: [['laminated_beams', 800], ['refined_ore', 520]] },
    19: { coins: 17100000, items: [['densified_timber_component', 400], ['microcrystalline_ore_plate', 220]] },
    20: { coins: 20800000, items: [['densified_timber_component', 490], ['microcrystalline_ore_plate', 270]] },
    21: { coins: 34300000, items: [['densified_timber_component', 830], ['microcrystalline_ore_plate', 460]] },
    22: { coins: 52600000, items: [['densified_timber_component', 1190], ['microcrystalline_ore_plate', 1320]] },
    23: { coins: 98830000, items: [['faux_wood_frame', 370], ['ceramoclast_component', 390]] },
    24: { coins: 125750000, items: [['faux_wood_frame', 690], ['ceramoclast_component', 460]] },
    25: { coins: 152970000, items: [['faux_wood_frame', 830], ['ceramoclast_component', 520]] },
};

// The Woodworking Bench and Chimney Kiln chains, lowest tier first: what a player might have in
// stock toward a level-up.
export const LEVEL_UP_CHAINS = [
    ['wood_block', 'rough_lumber', 'standard_planks', 'laminated_beams', 'densified_timber_component', 'faux_wood_frame'],
    ['mineral_sand', 'coarse_sifted_ore', 'sintered_ore_brick', 'refined_ore', 'microcrystalline_ore_plate', 'ceramoclast_component'],
];

// How much ground each facility takes, in tiles, measured in game. Not all are square, and
// several sit on half tiles: the Blazing Stove snaps to a gridline of its own. The Storage Unit
// is here too, since a layout has to place it even though it produces nothing.
export const FACILITY_FOOTPRINTS = {
    'Farmland': [2, 2],
    'Woodland': [4, 4],
    'Mine': [5, 5],
    'Well': [2, 2],
    'Tidewhisper Sandcastle': [5, 5],
    'Dewy House': [2, 2],
    'Nimbus Bed': [5, 5],
    'Starfall Hammock': [5, 5],
    'Floral Windmill': [5, 5],
    'Heat Furnace': [1, 1],
    'Cooling Unit': [2, 2],
    'Sunlamp': [1, 1],
    'Carousel Mill': [5.5, 5.5],
    'Crafting Table': [4, 4],
    'Claw Game Cooker': [3.5, 3.5],
    'Simmering Pot': [1.5, 1.5],
    'Phonolfactory Table': [3.5, 3.5],
    'Bouncy Brew Keg': [3, 3],
    'Blazing Stove': [2.5, 1.75],
    'Pickling Jar': [2.5, 2],
    'Jukebox Dryer': [2.5, 2.5],
    'Joy Wheel Loom': [4, 4],
    'Woodworking Bench': [2, 1.5],
    'Chimney Kiln': [5.5, 5.5],
    'Dance Pad Polisher': [2.5, 2.5],
    'Aniipod Maker': [4.5, 4.5],
    'Storage Unit': [2, 2],
    'Hatchinator': [2, 2],
    'Crackle Generator': [2, 2],
    'Generator': [2, 2],
    'Crackle Power Pole': [1.5, 1.5],
    'Power Pole': [1.5, 1.5],
};

// Homeland functional districts for visual categorization and auto-layout grouping
export const LAYOUT_DISTRICTS = [
    { id: 'agriculture', nameVi: 'Nông Nghiệp', nameEn: 'Agriculture', color: '#10b981', icon: '🌾' },
    { id: 'kitchen', nameVi: 'Ẩm Thực & Bếp', nameEn: 'Kitchen & Food', color: '#f59e0b', icon: '🍳' },
    { id: 'industry', nameVi: 'Đại Công Xưởng', nameEn: 'Heavy Industry', color: '#3b82f6', icon: '⚙️' },
    { id: 'gathering', nameVi: 'Khai Thác & Rừng', nameEn: 'Forestry & Mining', color: '#14b8a6', icon: '🌲' },
    { id: 'leisure', nameVi: 'Nghỉ Dưỡng & Aniimo', nameEn: 'Leisure & Living', color: '#a855f7', icon: '✨' },
    { id: 'utility', nameVi: 'Hạ Tầng & Kho', nameEn: 'Utility & Storage', color: '#eab308', icon: '📦' },
];

export const LAYOUT_DISTRICT_BY_FACILITY = {
    'Farmland': 'agriculture',
    'Well': 'agriculture',
    'Dewy House': 'agriculture',
    'Heat Furnace': 'agriculture',
    'Cooling Unit': 'agriculture',
    'Sunlamp': 'agriculture',

    'Blazing Stove': 'kitchen',
    'Simmering Pot': 'kitchen',
    'Claw Game Cooker': 'kitchen',
    'Bouncy Brew Keg': 'kitchen',
    'Pickling Jar': 'kitchen',
    'Jukebox Dryer': 'kitchen',

    'Crafting Table': 'industry',
    'Woodworking Bench': 'industry',
    'Joy Wheel Loom': 'industry',
    'Carousel Mill': 'industry',
    'Chimney Kiln': 'industry',
    'Aniipod Maker': 'industry',
    'Dance Pad Polisher': 'industry',
    'Phonolfactory Table': 'industry',

    'Woodland': 'gathering',
    'Mine': 'gathering',

    'Nimbus Bed': 'leisure',
    'Starfall Hammock': 'leisure',
    'Tidewhisper Sandcastle': 'leisure',
    'Floral Windmill': 'leisure',
    'Hatchinator': 'leisure',

    'Storage Unit': 'utility',
    'Crackle Generator': 'utility',
    'Generator': 'utility',
    'Crackle Power Pole': 'utility',
    'Power Pole': 'utility',
};

export function getFacilityDistrict(facilityName) {
    if (!facilityName) return 'utility';
    const clean = facilityName.replace(/\s*\((Electric|Manual|Điện|Thủ công)\)$/i, '').trim();
    return LAYOUT_DISTRICT_BY_FACILITY[clean] || 'industry';
}

// The homeland: a 4x4 grid of plots, each 20 tiles wide and 15 tall, plot n opening at RV n (and
// all of them from RV 16). Rows from the top, by plot number; the first opens bottom middle.
export const HOMELAND_PLOT_SIZE = { w: 20, h: 15 };
export const HOMELAND_PLOTS = [
    [13, 14, 15, 16],
    [12, 7, 8, 9],
    [11, 4, 3, 6],
    [10, 2, 1, 5],
];

// An Aniimo carries four personalities at once, one from each of these opposed pairs, which the
// game shows as four letters over its portrait: INFP, ISFJ, ESTJ and so on. So one Aniimo can
// hold the bonus for up to four facilities, and can never hold it for two that want opposite
// personalities. Seven of the names are their own letter; S is Practical, confirmed in game.
export const PERSONALITY_PAIRS = [
    { letters: ['I', 'E'], names: ['Instinctive', 'Energetic'] },
    { letters: ['N', 'S'], names: ['Nimble', 'Practical'] },
    { letters: ['F', 'T'], names: ['Faithful', 'Tenacious'] },
    { letters: ['P', 'J'], names: ['Playful', 'Judicious'] },
];

/// The letter the game shows for a personality, and the personality it rules out.
export function personalityLetter(name) {
    const pair = PERSONALITY_PAIRS.find(p => p.names.includes(name));
    return pair ? pair.letters[pair.names.indexOf(name)] : null;
}

export function opposedPersonality(name) {
    const pair = PERSONALITY_PAIRS.find(p => p.names.includes(name));
    return pair ? pair.names[1 - pair.names.indexOf(name)] : null;
}

// Display order for facility categories. Auxiliary facilities (Storage Unit, power/climate
// buildings) are deliberately excluded here: they don't produce items.
export const FACILITY_CATEGORIES = ['Materials', 'Environment', 'Aniimo Materials', 'Wood & Ore Processing', 'Materials Processing'];

// Facility name -> category, so other pages can group by the same categories as the facility
// input cards (Materials/Aniimo Materials are grower facilities, Materials Processing is processor
// facilities).
export const FACILITY_CATEGORY_BY_NAME = new Map(FACILITIES.map(f => [f.name, f.category]));

// Highest RV (Homeland) level in the game.
export const MAX_HOME_LEVEL = 25;

// Highest level of each upgrade module at each RV level (index = RV level - 1).
export const MODULE_MAX_LEVELS = {
    // Ecological Module Lv.7 unlocks at RV 17; it gates the Quick Strawberry recipe (Farmland Lv.7); Lv.9 at RV 21 gates Quick Agave.
    ecological_module: [0, 0, 1, 1, 1, 1, 2, 3, 3, 3, 4, 5, 5, 6, 6, 6, 7, 8, 8, 8, 9, 9, 10, 10, 10],
    kitchen_module: [0, 1, 1, 2, 2, 2, 2, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 7, 7, 7, 7, 7, 7, 7],
    resource_detector: [0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 4, 5, 5, 6, 6, 7, 7, 8, 9, 9, 10, 11, 12, 13],
    crafting_module: [0, 0, 0, 0, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4, 4, 4, 5, 6, 7, 7, 7, 8, 8, 8, 9],
    // Rooftop Terrace modules.  These are displayed in the setup summary; the four
    // production modules above remain the only module fields accepted by the legacy solver.
    power_module: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 5, 6, 6, 6],
    plant_research_module: [0, 0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
    incubation_reaction_module: [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    signal_emitter: [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
};

// The value for RV level `homeLevel` in a per-RV list, keeping the last value past its end.
function atHomeLevel(list, homeLevel) {
    return list[Math.min(homeLevel, list.length) - 1];
}

// How many Aniimo can live on the homeland at each RV level (index = RV level - 1; `null` where
// unknown).
export const ANIIMO_MAX = [null, 8, 11, 14, 17, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 43, 44, 45, 46, 47, 48, 49, 50];

// Everything a player at `homeLevel` could have: each facility at its highest unlocked level, as
// many as that RV level allows (see `counts`), and every module at its cap for that RV level. Returns the same shapes simple
// mode sends to the solver: `{ facilities: { name: [{count, level}] }, modules }`.
export function simpleSetup(homeLevel) {
    const facilities = {};
    FACILITIES.forEach(f => {
        const unlocked = Object.entries(f.unlocks || {})
            .filter(([, need]) => need <= homeLevel)
            .map(([level]) => Number(level));
        if (unlocked.length === 0) {
            facilities[f.name] = [{ count: 0, level: 1 }];
            return;
        }
        facilities[f.name] = [{ count: atHomeLevel(f.counts, homeLevel), level: Math.max(...unlocked) }];
    });
    const modules = Object.fromEntries(
        Object.entries(MODULE_MAX_LEVELS).map(([module, caps]) => [module, atHomeLevel(caps, homeLevel)])
    );
    return { facilities, modules };
}



export const GENERATOR_POWER_RANGE = 11;
export const POLE_POWER_RANGE = 7;
export const POWER_POLE_COUNTS_BY_RV = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3];
