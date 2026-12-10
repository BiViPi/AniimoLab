import { getFacilityIconUrl } from './asset-map.js';

const strings = {
    en: { title: 'RV {rv} upgrade budget', note: 'Assumes the previous RV is fully upgraded. Home Coins only; upgrade materials are tracked above.', rv: 'RV fee', upgrade: 'Upgrade existing facilities', placement: 'Buy and level new facilities', module: 'Upgrade modules', all: 'Select all', clear: 'Clear optional items', total: 'Selected total', stock: 'Coins on hand', shortfall: 'Still needed', nominal: 'Farming time', effective: 'At effective 24h rate', unknown: 'No coin rate available', unit: 'each' },
    vi: { title: 'Ngân sách nâng cấp RV {rv}', note: 'Giả định RV trước đã nâng cấp tối đa. Bảng chỉ tính Xu Gia Viên; nguyên liệu nâng cấp nằm ở phần trên.', rv: 'Phí lên RV', upgrade: 'Nâng cấp cơ sở hiện có', placement: 'Mua và nâng cấp cơ sở mới', module: 'Nâng cấp mô-đun', all: 'Chọn tất cả', clear: 'Bỏ chọn hạng mục tùy chọn', total: 'Tổng đã chọn', stock: 'Xu hiện có', shortfall: 'Xu còn thiếu', nominal: 'Thời gian kiếm xu', effective: 'Theo tốc độ thực nhận 24 giờ', unknown: 'Chưa có tốc độ kiếm xu', unit: 'mỗi đơn vị' },
};

const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const createDefaultSelection = rows => new Set(rows.map(row => row.id));

export function computeUpgradePreviewSummary(rows, selection, stockCoins, nominalRate, effectiveRate) {
    const total = rows.reduce((sum, row) => sum + (selection.has(row.id) ? row.count * row.unitCost : 0), 0);
    const stock = Number.isFinite(Number(stockCoins)) ? Math.max(0, Number(stockCoins)) : 0;
    const shortfall = Math.max(0, total - stock);
    const estimate = rate => !shortfall ? 0 : Number.isFinite(rate) && rate > 0 ? shortfall / rate * 3600 : null;
    return { total, stock, shortfall, nominalSeconds: estimate(nominalRate), effectiveSeconds: estimate(effectiveRate) };
}

const coinSvg = '<svg class="rv-budget-coin-icon" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="currentColor"/><circle cx="6" cy="6" r="3" fill="none" stroke="var(--surface)"/></svg>';
const badgePaths = {
    rv: '<path d="M3 6h11l5 5v5H3zM14 6v5h5"/><circle cx="7" cy="17" r="2" fill="var(--surface)"/><circle cx="16" cy="17" r="2" fill="var(--surface)"/>',
    module: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M10 2v4m4-4v4m-4 12v4m4-4v4M2 10h4m-4 4h4m12-4h4m-4 4h4"/><rect x="10" y="10" width="4" height="4" rx="1"/>',
};

