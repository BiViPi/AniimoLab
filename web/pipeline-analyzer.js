// Pipeline and Discrete Schedule Analyzer for AniimoLab
// Evaluates real-world multi-echelon precedence DAGs, batch accumulation lead times,
// burst wave starvation (idle), WIP inventory, and discrete 10h/24h cash revenues.

export const cleanItemName = name => (name || '').replace(/__(specialist|manual|by\d+|uncovered)$/, '').trim();
export const baseItemName = name => {
    const clean = cleanItemName(name);
    return clean.startsWith('quick_') ? clean.slice(6) : clean;
};

export function buildProductionDag(plan, recipeMap = null) {
    if (!plan || !Array.isArray(plan.coin_items)) return null;

    const map = recipeMap || (typeof window !== 'undefined' ? window.ALL_RECIPES_MAP : null) || new Map();
    const isProducing = s => String(s?.status || '').toLowerCase() === 'producing';
    const producingSteps = plan.coin_items.filter(s => s && isProducing(s) && (s.facility_count || 0) > 0);

    const nodes = new Map();

    for (const step of producingSteps) {
        const itemKey = cleanItemName(step.item_name);
        if (!itemKey) continue;

        const recipe = map.get(itemKey) || map.get(step.item_name) || {};
        const rawMats = recipe.raw_materials || recipe.ingredients || [];
        const reqAmounts = recipe.required_amount || recipe.amounts || [];
        const yieldAmount = Number(recipe.yield_amount || recipe.yield || 1);
        const cycleTime = Number(step.cycle_time || recipe.production_time || 60);
        const facilityCount = Number(step.facility_count || 1);
        const cost = Number(recipe.cost || 0);
        const sellValue = Number(recipe.sell_value || step.sell_value || 0);
        const isGrower = Boolean(step.is_grower || recipe.environment != null || ['Farmland', 'Woodland'].includes(step.facility));

        nodes.set(itemKey, {
            item_name: itemKey,
            facility: step.facility,
            facility_count: facilityCount,
            cycle_time: Math.max(1, cycleTime),
            yield_amount: Math.max(1, yieldAmount),
            cost,
            sell_value: sellValue,
            is_grower: isGrower,
            raw_materials: rawMats,
            required_amounts: reqAmounts,
            in_edges: [],
            out_edges: [],
            lead_time: 0,
            completion_time: 0,
            idle_ratio: 0,
            eff_rate: 1.0,
            supply_cycle: 0,
            t_busy: 0,
            t_idle: 0,
        });
    }

    // Connect edges
    for (const [itemName, node] of nodes.entries()) {
        for (let i = 0; i < node.raw_materials.length; i++) {
            const raw = cleanItemName(node.raw_materials[i]);
            const req = Number(node.required_amounts[i] || 1);
            if (nodes.has(raw)) {
                node.in_edges.push({ from: raw, req });
                nodes.get(raw).out_edges.push({ to: itemName, req });
            } else if (nodes.has(`quick_${raw}`)) {
                node.in_edges.push({ from: `quick_${raw}`, req });
                nodes.get(`quick_${raw}`).out_edges.push({ to: itemName, req });
            }
        }
    }

    // Topological Sort (Kahn's algorithm)
    const inDegree = new Map();
    for (const [name, node] of nodes.entries()) {
        inDegree.set(name, node.in_edges.length);
    }

    const queue = [];
    for (const [name, deg] of inDegree.entries()) {
        if (deg === 0) queue.push(name);
    }

    const topoOrder = [];
    while (queue.length > 0) {
        const curr = queue.shift();
        topoOrder.push(curr);
        const node = nodes.get(curr);
        if (!node) continue;
        for (const edge of node.out_edges) {
            const nextDeg = inDegree.get(edge.to) - 1;
            inDegree.set(edge.to, nextDeg);
            if (nextDeg === 0) queue.push(edge.to);
        }
    }

    // Append any unvisited nodes (if isolated or circular) to avoid drops
    for (const name of nodes.keys()) {
        if (!topoOrder.includes(name)) topoOrder.push(name);
    }

    return { nodes, topoOrder };
}

export function computePipelineLeadTimes(dag) {
    if (!dag || !dag.nodes) return 0;
    const { nodes, topoOrder } = dag;

    for (const name of topoOrder) {
        const node = nodes.get(name);
        if (!node) continue;

        if (node.in_edges.length === 0) {
            // Root supply node: Farmland, Woodland, Well, Mine
            node.lead_time = 0;
            node.completion_time = node.cycle_time;
        } else {
            // Downstream processor: compute batch accumulation lead time
            let maxReadyTime = 0;
            for (const edge of node.in_edges) {
                const supplier = nodes.get(edge.from);
                if (!supplier) continue;

                // Units generated per supplier cycle
                const waveYield = supplier.facility_count * supplier.yield_amount;
                const req = edge.req;
                // Number of supply cycles required to accumulate enough for 1 batch
                const cyclesNeeded = Math.ceil(req / Math.max(1, waveYield));
                const readyTime = supplier.lead_time + (cyclesNeeded * supplier.cycle_time);
                if (readyTime > maxReadyTime) {
                    maxReadyTime = readyTime;
                }
            }
            node.lead_time = maxReadyTime;
            node.completion_time = node.lead_time + node.cycle_time;
        }
    }

    let overallMaxLead = 0;
    for (const node of nodes.values()) {
        if (node.out_edges.length === 0 && node.completion_time > overallMaxLead) {
            overallMaxLead = node.completion_time;
        }
    }
    return overallMaxLead;
}

