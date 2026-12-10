import test from 'node:test';
import assert from 'node:assert/strict';
import { integrateSeasonPlan } from '../season-plan-integration.js';

function makeDependencies(overrides = {}) {
    return {
        isSeasonActive: () => true,
        getRadishPlots: () => 2,
        getPepperPlots: () => 0,
        isVietnamese: () => false,
        selectOptimalSeasonDishes: () => [],
        facilityOverrides: [],
        lastEmodeCounts: {},
        simpleSetup: () => ({ facilities: {}, modules: {} }),
        selectedHomeLevel: () => 12,
        isQuickRecipeUnlocked: () => false,
        ...overrides,
    };
}

test('season integration leaves unsuccessful, inactive, or plot-free plans unchanged', () => {
    const plan = { success: true, coin_items: [], rate_per_second: 20 };
    const unsuccessfulPlan = { ...plan, success: false };
    assert.equal(integrateSeasonPlan(unsuccessfulPlan, makeDependencies()), unsuccessfulPlan);
    assert.equal(integrateSeasonPlan(plan, makeDependencies({ isSeasonActive: () => false })), plan);
    assert.equal(integrateSeasonPlan(plan, makeDependencies({ getRadishPlots: () => 0 })), plan);
});

test('native seasonal plans are not stitched a second time', () => {
    const plan = { success: true, rate_per_second: 20, season_points: 1 };
    assert.equal(integrateSeasonPlan(plan, makeDependencies({ nativeSeasonSolved: true })), plan);
});

test('season integration adds raw crop streams and updates level-up coin timing', () => {
    const plan = {
        success: true,
        coin_items: [],
        income_streams: [],
        rate_per_second: 10,
        environment_assignments: [],
        level_up: { requirements: [{ name: 'coins', need: 100, have: 50 }, { name: 'wood', need: 5, have: 0 }] },
    };
    const result = integrateSeasonPlan(plan, makeDependencies());

    assert.equal(result.rate_per_second, 10 + (2 * 8 / 1200) * 74);
    assert.equal(result.season_points, 2 * 8 / 1200);
    assert.deepEqual(result.coin_items.map(step => step.item_name), ['moondew_radish']);
    assert.equal(result.income_streams[0].item_name, 'moondew_radish');
    assert.equal(result.level_up.requirements[0].per_second, result.rate_per_second);
    assert.equal(result.level_up.requirements[0].seconds, 50 / result.rate_per_second);
    assert.equal(result.level_up.requirements[1].per_second, undefined);
});

test('season integration creates selected dish chain, preserves Scorching assignment, and uses electric quick utilities', () => {
    const dish = {
        name: 'harvest_platter',
        facility: 'Blazing Stove',
        radish: 8,
        pepper: 8,
        sellValue: 2500,
        points: 4,
        cycleTime: 203,
        prepChain: [{ facility: 'Simmering Pot', item_name: 'rock_candy', cycleTime: 108, reasonEn: 'Prep rock candy', reasonVi: 'Sơ chế kẹo đá' }],
    };
    const originalAssignment = { building: 'Heat Furnace', mode: 'Scorching', covered: [{ facility: 'Farmland', count: 2 }], layouts: [[]] };
    const result = integrateSeasonPlan({
        success: true,
        coin_items: [],
        income_streams: [],
        rate_per_second: 20,
        environment_assignments: [originalAssignment],
    }, makeDependencies({
        getRadishPlots: () => 5,
        getPepperPlots: () => 5,
        isVietnamese: () => true,
        selectOptimalSeasonDishes: () => [dish],
        facilityOverrides: [
            { facility: 'Well', electric_count: 1 },
            { facility: 'Simmering Pot', electric_count: 1 },
            { facility: 'Blazing Stove', electric_count: 1 },
        ],
        isQuickRecipeUnlocked: item => item === 'fresh_water' || item === 'sea_salt',
    }));

    assert.ok(result.coin_items.some(step => step.item_name === 'sugarcane' && step.environment === 'Scorching'));
    assert.ok(result.coin_items.some(step => step.item_name === 'quick_fresh_water' && step.is_emode));
    assert.ok(result.coin_items.some(step => step.item_name === 'rock_candy' && step.is_emode && step.reason === 'Sơ chế kẹo đá'));
    assert.ok(result.coin_items.some(step => step.item_name === 'harvest_platter' && step.is_emode));
    assert.ok(result.coin_items.some(step => step.item_name === 'quick_sea_salt'));
    assert.equal(result.environment_assignments[0].covered[0].count, 3);
    assert.deepEqual(result.environment_assignments[0].layouts[0], [{ facility: 'Farmland', x: 2, y: 0, size: 1 }]);
    assert.equal(originalAssignment.covered[0].count, 2);
    assert.equal(result.income_streams.find(stream => stream.item_name === 'harvest_platter').points, 4);
});

