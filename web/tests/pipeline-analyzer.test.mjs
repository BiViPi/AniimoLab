import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildProductionDag,
    computePipelineLeadTimes,
    computeMachineIdleAndBurstDynamics,
    simulateDiscreteHorizon,
    analyzePipelinePlan,
} from '../pipeline-analyzer.js';

test('buildProductionDag constructs proper DAG and topological order', () => {
    const mockRecipeMap = new Map([
        ['wheat', { name: 'wheat', raw_materials: [], required_amount: [], yield_amount: 5, production_time: 180, cost: 0 }],
        ['flour', { name: 'flour', raw_materials: ['wheat'], required_amount: [5], yield_amount: 1, production_time: 45, cost: 0 }],
        ['bread', { name: 'bread', raw_materials: ['flour'], required_amount: [2], yield_amount: 1, production_time: 90, cost: 0, sell_value: 300 }],
    ]);

    const mockPlan = {
        success: true,
        coin_items: [
            { item_name: 'bread', facility: 'Blazing Stove', facility_count: 1, cycle_time: 90, status: 'Producing' },
            { item_name: 'flour', facility: 'Carousel Mill', facility_count: 1, cycle_time: 45, status: 'Producing' },
            { item_name: 'wheat', facility: 'Farmland', facility_count: 2, cycle_time: 180, status: 'Producing', is_grower: true },
        ],
        income_streams: [{ item_name: 'bread', sell_value: 300 }],
    };

    const dag = buildProductionDag(mockPlan, mockRecipeMap);
    assert.ok(dag);
    assert.equal(dag.topoOrder[0], 'wheat');
    assert.equal(dag.topoOrder[1], 'flour');
    assert.equal(dag.topoOrder[2], 'bread');
});

test('computePipelineLeadTimes respects batch accumulation threshold', () => {
    const mockRecipeMap1 = new Map([
        ['rose', { name: 'rose', raw_materials: [], yield_amount: 8, production_time: 1800 }],
        ['rose_concentrate', { name: 'rose_concentrate', raw_materials: ['rose'], required_amount: [12], yield_amount: 1, production_time: 135 }],
    ]);

    const plan1 = {
        success: true,
        coin_items: [
            { item_name: 'rose', facility: 'Farmland', facility_count: 1, cycle_time: 1800, status: 'Producing', is_grower: true },
            { item_name: 'rose_concentrate', facility: 'Simmering Pot', facility_count: 1, cycle_time: 135, status: 'Producing' },
        ],
    };

    const dag1 = buildProductionDag(plan1, mockRecipeMap1);
    computePipelineLeadTimes(dag1);
    const rcNode1 = dag1.nodes.get('rose_concentrate');
    assert.equal(rcNode1.lead_time, 3600); // 2 cycles of rose

    const plan2 = {
        success: true,
        coin_items: [
            { item_name: 'rose', facility: 'Farmland', facility_count: 2, cycle_time: 1800, status: 'Producing', is_grower: true },
            { item_name: 'rose_concentrate', facility: 'Simmering Pot', facility_count: 1, cycle_time: 135, status: 'Producing' },
        ],
    };

    const dag2 = buildProductionDag(plan2, mockRecipeMap1);
    computePipelineLeadTimes(dag2);
    const rcNode2 = dag2.nodes.get('rose_concentrate');
    assert.equal(rcNode2.lead_time, 1800); // 1 cycle only
});

test('computeMachineIdleAndBurstDynamics detects idle time from burst processing', () => {
    const mockRecipeMap = new Map([
        ['wheat', { name: 'wheat', raw_materials: [], yield_amount: 10, production_time: 1800 }],
        ['flour', { name: 'flour', raw_materials: ['wheat'], required_amount: [10], yield_amount: 1, production_time: 54 }],
    ]);

    const plan = {
        success: true,
        coin_items: [
            { item_name: 'wheat', facility: 'Farmland', facility_count: 2, cycle_time: 1800, status: 'Producing', is_grower: true },
            { item_name: 'flour', facility: 'Carousel Mill', facility_count: 1, cycle_time: 54, status: 'Producing' },
        ],
    };

    const dag = buildProductionDag(plan, mockRecipeMap);
    computePipelineLeadTimes(dag);
    computeMachineIdleAndBurstDynamics(dag);

    const flourNode = dag.nodes.get('flour');
    assert.equal(flourNode.t_busy, 108);
    assert.equal(flourNode.t_idle, 1692);
    assert.ok(flourNode.idle_ratio >= 0.9);
});

