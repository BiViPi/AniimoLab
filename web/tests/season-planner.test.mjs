import test from 'node:test';
import assert from 'node:assert/strict';
import {
    selectOptimalSeasonDishes,
    getSeasonFacilityUsage,
    calculateOptimalSeasonPlots,
} from '../season-planner.js';

const makeDish = (name, { radish = 0, pepper = 0, sellValue = 3000, points = 4, cycleTime = 200, facility, facilityUsage } = {}) => ({
    name, radish, pepper, sellValue, points, cycleTime,
    facility: facility || name,
    facilityUsage: facilityUsage || { [facility || name]: 1 },
});

test('season planner chooses complementary single-crop dishes when facilities do not conflict', () => {
    const pepperDish = makeDish('pepper_dish', { pepper: 8, points: 5, facility: 'Pepper Cooker' });
    const radishDish = makeDish('radish_dish', { radish: 8, points: 4, facility: 'Radish Cooker' });
    const selected = selectOptimalSeasonDishes({
        seasonActive: true,
        radishPlots: 1,
        pepperPlots: 1,
        selectedRecipes: [{ name: 'pepper_dish' }, { name: 'radish_dish' }],
        dishData: { pepper_dish: pepperDish, radish_dish: radishDish },
        getCurrentSetup: () => ({ 'Pepper Cooker': [{ count: 1 }], 'Radish Cooker': [{ count: 1 }] }),
        planRateEstimate: 40,
    });

    assert.deepEqual(selected.map(dish => dish.name), ['pepper_dish', 'radish_dish']);
    assert.ok(selected.every(dish => dish.maxRate > dish.extraGain));
});

test('season planner rejects facility conflicts and unavailable recipes', () => {
    const first = makeDish('first', { radish: 8, sellValue: 4000, facility: 'Shared Cooker' });
    const second = makeDish('second', { pepper: 8, sellValue: 3000, facility: 'Shared Cooker' });
    const unavailable = makeDish('unavailable', { pepper: 8, sellValue: 9000, facility: 'Locked Cooker' });
    const selected = selectOptimalSeasonDishes({
        seasonActive: true,
        radishPlots: 2,
        pepperPlots: 2,
        selectedRecipes: [{ name: 'first' }, { name: 'second' }, { name: 'unavailable' }],
        dishData: { first, second, unavailable },
        getCurrentSetup: () => ({ 'Shared Cooker': [{ count: 1 }] }),
        planRateEstimate: 40,
    });

    assert.deepEqual(selected.map(dish => dish.name), ['first']);
});

test('season planner pairs a combo dish with a crop-specific dish that uses excess plots', () => {
    const combo = makeDish('combo', { radish: 8, pepper: 8, sellValue: 9000, facility: 'Combo Cooker' });
    const radishDish = makeDish('radish_dish', { radish: 8, sellValue: 4000, facility: 'Radish Cooker' });
    const selected = selectOptimalSeasonDishes({
        seasonActive: true,
        radishPlots: 2,
        pepperPlots: 1,
        selectedRecipes: [{ name: 'combo' }, { name: 'radish_dish' }],
        dishData: { combo, radish_dish: radishDish },
        getCurrentSetup: () => ({ 'Combo Cooker': [{ count: 1 }], 'Radish Cooker': [{ count: 1 }] }),
    });
    assert.deepEqual(selected.map(dish => dish.name), ['combo', 'radish_dish']);
});

test('season planner excludes recipes below the two percent revenue-share threshold', () => {
    const lowGain = makeDish('low_gain', { radish: 8, sellValue: 4000, facility: 'Low Gain Cooker' });
    const selected = selectOptimalSeasonDishes({
        seasonActive: true,
        radishPlots: 1,
        pepperPlots: 0,
        selectedRecipes: [{ name: 'low_gain' }],
        dishData: { low_gain: lowGain },
        getCurrentSetup: () => ({ 'Low Gain Cooker': [{ count: 1 }] }),
        planRateEstimate: 1_000_000,
    });
    assert.deepEqual(selected, []);
});

