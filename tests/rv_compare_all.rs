use aniimax::exact::{solve_exact, to_production_plan, Goal};
use aniimax::wasm::PreparedInput;
use std::time::Duration;

fn make_input(rv: u32, is_level_up: bool) -> String {
    let mut exclusions = vec![
        // Woodland crops below tier 6:
        "willow_wood", "bamboo", "lemon", "cherry_blossom", "apple", "maple_syrup", "quick_bamboo",
        "palm_bark", "chestnut", "walnut", "quick_lemon", "natural_rubber", "coconut", "quick_maple_syrup",
        // Quick recipes:
        "sea_salt", "rice", "strawberry", "wheat", "potato", "bamboo", "lemon", "maple_syrup", "coconut",
        "well_water", "fresh_water", "deep_rock_spring_water", "natural_mineral_spring_water",
        "wool", "aromathyst", "scales", "pearl"
    ];
    if rv < 19 {
        // at rv 18, strawberry quick might not be unlocked if eco module < 7
    }

    let exclusions_json = serde_json::to_string(&exclusions).unwrap();

    let level_up_json = if is_level_up {
        if rv == 20 {
            r#""level_up": {
                "cost": [["coins", 34300000.0], ["densified_timber_component", 830.0], ["microcrystalline_ore_plate", 460.0]],
                "stock": []
            },"#
        } else if rv == 19 {
            r#""level_up": {
                "cost": [["coins", 20800000.0], ["densified_timber_component", 490.0], ["microcrystalline_ore_plate", 270.0]],
                "stock": []
            },"#
        } else {
            r#""level_up": {
                "cost": [["coins", 17100000.0], ["densified_timber_component", 400.0], ["microcrystalline_ore_plate", 220.0]],
                "stock": []
            },"#
        }
    } else {
        r#""level_up": null,"#
    };

    format!(r#"{{
        "currency": "coins",
        "home_level": {rv},
        {level_up_json}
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
    }}"#)
}

#[test]
fn test_rv19_vs_rv20() {
    println!("\n=== Solving RV 19 Level-Up ===");
    let json19 = make_input(19, true);
    let prep19 = PreparedInput::from_json(&json19).unwrap();
    let lu19 = prep19.input.level_up.as_ref().unwrap();
    let lu_obj19 = aniimax::exact::LevelUp {
        cost: lu19.cost.iter().map(|(n, a)| (n.clone(), *a)).collect(),
        stock: lu19.stock.iter().map(|(n, a)| (n.clone(), *a)).collect(),
    };
    let fastest19 = solve_exact(
        &prep19.items,
        "coins",
        &prep19.facility_counts,
        &prep19.module_levels,
        Goal::LevelUp(&lu_obj19),
        Some(Duration::from_secs(60)),
        None,
    ).expect("fastest 19");
    let plan19 = solve_exact(
        &prep19.items,
        "coins",
        &prep19.facility_counts,
        &prep19.module_levels,
        Goal::EarnWhileLevelingUp(&lu_obj19, fastest19.objective),
        Some(Duration::from_secs(60)),
        None,
    ).expect("plan 19");
    let prod19 = to_production_plan(&plan19, &prep19.items, "coins", &prep19.facility_counts);
    let js19 = prep19.to_js(prod19, None);
    println!("RV 19 Producing Steps:");
    for s in &js19.coin_items {
        if s.status == "producing" {
            println!("  {:25} : {:35} | units={:2} | busy={:?}", s.facility, s.item_name.as_deref().unwrap_or(""), s.facility_count, s.busy_units);
        }
    }
}
