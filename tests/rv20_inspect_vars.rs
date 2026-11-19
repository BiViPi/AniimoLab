use aniimax::exact::{solve_exact, Goal};
use aniimax::wasm::PreparedInput;
use std::time::Duration;

#[test]
fn test_inspect_pudding_variables() {
    let mut exclusions = vec![
        // Woodland crops below tier 6:
        "willow_wood", "bamboo", "lemon", "cherry_blossom", "apple", "maple_syrup", "quick_bamboo",
        "palm_bark", "chestnut", "walnut", "quick_lemon", "natural_rubber", "coconut", "quick_maple_syrup",
        // Quick recipes unlocked at RV 20:
        "sea_salt", "rice", "strawberry", "wheat", "potato", "bamboo", "lemon", "maple_syrup", "coconut",
        "well_water", "fresh_water", "deep_rock_spring_water", "natural_mineral_spring_water",
        "wool", "aromathyst", "scales", "pearl"
    ];
    let exclusions_json = serde_json::to_string(&exclusions).unwrap();

    let json = format!(r#"{{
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
        "priorities": [],
        "aniimo": "best"
    }}"#);

    let prep = PreparedInput::from_json(&json).unwrap();
    let plan = solve_exact(
        &prep.items,
        "coins",
        &prep.facility_counts,
        &prep.module_levels,
        Goal::Earn { floors: &[] },
        Some(Duration::from_secs(60)),
        None,
    ).expect("solve");

    println!("Optimal Objective: {:.4}/sec ({:.1}/hr)", plan.rate_per_second, plan.rate_per_second * 3600.0);
    println!("Units allocated in plan:");
    for (k, v) in &plan.units {
        if *v > 0 {
            println!("  {:35} = {}", k, v);
        }
    }

    println!("\nRates in plan:");
    for (k, v) in &plan.recipe_rates {
        if *v > 1e-6 {
            println!("  {:35} = {:.4}/sec ({:.1}/hr)", k, v, v * 3600.0);
        }
    }

    println!("\nItems sold:");
    for (k, v) in &plan.sold {
        if *v > 1e-6 {
            println!("  {:35} = {:.4}/sec ({:.1}/hr)", k, v, v * 3600.0);
        }
    }
}
