// Pure season optimization policies. Page state, recipe data, and names are injected.

function defaultUtilityCapacityPerUnit(facility, currentSetup) {
    const level = currentSetup?.[facility]?.[0]?.level;
    if (facility === 'Well') {
        return (level === undefined || level >= 3) ? (17 / 1800) : (8 / 1800);
    }
    if (facility === 'Dewy House') {
        return (level === undefined || level >= 2) ? (12 / 1800) : (4 / 2250);
    }
    if (facility === 'Nimbus Bed') {
        return (level === undefined || level >= 2) ? (6 / 1800) : (4 / 2250);
    }
    return Infinity;
}

function computeUtilityCap(info, currentSetup, utilityCapacityPerUnit) {
    if (!info.utilityDemand) return Infinity;
    let cap = Infinity;
    for (const [facility, needPerCraft] of Object.entries(info.utilityDemand)) {
        if (!needPerCraft || needPerCraft <= 0) continue;
        const dedicated = info.facilityUsage?.[facility] ?? 1;
        const perUnitCap = utilityCapacityPerUnit?.[facility] ?? defaultUtilityCapacityPerUnit(facility, currentSetup);
        if (Number.isFinite(perUnitCap)) {
            cap = Math.min(cap, (dedicated * perUnitCap) / needPerCraft);
        }
    }
    return cap;
}

function evaluateDishOnSupply({
    info,
    radishPerSec,
    pepperPerSec,
    crop1SellValue,
    crop2SellValue,
    baselineRate,
    currentSetup,
    utilityCapacityPerUnit,
}) {
    const maxFacilityCapacity = 1 / (info.cycleTime || 203);
    const utilityCap = computeUtilityCap(info, currentSetup, utilityCapacityPerUnit);
    let availableUnits = 0;
    if (info.radish > 0 && info.pepper > 0) {
        availableUnits = Math.min(radishPerSec / info.radish, pepperPerSec / info.pepper);
    } else if (info.radish > 0) {
        availableUnits = radishPerSec / info.radish;
    } else if (info.pepper > 0) {
        availableUnits = pepperPerSec / info.pepper;
    }

    const maxUnits = Math.max(0, Math.min(availableUnits, maxFacilityCapacity, utilityCap));
    const rawRate = maxUnits * (info.radish * crop1SellValue + info.pepper * crop2SellValue);
    const secondaryCostRate = maxUnits * (info.secondaryRawCost || 0);
    const maxRate = maxUnits * info.sellValue;
    const extraGain = maxRate - rawRate;
    const netExtraGain = extraGain - secondaryCostRate;
    const share = maxRate / (baselineRate + maxRate);
    return {
        ...info,
        maxUnits,
        maxRate,
        extraGain,
        netExtraGain,
        share,
    };
}

