use aniimax::exact::{solve_exact, Goal};
use aniimax::wasm::PreparedInput;
use std::time::Duration;

fn build_rv20_input(extra_exclusions: &[&str], force_pudding: bool) -> String {
    let mut exclusions = vec![
        // Woodland crops below tier 6:
        "willow_wood", "bamboo", "lemon", "cherry_blossom", "apple", "maple_syrup", "quick_bamboo",
        "palm_bark", "chestnut", "walnut", "quick_lemon", "natural_rubber", "coconut", "quick_maple_syrup",
        // Quick recipes unlocked at RV 20:
        "sea_salt", "rice", "strawberry", "wheat", "potato", "bamboo", "lemon", "maple_syrup", "coconut",
        "well_water", "fresh_water", "deep_rock_spring_water", "natural_mineral_spring_water",
        "wool", "aromathyst", "scales", "pearl"
    ];
    for ex in extra_exclusions {
        exclusions.push(ex);
    }

    let exclusions_json = serde_json::to_string(&exclusions).unwrap();

    let priorities_json = if force_pudding {
        r#"["premium_berry_chocolate_coconut_pudding"]"#
    } else {
        r#"[]"#
    };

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
        "priorities": {priorities_json},
        "aniimo": "best"
    }}"#)
}

#[test]
fn test_rv20_default_vs_pudding() {
    println!("\n=================================================");
    println!("Solving RV 20 Default (Unconstrained)");
    println!("=================================================");
    let json_default = build_rv20_input(&[], false);
    let prep_default = PreparedInput::from_json(&json_default).unwrap();
    let plan_default = solve_exact(
        &prep_default.items,
        "coins",
        &prep_default.facility_counts,
        &prep_default.module_levels,
        Goal::Earn { floors: &[] },
        Some(Duration::from_secs(60)),
        None,
    ).expect("solve default");

    println!("Default Coin Rate: {:.1}/h ({:.2}/s)", plan_default.rate_per_second * 3600.0, plan_default.rate_per_second);
    let prod_default = aniimax::exact::to_production_plan(&plan_default, &prep_default.items, "coins", &prep_default.facility_counts);
    let js_default = prep_default.to_js(prod_default, None);
    println!("Default Producing Steps:");
    for s in &js_default.coin_items {
        if s.status == "producing" {
            println!("  {:25} : {:35} | units={:2} | busy={:?}", s.facility, s.item_name.as_deref().unwrap_or(""), s.facility_count, s.busy_units);
        }
    }

    println!("\n=================================================");
    println!("Solving RV 20 with Cranberry Excluded");
    println!("=================================================");
    let json_no_cranberry = build_rv20_input(&["cranberry", "cranberry_chocolate", "dried_cranberries"], false);
    let prep_no_cranberry = PreparedInput::from_json(&json_no_cranberry).unwrap();
    let plan_no_cranberry = solve_exact(
        &prep_no_cranberry.items,
        "coins",
        &prep_no_cranberry.facility_counts,
        &prep_no_cranberry.module_levels,
        Goal::Earn { floors: &[] },
        Some(Duration::from_secs(60)),
        None,
    ).expect("solve no cranberry");

    println!("No-Cranberry Coin Rate: {:.1}/h ({:.2}/s)", plan_no_cranberry.rate_per_second * 3600.0, plan_no_cranberry.rate_per_second);
    let prod_no_cranberry = aniimax::exact::to_production_plan(&plan_no_cranberry, &prep_no_cranberry.items, "coins", &prep_no_cranberry.facility_counts);
    let js_no_cranberry = prep_no_cranberry.to_js(prod_no_cranberry, None);
    println!("No-Cranberry Producing Steps:");
    for s in &js_no_cranberry.coin_items {
        if s.status == "producing" {
            println!("  {:25} : {:35} | units={:2} | busy={:?}", s.facility, s.item_name.as_deref().unwrap_or(""), s.facility_count, s.busy_units);
        }
    }
}