test('season integration correctly creates Sunlamp Adequate assignment for Adequate crops', () => {
    const result = integrateSeasonPlan({
        success: true,
        coin_items: [],
        income_streams: [],
        rate_per_second: 20,
        environment_assignments: [],
    }, makeDependencies({
        crop1Slug: 'magic_pumpkin',
        crop2Slug: 'memory_lanternfruit',
        crop1Environment: 'Adequate',
        crop2Environment: 'Adequate',
        getRadishPlots: () => 2,
        getPepperPlots: () => 2,
    }));

    const sunlamp = result.environment_assignments.find(a => a.building === 'Sunlamp' && a.mode === 'Adequate');
    assert.ok(sunlamp, 'Sunlamp Adequate assignment should be created');
    assert.equal(sunlamp.covered[0].count, 4);
});

test('season integration handles Woodland Adequate + Farmland Warm split and Starfrost Ode utilities', () => {
    const dish = {
        name: 'cedarwood_incense',
        facility: 'Phonolfactory Table',
        radish: 8,
        pepper: 0,
        sellValue: 2080,
        points: 10,
        cycleTime: 108,
        utilityDemand: { 'Dewy House': 12 },
        facilityUsage: { 'Phonolfactory Table': 1, 'Dewy House': 1 },
        requiresAromathyst: true,
    };
    const result = integrateSeasonPlan({
        success: true,
        coin_items: [],
        income_streams: [],
        rate_per_second: 20,
        environment_assignments: [],
    }, makeDependencies({
        crop1Slug: 'frostpine_needles',
        crop2Slug: 'baby_ginger',
        crop1Facility: 'Woodland',
        crop2Facility: 'Farmland',
        crop1CycleTime: 1800,
        crop2CycleTime: 1800,
        crop1SellValue: 82,
        crop2SellValue: 98,
        crop1Environment: 'Adequate',
        crop2Environment: 'Warm',
        getRadishPlots: () => 2,
        getPepperPlots: () => 1,
        selectOptimalSeasonDishes: () => [dish],
        simpleSetup: () => ({ facilities: { 'Dewy House': [{ count: 1, level: 2 }] }, modules: { resource_detector: 3 } }),
        isQuickRecipeUnlocked: item => item === 'aromathyst',
    }));

    const sunlamp = result.environment_assignments.find(a => a.building === 'Sunlamp' && a.mode === 'Adequate');
    const furnace = result.environment_assignments.find(a => a.building === 'Heat Furnace' && a.mode === 'Warm');
    assert.equal(sunlamp.covered[0].facility, 'Woodland');
    assert.equal(sunlamp.covered[0].count, 2);
    assert.equal(furnace.covered[0].facility, 'Farmland');
    assert.equal(furnace.covered[0].count, 1);
    assert.ok(result.coin_items.some(s => s.facility === 'Dewy House' && s.item_name === 'quick_aromathyst'));
    assert.ok(result.income_streams.some(s => s.item_name === 'frostpine_needles' && s.facility === 'Woodland'));
    assert.ok(result.income_streams.some(s => s.item_name === 'baby_ginger' && s.facility === 'Farmland'));
});