export function selectOptimalSeasonDishes({
    seasonActive,
    radishPlots,
    pepperPlots,
    selectedRecipes,
    dishData,
    getCurrentSetup,
    planRateEstimate = 40,
    crop1SellValue = 74,
    crop2SellValue = 74,
    crop1CycleTime = 1200,
    crop2CycleTime = 1200,
    crop1Yield = 8,
    crop2Yield = 8,
    utilityCapacityPerUnit = null,
}) {
    if (!seasonActive || (radishPlots <= 0 && pepperPlots <= 0)) return [];
    const userChecked = selectedRecipes || [];
    if (userChecked.length === 0) return [];

    const radishPerSec = (radishPlots * crop1Yield) / crop1CycleTime;
    const pepperPerSec = (pepperPlots * crop2Yield) / crop2CycleTime;
    const currentSetup = getCurrentSetup();
    const hasSufficientFacilities = dish => {
        const usage = dish.facilityUsage || { [dish.facility]: 1 };
        return Object.entries(usage).every(([facility, required]) =>
            (currentSetup[facility]?.[0]?.count || 0) >= required
        );
    };

    const baselineRate = Math.max(15, planRateEstimate || 40);
    const evaluated = [];
    for (const recipe of userChecked) {
        const info = dishData[recipe.name];
        if (!info || !hasSufficientFacilities(info)) continue;

        const ev = evaluateDishOnSupply({
            info,
            radishPerSec,
            pepperPerSec,
            crop1SellValue,
            crop2SellValue,
            baselineRate,
            currentSetup,
            utilityCapacityPerUnit,
        });
        if (ev.netExtraGain > 0 && ev.share >= 0.02 && ev.maxUnits > 1e-7) {
            evaluated.push(ev);
        }
    }
    if (evaluated.length === 0) return [];

    const hasFacilityConflict = (dishA, dishB) => {
        const usageA = dishA.facilityUsage || { [dishA.facility]: 1 };
        const usageB = dishB.facilityUsage || { [dishB.facility]: 1 };
        const facilities = new Set([...Object.keys(usageA), ...Object.keys(usageB)]);
        for (const facility of facilities) {
            if ((usageA[facility] || 0) + (usageB[facility] || 0) > (currentSetup[facility]?.[0]?.count || 0)) return true;
        }
        return false;
    };

    // Global 1-or-2 dish search maximizing netExtraGain (tie-break: maxRate, then points/sec)
    let bestCombo = null;
    let bestScore = [-Infinity, -Infinity, -Infinity];

    const isBetter = (score, best) => {
        const eps = 1e-6;
        if (Math.abs(score[0] - best[0]) > eps) return score[0] > best[0];
        if (Math.abs(score[1] - best[1]) > eps) return score[1] > best[1];
        return score[2] > best[2] + eps;
    };

    for (const dishA of evaluated) {
        const score1 = [dishA.netExtraGain, dishA.maxRate, dishA.points * dishA.maxUnits];
        if (isBetter(score1, bestScore)) {
            bestScore = score1;
            bestCombo = [dishA];
        }

        const remR = Math.max(0, radishPerSec - dishA.maxUnits * dishA.radish);
        const remP = Math.max(0, pepperPerSec - dishA.maxUnits * dishA.pepper);
        if (remR <= 1e-7 && remP <= 1e-7) continue;

        for (const dishB of evaluated) {
            if (dishB.name === dishA.name || hasFacilityConflict(dishA, dishB)) continue;
            const evalB = evaluateDishOnSupply({
                info: dishB,
                radishPerSec: remR,
                pepperPerSec: remP,
                crop1SellValue,
                crop2SellValue,
                baselineRate,
                currentSetup,
                utilityCapacityPerUnit,
            });
            if (evalB.netExtraGain <= 0 || evalB.share < 0.02 || evalB.maxUnits <= 1e-7) continue;

            const score2 = [
                dishA.netExtraGain + evalB.netExtraGain,
                dishA.maxRate + evalB.maxRate,
                dishA.points * dishA.maxUnits + evalB.points * evalB.maxUnits,
            ];
            if (isBetter(score2, bestScore)) {
                bestScore = score2;
                bestCombo = [dishA, evalB];
            }
        }
    }

    return bestCombo || [];
}

export function getSeasonFacilityUsage(dishes) {
    const usage = {};
    for (const dish of dishes || []) {
        const facilityUsage = dish.facilityUsage || { [dish.facility]: 1 };
        for (const [facility, count] of Object.entries(facilityUsage)) {
            usage[facility] = (usage[facility] || 0) + count;
        }
    }
    return usage;
}

export function calculateOptimalSeasonPlots(dishes, formatDishName = name => name, options = {}) {
    if (!dishes || dishes.length === 0) return { radish: 0, pepper: 0, dishNames: [] };

    const crop1CycleTime = options.crop1CycleTime || 1200;
    const crop2CycleTime = options.crop2CycleTime || 1200;
    const crop1Yield = options.crop1Yield || 8;
    const crop2Yield = options.crop2Yield || 8;
    const maxCrop1Plots = options.maxCrop1Plots ?? 10;
    const maxCrop2Plots = options.maxCrop2Plots ?? 10;

    let requiredRadishPerSec = 0;
    let requiredPepperPerSec = 0;
    const dishNames = [];
    for (const dish of dishes) {
        dishNames.push(formatDishName(dish.name));
        const maxFacilityUnits = 1 / (dish.cycleTime || 203);
        const utilityCap = computeUtilityCap(dish, options.currentSetup, options.utilityCapacityPerUnit);
        const effectiveUnits = Math.min(maxFacilityUnits, utilityCap);
        if (dish.radish > 0) requiredRadishPerSec += dish.radish * effectiveUnits;
        if (dish.pepper > 0) requiredPepperPerSec += dish.pepper * effectiveUnits;
    }

    const yieldPerSec1 = crop1Yield / crop1CycleTime;
    const yieldPerSec2 = crop2Yield / crop2CycleTime;
    let optimalRadish = requiredRadishPerSec > 0 ? Math.round(requiredRadishPerSec / yieldPerSec1) : 0;
    let optimalPepper = requiredPepperPerSec > 0 ? Math.round(requiredPepperPerSec / yieldPerSec2) : 0;
    if (optimalRadish >= 5 && optimalRadish <= 6) optimalRadish = 5;
    if (optimalPepper >= 5 && optimalPepper <= 6) optimalPepper = 5;
    optimalRadish = Math.max(0, Math.min(maxCrop1Plots, optimalRadish));
    optimalPepper = Math.max(0, Math.min(maxCrop2Plots, optimalPepper));
    return { radish: optimalRadish, pepper: optimalPepper, dishNames };
}