test('simulateDiscreteHorizon and analyzePipelinePlan correctly models 10h and 24h revenue gap', () => {
    // Realistic multi-tier model (RV 19 chocolate + strawberry stream)
    const mockRecipeMap = new Map([
        ['cocoa', { name: 'cocoa', raw_materials: [], yield_amount: 6, production_time: 1800, cost: 122 }],
        ['deep_rock_spring_water', { name: 'deep_rock_spring_water', raw_materials: [], yield_amount: 6, production_time: 1125, cost: 0 }],
        ['cocoa_powder', { name: 'cocoa_powder', raw_materials: ['cocoa'], required_amount: [6], yield_amount: 1, production_time: 45, cost: 0 }],
        ['malt_sugar', { name: 'malt_sugar', raw_materials: ['deep_rock_spring_water'], required_amount: [6], yield_amount: 1, production_time: 135, cost: 0 }],
        ['cocoa_spread', { name: 'cocoa_spread', raw_materials: ['cocoa_powder', 'malt_sugar'], required_amount: [1, 1], yield_amount: 1, production_time: 180, cost: 0 }],
        ['cranberry_chocolate', { name: 'cranberry_chocolate', raw_materials: ['cocoa_spread'], required_amount: [1], yield_amount: 1, production_time: 225, cost: 0, sell_value: 13480 }],
        ['quick_strawberry', { name: 'quick_strawberry', raw_materials: [], yield_amount: 26, production_time: 1800, cost: 32, sell_value: 61 }],
    ]);

    const nominalHourly = 300000;
    const plan = {
        success: true,
        currency: 'coins',
        rate_per_second: nominalHourly / 3600,
        coin_items: [
            { item_name: 'cocoa', facility: 'Woodland', facility_count: 8, cycle_time: 1800, status: 'Producing', is_grower: true },
            { item_name: 'deep_rock_spring_water', facility: 'Well', facility_count: 4, cycle_time: 1125, status: 'Producing' },
            { item_name: 'cocoa_powder', facility: 'Carousel Mill', facility_count: 1, cycle_time: 45, status: 'Producing' },
            { item_name: 'malt_sugar', facility: 'Simmering Pot', facility_count: 1, cycle_time: 135, status: 'Producing' },
            { item_name: 'cocoa_spread', facility: 'Simmering Pot', facility_count: 1, cycle_time: 180, status: 'Producing' },
            { item_name: 'cranberry_chocolate', facility: 'Blazing Stove', facility_count: 2, cycle_time: 225, status: 'Producing', reason: 'Sells directly' },
            { item_name: 'quick_strawberry', facility: 'Farmland', facility_count: 38, cycle_time: 1800, status: 'Producing', is_grower: true, reason: 'Sells directly' },
        ],
        income_streams: [
            { item_name: 'cranberry_chocolate', facility: 'Blazing Stove', sell_value: 13480, rate_per_second: 172544 / 3600 },
            { item_name: 'quick_strawberry', facility: 'Farmland', sell_value: 61, rate_per_second: (38 * 26 * 61) / 1800 },
        ],
    };

    const analyzed = analyzePipelinePlan(plan, { recipeMap: mockRecipeMap });
    assert.ok(analyzed.pipeline_analysis);
    const pa = analyzed.pipeline_analysis;

    // Lead time should be non-zero (37m 30s = 2250s)
    assert.ok(pa.lead_time_seconds >= 1800);
    assert.equal(pa.lead_time_formatted, '37p 30s');

    // Effective hourly rate should be reported and non-zero
    assert.ok(pa.effective_10h.effective_hourly_rate > 0);
    assert.ok(pa.effective_10h.wip_value > 0);
    assert.ok(pa.effective_24h.effective_hourly_rate > 0);
    assert.ok(pa.facility_metrics['Blazing Stove']);
    assert.ok(pa.facility_metrics['Simmering Pot']);
});