export function computeMachineIdleAndBurstDynamics(dag) {
    if (!dag || !dag.nodes) return;
    const { nodes, topoOrder } = dag;

    for (const name of topoOrder) {
        const node = nodes.get(name);
        if (!node || node.in_edges.length === 0) {
            node.eff_rate = 1.0;
            node.idle_ratio = 0.0;
            continue;
        }

        // Determine primary pacing supply cycle
        let supplyCycle = 0;
        let minBatchesPerWave = Infinity;

        for (const edge of node.in_edges) {
            const supplier = nodes.get(edge.from);
            if (!supplier) continue;
            supplyCycle = Math.max(supplyCycle, supplier.cycle_time);
            const waveOutput = supplier.facility_count * supplier.yield_amount;
            const batches = Math.floor(waveOutput / edge.req);
            if (batches < minBatchesPerWave) {
                minBatchesPerWave = batches;
            }
        }

        if (supplyCycle <= 0 || !Number.isFinite(minBatchesPerWave)) {
            supplyCycle = Math.max(node.cycle_time, 1800);
            minBatchesPerWave = 1;
        }

        node.supply_cycle = supplyCycle;
        // Time needed for node's machines to process the batch pulse
        const tBusy = (minBatchesPerWave * node.cycle_time) / Math.max(1, node.facility_count);
        node.t_busy = tBusy;

        if (tBusy < supplyCycle) {
            node.t_idle = supplyCycle - tBusy;
            node.eff_rate = Math.min(1.0, tBusy / supplyCycle);
            node.idle_ratio = Math.max(0, 1.0 - node.eff_rate);
        } else {
            node.t_idle = 0;
            node.eff_rate = 1.0;
            node.idle_ratio = 0.0;
        }
    }
}

export function simulateDiscreteHorizon(dag, plan, horizonHours = 10) {
    if (!dag || !dag.nodes) return null;
    const horizonSeconds = horizonHours * 3600;
    const { nodes, topoOrder } = dag;

    const inventory = new Map();
    let totalSunkSeedCost = 0;

    // Phase 1: Raw gathering & crops
    for (const name of topoOrder) {
        const node = nodes.get(name);
        if (!node) continue;
        if (node.in_edges.length === 0) {
            const completedRounds = Math.floor(horizonSeconds / node.cycle_time);
            const unitsProduced = completedRounds * node.facility_count * node.yield_amount;
            inventory.set(name, unitsProduced);

            if (node.cost > 0) {
                const seedRounds = Math.ceil(horizonSeconds / node.cycle_time);
                totalSunkSeedCost += seedRounds * node.facility_count * node.cost;
            }
        }
    }

    // Phase 2: Processors (in topo order)
    const batchesProduced = new Map();
    for (const name of topoOrder) {
        const node = nodes.get(name);
        if (!node || node.in_edges.length === 0) continue;

        const effectiveTime = Math.max(0, horizonSeconds - node.lead_time);
        // Raw machine physical capacity if inputs are unlimited
        const machineCapBatches = Math.floor((effectiveTime * node.facility_count) / node.cycle_time);

        let inputLimitBatches = Infinity;
        for (const edge of node.in_edges) {
            const avail = inventory.get(edge.from) || 0;
            const possible = Math.floor(avail / edge.req);
            if (possible < inputLimitBatches) {
                inputLimitBatches = possible;
            }
        }

        const actualBatches = Math.min(machineCapBatches, Number.isFinite(inputLimitBatches) ? inputLimitBatches : 0);
        batchesProduced.set(name, actualBatches);

        // Deduct consumed inputs
        for (const edge of node.in_edges) {
            const current = inventory.get(edge.from) || 0;
            inventory.set(edge.from, Math.max(0, current - (actualBatches * edge.req)));
        }

        const outUnits = actualBatches * node.yield_amount;
        inventory.set(name, (inventory.get(name) || 0) + outUnits);

        // Compute actual idle ratio over the effective horizon
        const tBusyActual = (actualBatches * node.cycle_time) / Math.max(1, node.facility_count);
        node.actual_idle_ratio = effectiveTime > 0 ? Math.max(0, 1.0 - (tBusyActual / effectiveTime)) : 1.0;
    }

    // Phase 3: Sales calculation
    const soldItems = new Set();
    const incomeStreams = Array.isArray(plan.income_streams) ? plan.income_streams : [];
    for (const stream of incomeStreams) {
        if (stream && stream.item_name) {
            const clean = stream.item_name.replace(/__(specialist|manual|by\d+|uncovered)$/, '').trim();
            soldItems.add(clean);
        }
    }

    // Also look at plan.coin_items reason for "Sells directly"
    for (const step of (plan.coin_items || [])) {
        if (step && (step.reason || '').toLowerCase().includes('sells directly') && step.item_name) {
            const clean = step.item_name.replace(/__(specialist|manual|by\d+|uncovered)$/, '').trim();
            soldItems.add(clean);
        }
    }

    let grossRevenue = 0;
    const soldBreakdown = [];
    const soldMap = {};

    for (const [name, units] of inventory.entries()) {
        const node = nodes.get(name);
        if (!node) continue;
        const isTargetSold = soldItems.has(name) || soldItems.has(cleanItemName(name));
        if (isTargetSold && units > 0 && node.sell_value > 0) {
            const itemRevenue = units * node.sell_value;
            grossRevenue += itemRevenue;
            const hourlyUnits = Math.round((units / horizonHours) * 10) / 10;
            const hourlyRate = Math.round(itemRevenue / horizonHours);
            const entry = {
                item_name: name,
                facility: node.facility,
                units_sold: units,
                hourly_units: hourlyUnits,
                sell_value: node.sell_value,
                revenue: itemRevenue,
                hourly_rate: hourlyRate,
            };
            soldBreakdown.push(entry);
            soldMap[name] = entry;
            // Mark as sold (cleared from stock)
            inventory.set(name, 0);
        }
    }

    // Phase 4: Estimate Work In Progress (WIP) value
    let wipValue = 0;
    for (const [name, units] of inventory.entries()) {
        if (units <= 0) continue;
        const node = nodes.get(name);
        const unitVal = (node?.sell_value || node?.cost || 10) * 0.6;
        wipValue += units * unitVal;
    }

    const netRevenue = Math.max(0, grossRevenue - totalSunkSeedCost);
    const hourlyRate = Math.round(netRevenue / horizonHours);

    return {
        horizon_hours: horizonHours,
        horizon_seconds: horizonSeconds,
        gross_revenue: Math.round(grossRevenue),
        seed_cost: Math.round(totalSunkSeedCost),
        net_revenue: Math.round(netRevenue),
        effective_hourly_rate: hourlyRate,
        wip_value: Math.round(wipValue),
        sold_breakdown: soldBreakdown,
        sold_map: soldMap,
    };
}

