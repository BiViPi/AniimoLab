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

export function buildUpgradePreviewMarkup({ target, rows, selection, summary, isVietnamese, formatNumber, formatDuration, getRowName }) {
    const copy = strings[isVietnamese ? 'vi' : 'en'];
    const fmt = n => escapeHtml(formatNumber(n));
    const eta = seconds => seconds == null ? copy.unknown : escapeHtml(formatDuration(seconds));
    const rowMarkup = row => {
        const label = row.category === 'rv' ? copy.rv : getRowName(row);
        const levels = row.category === 'rv' ? `RV ${row.fromLevel} → ${row.toLevel}`
            : row.fromLevel > 0 ? `Lv. ${row.fromLevel} → ${row.toLevel}`
                : row.toLevel > 1 ? `${isVietnamese ? 'Mới' : 'New'} → Lv. ${row.toLevel}` : 'Lv. 1';
        return `<label class="rv-budget-row"><input type="checkbox" data-rv-budget-id="${escapeHtml(row.id)}" ${selection.has(row.id) ? 'checked' : ''}><span><strong>${escapeHtml(label)}</strong><small>${levels} · ${fmt(row.count)} × ${fmt(row.unitCost)} ${copy.unit}</small></span><strong>${fmt(row.count * row.unitCost)}</strong></label>`;
    };
    const fee = rows.find(row => row.category === 'rv');
    const groups = ['upgrade', 'placement', 'module'].map(category => {
        const group = rows.filter(row => row.category === category);
        return group.length ? `<fieldset><legend>${copy[category]}</legend>${group.map(rowMarkup).join('')}</fieldset>` : '';
    }).join('');
    return `<header class="rv-budget-header"><h3 id="rv-budget-title">${copy.title.replace('{rv}', target)}</h3><p>${copy.note}</p></header>
        <dl class="rv-budget-summary" aria-live="polite">
            <div><dt>${copy.total}</dt><dd>${fmt(summary.total)}</dd></div>
            <div><dt>${copy.stock}</dt><dd>${fmt(summary.stock)}</dd></div>
            <div><dt>${copy.shortfall}</dt><dd>${fmt(summary.shortfall)}</dd></div>
            <div><dt>${copy.nominal}</dt><dd>${eta(summary.nominalSeconds)}</dd></div>
            ${summary.shortfall > 0 && summary.effectiveSeconds != null ? `<div><dt>${copy.effective}</dt><dd>${eta(summary.effectiveSeconds)}</dd></div>` : ''}
        </dl>
        <div class="rv-budget-actions"><button type="button" data-rv-budget-action="all">${copy.all}</button><button type="button" data-rv-budget-action="clear">${copy.clear}</button></div>
        ${fee ? rowMarkup(fee) : ''}${groups}`;
}
