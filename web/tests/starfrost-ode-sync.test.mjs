import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { SEASON, SEASON_RECIPES, SEASON_DISH_DATA } from '../facility-config.js';
import { LOCAL_HOMELAND_ITEMS, itemToSlug } from '../asset-map.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

function loadLocale(relPath, globalKey) {
    const code = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
    const ctx = { window: {} };
    vm.runInNewContext(code, ctx);
    return ctx.window[globalKey];
}

test('Starfrost Ode CSV, locales, asset-map, and WebP icons are 100% synchronized', () => {
    const csvLines = fs.readFileSync(path.join(rootDir, 'data/starfrost_ode.csv'), 'utf8')
        .trim()
        .split(/\r?\n/)
        .slice(1)
        .map(line => line.split(',').map(c => c.trim()));

    assert.equal(csvLines.length, 14);
    assert.equal(SEASON.id, 'starfrost_ode');
    assert.equal(SEASON_RECIPES.length, 12);

    const enLocale = loadLocale('web/locales/en.js', 'LOCALE_EN');
    const viLocale = loadLocale('web/locales/vi.js', 'LOCALE_VI');

    const extraSlugs = ['frostpine_seeds', 'baby_ginger_seeds', 'frostbell_fruit', 'starfrost_crystal'];
    const allItemSlugs = [...csvLines.map(cols => cols[0]), ...extraSlugs];

    for (const item of allItemSlugs) {
        assert.ok(enLocale.items[item], `Missing EN locale for ${item}`);
        assert.ok(viLocale.items[item], `Missing VI locale for ${item}`);
        const assetSlug = itemToSlug(item);
        assert.ok(LOCAL_HOMELAND_ITEMS.has(assetSlug), `Missing LOCAL_HOMELAND_ITEMS entry for ${assetSlug}`);
        const iconPath = path.join(rootDir, 'web/images/homeland', `aniimo-${assetSlug}-homeland.webp`);
        assert.ok(fs.existsSync(iconPath), `Missing icon file ${iconPath}`);
        assert.ok(fs.statSync(iconPath).size > 1000, `Icon file too small: ${iconPath}`);
    }

    for (const cols of csvLines.slice(2)) {
        const [name, facility, , , , sellValue, points, , , emodeBaseTime] = cols;
        const dish = SEASON_DISH_DATA[name];
        assert.ok(dish, `Missing SEASON_DISH_DATA for ${name}`);
        assert.equal(dish.facility, facility);
        assert.equal(dish.sellValue, Number(sellValue));
        assert.equal(dish.points, Number(points));
        assert.equal(dish.cycleTime, Number(emodeBaseTime));
    }
});
