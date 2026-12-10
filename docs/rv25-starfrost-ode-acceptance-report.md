# Starfrost Ode and RV 25: local acceptance report

## Scope and source

Source: local Aniimo build **4157649**, `G:\Games\Aniimo\game\Aniimo_Data\cvs\res\lua\LuaScripts\Common\Data\pmdata.bin`. Names were resolved against the game's English and Vietnamese localization data (`NewTextMap` and `Compress` files). RV fees and requirements came from `home_car_upgrade_data`; facility caps, unlocks, and costs from `home_object_place_data` and `home_upgrade_data`; module transitions from `home_car_component_upgrade_data`. Icon files were extracted from the corresponding local asset bundles, not substituted with generated art.

- Starfrost Ode crop minima now enter the Rust/WASM model with facility capacity, climate, recipe utilization, shared inputs, and item balances. JavaScript does not deduct event plots or splice in a separate seasonal result. Woodland Lv. 6 Frostpine Needles give **122 Wood Blocks per harvest**. Seasonal processors remain optional in the coin objective.
- RV progression, 26 facility configuration entries, recipes and prices, worker requirements, and food metadata were synchronized through RV 25. Added **29** local item icons and bilingual catalog entries. RV 23–25 use up to **5,400 W** from three staffed units at 1,800 W each; deployable relays are not treated as staffed units. Endgame is RV 25; RV 22–24 now have next-level targets. Two tier-5 RV materials consume their tier-4 predecessors.
- The RV 2–25 budget sums the RV fee, eligible upgrades to existing facilities, purchases plus leveling of added facilities, and module changes. The preview assumes the previous RV is already maxed, excludes materials from its coin total, deducts entered coins, and estimates farming time using the selected plan's rates. Selections are per target and do not rerun the solver. Storage, incubators, relays, and decorations are outside the budget's scope; the staffed Crackle Generators are included.

| Target | RV fee | Full selected budget (Home Coins) |
|---|---:|---:|
| RV 22 | 52,600,000 | **98,637,630** |
| RV 23 | 98,830,000 | **213,859,000** |
| RV 24 | 125,750,000 | **203,545,730** |
| RV 25 | 152,970,000 | **204,161,100** |

## Test and build evidence

| Command | Result |
|---|---|
| `wasm-pack build --target web --out-dir web/pkg` | Passed. Built the WASM used in the live checks; later Rust edits were test-only, and later CSV edits only trimmed spaces in empty final fields. |
| `cargo test --test data_tests --test display_tests --test models_tests --test exact_tests --test optimizer_tests` | **104 passed, 0 failed** (15 + 5 + 14 + 31 + 39). |
| `cargo test --lib` | **18 passed, 1 failed**. The new seasonal-minima and RV25 catalog tests passed. |
| `cargo test --release --lib wasm::tests::test_rv14_prepared_input_and_climate_rules` | **1 failed**. Same assertion as debug: expected two Heat Furnaces, returned one. |
| `$tests = @(Get-ChildItem web/tests -Filter '*.test.mjs' \| ForEach-Object FullName); node --test --test-reporter tap $tests` | **383 passed, 0 failed**. Includes budget interactions, locale/icon registration, totals, and the seasonal input contract. |
| `git -c core.whitespace=cr-at-eol diff --check`; `git status --short` | Whitespace check passed; only line-ending-conversion warnings. No live harness files added to the project diff. |

The existing RV14 test retains its original assertions. Its pure-Rust solve has a 60-second budget, and the isolated debug and release runs returned the same failing furnace count near that limit. That observation does not establish that the limit is the sole cause or that the same failure reproduces on the untouched revision. An initial unfiltered `cargo test` stopped at the library failure; the five integration suites reported above were run explicitly. Browser visual verification was not run; the interactive UI was checked with JavaScript tests.

## Live WASM + HiGHS worker checks

