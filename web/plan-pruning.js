const RAW_ANIIMO_MATERIALS = new Set([
    'aromathyst', 'quick_aromathyst',
    'star', 'quick_star',
    'sea_salt', 'quick_sea_salt', 'pearl',
    'wool', 'quick_wool', 'petals',
    'scales', 'quick_scales',
    'honey', 'quick_petals', 'sweet_cone', 'quick_sweet_cone',
    'shimmering_conch_shards', 'quick_shimmering_conch_shards', 'gold_speck_cap', 'quick_pearl',
]);

const SEASON_PROTECTED_ITEMS = new Map([
    // Season 3: Starfrost Ode
    ['pine_needle_dye', ['fresh_water', 'quick_fresh_water']],
    ['ginger_dye', ['fresh_water', 'quick_fresh_water']],
    ['gingerbread_base', ['wheatmeal', 'wheat', 'quick_wheat']],
    ['cedarwood_incense', ['aromathyst', 'quick_aromathyst']],
    ['pine_needle_wreath', ['rose']],
    ['pine_needle_ginger_tea', ['fresh_water', 'quick_fresh_water']],
    ['pine_needle_ginger_candy', ['rock_candy', 'sugarcane', 'fresh_water', 'quick_fresh_water']],
    ['pine_needle_gingerbread_house', ['gingerbread_base', 'wheatmeal', 'wheat', 'quick_wheat']],
    ['gingerbread_man', ['gingerbread_base', 'wheatmeal', 'wheat', 'quick_wheat', 'rock_candy', 'sugarcane', 'fresh_water', 'quick_fresh_water']],
    ['pine_needle_coaster', ['pine_needle_dye', 'fresh_water', 'quick_fresh_water', 'cotton_thread', 'cotton']],
    ['ginger_yellow_scarf', ['ginger_dye', 'fresh_water', 'quick_fresh_water', 'woolen_yarn', 'wool', 'quick_wool']],
    ['gingerbread_man_stocking', ['pine_needle_dye', 'ginger_dye', 'fresh_water', 'quick_fresh_water', 'cotton_fabric', 'cotton_thread', 'cotton']],
    // Legacy Season 1 & 2
    ['roasted_waxing_moon_pepper', ['sea_salt', 'quick_sea_salt']],
    ['harvest_platter', ['sea_salt', 'quick_sea_salt', 'rock_candy', 'quick_rock_candy', 'sugarcane', 'fresh_water', 'quick_fresh_water']],
    ['umbral_sweet_and_spicy_sauce', ['sea_salt', 'quick_sea_salt']],
    ['moondew_radish_slices', ['rock_candy', 'quick_rock_candy', 'sugarcane', 'fresh_water', 'quick_fresh_water']],
    ['umbral_hot_pot', ['fresh_water', 'quick_fresh_water']],
]);

export function createPlanPruningPolicy({
    unlockedSpecial = [],
    selectedSeasonDishes = new Set(),
    activePriorities = [],
    seasonActive = false,
    isRV20Endgame = false,
}) {
    if (isRV20Endgame) return null;

    const userPicks = new Set([...unlockedSpecial, ...selectedSeasonDishes, ...activePriorities]);
    if (seasonActive) {
        for (const dish of selectedSeasonDishes) {
            for (const item of SEASON_PROTECTED_ITEMS.get(dish) || []) userPicks.add(item);
        }
    }

    function shouldPruneItem(itemName, share) {
        const baseName = itemName.replace(/^quick_/, '');
        if (userPicks.has(itemName) || userPicks.has(baseName)) return false;
        if (baseName === 'milled_rice') return false;
        return (RAW_ANIIMO_MATERIALS.has(itemName) || RAW_ANIIMO_MATERIALS.has(baseName)) && share <= 0.02;
    }

    return { shouldPruneItem };
}

export async function runPlanPruning({
    plan,
    input,
    bestSetup,
    solve,
    isCurrent = () => true,
    unlockedSpecial = [],
    selectedSeasonDishes = new Set(),
    activePriorities = [],
    seasonActive = false,
    isRV20Endgame = false,
    planContext = null,
}) {
    if (!plan?.success || !plan.income_streams || plan.rate_per_second <= 0) {
        return { plan, input };
    }

    const policy = createPlanPruningPolicy({
        unlockedSpecial,
        selectedSeasonDishes,
        activePriorities,
        seasonActive,
        isRV20Endgame,
    });
    if (!policy) return { plan, input };

    let currentPlan = plan;
    for (let pass = 1; pass <= 3; pass++) {
        const totalRate = currentPlan.rate_per_second;
        if (!totalRate || totalRate <= 0) break;

        const lowShareItems = [];
        for (const stream of currentPlan.income_streams || []) {
            const share = stream.rate_per_second / totalRate;
            if (policy.shouldPruneItem(stream.item_name, share)) {
                const baseName = stream.item_name.replace(/^quick_/, '');
                lowShareItems.push(stream.item_name, baseName, `quick_${baseName}`);
            }
        }

        const uniqueToPrune = [...new Set(lowShareItems)].filter(itemName => !(input.exclude || []).includes(itemName));
        if (uniqueToPrune.length === 0) break;

        const newExclusions = [...new Set([...(input.exclude || []), ...uniqueToPrune])];
        const prunedInput = {
            ...input,
            exclude: newExclusions,
            emode_facilities: input.emode_facilities || [],
            emode_facility_counts: input.emode_facility_counts || {},
            emode_tier_counts: input.emode_tier_counts || [],
            power_grid_rate: input.power_grid_rate ?? 1.0,
            required_emode_tiers: input.required_emode_tiers || [],
        };
        const prunedJson = await solve('find_plan', JSON.stringify({ ...prunedInput, aniimo: bestSetup }));
        if (!isCurrent()) return { plan: currentPlan, input, cancelled: true };

        const prunedPlan = JSON.parse(prunedJson);
        const keepsUserSelections = [...unlockedSpecial].every(spec => {
            const wasInCurrent = (currentPlan?.income_streams || []).some(stream =>
                stream.item_name === spec || stream.item_name.replace(/^quick_/, '') === spec
            );
            if (!wasInCurrent) return true;
            return (prunedPlan?.income_streams || []).some(stream =>
                stream.item_name === spec || stream.item_name.replace(/^quick_/, '') === spec
            );
        });
        const keepsCoins = (prunedPlan?.rate_per_second || 0) >= (currentPlan?.rate_per_second || 0) * (1 - 1e-4);
        const keepsPriorities = (currentPlan?.priorities || []).every(basePriority => {
            const candidatePriority = (prunedPlan?.priorities || []).find(priority => priority.target === basePriority.target);
            return basePriority.per_second <= 1e-6 || (candidatePriority && candidatePriority.per_second >= basePriority.per_second * (1 - 1e-4));
        });
        const isViable = prunedPlan && prunedPlan.success && (!planContext?.levelUp || Boolean(prunedPlan.level_up))
            && keepsUserSelections && keepsCoins && keepsPriorities;
        if (!isViable) break;

        currentPlan = prunedPlan;
        input.exclude = newExclusions;
    }

    return { plan: currentPlan, input };
}
