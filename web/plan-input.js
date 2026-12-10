// Builds the solver input from page state through injected readers and game policies.
// The builder owns the derived exclusions and reservations; it does not read the DOM itself.
export function createPlanInputBuilder(deps) {
    return function buildPlanInputValues() {
        const homeLevel = deps.getHomeLevel();
        const { facilities, modules } = deps.simpleSetup(homeLevel);
        const excluded = [...deps.getExcludedRecipes()];

        const woodlandTier = facilities.Woodland?.[0]?.level || 1;
        const woodlandCropsByLevel = {
            1: ['willow_wood'],
            2: ['bamboo', 'lemon'],
            3: ['cherry_blossom', 'apple', 'maple_syrup', 'quick_bamboo'],
            4: ['palm_bark', 'chestnut', 'walnut', 'quick_lemon'],
            5: ['natural_rubber', 'coconut', 'quick_maple_syrup'],
            6: ['cocoa', 'orange_flower', 'quick_coconut'],
        };
        const keepAppleForSeason = deps.isSeasonActive() && (deps.selectedSeasonDishes.has('umbral_pickle') || deps.selectedSeasonDishes.has('wonder_pickled_platter'));

        if (homeLevel < 22) {
            for (const [level, crops] of Object.entries(woodlandCropsByLevel)) {
                if (Number(level) >= woodlandTier) continue;
                for (const crop of crops) {
                    if (keepAppleForSeason && crop === 'apple') continue;
                    if (!excluded.includes(crop)) excluded.push(crop);
                }
            }
        }

        const craftingTableLevel = facilities['Crafting Table']?.[0]?.level || 1;
        if (craftingTableLevel < 6 && !excluded.includes('pearl')) excluded.push('pearl');

        for (const [rawItem] of Object.entries(deps.quickRecipeUnlocks)) {
            if (deps.isQuickRecipeUnlocked(rawItem, facilities, modules) && !excluded.includes(rawItem)) {
                excluded.push(rawItem);
            }
        }

        if (deps.isSeasonActive()) {
            const optimalDishes = deps.selectOptimalSeasonDishes();
            const crop1Facility = deps.crop1Facility || 'Farmland';
            const crop2Facility = deps.crop2Facility || 'Farmland';

            const extraByItem = new Map();
            for (const dish of optimalDishes) {
                for (const extra of dish.extraFarmlandPlots || []) {
                    extraByItem.set(extra.item, Math.max(extraByItem.get(extra.item) || 0, extra.count || 1));
                }
                if (!dish.extraFarmlandPlots && (dish.requiresRockCandy || dish.name === 'moondew_radish_slices' || dish.name === 'harvest_platter' || dish.name === 'candied_magic_pumpkin' || dish.name === 'wonder_night_platter')) {
                    extraByItem.set('sugarcane', Math.max(extraByItem.get('sugarcane') || 0, 1));
                }
            }
            let extraFarmlandPlots = 0;
            for (const count of extraByItem.values()) extraFarmlandPlots += count;

            const deductPlots = (facilityName, plots) => {
                if (plots <= 0 || !facilities[facilityName]?.[0]) return;
                const avail = facilities[facilityName][0].count || 0;
                facilities[facilityName][0].count = Math.max(0, avail - Math.min(avail, plots));
            };

            deductPlots(crop1Facility, deps.getSeasonRadishPlots());
            deductPlots(crop2Facility, deps.getSeasonPepperPlots());
            deductPlots('Farmland', extraFarmlandPlots);

            for (const [facility, count] of Object.entries(deps.getSeasonFacilityUsage())) {
                if (facilities[facility]?.[0]) {
                    facilities[facility][0].count = Math.max(0, facilities[facility][0].count - count);
                }
            }
        }

        return {
            home_level: homeLevel,
            currency: 'coins',
            priorities: deps.getActivePriorities(),
            prioritize_byproducts: false,
            level_up: deps.getLevelUpInput(),
            exclude: excluded,
            season: deps.isSeasonActive(),
            emode_facilities: [],
            emode_facility_counts: {},
            power_grid_rate: deps.getPowerGridRate(),
            production_aniimo_cap: deps.getProductionAniimoCap(),
            power_poles: homeLevel >= 12 ? deps.getPowerPoleCount() : 0,
            specialist_quotas: deps.getSpecialistQuotas(),
            facility_overrides: deps.getFacilityOverrides(),
            facilities,
            modules,
        };
    };
}
