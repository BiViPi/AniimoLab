use aniimax::exact::{solve_exact, to_production_plan, Goal};
use aniimax::wasm::PreparedInput;
use std::time::Duration;

fn build_rv20_comparison(forced_item: Option<&str>) -> String {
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

    let priorities_json = match forced_item {
        Some(item) => format!(r#"["{}"]"#, item),
        None => r#"[]"#.to_string(),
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
fn test_compare_pudding_vs_chocolate() {
    let json_base = build_rv20_comparison(None);
    let prep = PreparedInput::from_json(&json_base).unwrap();

    println!("\n========================================================");
    println!("1. Max Capacity for Cranberry Chocolate");
    println!("========================================================");
    let max_choc = solve_exact(
        &prep.items,
        "coins",
        &prep.facility_counts,
        &prep.module_levels,
        Goal::MostOf("cranberry_chocolate"),
        Some(Duration::from_secs(60)),
        None,
    ).expect("solve max cranberry chocolate");
    println!("Max Cranberry Chocolate: {:.4}/sec ({:.2}/hour)", max_choc.objective, max_choc.objective * 3600.0);
    let prod_choc = to_production_plan(&max_choc, &prep.items, "coins", &prep.facility_counts);
    let js_choc = prep.to_js(prod_choc, None);
    for s in &js_choc.coin_items {
        if s.status == "producing" {
            println!("  {:25} : {:35} | units={:2} | busy={:?}", s.facility, s.item_name.as_deref().unwrap_or(""), s.facility_count, s.busy_units);
        }
    }

    println!("\n========================================================");
    println!("2. Max Capacity for Premium Berry Chocolate Coconut Pudding");
    println!("========================================================");
    let max_pud = solve_exact(
        &prep.items,
        "coins",
        &prep.facility_counts,
        &prep.module_levels,
        Goal::MostOf("premium_berry_chocolate_coconut_pudding"),
        Some(Duration::from_secs(60)),
        None,
    ).expect("solve max pudding");
    println!("Max Pudding: {:.4}/sec ({:.2}/hour)", max_pud.objective, max_pud.objective * 3600.0);
    let prod_pud = to_production_plan(&max_pud, &prep.items, "coins", &prep.facility_counts);
    let js_pud = prep.to_js(prod_pud, None);
    for s in &js_pud.coin_items {
        if s.status == "producing" {
            println!("  {:25} : {:35} | units={:2} | busy={:?}", s.facility, s.item_name.as_deref().unwrap_or(""), s.facility_count, s.busy_units);
        }
    }

    println!("\n========================================================");
    println!("3. Coins Earned from Cranberry Chocolate Chain Alone");
    println!("========================================================");
    // Sell price of cranberry_chocolate: 13,480
    let coin_rate_choc = max_choc.objective * 13480.0;
    println!("Coins from Cranberry Chocolate: {:.1}/hour ({:.2}/sec)", coin_rate_choc * 3600.0, coin_rate_choc);

    println!("\n========================================================");
    println!("4. Coins Earned from Pudding Chain Alone");
    println!("========================================================");
    // Sell price of premium pudding: 20,270
    let coin_rate_pud = max_pud.objective * 20270.0;
    println!("Coins from Premium Pudding: {:.1}/hour ({:.2}/sec)", coin_rate_pud * 3600.0, coin_rate_pud);
}
