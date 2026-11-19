use aniimax::exact::{solve_exact, to_production_plan, Goal, LevelUp};
use aniimax::wasm::PreparedInput;
use std::time::Duration;

fn build_rv20_level_up_input() -> String {
    let exclusions = vec![
        // Woodland crops below tier 6:
        "willow_wood", "bamboo", "lemon", "cherry_blossom", "apple", "maple_syrup", "quick_bamboo",
        "palm_bark", "chestnut", "walnut", "quick_lemon", "natural_rubber", "coconut", "quick_maple_syrup",
        // Quick recipes unlocked at RV 20:
        "sea_salt", "rice", "strawberry", "wheat", "potato", "bamboo", "lemon", "maple_syrup", "coconut",
        "well_water", "fresh_water", "deep_rock_spring_water", "natural_mineral_spring_water",
        "wool", "aromathyst", "scales", "pearl"
    ];

    let exclusions_json = serde_json::to_string(&exclusions).unwrap();

    format!(r#"{{
        "currency": "coins",
        "home_level": 20,
        "facilities": {{
            "Farmland": [{{"count": 40, "level": 7}}],
            "Woodland": [{{"count": 20, "level": 6}}],
            "Mine": [{{"count": 10, "level": 6}}],
            "Well": [{{"count": 4, "level": 5}}],
            "Tidewhisper Sandcastle": [{{"count": 2, "level": 4}}],
            "Dewy House": [{{"count": 2, "level": 2}}],
            "Nimbus Bed": [{{"count": 2, "level": 3}}],
            "Starfall Hammock": [{{"count": 2, "level": 1}}],
            "Floral Windmill": [{{"count": 1, "level": 1}}],
            "Heat Furnace": [{{"count": 3, "level": 1}}],
            "Cooling Unit": [{{"count": 3, "level": 1}}],
            "Sunlamp": [{{"count": 3, "level": 1}}],
            "Carousel Mill": [{{"count": 2, "level": 6}}],
            "Crafting Table": [{{"count": 2, "level": 8}}],
            "Claw Game Cooker": [{{"count": 2, "level": 7}}],
            "Jukebox Dryer": [{{"count": 2, "level": 7}}],
            "Simmering Pot": [{{"count": 2, "level": 6}}],
            "Phonolfactory Table": [{{"count": 2, "level": 6}}],
            "Bouncy Brew Keg": [{{"count": 2, "level": 5}}],
            "Blazing Stove": [{{"count": 2, "level": 5}}],
            "Pickling Jar": [{{"count": 2, "level": 5}}],
            "Joy Wheel Loom": [{{"count": 2, "level": 4}}],
            "Dance Pad Polisher": [{{"count": 1, "level": 3}}],
            "Aniipod Maker": [{{"count": 1, "level": 3}}],
            "Woodworking Bench": [{{"count": 4, "level": 4}}],
            "Chimney Kiln": [{{"count": 4, "level": 4}}]
        }},
        "modules": {{
            "ecological_module": 8,
            "kitchen_module": 7,
            "resource_detector": 9,
            "crafting_module": 7,
            "power_module": 5,
            "plant_research_module": 4,
            "incubation_reaction_module": 1,
            "signal_emitter": 3
        }},
        "production_aniimo_cap": 45,
        "power_poles": 3,
        "power_grid_rate": 1.0,
        "specialist_quotas": {{ "earth_4p_mines": 0, "water_4f_wells": 2 }},
        "facility_overrides": [],
        "emode_facilities": [],
        "emode_facility_counts": {{}},
        "exclude": {exclusions_json},
        "level_up": {{
            "cost": [
                ["coins", 34300000.0],
                ["densified_timber_component", 830.0],
                ["microcrystalline_ore_plate", 460.0]
            ],
            "stock": []
        }},
        "aniimo": "best"
    }}"#)
}

#[test]
fn test_rv20_level_up_solve() {
    let json = build_rv20_level_up_input();
    let prep = PreparedInput::from_json(&json).unwrap();
    let level_up = prep.input.level_up.as_ref().unwrap();
    let lu = LevelUp {
        cost: level_up.cost.iter().map(|(n, a)| (n.clone(), *a)).collect(),
        stock: level_up.stock.iter().map(|(n, a)| (n.clone(), *a)).collect(),
    };

    println!("\n=== Phase 1: Fastest LevelUp Pace ===");
    let fastest = solve_exact(
        &prep.items,
        "coins",
        &prep.facility_counts,
        &prep.module_levels,
        Goal::LevelUp(&lu),
        Some(Duration::from_secs(60)),
        None,
    ).expect("fastest solve");
    println!("Fastest Pace: {:.6} (Days: {:.2})", fastest.objective, (34300000.0 / (fastest.rate_per_second * 86400.0)));

    println!("\n=== Phase 2: Earn While Leveling Up ===");
    let plan = solve_exact(
        &prep.items,
        "coins",
        &prep.facility_counts,
        &prep.module_levels,
        Goal::EarnWhileLevelingUp(&lu, fastest.objective),
        Some(Duration::from_secs(60)),
        None,
    ).expect("earning solve");
    println!("Coin Rate: {:.1}/h ({:.2}/s)", plan.rate_per_second * 3600.0, plan.rate_per_second);

    let prod = to_production_plan(&plan, &prep.items, "coins", &prep.facility_counts);
    let js = prep.to_js(prod, None);
    println!("Producing Steps under Level-Up:");
    for s in &js.coin_items {
        if s.status == "producing" {
            println!("  {:25} : {:35} | units={:2} | busy={:?}", s.facility, s.item_name.as_deref().unwrap_or(""), s.facility_count, s.busy_units);
        }
    }
}