export function analyzePipelinePlan(plan, options = {}) {
    if (!plan || !plan.success) return plan;

    const recipeMap = options.recipeMap || (typeof window !== 'undefined' ? window.ALL_RECIPES_MAP : null);
    const dag = buildProductionDag(plan, recipeMap);
    if (!dag || dag.nodes.size === 0) return plan;

    const maxLeadSeconds = computePipelineLeadTimes(dag);
    computeMachineIdleAndBurstDynamics(dag);

    const result10h = simulateDiscreteHorizon(dag, plan, 10);
    const result24h = simulateDiscreteHorizon(dag, plan, 24);

    const nominalHourly = Math.round((plan.rate_per_second || 0) * 3600);

    const facilityMetrics = {};
    for (const [name, node] of dag.nodes.entries()) {
        if (!facilityMetrics[node.facility]) {
            facilityMetrics[node.facility] = {
                facility: node.facility,
                items: [],
                max_idle_ratio: 0,
                avg_idle_ratio: 0,
                count: 0,
            };
        }
        const fm = facilityMetrics[node.facility];
        const effectiveIdle = node.actual_idle_ratio != null ? node.actual_idle_ratio : node.idle_ratio;
        fm.items.push({
            item_name: name,
            cycle_time: node.cycle_time,
            lead_time: Math.round(node.lead_time),
            idle_ratio: Math.round(effectiveIdle * 100) / 100,
            eff_rate: Math.round(node.eff_rate * 100) / 100,
        });
        fm.max_idle_ratio = Math.max(fm.max_idle_ratio, effectiveIdle);
        fm.avg_idle_ratio += effectiveIdle;
        fm.count += 1;
    }

    for (const fm of Object.values(facilityMetrics)) {
        if (fm.count > 0) {
            fm.avg_idle_ratio = Math.round((fm.avg_idle_ratio / fm.count) * 100) / 100;
        }
    }

    const formatSeconds = sec => {
        const m = Math.floor(sec / 60);
        const s = Math.round(sec % 60);
        return `${m}p ${s.toString().padStart(2, '0')}s`;
    };

    plan.pipeline_analysis = {
        lead_time_seconds: Math.round(maxLeadSeconds),
        lead_time_formatted: formatSeconds(maxLeadSeconds),
        nominal_hourly_rate: nominalHourly,
        effective_10h: result10h,
        effective_24h: result24h,
        efficiency_10h: nominalHourly > 0 && result10h ? Math.round((result10h.effective_hourly_rate / nominalHourly) * 1000) / 10 : 0,
        efficiency_24h: nominalHourly > 0 && result24h ? Math.round((result24h.effective_hourly_rate / nominalHourly) * 1000) / 10 : 0,
        facility_metrics: facilityMetrics,
    };

    return plan;
}
