import { buildPriorityRateRows as defaultBuildPriorityRateRows } from './priority-rate-rows.js?v=aniimolab_v1';

export function createRateDisplayController({
    document = typeof window !== 'undefined' ? window.document : null,
    window: win = typeof window !== 'undefined' ? window : null,
    getLastPlan = () => null,
    getPlanContext = () => null,
    getLastGoalResult = () => null,
    rateUnitSeconds = {},
    currencyLabels = {},
    seasonPointsLabel = '',
    formatRate = n => String(n),
    prettyItem = n => String(n),
    priorityLabel = target => target,
    buildPriorityRateRows = defaultBuildPriorityRateRows,
    renderImprovements = () => {},
    renderSeedTable = () => {},
    renderLevelUp = () => {},
    renderProductBreakdown = () => {},
    isVietnamese = () => {
        const lang = win?.i18n?.getLang?.();
        return lang === 'vi';
    },
} = {}) {
    function priorityRows(plan) {
        const planContext = typeof getPlanContext === 'function' ? getPlanContext() : null;
        const isVi = isVietnamese();
        return buildPriorityRateRows({
            plan,
            planContext,
            isVi,
            priorityLabel,
            seasonPointsLabel,
        });
    }

    function renderPipelineReality(lastPlan, isVi) {
        const pipelineCard = document?.getElementById?.('pipeline-reality-card');
        if (!pipelineCard) return;

        const pa = lastPlan?.pipeline_analysis;
        if (!pa || !lastPlan.success) {
            pipelineCard.style.display = 'none';
            return;
        }

        pipelineCard.style.display = 'block';

        const leadBadge = document?.getElementById?.('pipeline-lead-badge');
        if (leadBadge) {
            leadBadge.textContent = isVi 
                ? `Trễ khởi động: ${pa.lead_time_formatted || '0m'}`
                : `Cold start: ${pa.lead_time_formatted || '0m'}`;
        }

        const formatCoins = (coins) => {
            if (coins >= 1000000) {
                return (coins / 1000000).toFixed(2).replace(/\.00$/, '') + (isVi ? ' triệu' : 'M');
            }
            return Math.round(coins).toLocaleString('vi-VN');
        };

        const rate10h = document?.getElementById?.('pipeline-rate-10h');
        const total10h = document?.getElementById?.('pipeline-total-10h');
        const eff10h = document?.getElementById?.('pipeline-eff-10h');
        if (pa.effective_10h) {
            if (rate10h) rate10h.textContent = `${Math.round(pa.effective_10h.effective_hourly_rate).toLocaleString('vi-VN')} / giờ`;
            if (total10h) total10h.textContent = isVi 
                ? `Tổng nhận 10h: ~${formatCoins(pa.effective_10h.net_revenue)} coins`
                : `10h net total: ~${formatCoins(pa.effective_10h.net_revenue)} coins`;
            if (eff10h) eff10h.textContent = isVi
                ? `Hiệu dụng: ${pa.efficiency_10h}% lý thuyết`
                : `Efficiency: ${pa.efficiency_10h}% of nominal`;
        }

        const rate24h = document?.getElementById?.('pipeline-rate-24h');
        const total24h = document?.getElementById?.('pipeline-total-24h');
        const eff24h = document?.getElementById?.('pipeline-eff-24h');
        if (pa.effective_24h) {
            if (rate24h) rate24h.textContent = `${Math.round(pa.effective_24h.effective_hourly_rate).toLocaleString('vi-VN')} / giờ`;
            if (total24h) total24h.textContent = isVi 
                ? `Tổng nhận 24h: ~${formatCoins(pa.effective_24h.net_revenue)} coins`
                : `24h net total: ~${formatCoins(pa.effective_24h.net_revenue)} coins`;
            if (eff24h) eff24h.textContent = isVi
                ? `Hiệu dụng: ${pa.efficiency_24h}% lý thuyết`
                : `Efficiency: ${pa.efficiency_24h}% of nominal`;
        }

        const wipPill = document?.getElementById?.('pipeline-wip-pill');
        if (wipPill && pa.effective_10h) {
            wipPill.textContent = isVi
                ? `Hàng dở dang (WIP): ~${formatCoins(pa.effective_10h.wip_value)}`
                : `WIP Inventory: ~${formatCoins(pa.effective_10h.wip_value)}`;
        }

        const seedPill = document?.getElementById?.('pipeline-seed-pill');
        if (seedPill && pa.effective_10h) {
            seedPill.textContent = isVi
                ? `Vốn hạt giống: ~${formatCoins(pa.effective_10h.seed_cost)}`
                : `Seed cost: ~${formatCoins(pa.effective_10h.seed_cost)}`;
        }
    }

    function updateRateDisplay(pickUnit = false) {
        const lastPlan = typeof getLastPlan === 'function' ? getLastPlan() : null;
        if (!lastPlan || !lastPlan.success) return;

        const isVi = isVietnamese();
        const select = document?.getElementById?.('rate-unit');
        const planContext = typeof getPlanContext === 'function' ? getPlanContext() : null;
        const rows = planContext && !planContext.levelUp ? priorityRows(lastPlan) : null;

        const costRates = (lastPlan.level_up?.requirements || []).map(r => r.per_second);
        const rates = (rows ? rows.map(r => r.perSecond) : costRates).filter(r => r > 1e-9);
        const smallest = rates.length ? Math.min(...rates) : lastPlan.rate_per_second;
        const least = rates.length ? 1 : 0.05;

        if (select) {
            while (pickUnit && smallest * (rateUnitSeconds[select.value]?.multiplier || 1) < least) {
                const next = { second: 'minute', minute: 'hour', hour: 'day' }[select.value];
                if (!next) break;
                select.value = next;
            }
        }

        const { multiplier, suffix } = (select && rateUnitSeconds[select.value]) || rateUnitSeconds.second || { multiplier: 1, suffix: '/s' };
        const rateLine = document?.getElementById?.('rate-line');
        const table = document?.getElementById?.('priority-rates');

        const theoryNominalRate = document?.getElementById?.('theory-nominal-rate');
        const theoryNominalDesc = document?.getElementById?.('theory-nominal-desc');

        if (!rows) {
            if (select?.closest?.('#priority-rates') && rateLine) {
                rateLine.appendChild(select);
            }
            const label = currencyLabels[lastPlan.currency] || lastPlan.currency;
            const points = lastPlan.season_points > 1e-12
                ? ` + ${formatRate(lastPlan.season_points * multiplier)} ${seasonPointsLabel}`
                : '';
            const rateFormatted = `${formatRate(lastPlan.rate_per_second * multiplier)} ${label}${points}${suffix}`;
            const planRate = document?.getElementById?.('plan-rate');
            if (planRate) {
                planRate.textContent = rateFormatted;
            }
            if (theoryNominalRate) {
                theoryNominalRate.textContent = rateFormatted;
            }
            if (theoryNominalDesc) {
                theoryNominalDesc.textContent = isVi 
                    ? '100% công suất lý thuyết liên tục' 
                    : '100% continuous nominal capacity';
            }
            const rateLabel = document?.getElementById?.('rate-label');
            if (rateLabel) {
                rateLabel.textContent = isVi 
                    ? (lastPlan.pipeline_analysis ? 'Tốc độ thu hoạch danh định (Lý thuyết liên tục)' : 'Tốc độ thu hoạch')
                    : (lastPlan.pipeline_analysis ? 'Nominal Harvest Rate (Continuous Theory)' : 'Your Rate');
            }
            renderPipelineReality(lastPlan, isVi);
            if (rateLine?.style) rateLine.style.display = '';
            if (table) table.innerHTML = '';
            return;
        }

        if (theoryNominalRate) {
            theoryNominalRate.textContent = isVi ? 'Theo bảng mục tiêu bên dưới' : 'See priority targets below';
        }
        if (theoryNominalDesc) {
            theoryNominalDesc.textContent = isVi ? 'Đa mục tiêu tối ưu đồng thời' : 'Multi-objective optimal allocation';
        }

        const amount = formatRate;
        const body = rows.map(r => {
            const why = r.perSecond <= 1e-9 && r.missing ? `<span class="hint small">${r.missing}</span>` : '';
            let made = '';
            if (r.target === 'aniimo_exp') {
                made = r.items
                    .filter(([, n]) => n > 1e-9)
                    .map(([item, n]) => `${amount(n * multiplier)} ${prettyItem(item)}`)
                    .join(', ');
            } else if (r.target === 'aniimo_food') {
                const foodItems = r.items
                    .filter(([, n]) => n > 1e-9)
                    .map(([item, n]) => `${amount(n * multiplier)} ${prettyItem(item)}`)
                    .join(', ');
                const energyPct = Math.min(100, Math.round((r.perSecond / 7.5) * 100));
                made = `${energyPct}% ${isVi ? 'định mức (7.5 Energy/s)' : 'quota (7.5 Energy/s)'}${foodItems ? ': ' + foodItems : ''}`;
            }
            let rateDisplay = '';
            if (why) {
                rateDisplay = 'none';
            } else if (r.target === 'aniimo_food') {
                rateDisplay = `${amount(r.perSecond * multiplier)} Energy${suffix}`;
            } else {
                rateDisplay = amount(r.perSecond * multiplier);
            }
            return `<tr${r.rank === 1 ? ' class="top"' : ''}>
            <td>${r.rank ?? ''}</td>
            <td>${r.label}</td>
            <td>${rateDisplay}</td>
            <td>${why || made}</td>
        </tr>`;
        }).join('');

        const optimalBadge = lastPlan.proven_optimal === true
            ? `<span class="priority-optimal-badge" title="${isVi ? 'Toàn bộ mục tiêu đã được chứng minh tối ưu toán học' : 'All priorities proven mathematically optimal'}">✓ ${isVi ? 'Tối ưu chuẩn xác' : 'Optimal'}</span>`
            : '';

        if (table) {
            table.innerHTML = `
        <table class="level-up-lines rate-table">
            <thead><tr><th>#</th><th>${isVi ? 'Mục tiêu ưu tiên' : 'Priority'} ${optimalBadge}</th><th id="priority-rate-head"></th><th>${isVi ? 'Chi tiết sản xuất' : 'Details'}</th></tr></thead>
            <tbody>${body}</tbody>
        </table>`;
        }

        const priorityRateHead = document?.getElementById?.('priority-rate-head');
        if (priorityRateHead && select) {
            priorityRateHead.appendChild(select);
        }
        const rateLabel = document?.getElementById?.('rate-label');
        if (rateLabel) {
            rateLabel.textContent = isVi ? 'Tốc độ sản xuất' : 'Your Rates';
        }
        renderPipelineReality(lastPlan, isVi);
        if (rateLine?.style) rateLine.style.display = 'none';
    }

    function updateRateUnitDisplays() {
        updateRateDisplay();
        if (typeof renderImprovements === 'function') renderImprovements();
        const lastPlan = typeof getLastPlan === 'function' ? getLastPlan() : null;
        if (lastPlan && lastPlan.success) {
            if (typeof renderSeedTable === 'function') renderSeedTable(lastPlan);
            if (typeof renderLevelUp === 'function') renderLevelUp(lastPlan);
        }
        const lastGoalResult = typeof getLastGoalResult === 'function' ? getLastGoalResult() : null;
        if (lastGoalResult) {
            if (typeof renderProductBreakdown === 'function') renderProductBreakdown(lastGoalResult);
        }
    }

    return {
        priorityRows,
        updateRateDisplay,
        updateRateUnitDisplays,
    };
}
