# AniimoLab handoff: Starfrost Ode and RV25

## Start here

Continue in the same Windows workspace: `E:\02_Dev\Games\AniimoLab`, branch `main`, base `e0465fd` plus uncommitted implementation. Do not start over from a clean clone; custom source changes and new icons are not committed. Start with `git status --short -uall` and read [PROGRESS.md](PROGRESS.md) and the [acceptance report](rv25-starfrost-ode-acceptance-report.md). Preserve unrelated changes. No commit, push, PR, deployment, deletion, or shared-document edit without explicit approval. Address the user as `anh Phú`, refer to yourself as `em`, use concise natural Vietnamese in chat, and keep technical Markdown in English. No feature work was done during handoff.

## Approved scope and settled decisions

Anh Phú approved four phases: (1) native Christmas event optimization, (2) in-game RV23–25 data synchronization, (3) interactive upgrade budget, (4) local verification. The Christmas event replaces the concluded Halloween event as the active event of interest; do not remove historical event assets as part of this scope. Match in-game names, item definitions, crops, facilities, recipes, icons, and prices. Treat event crops as useful for Joy Points; do not force lower-value recipes into the coin plan. Ask before changing these rules.

**Starfrost Ode — Phương án 1.** Keep selected event plot minima in the single Rust/WASM solve alongside climate, production bottlenecks, item balances, revenue and byproducts. `min_recipe_units` constrains both unit count and active utilization (`sum(batch_rate * cycle_seconds) >= minimum`) across recipe variants; eligible capacity clamps the minima. At Woodland Lv. 6, Frostpine Needles give 122 Wood Blocks/harvest, like Orange Flower. The browser does not reserve separate farm/support capacity or add a second seasonal result. `nativeSeasonSolved: true` bypasses legacy result stitching and the plot advisory. Worker refuses unconstrained heuristic fallback with positive minima. The unit-count constraints are minima, not fixed ceilings; the verified RV21 result happened to use exactly 2+2 plots.

**Source of truth.** Local Aniimo build `4157649`, `G:\Games\Aniimo\game\Aniimo_Data\cvs\res\lua\LuaScripts\Common\Data\pmdata.bin`, and localization `NewTextMap_{en,vi_VN}.json` plus `Compress_{en,vi_VN}.bin`. RV fees/materials: `home_car_upgrade_data`; facility caps/costs: `home_object_place_data` and `home_upgrade_data`; module levels and fees: `home_car_component_upgrade_data`. Placement counts are zero before the first unlock and follow the latest effective record afterward. Use official bundle-extracted WebPs, not substitutes: 29 new icons have bilingual catalog entries.

**RV progression.** Endgame is RV25; Aniimo caps for RV23–25 are 48/49/50, and the highest-tier Woodland crop lock is lifted at RV25. RV23–25 capacity is 5,400 W from three staffed Crackle Generators at 1,800 W each (Power Module Lv. 6), not deployable relay count. Tidewhisper Sandcastle Lv. 4 unlocks at RV20. Honey Coffee Bread is a special recipe gated at RV23, although its input chain can delay actual production until RV24. Sugar Core Sweet Cone sells at 9,450, corrected from 8,340. Faux-Wood Frame and Ceramoclast Component use their tier-4 predecessors and are non-sellable (`sell_currency = "none"`; `takes_turns`).

| Target | RV fee in Home Coins | Faux-Wood Frame / Ceramoclast Component | Full selected budget in Home Coins |
|---|---:|---:|---:|
| 22 | 52,600,000 | Not applicable: 1,190 Densified Timber Components and 1,320 Microcrystalline Ore Plates | 98,637,630 |
| 23 | 98,830,000 | 370 / 390 | 213,859,000 |
| 24 | 125,750,000 | 690 / 460 | 203,545,730 |
| 25 | 152,970,000 | 830 / 520 | 204,161,100 |

**Budget preview.** RV2–25, Home Coins only, assuming the previous RV is maxed. Includes RV fee, upgrades of existing facilities, new placements (buy Lv. 1 and level up to target), applicable positive-cost transitions across nine modules, and staffed Crackle Generator (`1040002`; tiers 1–6 gated at RV12/14/16/18/20/23). Excludes Storage Unit (`1040000`), relays (`1040001`), Hatchinator (`1050000`), decorations, and non-coin upgrade materials. Sits below `.level-up-duo-grid` as `#rv-upgrade-preview-section`, hidden in endgame. Starts with all checked; the RV fee can be toggled independently. Selections persist per target during rerender, not across reloads. Recalculates from `levelUpStock.coins` and selected plan rates without re-solving; nominal and effective 24-hour time are displayed when applicable, with no fabricated ETA for a positive shortfall and nonpositive rates.

## Implementation map

