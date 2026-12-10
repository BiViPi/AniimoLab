# AniimoLab progress: Starfrost Ode and RV25

Snapshot: 2026-12-10, local Windows workspace `E:\02_Dev\Games\AniimoLab`. Branch `main`, base `e0465fd`, with 45 modified tracked files and 32 new untracked files outside `docs/`. Keep this worktree intact. `web/pkg` was rebuilt locally and is ignored by Git. This handoff changes documentation only.

| Approved phase | Status |
|---|---|
| 1. Native Starfrost Ode calculation | Implemented; Rust coverage and the live RV21 worker scenario verified 2+2 plots, 122 Wood Blocks per Frostpine harvest at Woodland Lv. 6, 2.3828 timber/h, 694,236 Home Coins/h, and 72 Joy Points/h. |
| 2. RV23–25 game data and progression | Implemented; rebuilt WASM, 29 verified local icons, 26 facility configs, 5,400 W at RV23–25, and live solves through RV25 endgame. |
| 3. Interactive RV2–25 budget | Implemented and JavaScript-tested; visual browser inspection remains pending. Full-selection totals for RV22–25: 98,637,630 / 213,859,000 / 203,545,730 / 204,161,100 Home Coins. |
| 4. Verification and acceptance evidence | Worker and targeted regression checks completed locally. Rust library suite has one unresolved RV14 failure; browser verification remains open. |

## Last observed verification

| Command/check | Result |
|---|---|
| `wasm-pack build --target web --out-dir web/pkg` | Passed; produced local browser artifacts. |
| `cargo test --test data_tests --test display_tests --test models_tests --test exact_tests --test optimizer_tests` | 104 passed, 0 failed. |
| `cargo test --lib` | 18 passed, 1 failed. |
| `cargo test --release --lib wasm::tests::test_rv14_prepared_input_and_climate_rules` | Same RV14 assertion failure: expected two Heat Furnaces, found one. |
| PowerShell: `$tests = @(Get-ChildItem web/tests -Filter '*.test.mjs' \| ForEach-Object FullName); node --test --test-reporter tap $tests` | 383 passed, 0 failed. |
| `node <scratch>/rv_live.mjs <rv>` for RV21–25; `python <scratch>/summarize_rv_live.py` | 5/5 successful, no heuristic fallback; feasibility checks completed and applicable solve stages reported proven. |
| `git -c core.whitespace=cr-at-eol diff --check` | Passed in implementation session. |

The numbers above are from the implementation session, not rerun during this documentation-only handoff. No commit, push, PR, or deployment. Next: verify the browser flow, compare the RV14 test against the isolated base revision without changing its assertions, and request approval before release actions.

[Handoff and restart instructions](HANDOFF.md) · [Detailed acceptance evidence](rv25-starfrost-ode-acceptance-report.md)


## Climate-cluster layout follow-up

### Root cause and patch

- The Facility Plan was rendering coordinates emitted by Rust, not inventing the irregular geometry in SVG. Exact-plan presentation consumed each selected option nearest-first and saturated the first unit before allocating the next. The standalone tidier optimized center distance with auxiliary side-contact variables, repeated the same conflicts in 16 quarter-cell rows per tile on a shared lattice, and assigned no cost to footprint area outside the coverage square. When it did not find a tidy arrangement, the diagram legitimately rendered the original capacity layout, which can mix fractional origins and extend well past the square. No old per-alignment solver timings were captured; the relative influence of solve time versus geometric feasibility is unmeasured.
- Layout post-processing now tries to balance occupied footprint area across already-selected standalone devices of the same building type and mode. It keeps the original per-device quotas and feasible geometry if the proposed split cannot be packed. Shared-lattice packing uses unit cells, a linear distance/overhang objective, and a 500 ms per-alignment solver limit, with translated pinwheel/grid fallbacks. Quarter-tile positions and positive-area coverage intersections are still legal. Mixed-origin production packing retains quarter-cell constraints. Paired candidates and zone rules did not change; their already whole-tile candidates now use unit cells for equivalent non-overlap constraints.
- The shared web splitter trims excess standalone slots farthest first without mutating the input, moving retained coordinates, or reordering paired zones. The separate whole-Homeland packing and its Cooling Unit override were not changed. The RV budget Bento changes were retained.

### Verification

| Check | Result |
|---|---|
| `cargo test --lib` | 21 passed, including all 3 new climate regressions. One previously documented RV14 failure reproduced (expects two Heat Furnaces, receives one). Its test and selection logic were not changed. |
| `cargo test --test data_tests --test display_tests --test models_tests --test exact_tests --test optimizer_tests` | 104 passed, 0 failed. |
| PowerShell: `$tests = @(Get-ChildItem web/tests -Filter '*.test.mjs' \| ForEach-Object FullName); node --test --test-reporter tap $tests` | 385 passed, 0 failed. |
| `wasm-pack build --target web --out-dir web/pkg` | Passed. Rebuilt the local ignored browser bundle. |
| `git -c core.whitespace=cr-at-eol diff --check` | Passed; line-ending normalization warnings only. |
| Actual worker and HiGHS WASM via Node, RV21–25 | 5/5 succeeded without heuristic fallback on payloads equal to the saved baseline. Rates, production rows, income streams, byproducts, staffing, upgrade requirements, and aggregate climate assignment counts/device modes matched. No plot/device overlaps within the checked clusters, zone violations, or off-quarter coordinates. Mixed-lattice clusters fell from two to zero across these cases. |

| RV | Plots checked | Worker time, seconds (one run; no prior timing) | Example split, before → after |
|---|---:|---:|---|
| 21 | 65 | 17.1 | Scorching: 30F+2W / 8F+7W → 17F+5W / 21F+4W |
| 22 | 68 | 9.2 | Adequate: 6F+12W / 1M → 4F+5W+1M / 2F+7W |
| 23 | 48 | 6.0 | Scorching: 32F / 6F → 19F / 19F |
| 24 | 51 | 6.0 | Adequate: 31F / 10F+2M → 21F+1M / 20F+1M |
| 25 | 48 | 18.2 | Adequate: 31F+1M / 13F+1M → 22F+1M / 22F+1M |

F = Farmland, W = Woodland, M = Floral Windmill. Unit tests covered the screenshot's individual mixes and verified that 40F+8W can be displayed as 20F+4W per Furnace. The screenshot's exact original payload was unavailable; no claim of identical full-plan reproduction or browser visual acceptance. No commit, push, PR, or deployment.
