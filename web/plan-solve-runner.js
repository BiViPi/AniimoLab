import { analyzePipelinePlan } from './pipeline-analyzer.js?v=aniimolab_v4';

export async function executePlanSolve({
    input,
    bestSetup,
    currentRv,
    useEmode,
    solve,
    solveWithEmode,
    allocate,
    getGeneratorCapacity,
    getPowerGridRate,
    getTargetEmodeWatts,
    isCurrent,
    onBaseProgress,
    onBaseComplete,
    now,
    warn,
    runPruning,
    pruningOptions,
    integrateSeasonPlan,
    normalizePlanFacilityCounts,
    actualEmodeCounts,
    setLastEmodeCounts,
}) {
    let plan;
    let emodeCounts = {};

    if (useEmode) {
        const result = await solveWithEmode({
            input,
            bestSetup,
            currentRv,
            solve,
            allocate,
            getGeneratorCapacity,
            getPowerGridRate,
            getTargetEmodeWatts,
            isCurrent,
            now,
            onBaseProgress,
            onBaseComplete,
            warn,
        });
        if (result.cancelled) return { cancelled: true };
        plan = result.plan;
        emodeCounts = result.emodeCounts;
        if (result.input) {
            input = result.input;
        } else {
            input.emode_facilities = Object.keys(emodeCounts);
            input.emode_facility_counts = emodeCounts;
            input.emode_tier_counts = emodeCounts._tier_counts || [];
            input.power_grid_rate = typeof getPowerGridRate === 'function' ? getPowerGridRate() : 1.2;
        }
    } else {
        input.emode_facilities = [];
        input.emode_facility_counts = {};
        input.power_grid_rate = 1.0;

        const json = await solve('find_plan', JSON.stringify({ ...input, aniimo: bestSetup }), onBaseProgress);
        onBaseComplete?.();
        if (!isCurrent()) return { cancelled: true };
        plan = JSON.parse(json);
    }

    if (!isCurrent()) return { cancelled: true };
    const pruningResult = await runPruning({
        plan,
        input,
        bestSetup,
        solve,
        isCurrent,
        ...pruningOptions,
    });
    if (pruningResult.cancelled || !isCurrent()) return { cancelled: true };
    plan = integrateSeasonPlan(pruningResult.plan);
    setLastEmodeCounts?.(emodeCounts);
    normalizePlanFacilityCounts(plan, { emodeCounts });
    analyzePipelinePlan(plan, {
        homeLevel: currentRv,
        powerGridRate: useEmode && typeof getPowerGridRate === 'function' ? getPowerGridRate() : 1.0,
    });
    emodeCounts = useEmode ? actualEmodeCounts(plan) : {};

    return { plan, emodeCounts, input };
}
