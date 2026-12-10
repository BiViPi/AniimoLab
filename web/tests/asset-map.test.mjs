import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    LOCAL_HOMELAND_ITEMS,
    getItemIconUrl,
    itemToSlug,
    renderItemIcon
} from '../asset-map.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const HOMELAND_IMAGES_DIR = path.resolve(__dirname, '..', 'images', 'homeland');

const RV21_22_ITEM_SLUGS = [
    ['premium_potato', 'premium-potato'],
    ['sorghum', 'sorghum'],
    ['silver_ore', 'silver-ore'],
    ['snowmelt_cold_spring', 'snowmelt-cold-spring'],
    ['quick_snowmelt_cold_spring', 'snowmelt-cold-spring'],
    ['sweet_cone', 'sweet-cone'],
    ['gold_speck_cap', 'gold-speck-cap'],
    ['pearl_powder', 'pearl-powder'],
    ['sorghum_flour', 'sorghum-flour'],
    ['gold_dust', 'gold-dust'],
    ['bright_silver_powder', 'bright-silver-powder'],
    ['dried_orange_flower', 'dried-orange-flower'],
    ['agave_fiber', 'agave-fiber'],
    ['coconut_milk_lotion', 'coconut-milk-lotion'],
    ['orange_flower_skin_balm', 'orange-flower-skin-balm'],
    ['gold_dust_sachet', 'gold-dust-sachet'],
    ['potato_starch', 'potato-starch'],
    ['sorghum_porridge', 'sorghum-porridge'],
    ['orange_flower_syrup', 'orange-flower-syrup'],
    ['shredded_coconut_cake', 'shredded-coconut-cake'],
    ['cranberry_soft_cake', 'cranberry-soft-cake'],
    ['orange_flower_rice_drink', 'orange-flower-rice-drink'],
    ['red_sorghum_rice_drink', 'red-sorghum-rice-drink'],
    ['cocoa_sweet_cone', 'cocoa-sweet-cone'],
    ['sugar_core_sweet_cone', 'sugar-core-sweet-cone'],
    ['sorghum_fermented_mash', 'sorghum-fermented-mash'],
    ['star_diamond', 'star-diamond'],
    ['pearl_face_cream', 'pearl-face-cream'],
    ['quicksilver_springstone', 'quicksilver-springstone'],
    ['glitter_powder', 'glitter-powder'],
    ['sisal_plush_mat', 'sisal-plush-mat'],
    ['orange_flower_scented_mat', 'orange-flower-scented-mat'],
    ['premium_quicksilver_springstone', 'premium-quicksilver-springstone']
];

test('RV 21-22 items resolve to local homeland WebP URLs via getItemIconUrl', () => {
    assert.equal(RV21_22_ITEM_SLUGS.length, 33);
    for (const [itemName, expectedSlug] of RV21_22_ITEM_SLUGS) {
        assert.equal(itemToSlug(itemName), expectedSlug);
        assert.equal(
            getItemIconUrl(itemName),
            `images/homeland/aniimo-${expectedSlug}-homeland.webp`
        );
    }
});

test('renderItemIcon emits <img> tag referencing local WebP path for all 33 RV 21-22 items', () => {
    for (const [itemName, expectedSlug] of RV21_22_ITEM_SLUGS) {
        const expectedPath = `images/homeland/aniimo-${expectedSlug}-homeland.webp`;
        const html = renderItemIcon(itemName);
        assert.match(html, /^<img\s/);
        assert.ok(
            html.includes(`src="${expectedPath}"`),
            `Expected ${itemName} HTML to include src="${expectedPath}", got: ${html}`
        );
        assert.ok(
            html.includes(`alt="${itemName}"`),
            `Expected ${itemName} HTML to include alt="${itemName}", got: ${html}`
        );
    }
});

test('every slug in LOCAL_HOMELAND_ITEMS has an existing non-empty WebP file on disk', () => {
    assert.equal(LOCAL_HOMELAND_ITEMS.size, 62);
    for (const slug of LOCAL_HOMELAND_ITEMS) {
        const filePath = path.join(HOMELAND_IMAGES_DIR, `aniimo-${slug}-homeland.webp`);
        assert.equal(
            fs.existsSync(filePath),
            true,
            `Missing local homeland icon file: ${filePath}`
        );
        const stat = fs.statSync(filePath);
        assert.ok(stat.size > 0, `Local homeland icon file is empty: ${filePath}`);

        const header = Buffer.alloc(12);
        const fd = fs.openSync(filePath, 'r');
        try {
            fs.readSync(fd, header, 0, 12, 0);
        } finally {
            fs.closeSync(fd);
        }
        assert.equal(header.subarray(0, 4).toString('ascii'), 'RIFF', `Invalid RIFF header: ${filePath}`);
        assert.equal(header.subarray(8, 12).toString('ascii'), 'WEBP', `Invalid WEBP signature: ${filePath}`);
    }
});
