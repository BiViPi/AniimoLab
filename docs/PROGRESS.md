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
