// Integrates selected seasonal crops, dish chains, and income streams into a solved plan.
export function integrateSeasonPlan(plan, deps) {
    if (deps.nativeSeasonSolved || !plan || !plan.success || !deps.isSeasonActive()) return plan;
    const radishPlots = deps.getRadishPlots();
    const pepperPlots = deps.getPepperPlots();
    if (radishPlots <= 0 && pepperPlots <= 0) return plan;

    const crop1CycleTime = deps.crop1CycleTime || deps.crops?.radish?.cycleTime || 1200;
    const crop2CycleTime = deps.crop2CycleTime || deps.crops?.pepper?.cycleTime || 1200;
    const crop1Yield = deps.crop1Yield || deps.crops?.radish?.yieldPerHarvest || 8;
    const crop2Yield = deps.crop2Yield || deps.crops?.pepper?.yieldPerHarvest || 8;
    const crop1Facility = deps.crop1Facility || deps.crops?.radish?.facility || 'Farmland';
    const crop2Facility = deps.crop2Facility || deps.crops?.pepper?.facility || 'Farmland';

    let radishPerSec = (radishPlots * crop1Yield) / crop1CycleTime;
    let pepperPerSec = (pepperPlots * crop2Yield) / crop2CycleTime;

    const newSteps = [...(plan.coin_items || [])];
    const newStreams = [...(plan.income_streams || [])];
    const newAssignments = JSON.parse(JSON.stringify(plan.environment_assignments || []));
    let extraCoinsRate = 0;
    let seasonPointsRate = 0;
    const isVi = deps.isVietnamese();

    function addEnvAssignment(building, mode, facility, count) {
        if (!building || !mode || count <= 0) return;
        const existing = newAssignments.find(a => a.building === building && a.mode === mode);
        if (existing) {
            if (existing.covered) {
                const fc = existing.covered.find(c => c.facility === facility);
                if (fc) fc.count += count;
                else existing.covered.push({ facility, count });
            }
            if (existing.layouts && existing.layouts[0]) {
                existing.layouts[0].push({ facility, x: 2, y: 0, size: facility === 'Woodland' ? 2 : 1 });
            }
        } else {
            newAssignments.push({
                building,
                mode,
                units: 1,
                covered: [{ facility, count }],
                layouts: [[{ facility, x: 0, y: 1, size: facility === 'Woodland' ? 2 : 1 }]],
                partner: null,
                zone: null,
                pair_modes: null
            });
        }
    }

    function envToBuilding(env) {
        if (env === 'Adequate') return 'Sunlamp';
        if (env === 'Warm' || env === 'Scorching') return 'Heat Furnace';
        if (env === 'Cool' || env === 'Freeze') return 'Cooling Unit';
        return null;
    }

    // Add seasonal crop steps (respecting Woodland vs Farmland split)
    const crop1Slug = deps.crop1Slug || deps.crops?.radish?.slug || 'moondew_radish';
    const crop2Slug = deps.crop2Slug || deps.crops?.pepper?.slug || 'waxing_moon_pepper';
    const crop1Env = deps.crop1Environment !== undefined ? deps.crop1Environment : (deps.crops?.radish?.environment || null);
    const crop2Env = deps.crop2Environment !== undefined ? deps.crop2Environment : (deps.crops?.pepper?.environment || null);
    const seasonReason = isVi
        ? (deps.seasonNameVi ? `Canh tác ${deps.seasonNameVi}` : 'Canh tác Sự kiện Mùa vụ')
        : (deps.seasonName ? `${deps.seasonName} farming` : 'Seasonal event farming');

    if (radishPlots > 0) {
        newSteps.push({
            facility: crop1Facility,
            item_name: crop1Slug,
            facility_count: radishPlots,
            status: 'producing',
            cycle_time: crop1CycleTime,
            is_grower: true,
            reason: seasonReason,
            environment: crop1Env
        });
        addEnvAssignment(envToBuilding(crop1Env), crop1Env, crop1Facility, radishPlots);
    }
    if (pepperPlots > 0) {
        newSteps.push({
            facility: crop2Facility,
            item_name: crop2Slug,
            facility_count: pepperPlots,
            status: 'producing',
            cycle_time: crop2CycleTime,
            is_grower: true,
            reason: seasonReason,
            environment: crop2Env
        });
        addEnvAssignment(envToBuilding(crop2Env), crop2Env, crop2Facility, pepperPlots);
    }

    const optimalDishes = deps.selectOptimalSeasonDishes(plan.rate_per_second);
    const { facilities: curFacs, modules: curMods } = deps.simpleSetup(deps.selectedHomeLevel());

    // Declarative extra Farmland plots (sugarcane, wheat, rose, cotton)
    const extraPlotSpecs = new Map();
    for (const dish of optimalDishes) {
        for (const extra of dish.extraFarmlandPlots || []) {
            if (!extraPlotSpecs.has(extra.item)) {
                extraPlotSpecs.set(extra.item, { ...extra });
            } else {
                const prev = extraPlotSpecs.get(extra.item);
                prev.count = Math.max(prev.count, extra.count || 1);
            }
        }
        if (!dish.extraFarmlandPlots && (dish.requiresRockCandy || dish.name === 'moondew_radish_slices' || dish.name === 'harvest_platter' || dish.name === 'candied_lanternfruit' || dish.name === 'honey_glazed_pumpkin_cup')) {
            if (!extraPlotSpecs.has('sugarcane')) {
                extraPlotSpecs.set('sugarcane', { item: 'sugarcane', count: 1, environment: 'Scorching' });
            }
        }
    }

    const extraReasonMap = {
        sugarcane: { vi: 'Dùng cho Đường Phèn; phần còn lại bán trực tiếp', en: 'Used for rock_candy; the rest sells directly' },
        wheat: { vi: 'Dùng cho Bột Lúa Mì (Phôi Bánh Gừng); phần còn lại bán trực tiếp', en: 'Used for wheatmeal; the rest sells directly' },
        rose: { vi: 'Dùng cho Vòng Hoa Lá Thông; phần còn lại bán trực tiếp', en: 'Used for Pine Needle Wreath; the rest sells directly' },
        cotton: { vi: 'Dùng cho Sợi Bông / Vải Bông; phần còn lại bán trực tiếp', en: 'Used for Cotton Thread / Fabric; the rest sells directly' },
    };

    for (const [baseItem, spec] of extraPlotSpecs.entries()) {
        const useQuick = deps.isQuickRecipeUnlocked(baseItem, curFacs, curMods);
        const itemName = useQuick ? `quick_${baseItem}` : baseItem;
        const cycleTime = baseItem === 'wheat' ? (useQuick ? 1200 : 240) : 2400;
        const reasons = extraReasonMap[baseItem] || { vi: 'Nguyên liệu sự kiện; phần còn lại bán trực tiếp', en: 'Event ingredient; the rest sells directly' };
        newSteps.push({
            facility: 'Farmland',
            item_name: itemName,
            facility_count: spec.count || 1,
            status: 'producing',
            cycle_time: cycleTime,
            is_grower: true,
            reason: isVi ? reasons.vi : reasons.en,
            environment: spec.environment || null
        });
        if (spec.environment) {
            addEnvAssignment(envToBuilding(spec.environment), spec.environment, 'Farmland', spec.count || 1);
        }
    }

    // Helper checking whether a facility count is electrified
    function checkStepEmode(fac, count = 1) {
        const ovr = deps.facilityOverrides.find(o => o.facility === fac);
        let cap = (deps.lastEmodeCounts && deps.lastEmodeCounts[fac]) || 0;
        if (ovr && typeof ovr.electric_count === 'number') {
            cap = ovr.electric_count;
        }
        const alreadyUsed = newSteps
            .filter(s => s.facility && s.facility.replace(/ \(Electric\)$/, '') === fac && s.is_emode && s.status === 'producing')
            .reduce((sum, s) => sum + (s.facility_count || 1), 0);
        return (alreadyUsed + count) <= cap;
    }

    // Utility: Well (Fresh Water)
    const wellCountNeeded = optimalDishes.reduce((sum, d) => sum + (d.facilityUsage?.Well || 0), 0);
    const needsFreshWater = extraPlotSpecs.has('sugarcane') || wellCountNeeded > 0 || optimalDishes.some(d => d.requiresFreshWater || d.name === 'umbral_hot_pot' || d.name === 'golden_lantern_pumpkin_soup' || d.name === 'gleam_fruit_nectar' || d.name === 'sparkling_fruit_juice');
    if (needsFreshWater) {
        const wellCount = Math.max(1, wellCountNeeded);
        const wellElectric = checkStepEmode('Well', wellCount);
        const useQuickWater = deps.isQuickRecipeUnlocked('fresh_water', curFacs, curMods);
        const waterItem = useQuickWater ? 'quick_fresh_water' : 'fresh_water';
        newSteps.push({
            facility: 'Well',
            item_name: waterItem,
            facility_count: wellCount,
            status: 'producing',
            cycle_time: useQuickWater ? 1800 : 2250,
            is_grower: false,
            is_emode: wellElectric,
            is_manual: !wellElectric,
            aniimo: wellElectric ? null : { ability: 'Water', level: 4, personality_bonus: true },
            reason: isVi ? 'Dùng cho công thức sự kiện; phần còn lại bán trực tiếp' : 'Used for event dishes; the rest sells directly',
            environment: null
        });
    }

    // Utility: Dewy House (Aromathyst)
    const dewyCountNeeded = optimalDishes.reduce((sum, d) => sum + (d.facilityUsage?.['Dewy House'] || 0), 0);
    if (dewyCountNeeded > 0 || optimalDishes.some(d => d.requiresAromathyst)) {
        const dewyCount = Math.max(1, dewyCountNeeded);
        const useQuickAroma = deps.isQuickRecipeUnlocked('aromathyst', curFacs, curMods);
        newSteps.push({
            facility: 'Dewy House',
            item_name: useQuickAroma ? 'quick_aromathyst' : 'aromathyst',
            facility_count: dewyCount,
            status: 'producing',
            cycle_time: useQuickAroma ? 1800 : 2250,
            is_grower: false,
            reason: isVi ? 'Dùng cho Hương Tuyết Tùng; phần còn lại bán trực tiếp' : 'Used for Cedarwood Incense; the rest sells directly',
            environment: null
        });
    }

    // Utility: Nimbus Bed (Wool)
    const nimbusCountNeeded = optimalDishes.reduce((sum, d) => sum + (d.facilityUsage?.['Nimbus Bed'] || 0), 0);
    if (nimbusCountNeeded > 0 || optimalDishes.some(d => d.requiresWool)) {
        const nimbusCount = Math.max(1, nimbusCountNeeded);
        const useQuickWool = deps.isQuickRecipeUnlocked('wool', curFacs, curMods);
        newSteps.push({
            facility: 'Nimbus Bed',
            item_name: useQuickWool ? 'quick_wool' : 'wool',
            facility_count: nimbusCount,
            status: 'producing',
            cycle_time: useQuickWool ? 1800 : 2250,
            is_grower: false,
            reason: isVi ? 'Dùng cho Sợi Len (Khăn Quàng Vàng Nghệ); phần còn lại bán trực tiếp' : 'Used for Woolen Yarn (Ginger Yellow Scarf); the rest sells directly',
            environment: null
        });
    }

    // Main dishes + prep chains
    const wellCapPerUnit = (curFacs?.Well?.[0]?.level === undefined || curFacs.Well[0].level >= 3) ? (17 / 1800) : (8 / 1800);
    const dewyCapPerUnit = (curFacs?.['Dewy House']?.[0]?.level === undefined || curFacs['Dewy House'][0].level >= 2) ? (12 / 1800) : (4 / 2250);
    const nimbusCapPerUnit = (curFacs?.['Nimbus Bed']?.[0]?.level === undefined || curFacs['Nimbus Bed'][0].level >= 2) ? (6 / 1800) : (4 / 2250);
    const utilCaps = { Well: wellCapPerUnit, 'Dewy House': dewyCapPerUnit, 'Nimbus Bed': nimbusCapPerUnit };

    const dishReasonPrefix = isVi
        ? (deps.seasonNameVi ? `Món ${deps.seasonNameVi}` : 'Món sự kiện')
        : (deps.seasonName ? `${deps.seasonName} dish` : 'Festival dish');

    for (const dish of optimalDishes) {
        const maxFacCapacity = 1 / (dish.cycleTime || 203);
        let utilityCap = Infinity;
        for (const [fac, needPerCraft] of Object.entries(dish.utilityDemand || {})) {
            if (!needPerCraft || needPerCraft <= 0) continue;
            const dedicated = dish.facilityUsage?.[fac] ?? 1;
            const perUnit = utilCaps[fac];
            if (perUnit) {
                utilityCap = Math.min(utilityCap, (dedicated * perUnit) / needPerCraft);
            }
        }

        let availUnits = 0;
        if (dish.radish > 0 && dish.pepper > 0) {
            availUnits = Math.min(radishPerSec / dish.radish, pepperPerSec / dish.pepper);
        } else if (dish.radish > 0) {
            availUnits = radishPerSec / dish.radish;
        } else if (dish.pepper > 0) {
            availUnits = pepperPerSec / dish.pepper;
        }

        const units = Math.min(availUnits, maxFacCapacity, utilityCap);

        if (dish.radish > 0) radishPerSec = Math.max(0, radishPerSec - units * dish.radish);
        if (dish.pepper > 0) pepperPerSec = Math.max(0, pepperPerSec - units * dish.pepper);

        if (units > 1e-7) {
            const coinsPerSec = units * dish.sellValue;
            const ptsPerSec = units * dish.points;
            extraCoinsRate += coinsPerSec;
            seasonPointsRate += ptsPerSec;

            if (dish.prepChain) {
                for (const prep of dish.prepChain) {
                    const prepElectric = checkStepEmode(prep.facility, 1);
                    newSteps.push({
                        facility: prep.facility,
                        item_name: prep.item_name,
                        facility_count: 1,
                        status: 'producing',
                        cycle_time: prep.cycleTime,
                        is_grower: false,
                        is_emode: prepElectric,
                        is_manual: !prepElectric,
                        reason: isVi ? prep.reasonVi : prep.reasonEn,
                        environment: null
                    });
                }
            }

            const dishElectric = checkStepEmode(dish.facility, 1);
            newSteps.push({
                facility: dish.facility,
                item_name: dish.name,
                facility_count: 1,
                status: 'producing',
                cycle_time: dish.cycleTime || 203,
                is_grower: false,
                is_emode: dishElectric,
                is_manual: !dishElectric,
                reason: `${dishReasonPrefix} (+${dish.points} ${isVi ? 'điểm' : 'pts'})`,
                environment: null
            });

            newStreams.push({
                item_name: dish.name,
                facility: dish.facility,
                sell_value: dish.sellValue,
                rate_per_second: coinsPerSec,
                units_per_second: units,
                lead_time_seconds: 0,
                total_units: 0,
                total_value: 0,
                points: dish.points
            });
        }
    }

    // Legacy Sea Salt support for backward compatibility
    const saltDishes = optimalDishes.filter(d => d.requiresSeaSalt || d.name === 'roasted_waxing_moon_pepper' || d.name === 'harvest_platter' || d.name === 'umbral_sweet_and_spicy_sauce' || d.name === 'sea_salt_roasted_pumpkin' || d.name === 'honey_glazed_pumpkin_cup');
    if (saltDishes.length > 0) {
        const useQuickSalt = deps.isQuickRecipeUnlocked('sea_salt', curFacs, curMods);
        newSteps.push({
            facility: 'Tidewhisper Sandcastle',
            item_name: useQuickSalt ? 'quick_sea_salt' : 'sea_salt',
            facility_count: 1,
            status: 'producing',
            cycle_time: useQuickSalt ? 2250 : 1800,
            is_grower: false,
            reason: isVi ? 'Dùng cho món sự kiện; phần còn lại bán trực tiếp' : 'Used for event dishes; the rest sells directly',
            environment: null
        });
    }

    const crop1SellValue = deps.crop1SellValue !== undefined ? deps.crop1SellValue : (deps.crops?.radish?.sellValue ?? 74);
    const crop2SellValue = deps.crop2SellValue !== undefined ? deps.crop2SellValue : (deps.crops?.pepper?.sellValue ?? 74);
    const crop1Points = deps.crop1Points !== undefined ? deps.crop1Points : (deps.crops?.radish?.points ?? 1);
    const crop2Points = deps.crop2Points !== undefined ? deps.crop2Points : (deps.crops?.pepper?.points ?? 1);

    if (radishPerSec > 1e-7) {
        const coinsPerSec = radishPerSec * crop1SellValue;
        const ptsPerSec = radishPerSec * crop1Points;
        extraCoinsRate += coinsPerSec;
        seasonPointsRate += ptsPerSec;
        newStreams.push({
            item_name: crop1Slug,
            facility: crop1Facility,
            sell_value: crop1SellValue,
            rate_per_second: coinsPerSec,
            units_per_second: radishPerSec,
            lead_time_seconds: 0,
            total_units: 0,
            total_value: 0,
            points: crop1Points
        });
    }

    if (pepperPerSec > 1e-7) {
        const coinsPerSec = pepperPerSec * crop2SellValue;
        const ptsPerSec = pepperPerSec * crop2Points;
        extraCoinsRate += coinsPerSec;
        seasonPointsRate += ptsPerSec;
        newStreams.push({
            item_name: crop2Slug,
            facility: crop2Facility,
            sell_value: crop2SellValue,
            rate_per_second: coinsPerSec,
            units_per_second: pepperPerSec,
            lead_time_seconds: 0,
            total_units: 0,
            total_value: 0,
            points: crop2Points
        });
    }

    let updatedLevelUp = plan.level_up;
    if (plan.level_up && plan.level_up.requirements) {
        const newRatePerSec = plan.rate_per_second + extraCoinsRate;
        const newReqs = plan.level_up.requirements.map(r => {
            if (r.name === 'coins') {
                const short = Math.max(0, r.need - r.have);
                const seconds = short <= 0 ? 0 : (newRatePerSec > 0 ? short / newRatePerSec : null);
                return { ...r, per_second: newRatePerSec, seconds };
            }
            return r;
        });
        updatedLevelUp = {
            ...plan.level_up,
            requirements: newReqs
        };
    }

    return {
        ...plan,
        coin_items: newSteps,
        income_streams: newStreams,
        environment_assignments: newAssignments,
        rate_per_second: plan.rate_per_second + extraCoinsRate,
        season_points: seasonPointsRate,
        level_up: updatedLevelUp
    };
}