test('merges duplicate itemKey steps for split Jukebox Dryer and multi-mode Electric + Prismana Mine', () => {
    const recipeMap = new Map([
        ['agave', { name: 'agave', raw_materials: [], yield_amount: 10, production_time: 1800, cost: 0 }],
        ['agave_fiber', { name: 'agave_fiber', raw_materials: ['agave'], required_amount: [5], yield_amount: 1, production_time: 180, sell_value: 200 }],
        ['silver_ore', { name: 'silver_ore', raw_materials: [], yield_amount: 6, production_time: 1500, cost: 0 }],
        ['silver_ingot', { name: 'silver_ingot', raw_materials: ['silver_ore'], required_amount: [10], yield_amount: 1, production_time: 90, sell_value: 500 }],
    ]);

    const plan = {
        success: true,
        rate_per_second: 10,
        coin_items: [
            { item_name: 'agave', facility: 'Farmland', facility_count: 2, cycle_time: 1800, status: 'Producing', is_grower: true },
            { item_name: 'agave_fiber', facility: 'Jukebox Dryer (Prismana)', facility_count: 1, cycle_time: 180, status: 'Producing', reason: 'Sells directly' },
            { item_name: 'agave_fiber', facility: 'Jukebox Dryer (Prismana)', facility_count: 1, cycle_time: 180, status: 'Producing', reason: 'Sells directly' },
            { item_name: 'silver_ore', facility: 'Mine (Electric)', facility_count: 1, cycle_time: 1500, status: 'Producing' },
            { item_name: 'silver_ore', facility: 'Mine (Prismana)', facility_count: 1, cycle_time: 1125, status: 'Producing' },
            { item_name: 'silver_ingot', facility: 'Chimney Kiln', facility_count: 1, cycle_time: 90, status: 'Producing', reason: 'Sells directly' },
        ],
        income_streams: [
            { item_name: 'agave_fiber', sell_value: 200 },
            { item_name: 'silver_ingot', sell_value: 500 },
        ],
    };

    const dag = buildProductionDag(plan, recipeMap);
    const fiberNode = dag.nodes.get('agave_fiber');
    assert.equal(fiberNode.sources.length, 2);
    assert.equal(fiberNode.facility_count, 2);
    assert.equal(fiberNode.cycle_time, 180);

    const oreNode = dag.nodes.get('silver_ore');
    assert.equal(oreNode.sources.length, 2);
    assert.equal(oreNode.facility_count, 2);
    assert.ok(Math.abs(oreNode.cycle_time - (9000 / 7)) < 1e-6);

    computePipelineLeadTimes(dag);
    // Prismana yields 6 at 1125s (< 10), Electric yields 6 at 1500s -> 12 >= 10 at 1500s
    assert.equal(oreNode.completion_time, 1125);
    assert.equal(dag.nodes.get('silver_ingot').lead_time, 1500);

    const sim10h = simulateDiscreteHorizon(dag, plan, 10);
    // Agave produces 20*2*10 = 400 units -> 80 batches of agave_fiber (both dryers combined can process 2*floor(34200/180)=380)
    assert.equal(sim10h.sold_map.agave_fiber.units_sold, 80);
    // Electric (24*6=144) + Prismana (32*6=192) = 336 silver_ore -> 33 batches of silver_ingot
    assert.equal(sim10h.sold_map.silver_ingot.units_sold, 33);

    const analyzed = analyzePipelinePlan(plan, { recipeMap });
    assert.ok(analyzed.pipeline_analysis.facility_metrics['Mine (Electric)']);
    assert.ok(analyzed.pipeline_analysis.facility_metrics['Mine (Prismana)']);
});

