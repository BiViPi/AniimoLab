import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ANIIMO_MAX, FACILITIES, LEVEL_UP_CHAINS, LEVEL_UP_COSTS, MAX_HOME_LEVEL, POWER_PROFILES_BY_RV, SPECIAL_RECIPES } from '../facility-config.js';
import { getItemIconUrl } from '../asset-map.js';
import { ITEM_NAMES } from '../display-formatters.js';
import { RV_UPGRADE_PREVIEW_DATA } from '../rv-upgrade-preview-data.js';
import { buildUpgradePreviewMarkup, computeUpgradePreviewSummary, createDefaultSelection } from '../rv-upgrade-preview.js';

const expected = { 22: 98637630, 23: 213859000, 24: 203545730, 25: 204161100 };

test('RV25 extends game progression without moving earlier unlocks', () => {
    assert.equal(MAX_HOME_LEVEL, 25);
    assert.equal(ANIIMO_MAX.length, 25);
    assert.deepEqual(ANIIMO_MAX.slice(-3), [48, 49, 50]);
    for (const [rv, coins, wood, ore] of [[23, 98830000, 370, 390], [24, 125750000, 690, 460], [25, 152970000, 830, 520]]) {
        const { capacity, poleCount, moduleLevel, wattsPerPole } = POWER_PROFILES_BY_RV[rv];
        assert.deepEqual([capacity, poleCount, moduleLevel, wattsPerPole], [5400, 3, 6, 1800]);
        assert.deepEqual(LEVEL_UP_COSTS[rv], { coins, items: [['faux_wood_frame', wood], ['ceramoclast_component', ore]] });
    }
    assert.deepEqual(LEVEL_UP_CHAINS.map(chain => chain.at(-1)), ['faux_wood_frame', 'ceramoclast_component']);
    assert.equal(SPECIAL_RECIPES.find(row => row.name === 'honey_coffee_bread').unlockRV, 23);
    assert.equal(FACILITIES.find(facility => facility.name === 'Tidewhisper Sandcastle').unlocks[4], 20);
});

test('29 new catalog items have local WebP imagery and both translations', () => {
    const names = `starfruit coffee_cherries honey shimmering_conch_shards faux_wood_frame ceramoclast_component honey_balm shimmering_conch_powder ground_coffee shimmering_conch_sand dried_starfruit coffee_beans starfruit_jam mocha_sauce crystal_jelly savory_crystal_jelly_salad sorghum_flatbread sweet_and_savory_mashed_potatoes starfruit_bread cocoa_sorghum_cookies honey_coffee_bread iced_americano mocha_cone honey_starfruit_juice salt_preserved_starfruit coffee_honey shimmering_conch_shawl shimmering_conch_cushion premium_shimmering_conch_shawl`.split(' ');
    assert.equal(new Set(names).size, 29);
    const locales = ['en', 'vi'].map(lang => fs.readFileSync(new URL(`../locales/${lang}.js`, import.meta.url), 'utf8'));
    for (const name of names) {
        const icon = getItemIconUrl(name);
        assert.equal(icon, `images/homeland/aniimo-${name.replaceAll('_', '-')}-homeland.webp`);
        const bytes = fs.readFileSync(new URL(`../${icon}`, import.meta.url));
        assert.ok(bytes.length > 12, name);
        assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
        assert.ok(ITEM_NAMES[name], name);
        for (const locale of locales) assert.match(locale, new RegExp(`"${name}":\\s*"[^\"]+"`));
    }
});

test('upgrade budgets cover RV2–25 and match high-tier game totals', () => {
    assert.deepEqual(Object.keys(RV_UPGRADE_PREVIEW_DATA).map(Number), Array.from({ length: 24 }, (_, i) => i + 2));
    for (const [rv, total] of Object.entries(expected)) {
        const rows = RV_UPGRADE_PREVIEW_DATA[rv];
        assert.equal(createDefaultSelection(rows).size, rows.length);
        assert.equal(computeUpgradePreviewSummary(rows, createDefaultSelection(rows), 0, 0).total, total);
    }
});

test('budget toggles, coins on hand, and both ETA variants work without fabricated rates', () => {
    const rows = RV_UPGRADE_PREVIEW_DATA[2];
    const selection = createDefaultSelection(rows);
    selection.delete('rv-fee');
    selection.delete('placement-1010000');
    const summary = computeUpgradePreviewSummary(rows, selection, 200, 650, 325);
    assert.deepEqual(summary, { total: 850, stock: 200, shortfall: 650, nominalSeconds: 3600, effectiveSeconds: 7200 });
    assert.equal(computeUpgradePreviewSummary(rows, selection, 850, 0).nominalSeconds, 0);
    const noRate = computeUpgradePreviewSummary(rows, selection, 200, -1, 0);
    assert.equal(noRate.nominalSeconds, null);
    assert.equal(noRate.effectiveSeconds, null);
    const options = { target: 2, rows, selection, summary: noRate, formatNumber: String, formatDuration: String, getRowName: row => row.name };
    assert.match(buildUpgradePreviewMarkup(options), /No coin rate available/);
    assert.match(buildUpgradePreviewMarkup(options), /New → Lv\. 2/);
    const vi = buildUpgradePreviewMarkup({ ...options, isVietnamese: true });
    assert.match(vi, /Chưa có tốc độ kiếm xu/);
    assert.match(vi, /Mới → Lv\. 2/);
    assert.doesNotMatch(vi, /Theo tốc độ thực nhận 24 giờ/);
});

test('budget bento adapts to category sizes and reflects selected items', () => {
    function render(target, unchecked) {
        const rows = RV_UPGRADE_PREVIEW_DATA[target];
        const selection = createDefaultSelection(rows);
        if (unchecked) selection.delete(unchecked);
        return buildUpgradePreviewMarkup({
            target, rows, selection,
            summary: computeUpgradePreviewSummary(rows, selection, 0, 100, 90),
            isVietnamese: true, formatNumber: String, formatDuration: String, getRowName: row => row.name,
        });
    }
    const rv22 = render(22, 'placement-1010001');
    assert.match(rv22, /rv-budget-bento--split/);
    assert.match(rv22, /images\/homeland\/aniimo-tidewhisper-sandcastle-homeland\.webp/);
    assert.match(rv22, /rv-budget-tile--rv/);
    assert.match(rv22, /rv-budget-tile is-unchecked">\s*<input type="checkbox" data-rv-budget-id="placement-1010001"\s*>/);
    assert.match(rv22, /rv-budget-panel-count">1\/2<\/span>\s*<strong class="rv-budget-panel-total">.*<\/svg>5594940<\/strong>/);
    assert.match(rv22, /Theo tốc độ thực nhận 24 giờ/);
    assert.match(render(18), /rv-budget-bento--dual/);
    const rv3 = render(3);
    assert.match(rv3, /rv-budget-col-main"><section class="rv-budget-panel rv-budget-panel--placement"/);
    assert.doesNotMatch(rv3, /rv-budget-panel--upgrade/);
});