Ran `node <conversation scratch>/rv_live.mjs <rv>` for RV 21 through 25, then checked the captured results with `python <conversation scratch>/summarize_rv_live.py`. The harness dispatched the real worker and loaded rebuilt WASM and vendored HiGHS. These are controlled test settings, not a reconstruction of the player's saved roster or a measured in-game session.

Setup: game-derived maximum facilities and modules, `aniimo: "best"`, zero coins/materials on hand, production cap `ANIIMO_MAX[rv - 1] - 3` (43/44/45/46/47), three staffed power units, 100% grid rate, and specialist quotas of three Earth Lv. 4 Playful mines and one Water Lv. 4 Faithful well. No manual E-mode overrides; base worker scenario, not the browser's subsequent dynamic E-mode allocation/pruning workflow. The page's quick-recipe eligibility rules were used. Lotion and Honey Coffee Bread were left unlocked in the filter (normal facility and ingredient gates still apply). Starfrost Ode was active only at RV 21 with two plots per crop; RV25 endgame had no extra priorities.

| Scenario | Coins/h | Wood material/h | Ore material/h | Modeled RV time (seconds) | Joy Points/h |
|---|---:|---:|---:|---:|---:|
| RV 21 → 22, Starfrost 2+2 | 694,236.04 | 2.382813 | 2.126953 | 2,234,405.26 | 72.00 |
| RV 22 → 23 | 794,711.60 | 0.625488 | 0.531738 | 2,640,660.76 | — |
| RV 23 → 24 | 855,124.67 | 1.010010 | 0.531738 | 3,114,625.51 | — |
| RV 24 → 25 | 973,600.27 | 1.058105 | 0.531738 | 3,520,881.01 | — |
| RV 25 endgame | 996,580.00 | — | — | — | — |

All five returned success, no heuristic fallback, and passed the worker's independent feasibility check. All applicable optimization stages reported `proven: true`. RV21 material columns refer to Densified Timber Components and Microcrystalline Ore Plates; RV22–24 refer to Faux-Wood Frames and Ceramoclast Components. Reported RV time is from the solver and does not include the optional coin budget or the time to upgrade individual facilities in game.

RV 21 retained exactly two Frostpine Needles and two Baby Ginger plots. Cedarwood Incense (one facility, 8,320 coins/h) was the only event processing route selected; other event dishes were not forced. Baby Ginger contributed 3,136 coins/h as a raw sale. Seasonal income is included in the plan total, not added again.

| Scenario | Top five sale streams (coins/h, rounded) |
|---|---|
| RV 21 → 22 | Agave Fiber 330,406; Pearl Face Cream 139,702; Silver Ore 60,984; Agave Drink 47,173; Sisal Plush Mat 44,369 |
| RV 22 → 23 | Agave Fiber 334,159; Pearl Face Cream 139,702; Red Sorghum Rice Drink 126,126; Orange Flower Scented Mat 94,750; Silver Ore 60,984 |
| RV 23 → 24 | Agave Fiber 333,764; Ground Coffee 199,206; Sugar Core Sweet Cone 85,152; Bright Silver Powder 82,896; Red Sorghum Rice Drink 67,914 |
| RV 24 → 25 | Sorghum Flatbread 460,840; Ground Coffee 178,337; Sugar Core Sweet Cone 125,224; Coffee Honey 57,043; Silver Ore 49,896 |
| RV 25 endgame | Sorghum Flatbread 494,560; Ground Coffee 178,337; Premium Quicksilver Springstone 114,348; Coffee Honey 57,043; Advanced Gemstone Dust 50,016 |

## Release status

Local workspace only. No commit, push, pull request, or deployment. The RV25 update's live scenarios passed; the RV14 library failure remains open and should not be represented as a fully green Rust suite.

## Related documents

- [PROGRESS.md](PROGRESS.md): current phase status and outstanding checks.
- [HANDOFF.md](HANDOFF.md): settled decisions, local reproduction steps, and restart prompt.