test('caps processors by solver busy_units and shares tight upstream inputs proportionally without starving sibling lines', () => {
    const recipeMap = new Map([
        ['orange_flower', { name: 'orange_flower', raw_materials: [], yield_amount: 10, production_time: 1800, cost: 0 }],
        ['orange_flower_incense', { name: 'orange_flower_incense', raw_materials: ['orange_flower'], required_amount: [1], yield_amount: 1, production_time: 180, sell_value: 100 }],
        ['lotion', { name: 'lotion', raw_materials: ['orange_flower'], required_amount: [1], yield_amount: 1, production_time: 180, sell_value: 200 }],
        ['aromathyst', { name: 'aromathyst', raw_materials: ['orange_flower'], required_amount: [1], yield_amount: 1, production_time: 180, sell_value: 300 }],
    ]);

    // Case 1: busy_units prevents incense from overshooting machine capacity and starving lotion/aromathyst
    const balancedPlan = {
        success: true,
        coin_items: [
            { item_name: 'orange_flower', facility: 'Farmland', facility_count: 1, cycle_time: 1800, status: 'Producing', is_grower: true },
            { item_name: 'orange_flower_incense', facility: 'Simmering Pot', facility_count: 1, busy_units: 0.2, cycle_time: 180, status: 'Producing', reason: 'Sells directly' },
            { item_name: 'lotion', facility: 'Simmering Pot', facility_count: 1, busy_units: 0.4, cycle_time: 180, status: 'Producing', reason: 'Sells directly' },
            { item_name: 'aromathyst', facility: 'Simmering Pot', facility_count: 1, busy_units: 0.4, cycle_time: 180, status: 'Producing', reason: 'Sells directly' },
        ],
        income_streams: [
            { item_name: 'orange_flower_incense', sell_value: 100 },
            { item_name: 'lotion', sell_value: 200 },
            { item_name: 'aromathyst', sell_value: 300 },
        ],
    };

    const dagBalanced = buildProductionDag(balancedPlan, recipeMap);
    computePipelineLeadTimes(dagBalanced);
    const resBalanced = simulateDiscreteHorizon(dagBalanced, balancedPlan, 10);
    // effectiveTime = 36000 - 1800 = 34200; incense target = floor(34200 * 0.2 / 180) = 38; lotion/aromathyst = 76 each (total 190 <= 200)
    assert.equal(resBalanced.sold_map.orange_flower_incense.units_sold, 38);
    assert.equal(resBalanced.sold_map.lotion.units_sold, 76);
    assert.equal(resBalanced.sold_map.aromathyst.units_sold, 76);

    // Case 2: when total demand (38 + 95 + 95 = 228) exceeds available 200 units, proportional sharing keeps all three running
    const tightPlan = {
        success: true,
        coin_items: [
            { item_name: 'orange_flower', facility: 'Farmland', facility_count: 1, cycle_time: 1800, status: 'Producing', is_grower: true },
            { item_name: 'orange_flower_incense', facility: 'Simmering Pot', facility_count: 1, busy_units: 0.2, cycle_time: 180, status: 'Producing', reason: 'Sells directly' },
            { item_name: 'lotion', facility: 'Simmering Pot', facility_count: 1, busy_units: 0.5, cycle_time: 180, status: 'Producing', reason: 'Sells directly' },
            { item_name: 'aromathyst', facility: 'Simmering Pot', facility_count: 1, busy_units: 0.5, cycle_time: 180, status: 'Producing', reason: 'Sells directly' },
        ],
        income_streams: [
            { item_name: 'orange_flower_incense', sell_value: 100 },
            { item_name: 'lotion', sell_value: 200 },
            { item_name: 'aromathyst', sell_value: 300 },
        ],
    };

    const dagTight = buildProductionDag(tightPlan, recipeMap);
    computePipelineLeadTimes(dagTight);
    const resTight = simulateDiscreteHorizon(dagTight, tightPlan, 10);
    assert.equal(resTight.sold_map.orange_flower_incense.units_sold, 33);
    assert.equal(resTight.sold_map.lotion.units_sold, 83);
    assert.equal(resTight.sold_map.aromathyst.units_sold, 84);
});