test('season planner does not read facility setup when event, plots, or selected dishes are absent', () => {
    let setupReads = 0;
    const options = {
        seasonActive: true,
        radishPlots: 0,
        pepperPlots: 0,
        selectedRecipes: [{ name: 'dish' }],
        dishData: { dish: makeDish('dish', { pepper: 8 }) },
        getCurrentSetup: () => { setupReads++; return {}; },
    };
    assert.deepEqual(selectOptimalSeasonDishes({ ...options, seasonActive: false }), []);
    assert.deepEqual(selectOptimalSeasonDishes(options), []);
    assert.deepEqual(selectOptimalSeasonDishes({ ...options, pepperPlots: 1, selectedRecipes: [] }), []);
    assert.equal(setupReads, 0);
});

test('season facility usage aggregates prep-chain facility counts', () => {
    const usage = getSeasonFacilityUsage([
        { facility: 'Stove', facilityUsage: { Stove: 1, Pot: 1 } },
        { facility: 'Pot', facilityUsage: { Pot: 1 } },
    ]);
    assert.deepEqual(usage, { Stove: 1, Pot: 2 });
});

test('season plot calculation applies the sweet spot and clamps each crop to ten plots', () => {
    const sweetSpot = calculateOptimalSeasonPlots([
        { name: 'combo', radish: 8, pepper: 8, cycleTime: 203 },
    ], name => `Pretty ${name}`);
    assert.deepEqual(sweetSpot, { radish: 5, pepper: 5, dishNames: ['Pretty combo'] });

    const capped = calculateOptimalSeasonPlots([
        { name: 'high-demand', radish: 100, pepper: 0, cycleTime: 1 },
    ], name => name);
    assert.equal(capped.radish, 10);
    assert.equal(capped.pepper, 0);
});

test('season planner caps throughput by utilityDemand and pairs water-limited dish with zero-water dish', () => {
    const stocking = {
        name: 'gingerbread_man_stocking',
        facility: 'Joy Wheel Loom',
        radish: 8,
        pepper: 8,
        sellValue: 5900,
        points: 4,
        cycleTime: 270,
        secondaryRawCost: 1872,
        utilityDemand: { Well: 34 },
        facilityUsage: { 'Joy Wheel Loom': 2, 'Carousel Mill': 2, 'Well': 2 },
    };
    const house = {
        name: 'pine_needle_gingerbread_house',
        facility: 'Crafting Table',
        radish: 8,
        pepper: 8,
        sellValue: 2990,
        points: 12,
        cycleTime: 162,
        secondaryRawCost: 50,
        facilityUsage: { 'Crafting Table': 1, 'Blazing Stove': 1, 'Carousel Mill': 1 },
    };
    const selected = selectOptimalSeasonDishes({
        seasonActive: true,
        radishPlots: 2,
        pepperPlots: 2,
        selectedRecipes: [{ name: 'gingerbread_man_stocking' }, { name: 'pine_needle_gingerbread_house' }],
        dishData: { gingerbread_man_stocking: stocking, pine_needle_gingerbread_house: house },
        getCurrentSetup: () => ({
            'Joy Wheel Loom': [{ count: 2 }],
            'Carousel Mill': [{ count: 3 }],
            'Well': [{ count: 2, level: 3 }],
            'Crafting Table': [{ count: 2 }],
            'Blazing Stove': [{ count: 2 }],
        }),
        crop1SellValue: 82,
        crop2SellValue: 98,
        crop1CycleTime: 1800,
        crop2CycleTime: 1800,
    });
    assert.deepEqual(selected.map(d => d.name), ['gingerbread_man_stocking', 'pine_needle_gingerbread_house']);
    assert.ok(Math.abs(selected[0].maxUnits - (1 / 1800)) < 1e-9);
});

test('season plot calculation supports 1800s cycleTime and utility caps', () => {
    const res = calculateOptimalSeasonPlots([
        {
            name: 'cedarwood_incense',
            radish: 8,
            pepper: 0,
            cycleTime: 108,
            utilityDemand: { 'Dewy House': 12 },
            facilityUsage: { 'Phonolfactory Table': 1, 'Dewy House': 1 },
        },
    ], name => name, {
        crop1CycleTime: 1800,
        crop2CycleTime: 1800,
        currentSetup: { 'Dewy House': [{ count: 1, level: 2 }] },
    });
    assert.equal(res.radish, 1);
    assert.equal(res.pepper, 0);
});
