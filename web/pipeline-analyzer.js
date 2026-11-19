// Pipeline and Discrete Schedule Analyzer for AniimoLab
// Evaluates real-world multi-echelon precedence DAGs, batch accumulation lead times,
// burst wave starvation (idle), WIP inventory, and discrete 10h/24h cash revenues.

export const cleanItemName = name => (name || '').replace(/__(specialist|manual|by\d+|uncovered)$/, '').trim();
export const baseItemName = name => {
    const clean = cleanItemName(name);
    return clean.startsWith('quick_') ? clean.slice(6) : clean;
};

/** Returns the per-source production entries for a DAG node, falling back to node fields. */
function getNodeSources(node) {
    if (Array.isArray(node.sources) && node.sources.length > 0) {
        return node.sources;
    }
    return [{
        facility: node.facility,
        facility_count: node.facility_count,
        cycle_time: node.cycle_time,
        busy_units: node.busy_units ?? null,
    }];
}

/** Finds the earliest positive offset where a multi-source supplier accumulates at least `req` units. */
function computeMultiSourceWaitTime(supplier, req) {
    if (req <= 0) return 0;
    const sources = getNodeSources(supplier);
    const yieldPerBatch = Math.max(1, supplier.yield_amount);
    const candidates = [];

    for (const src of sources) {
        const srcMaxK = Math.max(1, Math.ceil(req / Math.max(1e-9, src.facility_count * yieldPerBatch)));
        for (let k = 1; k <= srcMaxK; k++) {
            candidates.push(k * src.cycle_time);
        }
    }
    candidates.sort((a, b) => a - b);

    for (let i = 0; i < candidates.length; i++) {
        const t = candidates[i];
        if (i > 0 && Math.abs(t - candidates[i - 1]) < 1e-9) continue;
        let produced = 0;
        for (const src of sources) {
            produced += Math.floor(t / src.cycle_time + 1e-9) * src.facility_count * supplier.yield_amount;
        }
        if (produced >= req) {
            return t;
        }
    }
    return 0;
}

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
        const cycleTime = Math.max(1, Number(step.cycle_time || recipe.production_time || 60));
        const facilityCount = Number(step.facility_count || 1);
        const cost = Number(recipe.cost || 0);
        const sellValue = Number(recipe.sell_value || step.sell_value || 0);
        const isGrower = Boolean(step.is_grower || recipe.environment != null || ['Farmland', 'Woodland'].includes(step.facility));
        const busyUnits = (typeof step.busy_units === 'number' && Number.isFinite(step.busy_units) && step.busy_units > 0)
            ? step.busy_units
            : null;
        const source = {
            facility: step.facility,
            facility_count: facilityCount,
            cycle_time: cycleTime,
            busy_units: busyUnits,
        };

        if (nodes.has(itemKey)) {
            const existing = nodes.get(itemKey);
            existing.sources.push(source);
            existing.facility_count += source.facility_count;
            existing.has_busy_units = existing.sources.every(s => s.busy_units !== null);
            existing.busy_units = existing.has_busy_units
                ? existing.sources.reduce((sum, s) => sum + s.busy_units, 0)
                : null;
            const totalRate = existing.sources.reduce((sum, s) => sum + (s.facility_count / s.cycle_time), 0);
            existing.cycle_time = totalRate > 0 ? existing.facility_count / totalRate : existing.cycle_time;
            if (existing.sell_value <= 0 && sellValue > 0) {
                existing.sell_value = sellValue;
            }
            continue;
        }

        const hasBusyUnits = source.busy_units !== null;
        nodes.set(itemKey, {
            item_name: itemKey,
            facility: step.facility,
            facility_count: facilityCount,
            cycle_time: cycleTime,
            yield_amount: Math.max(1, yieldAmount),
            cost,
            sell_value: sellValue,
            is_grower: isGrower,
            is_processor_recipe: rawMats.length > 0,
            raw_materials: rawMats,
            required_amounts: reqAmounts,
            sources: [source],
            has_busy_units: hasBusyUnits,
            busy_units: hasBusyUnits ? source.busy_units : null,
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
            let supplierKey = null;
            if (nodes.has(raw)) {
                supplierKey = raw;
            } else if (nodes.has(`quick_${raw}`)) {
                supplierKey = `quick_${raw}`;
            } else if (raw.startsWith('quick_')) {
                const baseRaw = baseItemName(raw);
                if (nodes.has(baseRaw)) {
                    supplierKey = baseRaw;
                }
            }
            if (supplierKey) {
                node.in_edges.push({ from: supplierKey, req });
                nodes.get(supplierKey).out_edges.push({ to: itemName, req });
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

        const nodeSources = getNodeSources(node);
        const minCycleTime = Math.min(...nodeSources.map(s => s.cycle_time));

        if (node.in_edges.length === 0) {
            // Root supply node: Farmland, Woodland, Well, Mine
            node.lead_time = 0;
            node.completion_time = minCycleTime;
        } else {
            // Downstream processor: compute batch accumulation lead time
            let maxReadyTime = 0;
            for (const edge of node.in_edges) {
                const supplier = nodes.get(edge.from);
                if (!supplier) continue;

                const supplierSources = getNodeSources(supplier);
                const req = edge.req;
                let readyTime;
                if (supplierSources.length === 1) {
                    // Units generated per supplier cycle
                    const waveYield = supplier.facility_count * supplier.yield_amount;
                    // Number of supply cycles required to accumulate enough for 1 batch
                    const cyclesNeeded = Math.ceil(req / Math.max(1, waveYield));
                    readyTime = supplier.lead_time + (cyclesNeeded * supplier.cycle_time);
                } else {
                    readyTime = supplier.lead_time + computeMultiSourceWaitTime(supplier, req);
                }
                if (readyTime > maxReadyTime) {
                    maxReadyTime = readyTime;
                }
            }
            node.lead_time = maxReadyTime;
            node.completion_time = node.lead_time + minCycleTime;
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
        if (!node) continue;
        if (node.in_edges.length === 0) {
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
        // Time needed for node's machines to process the batch pulse across all sources
        const totalCapRate = getNodeSources(node).reduce((sum, src) => sum + (src.facility_count / src.cycle_time), 0);
        const tBusy = totalCapRate > 0 ? minBatchesPerWave / totalCapRate : 0;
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
        if (!node || node.in_edges.length > 0) continue;

        const sources = getNodeSources(node);
        let unitsProduced = 0;
        for (const src of sources) {
            if (node.is_processor_recipe && src.busy_units !== null) {
                // Byproduct-fed level-up chain whose upstream byproduct is not in the DAG
                const plannedRounds = Math.floor((horizonSeconds * Math.min(src.facility_count, src.busy_units)) / src.cycle_time + 1e-6);
                unitsProduced += plannedRounds * node.yield_amount;
            } else {
                const completedRounds = Math.floor(horizonSeconds / src.cycle_time);
                unitsProduced += completedRounds * src.facility_count * node.yield_amount;
                if (node.cost > 0) {
                    const seedRounds = Math.ceil(horizonSeconds / src.cycle_time);
                    totalSunkSeedCost += seedRounds * src.facility_count * node.cost;
                }
            }
        }
        inventory.set(name, unitsProduced);
    }

    // Phase 2: Processors (in topo order)
    const effectiveTimeMap = new Map();
    const targetCapBatches = new Map();
    const remainingDemand = new Map();

    for (const name of topoOrder) {
        const node = nodes.get(name);
        if (!node || node.in_edges.length === 0) continue;

        const effectiveTime = Math.max(0, horizonSeconds - node.lead_time);
        effectiveTimeMap.set(name, effectiveTime);

        const sources = getNodeSources(node);
        const machineCapBatches = sources.reduce(
            (sum, src) => sum + Math.floor((effectiveTime * src.facility_count) / src.cycle_time),
            0
        );

        let capBatches = machineCapBatches;
        if (node.has_busy_units) {
            const plannedRate = sources.reduce(
                (sum, src) => sum + Math.min(src.facility_count, src.busy_units) / src.cycle_time,
                0
            );
            capBatches = Math.min(machineCapBatches, Math.floor(effectiveTime * plannedRate + 1e-6));
        }
        targetCapBatches.set(name, capBatches);

        for (const edge of node.in_edges) {
            remainingDemand.set(edge.from, (remainingDemand.get(edge.from) || 0) + capBatches * edge.req);
        }
    }

    const batchesProduced = new Map();
    for (const name of topoOrder) {
        const node = nodes.get(name);
        if (!node || node.in_edges.length === 0) continue;

        const effectiveTime = effectiveTimeMap.get(name) || 0;
        const myTargetBatches = targetCapBatches.get(name) || 0;
        const sources = getNodeSources(node);

        let inputLimitBatches = Infinity;
        for (const edge of node.in_edges) {
            const avail = inventory.get(edge.from) || 0;
            const myDemand = myTargetBatches * edge.req;
            const totalRem = remainingDemand.get(edge.from) || 0;
            const allocatedAvail = (totalRem > avail && totalRem > 0 && myDemand > 0)
                ? Math.floor(avail * (myDemand / totalRem))
                : avail;
            const possible = edge.req > 0 ? Math.floor(allocatedAvail / edge.req) : Infinity;
            if (possible < inputLimitBatches) {
                inputLimitBatches = possible;
            }
        }

        const actualBatches = Math.min(myTargetBatches, Number.isFinite(inputLimitBatches) ? inputLimitBatches : 0);
        batchesProduced.set(name, actualBatches);

        // Deduct consumed inputs and decrement remaining upstream demand
        for (const edge of node.in_edges) {
            const current = inventory.get(edge.from) || 0;
            inventory.set(edge.from, Math.max(0, current - (actualBatches * edge.req)));

            const myDemand = myTargetBatches * edge.req;
            const rem = remainingDemand.get(edge.from) || 0;
            remainingDemand.set(edge.from, Math.max(0, rem - myDemand));
        }

        const outUnits = actualBatches * node.yield_amount;
        inventory.set(name, (inventory.get(name) || 0) + outUnits);

        // Compute actual idle ratio over the effective horizon
        const totalCapRate = sources.reduce((sum, src) => sum + src.facility_count / src.cycle_time, 0);
        const tBusyActual = totalCapRate > 0 ? actualBatches / totalCapRate : 0;
        node.actual_idle_ratio = effectiveTime > 0 ? Math.max(0, 1.0 - (tBusyActual / effectiveTime)) : 1.0;
    }

    // Phase 3: Sales calculation
    const soldItems = new Set();
    const streamByBase = new Map();
    const incomeStreams = Array.isArray(plan.income_streams) ? plan.income_streams : [];
    for (const stream of incomeStreams) {
        if (stream && stream.item_name) {
            const clean = cleanItemName(stream.item_name);
            const base = baseItemName(stream.item_name);
            soldItems.add(clean);
            soldItems.add(base);

            const prev = streamByBase.get(base) || { units_per_second: 0, rate_per_second: 0 };
            prev.units_per_second += Number(stream.units_per_second || 0);
            prev.rate_per_second += Number(stream.rate_per_second || 0);
            streamByBase.set(base, prev);
        }
    }

    // Also look at plan.coin_items reason for "Sells directly"
    for (const step of (plan.coin_items || [])) {
        if (step && (step.reason || '').toLowerCase().includes('sells directly') && step.item_name) {
            const clean = cleanItemName(step.item_name);
            const base = baseItemName(step.item_name);
            soldItems.add(clean);
            soldItems.add(base);
        }
    }

    let grossRevenue = 0;
    const soldBreakdown = [];
    const soldMap = {};

    for (const [name, units] of inventory.entries()) {
        const node = nodes.get(name);
        if (!node) continue;
        const clean = cleanItemName(name);
        const base = baseItemName(name);
        const isTargetSold = soldItems.has(name) || soldItems.has(clean) || soldItems.has(base);
        if (isTargetSold && units > 0 && node.sell_value > 0) {
            const grossItemRevenue = units * node.sell_value;
            grossRevenue += grossItemRevenue;

            const stream = streamByBase.get(base);
            const unitNetProfit = (stream && stream.units_per_second > 0 && stream.rate_per_second > 0)
                ? Math.min(node.sell_value, stream.rate_per_second / stream.units_per_second)
                : node.sell_value;
            const netItemRevenue = units * unitNetProfit;

            const hourlyUnits = Math.round((units / horizonHours) * 10) / 10;
            const hourlyRate = Math.round(netItemRevenue / horizonHours);
            const entry = {
                item_name: name,
                facility: node.facility,
                units_sold: units,
                hourly_units: hourlyUnits,
                sell_value: node.sell_value,
                revenue: Math.round(grossItemRevenue),
                net_revenue: Math.round(netItemRevenue),
                hourly_rate: hourlyRate,
            };
            soldBreakdown.push(entry);
            soldMap[name] = entry;
            if (base !== name && !soldMap[base]) {
                soldMap[base] = entry;
            }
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
        const sources = getNodeSources(node);
        const uniqueFacilities = [...new Set(sources.map(s => s.facility).filter(Boolean))];
        const facilitiesForNode = uniqueFacilities.length > 0 ? uniqueFacilities : [node.facility];
        const effectiveIdle = node.actual_idle_ratio != null ? node.actual_idle_ratio : node.idle_ratio;

        for (const facilityName of facilitiesForNode) {
            if (!facilityMetrics[facilityName]) {
                facilityMetrics[facilityName] = {
                    facility: facilityName,
                    items: [],
                    max_idle_ratio: 0,
                    avg_idle_ratio: 0,
                    count: 0,
                };
            }
            const fm = facilityMetrics[facilityName];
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