| Area | Entry points |
|---|---|
| Recipes, growers and worker data | `data/` CSVs, including `woodland`, `grower_steps`, `aniimo_requirements`, `food_energy`, resident facilities, processors, bench and kiln. |
| Native solver and gates | `src/exact.rs`, `src/wasm/{mod,preparation,partition,validation}.rs`. |
| Page input and worker | `web/{app,worker,plan-input,plan-pruning,season-plan-integration,season-plots-advisory}.js`. |
| Progression, visuals and language | `web/facility-config.js`, `web/{asset-map,display-formatters}.js`, `web/locales/{en,vi}.js`, `web/images/homeland/`. |
| Budget | `web/rv-upgrade-preview-data.js`, `web/rv-upgrade-preview.js`, `web/strategy-ui-controller.js`, `web/index.html`, `web/style.css`. |
| Verification | `tests/data_tests.rs`, inline Rust tests in `src/wasm/mod.rs`, and `web/tests/` (particularly `rv25-and-upgrade-preview.test.mjs`). |

Changed browser references use `?v=aniimolab_rv25` in `web/index.html`, `web/app.js`, `web/emode-policy.js`, and `web/emode-controller.js`. The worker also uses a page-load token for WASM loads. `web/pkg` is gitignored; rebuild with `wasm-pack build --target web --out-dir web/pkg` from the repository root if missing, or if embedded CSVs or production Rust code change.

## Verification and reproduction

JavaScript **383/383**, selected Rust integration suites **104/104**, Rust library **18/19**. The five real WASM + vendored HiGHS worker cases passed independent feasibility checking; no fallback, applicable stages proven. Exact material rates, durations, commands, top income streams and known limits are in the [acceptance report](rv25-starfrost-ode-acceptance-report.md).

| Worker scenario | Home Coins/h (rounded) | Highlight |
|---|---:|---|
| RV21 → RV22, Starfrost 2+2 | 694,236 | 2.3828 Densified Timber Components/h; 72 Joy Points/h. Two Frostpine and two Baby Ginger plots; Cedarwood Incense was the only event processing route, with Baby Ginger also sold raw. |
| RV22 → RV23 | 794,712 | Positive rates for both tier-5 materials; finite modeled upgrade time. |
| RV23 → RV24 | 855,125 | Positive rates for both tier-5 materials; finite modeled upgrade time. |
| RV24 → RV25 | 973,600 | Positive rates for both tier-5 materials; finite modeled upgrade time. |
| RV25 endgame | 996,580 | Positive coin rate, no level-up target, no extra priorities. |

Live test settings: maximum facilities/modules at each RV; `aniimo: "best"`; no stock; production Aniimo caps 43/44/45/46/47 (`ANIIMO_MAX[rv - 1] - 3`), not the blank UI default; grid rate 1.0; three staffed power units; specialists 3 Earth Lv. 4 Playful mines and 1 Water Lv. 4 Faithful well; page quick-recipe exclusions; Lotion and Honey Coffee Bread left unlocked subject to gates; no manual E-mode overrides. Only RV21 had the event active. This verifies the base worker, not subsequent dynamic browser E-mode allocation/pruning or the player's actual saved roster.

Local scratch path from the implementation conversation: `C:\Users\LeonBui\.gemini\antigravity\brain\2176c56a-c52a-433b-bb23-b5494956ef82\scratch\`. Useful retained helpers/evidence there: `pmdata_decoder.py`, `rv_progression.py` / `rv_progression.json`, `rv_live.mjs`, `summarize_rv_live.py`, and `rv-live-21.json` through `rv-live-25.json`. Scratch is not part of the product diff. If available to the next conversation, run the live script sequentially from the workspace root (one RV per invocation); the parser checks all five outputs together.

## Next actions

1. **Browser-only acceptance.** Start the local server from the repo root (not `C:\Windows\System32`, which previously served the wrong relative directory and returned 404):

   ```powershell
   Set-Location 'E:\02_Dev\Games\AniimoLab'
   python -m http.server 8000 --bind 127.0.0.1 --directory web
   ```

   Open [localhost:8000](http://localhost:8000/). Check desktop/mobile, VI/EN, RV21 with 2+2 Starfrost plots, RV22–24 upgrade flows plus budgets for targets RV22–25, coin-stock deduction and toggles without solving again, RV25 endgame hiding the budget, and high-tier icons. Record differences from the base worker settings rather than treating any different income number as a regression by itself.
2. **RV14 triage.** `wasm::tests::test_rv14_prepared_input_and_climate_rules` returns one Heat Furnace where the assertion expects two, in both test and release profiles near the 60-second pure-Rust branch-and-bound limit. Existing test, but failure on untouched base is not established and timeout causality is unproven. Compare against `e0465fd` in an isolated copy without modifying this worktree or weakening assertions. Keep the full Rust suite marked not green until resolved or explicitly accepted.
3. **Review before release.** Check diff and latest evidence with anh Phú. Do not commit, push, deploy, open a PR, delete files, or expand scope without approval.

## Restart prompt

> Đọc `docs/HANDOFF.md`, `docs/PROGRESS.md` và báo cáo nghiệm thu trong workspace AniimoLab hiện tại. Tiếp tục từ phần “Next actions”: kiểm tra giao diện localhost rồi đối chiếu lỗi kiểm thử RV14 với bản gốc. Giữ nguyên phạm vi và quyết định đã duyệt; không thêm tính năng, commit, push hay deploy khi anh chưa duyệt.