test('matches quick_ sales items against base income_streams names and populates both sold_map keys', () => {
    const recipeMap = new Map([
        ['quick_scales', { name: 'quick_scales', raw_materials: [], yield_amount: 10, production_time: 1800, cost: 0, sell_value: 150 }],
        ['quick_deep_rock_spring_water', { name: 'quick_deep_rock_spring_water', raw_materials: [], yield_amount: 6, production_time: 900, cost: 0 }],
        ['quick_aromathyst', { name: 'quick_aromathyst', raw_materials: ['deep_rock_spring_water'], required_amount: [6], yield_amount: 2, production_time: 180, sell_value: 800 }],
    ]);

    const plan = {
        success: true,
        coin_items: [
            { item_name: 'quick_scales', facility: 'Fishery', facility_count: 1, cycle_time: 1800, status: 'Producing' },
            { item_name: 'quick_deep_rock_spring_water', facility: 'Well', facility_count: 1, cycle_time: 900, status: 'Producing' },
            { item_name: 'quick_aromathyst', facility: 'Simmering Pot', facility_count: 1, cycle_time: 180, status: 'Producing' },
        ],
        income_streams: [
            { item_name: 'scales', facility: 'Fishery', units_per_second: 10 / 1800, rate_per_second: (10 * 150) / 1800 },
            { item_name: 'aromathyst', facility: 'Simmering Pot', units_per_second: 2 / 900, rate_per_second: (2 * 800) / 900 },
        ],
    };

    const analyzed = analyzePipelinePlan(plan, { recipeMap });
    const s10 = analyzed.pipeline_analysis.effective_10h.sold_map;
    assert.ok(s10.quick_scales);
    assert.ok(s10.scales);
    assert.equal(s10.quick_scales.units_sold, 200);
    assert.equal(s10.scales, s10.quick_scales);

    assert.ok(s10.quick_aromathyst);
    assert.ok(s10.aromathyst);
    assert.ok(s10.quick_aromathyst.units_sold > 0);
    assert.equal(s10.aromathyst, s10.quick_aromathyst);
});

test('per-item hourly_rate reflects net profit and does not exceed nominal net profit at matching unit rate', () => {
    const recipeMap = new Map([
        ['strawberry', { name: 'strawberry', raw_materials: [], yield_amount: 26, production_time: 1800, cost: 32, sell_value: 61 }],
        ['rose', { name: 'rose', raw_materials: [], yield_amount: 10, production_time: 1800, cost: 100 }],
        ['rose_incense', { name: 'rose_incense', raw_materials: ['rose'], required_amount: [1], yield_amount: 1, production_time: 90, sell_value: 100 }],
    ]);

    const nominalStrawberryRate = (26 * 61 - 32) / 1800; // 1554 / 1800 -> 3108/h net (vs 3172/h gross)
    const nominalIncenseRate = (10 * 100 - 100) / 1800; // 900 / 1800 -> 1800/h net (vs 2000/h gross)

    const plan = {
        success: true,
        rate_per_second: nominalStrawberryRate + nominalIncenseRate,
        coin_items: [
            { item_name: 'strawberry', facility: 'Farmland', facility_count: 1, cycle_time: 1800, status: 'Producing', is_grower: true, reason: 'Sells directly' },
            { item_name: 'rose', facility: 'Farmland', facility_count: 1, cycle_time: 1800, status: 'Producing', is_grower: true },
            { item_name: 'rose_incense', facility: 'Simmering Pot', facility_count: 1, cycle_time: 90, status: 'Producing', reason: 'Sells directly' },
        ],
        income_streams: [
            { item_name: 'strawberry', facility: 'Farmland', units_per_second: 26 / 1800, rate_per_second: nominalStrawberryRate },
            { item_name: 'rose_incense', facility: 'Simmering Pot', units_per_second: 10 / 1800, rate_per_second: nominalIncenseRate },
        ],
    };

    const analyzed = analyzePipelinePlan(plan, { recipeMap });
    const s10 = analyzed.pipeline_analysis.effective_10h.sold_map;
    assert.equal(s10.strawberry.units_sold, 520);
    assert.equal(s10.strawberry.revenue, 31720);
    assert.equal(s10.strawberry.net_revenue, 31080);
    assert.equal(s10.strawberry.hourly_rate, 3108);
    assert.ok(s10.strawberry.hourly_rate <= Math.round(nominalStrawberryRate * 3600));

    assert.equal(s10.rose_incense.units_sold, 200);
    assert.equal(s10.rose_incense.revenue, 20000);
    assert.equal(s10.rose_incense.net_revenue, 18000);
    assert.equal(s10.rose_incense.hourly_rate, 1800);
    assert.ok(s10.rose_incense.hourly_rate <= Math.round(nominalIncenseRate * 3600));
});
