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