export function buildUpgradePreviewMarkup({ target, rows, selection, summary, isVietnamese, formatNumber, formatDuration, getRowName, getRowIcon }) {
    const copy = strings[isVietnamese ? 'vi' : 'en'];
    const fmt = n => escapeHtml(formatNumber(n));
    const eta = seconds => seconds == null ? copy.unknown : escapeHtml(formatDuration(seconds));
    const metric = (label, value, variant) => `<div class="rv-budget-kpi ${variant}"><dt>${label}</dt><dd>${value}</dd></div>`;
    const tileMarkup = row => {
        const isRv = row.category === 'rv';
        const isChecked = selection.has(row.id);
        const label = isRv ? copy.rv : getRowName(row);
        const levels = isRv ? `RV ${row.fromLevel} → ${row.toLevel}`
            : row.fromLevel > 0 ? `Lv. ${row.fromLevel} → ${row.toLevel}`
                : row.toLevel > 1 ? `${isVietnamese ? 'Mới' : 'New'} → Lv. ${row.toLevel}` : 'Lv. 1';
        const badge = badgePaths[row.category];
        const icon = badge
            ? `<span class="rv-budget-icon rv-budget-icon--${row.category}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${badge}</svg></span>`
            : `<span class="rv-budget-icon"><img class="rv-budget-icon-img" src="${escapeHtml(getRowIcon?.(row) ?? getFacilityIconUrl(row.name, row.toLevel))}" alt="" loading="lazy" onerror="this.style.display='none'"></span>`;
        return `<label class="rv-budget-row rv-budget-tile${isRv ? ' rv-budget-tile--rv' : ''}${isChecked ? '' : ' is-unchecked'}">
            <input type="checkbox" data-rv-budget-id="${escapeHtml(row.id)}" ${isChecked ? 'checked' : ''}>${icon}
            <span class="rv-budget-meta"><strong class="rv-budget-name">${escapeHtml(label)}</strong><small class="rv-budget-sub">${levels}</small></span>
            <span class="rv-budget-cost">${row.count > 1 ? `<span class="rv-budget-unit">${fmt(row.unitCost)} × ${fmt(row.count)}</span>` : ''}
                <strong class="rv-budget-subtotal">${coinSvg}${fmt(row.count * row.unitCost)}</strong></span>
        </label>`;
    };
    const panelMarkup = (category, groupRows, variant) => {
        if (!groupRows.length) return '';
        const selected = groupRows.filter(row => selection.has(row.id));
        const total = selected.reduce((sum, row) => sum + row.count * row.unitCost, 0);
        return `<section class="rv-budget-panel rv-budget-panel--${category}" aria-labelledby="rv-budget-group-${category}">
            <div class="rv-budget-panel-head"><h4 id="rv-budget-group-${category}">${copy[category]}</h4>
                <span class="rv-budget-panel-count">${fmt(selected.length)}/${fmt(groupRows.length)}</span>
                <strong class="rv-budget-panel-total">${coinSvg}${fmt(total)}</strong></div>
            <div class="rv-budget-grid rv-budget-grid--${variant}">${groupRows.map(tileMarkup).join('')}</div>
        </section>`;
    };
    const groups = Object.fromEntries(['upgrade', 'placement', 'module'].map(category => [category, rows.filter(row => row.category === category)]));
    const fee = rows.find(row => row.category === 'rv');
    const feeMarkup = fee ? tileMarkup(fee) : '';
    const panel = (category, variant) => panelMarkup(category, groups[category], variant);
    const placementFirst = groups.placement.length > groups.upgrade.length && groups.upgrade.length <= 3;
    const primary = placementFirst ? 'placement' : 'upgrade';
    const secondary = placementFirst ? 'upgrade' : 'placement';
    const board = groups.upgrade.length >= 4 && groups.placement.length >= 4
        ? `<div class="rv-budget-bento rv-budget-bento--dual">
            <div class="rv-budget-bento-top">${feeMarkup}${panel('module', 'compact')}</div>
            <div class="rv-budget-bento-columns">${panel('upgrade', 'auto')}${panel('placement', 'auto')}</div>
        </div>`
        : `<div class="rv-budget-bento rv-budget-bento--split">
            <div class="rv-budget-col-main">${panel(primary, 'two')}</div>
            <div class="rv-budget-col-side">${feeMarkup}${panel(secondary, 'stack')}${panel('module', 'stack')}</div>
        </div>`;
    return `<header class="rv-budget-topbar">
            <div class="rv-budget-heading"><h3 id="rv-budget-title">${copy.title.replace('{rv}', target)}</h3>
                <span class="rv-budget-rv-pill">RV ${target - 1} → ${target}</span>
                <p class="rv-budget-note">${copy.note}</p></div>
            <div class="rv-budget-actions"><button type="button" data-rv-budget-action="all">${copy.all}</button><button type="button" data-rv-budget-action="clear">${copy.clear}</button></div>
        </header>
        <dl class="rv-budget-summary" aria-live="polite">
            ${metric(copy.total, coinSvg + fmt(summary.total), 'rv-budget-kpi--total')}
            ${metric(copy.stock, coinSvg + fmt(summary.stock), 'rv-budget-kpi--stock')}
            ${metric(copy.shortfall, coinSvg + fmt(summary.shortfall), `rv-budget-kpi--shortfall ${summary.shortfall === 0 ? 'is-clear' : 'is-shortfall'}`)}
            ${metric(copy.nominal, eta(summary.nominalSeconds), 'rv-budget-kpi--eta')}
            ${summary.shortfall > 0 && summary.effectiveSeconds != null ? metric(copy.effective, eta(summary.effectiveSeconds), 'rv-budget-kpi--eta') : ''}
        </dl>${board}`;
}
