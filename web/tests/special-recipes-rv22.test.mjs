import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { SPECIAL_RECIPES } from '../facility-config.js';
import { buildSpecialRecipeViewModel } from '../special-recipe-renderer.js';
import { createRecipeFilterController } from '../recipe-filter-controller.js';
import { getItemIconUrl } from '../asset-map.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webDir = path.resolve(__dirname, '..');

test('SPECIAL_RECIPES contains RV 22 Orange Flower Rice Drink', () => {
    assert.equal(SPECIAL_RECIPES.length, 8, 'Should have exactly 8 special recipes');
    const rv22Recipe = SPECIAL_RECIPES.find(r => r.name === 'orange_flower_rice_drink');
    assert.ok(rv22Recipe, 'orange_flower_rice_drink must be present in SPECIAL_RECIPES');
    assert.equal(rv22Recipe.facility, 'Blazing Stove');
    assert.equal(rv22Recipe.unlockRV, 22);
});

test('orange_flower_rice_drink icon resolves to valid homeland WebP', () => {
    const iconUrl = getItemIconUrl('orange_flower_rice_drink');
    assert.ok(iconUrl.includes('aniimo-orange-flower-rice-drink-homeland.webp'));
    const diskPath = path.join(webDir, iconUrl);
    assert.ok(fs.existsSync(diskPath), `WebP file should exist on disk at ${diskPath}`);
    assert.ok(fs.statSync(diskPath).size > 0, 'WebP file must not be empty');
});

test('special-recipe-renderer locks orange_flower_rice_drink at RV 21 and unlocks at RV 22', () => {
    const mockOptions = {
        recipes: SPECIAL_RECIPES,
        selectedNames: new Set(['orange_flower_rice_drink']),
        selectedPlanNames: [],
        planSucceeded: true,
        isVietnamese: true,
        getItemDisplayName: name => (name === 'orange_flower_rice_drink' ? 'Nước Gạo Hoa Cam' : name),
        getFacilityDisplayName: fac => fac,
        renderItemIcon: name => `<img>${name}</img>`,
        renderFacilityIcon: fac => `<img>${fac}</img>`,
    };

    // At RV 21: Should be locked
    const viewRv21 = buildSpecialRecipeViewModel({ ...mockOptions, currentRv: 21 });
    assert.ok(viewRv21.lockedSelections.includes('orange_flower_rice_drink'));
    assert.match(viewRv21.html, /🔒 Mở khóa tại RV 22/);

    // At RV 22: Should be unlocked and active
    const viewRv22 = buildSpecialRecipeViewModel({ ...mockOptions, currentRv: 22 });
    assert.ok(!viewRv22.lockedSelections.includes('orange_flower_rice_drink'));
    assert.match(viewRv22.html, /Mở khóa tại RV 22/);
    assert.doesNotMatch(viewRv22.html, /🔒 Mở khóa tại RV 22/);
});

test('recipe-filter-controller excludes orange_flower_rice_drink when unticked and allows it when ticked', () => {
    let unlockedSpecial = new Set();
    const specialNames = new Set(SPECIAL_RECIPES.map(r => r.name));

    const controller = createRecipeFilterController({
        document: { getElementById: () => null },
        window: {},
        callWorker: () => Promise.resolve({}),
        specialRecipes: SPECIAL_RECIPES,
        getUnlockedSpecial: () => unlockedSpecial,
        getSpecialNames: () => specialNames,
        isSeasonActive: () => false,
        getSelectedSeasonDishes: () => new Set(),
        wantsAniipods: () => false,
    });

    // Unticked: orange_flower_rice_drink must be excluded
    let excluded = controller.excludedRecipes();
    assert.ok(excluded.includes('orange_flower_rice_drink'), 'Unticked special recipe must be in excludedRecipes');

    // Ticked: orange_flower_rice_drink must NOT be excluded
    unlockedSpecial.add('orange_flower_rice_drink');
    excluded = controller.excludedRecipes();
    assert.ok(!excluded.includes('orange_flower_rice_drink'), 'Ticked special recipe must not be in excludedRecipes');
});
