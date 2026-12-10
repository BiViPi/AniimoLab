//! Exact planner: finds the provably best plan as one mixed-integer program over the whole
//! production network, instead of a continuous solve followed by rounding and heuristic passes.
//!
//! ## Model
//! - Every available recipe `r` gets a rate `b_r` (batches/sec) and a whole number of units
//!   `u_r` set to it (plots for a crop, machines for a processed item): `b_r * t_r <= u_r`, where
//!   `t_r` is the recipe's time per batch. A unit makes one thing and is left running, so units
//!   are never shared between recipes. The exception is level-up materials (see [`takes_turns`]):
//!   one Woodworking Bench has to make each tier in turn, so its recipes share its time.
//! - Every item balances: what's made covers what recipes use plus what's sold. A quick variant
//!   (e.g. `quick_wheat`) makes the same item as the regular one (`wheat`).
//! - Each facility's units per recipe add up to at most what's owned, counting only units at a
//!   high enough level for each recipe.
//! - A crop that needs a growing environment needs its plots covered: each environment building
//!   runs one mode and one coverage mix (see [`crate::coverage::single_building_options`]).
//! - Woodland and Mine byproducts (Wood Blocks, Mineral Sand) balance like any other item, so the
//!   Woodworking Bench and Chimney Kiln can use them.
//! - During a season, its items also earn points when sold, which a priority or floor can name
//!   as [`crate::models::SEASON_POINTS`]. Season seeds cost the season currency, which plans treat
//!   as unlimited (see [`crate::models::SeasonTerms`]).
//! - The objective is the target currency per second from everything sold; for coins, minus seed
//!   costs (seeds are paid in coins, so they don't come off an Aniimo EXP total). A floor can
//!   name another currency, so a plan keeps up the Aniimo EXP or Aniipods an earlier solve found
//!   while earning as many coins as that leaves room for. For an RV level-up
//!   ([`Goal::LevelUp`]) it's the pace instead: level-ups per day, where making the coins and
//!   items it costs, on top of what's already in stock, takes a day per level-up. Stock enters each
//!   balance as `pace * stock`, and the cost as `-pace * cost`, which keeps the model linear.
//!
//! ## Search
//! Branch and bound over the whole-unit variables, with each node's continuous relaxation solved
//! from scratch by `microlp` (its own integer search isn't robust enough here). Nodes are explored
//! best bound first; a node whose relaxation can't beat the best plan found so far is dropped. When
//! the search runs out of nodes the plan is proven optimal; if it hits the time limit, the best
//! open bound says how far from optimal it could be.

use std::collections::{BTreeMap, BinaryHeap, HashMap};
use std::time::{Duration, Instant};

use microlp::{ComparisonOp, OptimizationDirection, Problem};

use crate::coverage::{
    facility_footprint, mode_temperature, single_building_options, temperature_mode, CoverageOption,
    building_size, pair_options_over_offsets, Offset, PairOption, PairSizes, Zone, ENVIRONMENT_GATED_FACILITIES,
};
use crate::models::{byproduct_item, FacilityCounts, ModuleLevels, ProductionItem};

/// Whether plans may place two environment buildings to overlap, for the zone their temperatures
/// make together. Confirmed in game: a plot reached by Scorching and Cool reads Warm and grows a
/// Warm crop at 100%, and one reached by Warm and Cool reads Room temp, growing a Scorching crop
/// at 50% and a Warm one at 80%.
const OVERLAP_ZONES: bool = true;

/// Switched on only to measure how much the coverage model could be leaving on the table. It lets
/// a building or a pair take a fraction of each arrangement instead of committing to one, so the
/// plan solves an easier problem than the game and earns at least what the true best possibly
/// could. Mixing arrangements is a far tighter relaxation than allowing the most of every type in
/// every zone at once, which no layout comes near: for a Farmland and Woodland pair that box
/// holds 103 plots where 55 really fit, so it reported a gap whatever the plan did. Off in every
/// real plan; the `coverage_gap` test turns it on.
static COVERAGE_RELAXED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[doc(hidden)]
pub fn set_coverage_relaxed(on: bool) {
    COVERAGE_RELAXED.store(on, std::sync::atomic::Ordering::Relaxed);
}

fn coverage_relaxed() -> bool {
    // A wasm build has no switch to flip from the outside, so the measurement builds its own copy
    // with `ANIIMAX_RELAX_COVERAGE` set and runs it through the same solver the app uses.
    option_env!("ANIIMAX_RELAX_COVERAGE").is_some()
        || COVERAGE_RELAXED.load(std::sync::atomic::Ordering::Relaxed)
}

/// Environment buildings and the modes each can run.
const ENVIRONMENT_BUILDINGS: &[(&str, &[&str])] = &[
    ("Heat Furnace", &["Warm", "Scorching"]),
    ("Cooling Unit", &["Cool", "Freeze"]),
    ("Sunlamp", &["Adequate"]),
];

/// Two environment buildings placed to overlap, and what their three zones cover.
#[derive(Debug, Clone)]
pub struct ExactPair {
    /// The two buildings, e.g. `("Cooling Unit", "Heat Furnace")`.
    pub buildings: (String, String),
    /// What each is set to, e.g. `("Freeze", "Warm")`.
    pub modes: (String, String),
    /// Where the second building sits relative to the first.
    pub offset: Offset,
    /// How many pairs like this the plan uses.
    pub count: u32,
    /// The mode each zone reads as: the first building's, the two added, then the second's.
    pub zone_modes: [Option<String>; 3],
    /// Plots covered per zone, as `(facility, count)`.
    pub zone_covers: [Vec<(String, u32)>; 3],
}

/// How an environment building is set up in an exact plan.
#[derive(Debug, Clone)]
pub struct ExactEnvironment {
    pub building: String,
    pub mode: String,
    /// How many of the owned buildings run this mode and coverage mix.
    pub count: u32,
    /// Facilities covered per building, e.g. `[("Farmland", 16)]`.
    pub covers: Vec<(String, u32)>,
    pub option: CoverageOption,
}

/// Maximum energy per second for Aniimo Food quota (45 Aniimo team: 45 * (10/60) = 7.5 Energy/s).
pub const MAX_ANIIMO_FOOD_ENERGY_PER_SEC: f64 = 7.5;

/// Common tolerance used for priority floor lower bounds (0.01% slack).
pub const PRIORITY_FLOOR_TOLERANCE: f64 = 1e-4;

/// Maximum allowed upstream dependency depth before considering the chain truncated or cycling.
pub const MAX_DEPENDENCY_DEPTH: u32 = 64;

/// Error conditions when resolving facility dependency depth.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DependencyDepthError {
    /// A cycle was detected in the active recipe dependency graph.
    CycleDetected,
    /// Upstream dependency chain reached or exceeded [`MAX_DEPENDENCY_DEPTH`].
    DepthTruncated,
}

impl std::fmt::Display for DependencyDepthError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::CycleDetected => write!(f, "Cycle detected in active recipe dependency graph"),
            Self::DepthTruncated => write!(
                f,
                "Dependency depth reached or exceeded maximum allowed depth ({})",
                MAX_DEPENDENCY_DEPTH
            ),
        }
    }
}

impl std::error::Error for DependencyDepthError {}

/// The result of [`solve_exact`].
#[derive(Debug, Clone)]
pub struct ExactPlan {
    /// Coins (or other target currency) per second.
    pub rate_per_second: f64,
    /// The goal's value: the same as `rate_per_second` when earning, otherwise the most of a
    /// byproduct per second or the level-up pace.
    pub objective: f64,
    /// No plan can earn more than this: the same as `rate_per_second` once proven optimal.
    pub upper_bound: f64,
    /// `true` if the search finished, so `rate_per_second` is the best possible.
    pub proven_optimal: bool,
    /// Relaxations solved during the search.
    pub nodes: u32,
    /// Batches/sec of each recipe that runs.
    pub recipe_rates: BTreeMap<String, f64>,
    /// Whole units set to each recipe that runs.
    pub units: BTreeMap<String, u32>,
    /// Units/sec sold of each item.
    pub sold: BTreeMap<String, f64>,
    /// Units/sec eaten of each food item.
    pub eaten: BTreeMap<String, f64>,
    pub environment: Vec<ExactEnvironment>,
    /// Overlapping pairs of environment buildings (see [`ExactPair`]).
    pub pairs: Vec<ExactPair>,
    /// Level-ups per day, for a level-up goal (see [`PACE_UNIT`]).
    pub pace: Option<f64>,
    /// When planning with the player's roster, `(building, member, share of its day)` for each
    /// environment building kind a member staffs (see [`crate::models::Crew`]).
    pub staffing: Vec<(String, usize, f64)>,
    /// When planning with the player's roster and E-mode is active, `(member, share of its day)`
    /// for each roster member assigned as a power pole guard.
    pub guard_staffing: Vec<(usize, f64)>,
}

/// What a plan optimizes.
#[derive(Debug, Clone, Copy)]
pub enum Goal<'a> {
    /// The most currency per second while making at least each `(byproduct, per second)` floor
    /// (e.g. `("Wood Blocks", 1.2)`), for "prioritize byproducts".
    Earn { floors: &'a [(String, f64)] },
    /// The most of one byproduct per second (e.g. `"Wood Blocks"`), ignoring currency: how high
    /// that byproduct's floor can go.
    MostOf(&'a str),
    /// The soonest RV level-up: the most level-ups per day (see [`PACE_UNIT`]).
    LevelUp(&'a LevelUp),
    /// The most currency per second while keeping up at least `pace` level-ups per day: the
    /// fastest level-up, earning as much as it leaves room for.
    EarnWhileLevelingUp(&'a LevelUp, f64),
    /// With the pace and coins per second both kept, the most extra of what the level-up costs
    /// (each as a share of its cost): spare Bench and Kiln time processes whatever the level-up
    /// doesn't need yet, instead of leaving it raw.
    StockUp(&'a LevelUp, f64, f64),
}

/// What an RV level-up costs and what's already in stock, as `(item, amount)` with `"coins"` for
/// coins, e.g. cost `[("coins", 69000.0), ("rough_lumber", 290.0), ("coarse_sifted_ore", 360.0)]`.
/// Stock can hold anything, including Wood Blocks and Mineral Sand (`wood_block`, `mineral_sand`)
/// or a lower tier the Bench or Kiln can still turn into what's needed.
#[derive(Debug, Clone, Default, serde::Deserialize)]
pub struct LevelUp {
    pub cost: Vec<(String, f64)>,
    #[serde(default)]
    pub stock: Vec<(String, f64)>,
}

impl LevelUp {
    fn amount(list: &[(String, f64)], name: &str) -> f64 {
        list.iter().filter(|(n, _)| n == name).map(|(_, a)| a).sum()
    }

    /// Whether the stock already covers the whole cost.
    pub fn ready(&self) -> bool {
        self.cost.iter().all(|(name, amount)| Self::amount(&self.stock, name) >= *amount)
    }
}

/// Seconds per unit of pace: a pace of 1 is one level-up per day. Keeps the pace variable near 1
/// rather than near 1e-6, where a solver's absolute tolerances would swamp it.
pub const PACE_UNIT: f64 = 86_400.0;

/// The weight of coins per second in the level-up stock solve, whose goal is extra level-up items:
/// enough to sell what would otherwise be left over, nowhere near enough to trade an item for.
const STOCK_UP_COIN_WEIGHT: f64 = 1e-6;

/// The highest pace the model allows (a level-up every second), so a level-up the stock already
/// covers doesn't leave the model unbounded.
const MAX_PACE: f64 = PACE_UNIT;

/// Every byproduct any recipe makes (e.g. `"Wood Blocks"`, `"Mineral Sand"`), sorted.
pub fn byproducts(items: &[ProductionItem]) -> Vec<String> {
    let mut names: Vec<String> = items.iter().filter_map(|i| i.byproduct.as_ref().map(|(r, _)| r.clone())).collect();
    names.sort_unstable();
    names.dedup();
    names
}

/// Whether a recipe shares its facility's time with the facility's other recipes instead of getting
/// whole units of its own: level-up materials (sold for nothing), since each tier is made from the
/// one below on the same Woodworking Bench or Chimney Kiln.
pub fn takes_turns(recipe: &ProductionItem) -> bool {
    recipe.sell_currency == "none"
}

/// The item a recipe makes: a quick variant makes the regular item, and an uncovered crop (see
/// [`crate::models::add_uncovered_variants`]) makes the same crop, just slower.
fn made_item<'a>(name: &'a str, _all: &HashMap<&str, &ProductionItem>) -> &'a str {
    let name = crate::models::base_item_name(name);
    match name.strip_prefix("quick_") {
        Some(base) => base,
        _ => name,
    }
}

pub(crate) fn find_item<'a>(name: &str, all: &'a HashMap<&str, &ProductionItem>) -> Option<&'a ProductionItem> {
    if let Some(&item) = all.get(name) {
        return Some(item);
    }
    let base = crate::models::base_item_name(name);
    if let Some(&item) = all.get(base) {
        return Some(item);
    }
    if let Some(item) = all.values().find(|i| crate::models::base_item_name(&i.name) == base).copied() {
        return Some(item);
    }
    all.values().find(|i| i.name.strip_prefix("quick_") == Some(base)).copied()
}

/// What a model variable stands for.
enum VarKind<'a> {
    Rate(&'a ProductionItem),
    Units(&'a ProductionItem),
    Sold(&'a str),
    Eaten(&'a str),
    Pace,
    /// Made beyond what the level-up needs, of one of its costs.
    Extra,
    Environment { building: &'a str, mode: &'a str, types: Vec<&'a str>, option: CoverageOption },
    /// Two buildings placed to overlap, covering three zones at once.
    EnvironmentPair {
        buildings: (&'a str, &'a str),
        modes: (&'a str, &'a str),
        types: Vec<&'a str>,
        option: PairOption,
    },
    /// How much of a roster member's day goes to staffing environment buildings of one kind
    /// (see [`crate::models::Crew`]).
    Staff { building: String, member: usize },
    /// How much of a roster member's day goes to power pole guard duty when E-mode is active.
    Guard { member: usize },
}

/// One linear constraint: `(variable, coefficient)` terms, comparison, right-hand side.
type Constraint = (Vec<(usize, f64)>, ComparisonOp, f64);

/// The mixed-integer program, kept independent of any one `microlp` solve so every node of the
/// search can rebuild its relaxation with its own bounds.
struct Model<'a> {
    objective: Vec<f64>,
    /// Currency per second per unit of each variable, whatever the objective is.
    earnings: Vec<f64>,
    bounds: Vec<(f64, f64)>,
    integer: Vec<bool>,
    /// Branching order for whole-unit variables, lowest first: environment buildings, then
    /// gatherers, then processors.
    priority: Vec<u8>,
    kinds: Vec<VarKind<'a>>,
    constraints: Vec<Constraint>,
    /// `(variable, weight)` for the tie-break in the objective (see [`BUILDING_TIE_BREAK`]),
    /// so a solve's objective can be given back without it.
    tiebreak: Vec<(usize, f64)>,
}

/// What each environment building a plan sets up costs in the objective: far too little to give
/// up anything real for (0.036 coins an hour), but enough that of plans that are otherwise equal,
/// the one with the fewest buildings wins. Each building in use needs an Aniimo, and otherwise
/// the solver is free to spread three plots over two Heat Furnaces that one would cover.
const BUILDING_TIE_BREAK: f64 = 1e-5;

impl<'a> Model<'a> {
    fn add(&mut self, objective: f64, bounds: (f64, f64), integer: bool, kind: VarKind<'a>) -> usize {
        self.objective.push(objective);
        self.bounds.push(bounds);
        self.integer.push(integer);
        self.priority.push(match &kind {
            VarKind::Environment { .. } | VarKind::EnvironmentPair { .. } => 0,
            VarKind::Units(recipe) if recipe.raw_materials.is_none() => 1,
            _ => 2,
        });
        self.kinds.push(kind);
        self.objective.len() - 1
    }

    fn constrain(&mut self, terms: Vec<(usize, f64)>, op: ComparisonOp, rhs: f64) {
        // One term per variable: `microlp` rejects a constraint naming the same variable twice
        // (a recipe that uses an item twice, or makes and uses the same item).
        let mut merged: BTreeMap<usize, f64> = BTreeMap::new();
        for (v, c) in terms {
            *merged.entry(v).or_default() += c;
        }
        self.constraints.push((merged.into_iter().collect(), op, rhs));
    }

    /// Solves the relaxation with `bounds`: its objective and variable values, or `None` if
    /// infeasible.
    fn relax(&self, bounds: &[(f64, f64)]) -> Option<(f64, Vec<f64>)> {
        let mut problem = Problem::new(OptimizationDirection::Maximize);
        let vars: Vec<microlp::Variable> =
            self.objective.iter().zip(bounds).map(|(&c, &b)| problem.add_var(c, b)).collect();
        for (terms, op, rhs) in &self.constraints {
            let expr: Vec<(microlp::Variable, f64)> = terms.iter().map(|&(v, c)| (vars[v], c)).collect();
            problem.add_constraint(&expr, *op, *rhs);
        }
        let solution = match problem.solve() {
            Ok(s) => s,
            Err(_) => return None,
        };
        Some((solution.objective(), vars.iter().map(|v| solution[*v]).collect()))
    }
}

/// Builds the model for `items` (production times already set for the Aniimo working them).
fn build_model<'a>(
    items: &'a [ProductionItem],
    currency: &str,
    facility_counts: &FacilityCounts,
    module_levels: &ModuleLevels,
    goal: Goal<'a>,
    fixed_recipe_units: Option<&BTreeMap<String, u32>>,
    required_facility_tiers: Option<&[RequiredFacilityTier]>,
    min_recipe_units: Option<&BTreeMap<String, u32>>,
) -> Model<'a> {
    let all: HashMap<&str, &ProductionItem> = items.iter().map(|i| (i.name.as_str(), i)).collect();
    let recipes: Vec<&ProductionItem> = items
        .iter()
        .filter(|item| {
            facility_counts.get_count(&item.facility) > 0
                && facility_counts.can_produce(&item.facility, item.facility_level)
                && item.module_requirement.as_ref().is_none_or(|(m, l)| module_levels.can_use(m, *l))
                && item.production_time > 0.0
                && fixed_recipe_units.is_none_or(|fixed| fixed.contains_key(&item.name))
        })
        .collect();
    let mut model = Model {
        objective: Vec::new(),
        earnings: Vec::new(),
        bounds: Vec::new(),
        integer: Vec::new(),
        priority: Vec::new(),
        kinds: Vec::new(),
        constraints: Vec::new(),
        tiebreak: Vec::new(),
    };

    let eff_currency = if currency == "aniipod_mega" { "aniipods" } else { currency };
    // Seeds are paid in coins, so they only come off a coin total.
    let seed_cost = |recipe: &ProductionItem| if eff_currency == "coins" { recipe.cost.unwrap_or(0.0) } else { 0.0 };
    // Recipe rates and units.
    let mut rate_of: Vec<(&ProductionItem, usize)> = Vec::new();
    let mut units_of: Vec<(&ProductionItem, usize)> = Vec::new();
    for &recipe in &recipes {
        let rate = model.add(-seed_cost(recipe), (0.0, f64::INFINITY), false, VarKind::Rate(recipe));
        let max = facility_counts.get_count(&recipe.facility) as f64;
        let unit_bounds = fixed_recipe_units
            .and_then(|fixed| fixed.get(&recipe.name).copied())
            .map_or((0.0, max), |count| {
                if count == 0 && takes_turns(recipe) {
                    // Keep level-up recipes present while allowing their turn shares to be
                    // recalculated against the same owned machines and changed mode timing.
                    (1e-6, max)
                } else {
                    (count as f64, count as f64)
                }
            });
        let units = model.add(0.0, unit_bounds, !takes_turns(recipe), VarKind::Units(recipe));
        model.constrain(vec![(rate, recipe.production_time), (units, -1.0)], ComparisonOp::Le, 0.0);
        rate_of.push((recipe, rate));
        units_of.push((recipe, units));
    }

    if let Some(required_tiers) = required_facility_tiers {
        for required in required_tiers.iter().filter(|tier| tier.count > 0) {
            let active_units: Vec<(usize, f64)> = units_of.iter()
                .filter(|(recipe, _)| recipe.facility == required.facility && recipe.facility_level == required.level)
                .map(|(_, units)| (*units, 1.0))
                .collect();
            if !active_units.is_empty() {
                model.constrain(active_units, ComparisonOp::Ge, required.count as f64);
            }
        }
    }

    if let Some(minima) = min_recipe_units {
        for (name, &count) in minima.iter().filter(|(_, count)| **count > 0) {
            let (units, utilization): (Vec<_>, Vec<_>) = units_of.iter().zip(&rate_of)
                .filter(|((recipe, _), _)| crate::models::base_item_name(&recipe.name) == name)
                .map(|((recipe, unit), (_, rate))| ((*unit, 1.0), (*rate, recipe.production_time)))
                .unzip();
            if !units.is_empty() {
                model.constrain(units, ComparisonOp::Ge, count as f64);
                model.constrain(utilization, ComparisonOp::Ge, count as f64);
            }
        }
    }

    // Item balances: made >= used + sold.
    let mut balance: BTreeMap<&str, Vec<(usize, f64)>> = BTreeMap::new();
    for &(recipe, rate) in &rate_of {
        balance.entry(made_item(&recipe.name, &all)).or_default().push((rate, recipe.yield_amount as f64));
        if let Some((resource, amount)) = &recipe.byproduct {
            if let Some(item) = byproduct_item(resource) {
                balance.entry(item).or_default().push((rate, *amount as f64));
            }
        }
        if let (Some(inputs), Some(amounts)) = (&recipe.raw_materials, &recipe.required_amount) {
            for (input, &amount) in inputs.iter().zip(amounts) {
                balance.entry(input.as_str()).or_default().push((rate, -(amount as f64)));
            }
        }
    }
    let needs_food = eff_currency == "aniimo_food" || match goal {
        Goal::Earn { floors } => floors.iter().any(|(name, _)| name == "aniimo_food"),
        _ => false,
    };
    // A floor naming a currency ("aniimo_exp", "aniipods") keeps a plan making that much of it
    // while it earns `currency`; those items need sell variables too, worth nothing here.
    let floor_currencies: Vec<&str> = match goal {
        Goal::Earn { floors } => floors.iter().map(|(name, _)| if name == "aniipod_mega" { "aniipods" } else { name.as_str() }).collect(),
        _ => Vec::new(),
    };
    let mut sold_of: Vec<(usize, &ProductionItem)> = Vec::new();
    let mut eaten_of: Vec<(usize, &ProductionItem, f64)> = Vec::new();
    for (&item_name, terms) in &mut balance {
        let base_name = crate::models::base_item_name(item_name);
        if let Some(item) = find_item(item_name, &all) {
            if item.earns(eff_currency) > 0.0 || floor_currencies.iter().any(|&c| item.earns(c) > 0.0) {
                let sold = model.add(item.earns(eff_currency), (0.0, f64::INFINITY), false, VarKind::Sold(base_name));
                sold_of.push((sold, item));
                terms.push((sold, -1.0));
            }
            if needs_food {
                if let Some(energy) = item.energy.filter(|&e| e > 0.0) {
                    let obj = if eff_currency == "aniimo_food" { energy } else { 0.0 };
                    let eaten = model.add(obj, (0.0, f64::INFINITY), false, VarKind::Eaten(base_name));
                    eaten_of.push((eaten, item, energy));
                    terms.push((eaten, -1.0));
                }
            }
        }
    }
    if needs_food {
        let total_food_terms: Vec<(usize, f64)> = eaten_of.iter().map(|&(v, _, energy)| (v, energy)).collect();
        if !total_food_terms.is_empty() {
            model.constrain(total_food_terms, ComparisonOp::Le, MAX_ANIIMO_FOOD_ENERGY_PER_SEC);
        }
    }
    // Every variable added from here on earns nothing.
    model.earnings = model.objective.clone();
    // A level-up: stock and cost per unit of pace, in coins and in every item they name.
    let level_up = match goal {
        Goal::LevelUp(level_up) => Some((level_up, 0.0)),
        // Slack of 0.01% (about 9 seconds a day): `pace` is another solve's maximum, and the pace
        // terms are small enough that a tighter floor sits inside the solver's tolerances.
        Goal::EarnWhileLevelingUp(level_up, pace) | Goal::StockUp(level_up, pace, _) => Some((level_up, pace * (1.0 - 1e-4))),
        _ => None,
    };
    if let Some((level_up, min_pace)) = level_up {
        let pace = model.add(0.0, (min_pace.min(MAX_PACE), MAX_PACE), false, VarKind::Pace);
        let per_pace = |name: &str| (LevelUp::amount(&level_up.stock, name) - LevelUp::amount(&level_up.cost, name)) / PACE_UNIT;
        let coin_terms: Vec<(usize, f64)> =
            model.earnings.iter().enumerate().filter(|(_, c)| **c != 0.0).map(|(v, c)| (v, *c)).collect();
        let mut earned = coin_terms.clone();
        earned.push((pace, per_pace(currency)));
        model.constrain(earned, ComparisonOp::Ge, 0.0);
        if let Goal::StockUp(_, _, coins) = goal {
            // Slack of 0.1%: `coins` is another solve's maximum, and a tighter floor can leave no
            // whole-unit plan the independent re-check accepts (seen at RV 9 and 14).
            model.constrain(coin_terms, ComparisonOp::Ge, coins - 1e-3 * coins.abs());
        }
        for (name, _) in level_up.cost.iter().chain(&level_up.stock) {
            if name != currency {
                balance.entry(name.as_str()).or_default();
            }
        }
        for (&name, terms) in &mut balance {
            let net = per_pace(name);
            if net != 0.0 {
                terms.push((pace, net));
            }
        }
        match goal {
            Goal::LevelUp(_) => {
                model.objective.iter_mut().for_each(|c| *c = 0.0);
                model.objective[pace] = 1.0;
            }
            Goal::StockUp(..) => {
                // Coins only break ties, so anything spare (clay a Mine makes beyond what's used,
                // say) still sells instead of piling up; far too little to cost a level-up item.
                for (c, &earned) in model.objective.iter_mut().zip(&model.earnings) {
                    *c = earned * STOCK_UP_COIN_WEIGHT;
                }
                for (name, need) in &level_up.cost {
                    if let Some(terms) = balance.get_mut(name.as_str()).filter(|_| *need > 0.0) {
                        // Per day, as a share of the cost: comparable across costs.
                        let extra = model.add(PACE_UNIT / need, (0.0, f64::INFINITY), false, VarKind::Extra);
                        terms.push((extra, -1.0));
                    }
                }
            }
            _ => {}
        }
    }
    for terms in balance.into_values() {
        model.constrain(terms, ComparisonOp::Ge, 0.0);
    }

    // Owned units per facility, by level: a recipe needing level L can only use units at L or
    // above, and higher-level units can run lower-level recipes too.
    let mut by_facility: BTreeMap<&str, Vec<(u32, usize)>> = BTreeMap::new();
    for &(recipe, units) in &units_of {
        by_facility.entry(recipe.facility.as_str()).or_default().push((recipe.facility_level, units));
    }
    for (&facility, entries) in &by_facility {
        let mut levels: Vec<u32> = entries.iter().map(|(l, _)| *l).collect();
        levels.sort_unstable();
        levels.dedup();
        for level in levels {
            let terms: Vec<(usize, f64)> = entries.iter().filter(|(l, _)| *l >= level).map(|(_, v)| (*v, 1.0)).collect();
            model.constrain(terms, ComparisonOp::Le, facility_counts.capacity_at_level(facility, level) as f64);
        }
    }

    // Growing environments: plots of a crop needing environment E at facility F must be covered.
    let gated_types: Vec<&str> = ENVIRONMENT_GATED_FACILITIES.iter().map(|(f, _)| *f).collect();
    let mut needs_cover: BTreeMap<(&str, &str), Vec<usize>> = BTreeMap::new();
    let pearl_consumed = items.iter().any(|item| {
        facility_counts.get_count(&item.facility) > 0
            && facility_counts.can_produce(&item.facility, item.facility_level)
            && item.module_requirement.as_ref().is_none_or(|(m, l)| module_levels.can_use(m, *l))
            && item.raw_materials.as_ref().is_some_and(|mats| mats.iter().any(|m| m == "pearl"))
    });
    for &(recipe, units) in &units_of {
        if let Some(environment) = recipe.environment.as_deref() {
            let base_fac = crate::models::base_facility_name(&recipe.facility);
            if gated_types.contains(&base_fac) {
                if base_fac == "Tidewhisper Sandcastle" && !pearl_consumed {
                    continue;
                }
                needs_cover.entry((base_fac, environment)).or_default().push(units);
            }
        }
    }
    let mut cover_terms: BTreeMap<(&str, &str), Vec<(usize, f64)>> = BTreeMap::new();
    // Every building a variable uses, so no plan sets out more than are owned.
    let mut usage: BTreeMap<&str, Vec<(usize, f64)>> = BTreeMap::new();
    // The facility types wanting a given mode, largest footprint first (see
    // `single_building_options`).
    let types_for = |modes: &[&str]| -> Vec<&str> {
        let mut types: Vec<&str> =
            needs_cover.keys().filter(|(_, e)| modes.contains(e)).map(|(f, _)| *f).collect();
        if !pearl_consumed {
            types.retain(|&f| f != "Tidewhisper Sandcastle");
        }
        types.sort_unstable();
        types.dedup();
        types.sort_by(|a, b| {
            let (fa, fb) = (facility_footprint(a).unwrap_or(0.0), facility_footprint(b).unwrap_or(0.0));
            fb.partial_cmp(&fa).unwrap_or(std::cmp::Ordering::Equal).then(a.cmp(b))
        });
        types
    };
    for &(building, modes) in ENVIRONMENT_BUILDINGS {
        let owned = facility_counts.get_count(building);
        if owned == 0 {
            continue;
        }
        for &mode in modes {
            let types = types_for(&[mode]);
            if types.is_empty() {
                continue;
            }
            let has_crops = types.iter().any(|&f| f == "Farmland" || f == "Woodland");
            for option in single_building_options(building_size(building), &types) {
                // If crops need this mode, prevent allocating an entire climate building
                // that contains 0 crop plots just to house an auxiliary building (e.g. Starfall Hammock).
                if has_crops {
                    let crop_count: u32 = types
                        .iter()
                        .enumerate()
                        .filter(|(_, f)| **f == "Farmland" || **f == "Woodland")
                        .map(|(t, _)| option.counts[t])
                        .sum();
                    if crop_count == 0 {
                        continue;
                    }
                }
                let counts = option.counts.clone();
                let kind = VarKind::Environment { building, mode, types: types.clone(), option };
                let count = model.add(0.0, (0.0, owned as f64), !coverage_relaxed(), kind);
                usage.entry(building).or_default().push((count, 1.0));
                for (t, &facility) in types.iter().enumerate() {
                    if counts[t] > 0 {
                        cover_terms.entry((facility, mode)).or_default().push((count, counts[t] as f64));
                    }
                }
            }
        }
    }
    // Two buildings placed to overlap: where both reach, their temperatures add, giving a third
    // zone. Only worth a variable when that zone is a mode some crop actually wants and neither
    // building already provides it on its own.
    for (i, &(first, first_modes)) in ENVIRONMENT_BUILDINGS.iter().enumerate().take(if OVERLAP_ZONES { usize::MAX } else { 0 }) {
        for &(second, second_modes) in &ENVIRONMENT_BUILDINGS[i..] {
            let (owned_first, owned_second) = (facility_counts.get_count(first), facility_counts.get_count(second));
            let most = if first == second { owned_first / 2 } else { owned_first.min(owned_second) };
            if most == 0 {
                continue;
            }
            for &mode_a in first_modes {
                for &mode_b in second_modes {
                    let (Some(a), Some(b)) = (mode_temperature(mode_a), mode_temperature(mode_b)) else {
                        continue; // the Sunlamp's Adequate is off the temperature line
                    };
                    let Some(middle) = temperature_mode(a + b) else { continue };
                    // A pair earns its place only by covering three temperatures from two
                    // buildings. Set both the same and the outer zones agree, so the pair offers
                    // the same two modes two separate buildings do, over less ground; likewise
                    // when the shared zone reads as one of the buildings' own settings.
                    if mode_a == mode_b
                        || middle == mode_a
                        || middle == mode_b
                        || !needs_cover.keys().any(|(_, e)| *e == middle)
                    {
                        continue;
                    }
                    // Economic feasibility check for overlap pairs:
                    // An overlap pair is only economically viable if the shared zone produces
                    // meaningful economic value. Auxiliary leisure facilities like Tidewhisper Sandcastle
                    // or Starfall Hammock cannot economically justify burning two climate buildings on a pair.
                    let middle_facs: Vec<&str> = needs_cover.keys().filter(|(_, e)| *e == middle).map(|(f, _)| *f).collect();
                    if middle_facs.iter().all(|&f| f == "Tidewhisper Sandcastle" || f == "Starfall Hammock") {
                        continue;
                    }
                    if middle_facs.contains(&"Tidewhisper Sandcastle") && !pearl_consumed {
                        continue;
                    }
                    let mut types = types_for(&[mode_a, mode_b, middle]);
                    if !pearl_consumed {
                        types.retain(|&f| f != "Tidewhisper Sandcastle");
                    }
                    if types.is_empty() {
                        continue;
                    }
                    for option in pair_options_over_offsets(PairSizes::of(first, second), &types) {
                        let zones = [(Zone::First, mode_a), (Zone::Both, middle), (Zone::Second, mode_b)];
                        let counts = option.counts.clone();
                        let kind = VarKind::EnvironmentPair {
                            buildings: (first, second),
                            modes: (mode_a, mode_b),
                            types: types.clone(),
                            option,
                        };
                        let count = model.add(0.0, (0.0, most as f64), !coverage_relaxed(), kind);
                        usage.entry(first).or_default().push((count, 1.0));
                        usage.entry(second).or_default().push((count, 1.0));
                        for (zone, mode) in zones {
                            for (t, &facility) in types.iter().enumerate() {
                                let covered = counts[zone as usize][t];
                                if covered > 0 {
                                    cover_terms.entry((facility, mode)).or_default().push((count, covered as f64));
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    for (building, terms) in usage {
        model.constrain(terms, ComparisonOp::Le, facility_counts.get_count(building) as f64);
    }
    for (key, plots) in &needs_cover {
        let mut terms: Vec<(usize, f64)> = plots.iter().map(|v| (*v, 1.0)).collect();
        for &(count, covered) in cover_terms.get(key).map(Vec::as_slice).unwrap_or(&[]) {
            terms.push((count, -covered));
        }
        model.constrain(terms, ComparisonOp::Le, 0.0);
    }
    // Byproducts: made per batch of any recipe that yields one.
    let byproduct_terms = |resource: &str| -> Vec<(usize, f64)> {
        rate_of
            .iter()
            .filter_map(|&(recipe, rate)| match &recipe.byproduct {
                Some((r, amount)) if r == resource => Some((rate, *amount as f64)),
                _ => None,
            })
            .collect()
    };
    match goal {
        Goal::Earn { floors } => {
            for (resource, floor) in floors {
                if *floor <= 0.0 {
                    continue;
                }
                let res_name = if resource == "aniipod_mega" { "aniipods" } else { resource.as_str() };
                if res_name == "aniimo_food" {
                    let food_terms: Vec<(usize, f64)> = eaten_of.iter().map(|&(v, _, energy)| (v, energy)).collect();
                    if !food_terms.is_empty() {
                        model.constrain(food_terms, ComparisonOp::Ge, floor * (1.0 - PRIORITY_FLOOR_TOLERANCE));
                    }
                    continue;
                }
                let byproduct = byproduct_terms(res_name);
                if !byproduct.is_empty() {
                    // A hair of slack: the floor is another solve's exact maximum.
                    model.constrain(byproduct, ComparisonOp::Ge, floor * (1.0 - 1e-6));
                    continue;
                }
                // Otherwise it's a currency: everything sold for it, at its value, less seed costs
                // for coins (seeds are paid in coins).
                let mut sold: Vec<(usize, f64)> =
                    sold_of.iter().filter(|(_, item)| item.earns(res_name) > 0.0).map(|&(v, item)| (v, item.earns(res_name))).collect();
                if res_name == "coins" {
                    sold.extend(rate_of.iter().filter(|(r, _)| r.cost.unwrap_or(0.0) > 0.0).map(|&(r, v)| (v, -r.cost.unwrap_or(0.0))));
                }
                if !sold.is_empty() {
                    model.constrain(sold, ComparisonOp::Ge, floor * (1.0 - PRIORITY_FLOOR_TOLERANCE));
                }
            }
            // Maximizing a byproduct (Wood Blocks, Mineral Sand) rather than a currency.
            let byproduct = byproduct_terms(eff_currency);
            if !byproduct.is_empty() {
                model.objective.iter_mut().for_each(|c| *c = 0.0);
                for (v, amount) in byproduct {
                    model.objective[v] += amount;
                }
            }
        }
        Goal::MostOf(resource) => {
            model.objective.iter_mut().for_each(|c| *c = 0.0);
            for (v, amount) in byproduct_terms(resource) {
                model.objective[v] += amount;
            }
        }
        Goal::LevelUp(_) | Goal::EarnWhileLevelingUp(..) | Goal::StockUp(..) => {}
    }
    // With the player's own Aniimo (see `Crew`), each member's day covers everything it works:
    // a recipe's time per batch at its rate, or at a facility it lives in, the whole day per unit.
    // Every environment building in use is staffed all day by a member with its ability.
    if let Some(crew) = facility_counts.crew() {
        let mut busy: Vec<Vec<(usize, f64)>> = vec![Vec::new(); crew.members.len()];
        for (&(recipe, rate), &(_, units)) in rate_of.iter().zip(&units_of) {
            let Some(member) = recipe.crew.filter(|&m| m < busy.len()) else { continue };
            let base_fac = crate::models::base_facility_name(&recipe.facility);
            if crew.residents.contains(&recipe.facility)
                || crew.residents.contains(base_fac)
                || crate::models::ANIIMO_RESIDENT_FACILITIES.contains(&base_fac)
            {
                busy[member].push((units, 1.0));
            } else {
                busy[member].push((rate, recipe.production_time));
            }
        }
        // The environment buildings of each kind the plan sets up; a pair counts each of its two.
        let mut set_up: BTreeMap<String, BTreeMap<usize, f64>> = BTreeMap::new();
        for (v, kind) in model.kinds.iter().enumerate() {
            let named: Vec<&str> = match kind {
                VarKind::Environment { building, .. } => vec![building],
                VarKind::EnvironmentPair { buildings: (a, b), .. } => vec![a, b],
                _ => continue,
            };
            for building in named {
                *set_up.entry(building.to_string()).or_default().entry(v).or_default() += 1.0;
            }
        }
        for (building, used) in set_up {
            // A building with no ability listed needs no Aniimo (as `check_plan` takes it).
            let Some(ability) = crew.environment.get(&building) else { continue };
            let mut staffed: Vec<(usize, f64)> = used.into_iter().map(|(v, n)| (v, -n)).collect();
            for (member, aniimo) in crew.members.iter().enumerate() {
                if aniimo.count == 0 || aniimo.level(ability) == 0 {
                    continue;
                }
                let staff = model.add(0.0, (0.0, aniimo.count as f64), false, VarKind::Staff { building: building.clone(), member });
                staffed.push((staff, 1.0));
                busy[member].push((staff, 1.0));
            }
            model.constrain(staffed, ComparisonOp::Ge, 0.0);
        }
        // Dedicated guard assignment and reservation for roster:
        // When E-mode is active and roster_guards > 0, reserve exactly `roster_guards` Aniimo slots assigned
        // to specific roster members. Members assigned to guard cannot concurrently perform
        // production or environment work.
        let roster_guards = facility_counts.roster_guards();
        if roster_guards > 0 {
            let total_roster: u32 = crew.members.iter().map(|m| m.count).sum();
            if total_roster < roster_guards {
                // Not enough roster members to staff guards: immediately infeasible.
                model.constrain(vec![], ComparisonOp::Ge, 1.0);
            } else {
                let mut guard_terms = Vec::new();
                for (member, aniimo) in crew.members.iter().enumerate() {
                    if aniimo.count > 0 {
                        let g_var = model.add(
                            0.0,
                            (0.0, aniimo.count as f64),
                            true,
                            VarKind::Guard { member },
                        );
                        guard_terms.push((g_var, 1.0));
                        busy[member].push((g_var, 1.0));
                    }
                }
                model.constrain(guard_terms, ComparisonOp::Eq, roster_guards as f64);
            }
        }
        for (member, terms) in busy.iter().enumerate() {
            if !terms.is_empty() {
                model.constrain(terms.clone(), ComparisonOp::Le, crew.members[member].count as f64);
            }
        }
        if roster_guards > 0 {
            if let Some(cap) = facility_counts.worker_cap() {
                // If there's an external worker_cap, enforce it on production + environment (excluding guard vars)
                let mut prod_busy: Vec<(usize, f64)> = Vec::new();
                for terms in &busy {
                    for &(var, coeff) in terms {
                        if !matches!(model.kinds[var], VarKind::Guard { .. }) {
                            prod_busy.push((var, coeff));
                        }
                    }
                }
                if !prod_busy.is_empty() {
                    model.constrain(prod_busy, ComparisonOp::Le, cap as f64);
                }
            }
        }
    } else if let Some(cap) = facility_counts.worker_cap() {
        let mut terms: Vec<(usize, f64)> = Vec::new();
        // Environment buildings: each active building requires 1 worker
        for (v, kind) in model.kinds.iter().enumerate() {
            match kind {
                VarKind::Environment { .. } => terms.push((v, 1.0)),
                VarKind::EnvironmentPair { .. } => terms.push((v, 2.0)),
                _ => {}
            }
        }
        // Manual facility units: each unit of a workload-based facility requires 1 worker
        for &(recipe, units) in &units_of {
            if recipe.workload.is_some() {
                terms.push((units, 1.0));
            }
        }
        let available = (cap as f64).max(1.0);
        model.constrain(terms, ComparisonOp::Le, available);
    }
    // Of plans otherwise equal, the fewest environment buildings: a pair is two.
    for v in 0..model.kinds.len() {
        let buildings = match model.kinds[v] {
            VarKind::Environment { .. } => 1.0,
            VarKind::EnvironmentPair { .. } => 2.0,
            _ => continue,
        };
        model.objective[v] -= BUILDING_TIE_BREAK * buildings;
        model.tiebreak.push((v, BUILDING_TIE_BREAK * buildings));
    }
    model
}

impl Model<'_> {
    /// A solve's objective without the tie-break (see [`BUILDING_TIE_BREAK`]): what it really
    /// made of what it maximized.
    fn untied(&self, objective: f64, values: &[f64]) -> f64 {
        objective + self.tiebreak.iter().map(|&(v, w)| w * values.get(v).copied().unwrap_or(0.0)).sum::<f64>()
    }
}

const INTEGRAL: f64 = 1e-6;

fn is_integral(value: f64) -> bool {
    (value - value.round()).abs() <= INTEGRAL
}

/// An open node of the search: its relaxation's bound and the bounds that define it.
struct Node {
    bound: f64,
    depth: u32,
    bounds: Vec<(f64, f64)>,
    values: Vec<f64>,
}

impl PartialEq for Node {
    fn eq(&self, other: &Self) -> bool {
        self.bound == other.bound && self.depth == other.depth
    }
}
impl Eq for Node {}
impl PartialOrd for Node {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for Node {
    /// Highest bound first; deeper first among equal bounds, to reach whole-unit plans sooner.
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.bound.partial_cmp(&other.bound).unwrap_or(std::cmp::Ordering::Equal).then(self.depth.cmp(&other.depth))
    }
}

/// Finds the best plan for `items` (production times already set for the Aniimo working them)
/// with the owned `facility_counts` and `module_levels`, earning `currency`. `time_limit` bounds
/// the search; `None` runs until optimality is proven.
pub fn solve_exact(
    items: &[ProductionItem],
    currency: &str,
    facility_counts: &FacilityCounts,
    module_levels: &ModuleLevels,
    goal: Goal,
    time_limit: Option<Duration>,
    start: Option<&crate::models::ProductionPlan>,
) -> Option<ExactPlan> {
    let model = build_model(items, currency, facility_counts, module_levels, goal, None, None, None);
    let began = Instant::now();
    let out_of_time = || time_limit.is_some_and(|limit| began.elapsed() >= limit);
    let mut nodes = 0u32;

    let (root_bound, root_values) = model.relax(&model.bounds)?;
    nodes += 1;
    if std::env::var("EXACT_DEBUG").is_ok() {
        for (i, kind) in model.kinds.iter().enumerate() {
            let v = root_values[i];
            if model.integer[i] && !is_integral(v) {
                let label = match kind {
                    VarKind::Units(r) => format!("units {} ({})", r.name, r.facility),
                    VarKind::Environment { building, mode, option, .. } => format!("env {building} {mode} {:?}", option.counts),
                    VarKind::EnvironmentPair { buildings, modes, option, .. } => {
                        format!("env pair {}+{} {}+{} at {}", buildings.0, buildings.1, modes.0, modes.1, option.offset)
                    }
                    _ => String::new(),
                };
                eprintln!("  fractional {v:.3} {label}");
            }
        }
    }
    let mut best: Option<(f64, Vec<f64>)> = None;
    // A plan only counts as better if it beats the best by more than rounding noise.
    let beats = |value: f64, best: &Option<(f64, Vec<f64>)>| {
        best.as_ref().is_none_or(|(b, _)| value > b + 1e-9 * b.abs().max(1.0))
    };

    // Rounds every whole-unit variable down (always still feasible: fewer units and less
    // coverage never break a limit) and re-solves the rates.
    let round_down = |values: &[f64], bounds: &[(f64, f64)]| -> Option<(f64, Vec<f64>)> {
        let fixed: Vec<(f64, f64)> = values
            .iter()
            .zip(bounds)
            .zip(&model.integer)
            .map(|((&v, &b), &int)| if int { let f = (v + INTEGRAL).floor().max(b.0).min(b.1); (f, f) } else { b })
            .collect();
        model.relax(&fixed)
    };

    // Dives from the root: repeatedly fixes the whole-unit variable closest to a whole number and
    // re-solves, which usually lands on a good plan quickly.
    let dive = |mut values: Vec<f64>, mut bounds: Vec<(f64, f64)>, nodes: &mut u32| -> Option<(f64, Vec<f64>)> {
        loop {
            let pick = (0..values.len())
                .filter(|&i| model.integer[i] && !is_integral(values[i]))
                .min_by(|&a, &b| {
                    let da = (values[a] - values[a].round()).abs();
                    let db = (values[b] - values[b].round()).abs();
                    da.partial_cmp(&db).unwrap_or(std::cmp::Ordering::Equal)
                });
            let Some(i) = pick else {
                let objective: f64 = values.iter().zip(&model.objective).map(|(v, c)| v * c).sum();
                return Some((objective, values));
            };
            let target = values[i].round().max(bounds[i].0).min(bounds[i].1);
            bounds[i] = (target, target);
            *nodes += 1;
            match model.relax(&bounds) {
                Some((_, v)) => values = v,
                None => return None,
            }
        }
    };

    let from_start = start.and_then(|plan| {
        nodes += 1;
        model.relax(&start_bounds(&model, plan)?)
    });
    for candidate in [from_start, round_down(&root_values, &model.bounds), dive(root_values.clone(), model.bounds.clone(), &mut nodes)]
        .into_iter()
        .flatten()
    {
        if beats(candidate.0, &best) {
            best = Some(candidate);
        }
    }

    let mut open: BinaryHeap<Node> = BinaryHeap::new();
    open.push(Node { bound: root_bound, depth: 0, bounds: model.bounds.clone(), values: root_values });
    let mut proven = true;
    while let Some(node) = open.pop() {
        if !beats(node.bound, &best) {
            // Best bound first: nothing left can beat the best plan.
            open.clear();
            break;
        }
        if out_of_time() {
            open.push(node);
            proven = false;
            break;
        }
        // Branch on the most fractional whole-unit variable of the most structural kind.
        let pick = (0..node.values.len()).filter(|&i| model.integer[i] && !is_integral(node.values[i])).min_by(|&a, &b| {
            let fa = (node.values[a] - node.values[a].floor() - 0.5).abs();
            let fb = (node.values[b] - node.values[b].floor() - 0.5).abs();
            model.priority[a].cmp(&model.priority[b]).then(fa.partial_cmp(&fb).unwrap_or(std::cmp::Ordering::Equal))
        });
        let Some(i) = pick else {
            // Whole units throughout: a plan.
            if beats(node.bound, &best) {
                best = Some((node.bound, node.values));
            }
            continue;
        };
        let value = node.values[i];
        for (lo, hi) in [(value.ceil(), node.bounds[i].1), (node.bounds[i].0, value.floor())] {
            if lo > hi {
                continue;
            }
            let mut bounds = node.bounds.clone();
            bounds[i] = (lo, hi);
            nodes += 1;
            let Some((bound, values)) = model.relax(&bounds) else { continue };
            if !beats(bound, &best) {
                continue;
            }
            // Cheap plan from every child: its rounded-down version.
            if let Some(candidate) = round_down(&values, &bounds) {
                if beats(candidate.0, &best) {
                    best = Some(candidate);
                }
            }
            open.push(Node { bound, depth: node.depth + 1, bounds, values });
        }
    }

    let (value, values) = best?;
    let upper_bound = if proven { value } else { open.iter().map(|n| n.bound).fold(value, f64::max) };
    Some(plan_from(&model, value, upper_bound.max(value), proven && open.is_empty(), nodes, &values, root_bound))
}

/// Bounds that fix every whole-unit variable to what `plan` (from the heuristic planner) uses, so
/// solving them gives that plan's units with the best rates for them: a strong first plan to beat.
/// `None` if the plan uses a recipe or coverage the model doesn't have.
fn start_bounds(model: &Model, plan: &crate::models::ProductionPlan) -> Option<Vec<(f64, f64)>> {
    let mut units: HashMap<&str, u32> = HashMap::new();
    for step in &plan.coin_items {
        if let (crate::models::PlanStepStatus::Producing, Some(item)) = (&step.status, &step.item_name) {
            *units.entry(item.as_str()).or_default() += step.facility_count;
        }
    }
    let mut bounds = model.bounds.clone();
    let mut used: HashMap<&str, u32> = HashMap::new();
    for (i, kind) in model.kinds.iter().enumerate() {
        if let VarKind::Units(recipe) = kind {
            let count = units.get(recipe.name.as_str()).copied().unwrap_or(0);
            used.insert(recipe.name.as_str(), count);
            bounds[i] = (count as f64, count as f64);
        } else if let VarKind::Environment { .. } | VarKind::EnvironmentPair { .. } = kind {
            bounds[i] = (0.0, 0.0);
        }
    }
    if units.keys().any(|name| !used.contains_key(name)) {
        return None;
    }
    // Each group of environment buildings gets the smallest coverage mix holding what it covers.
    for assignment in &plan.environment_assignments {
        if assignment.units == 0 {
            continue;
        }
        let mut choice: Option<(usize, u32)> = None;
        for (i, kind) in model.kinds.iter().enumerate() {
            let VarKind::Environment { building, mode, types, option } = kind else { continue };
            if *building != assignment.building || *mode != assignment.mode {
                continue;
            }
            let holds = assignment.covered.iter().all(|(facility, total)| {
                let per_building = total.div_ceil(assignment.units);
                types.iter().position(|t| t == facility).is_some_and(|t| option.counts[t] >= per_building)
            });
            let size: u32 = option.counts.iter().sum();
            if holds && choice.is_none_or(|(_, best)| size < best) {
                choice = Some((i, size));
            }
        }
        let (i, _) = choice?;
        let count = bounds[i].0 + assignment.units as f64;
        bounds[i] = (count, count);
    }
    Some(bounds)
}

/// Solves only the continuous relaxation: the most any plan could earn.
pub fn solve_relaxed(
    items: &[ProductionItem],
    currency: &str,
    facility_counts: &FacilityCounts,
    module_levels: &ModuleLevels,
) -> Option<f64> {
    let model = build_model(items, currency, facility_counts, module_levels, Goal::Earn { floors: &[] }, None, None, None);
    model.relax(&model.bounds).map(|(value, _)| value)
}

fn plan_from(model: &Model, value: f64, upper_bound: f64, proven_optimal: bool, nodes: u32, values: &[f64], _root: f64) -> ExactPlan {
    let mut recipe_rates = BTreeMap::new();
    let mut units = BTreeMap::new();
    let mut sold = BTreeMap::new();
    let mut eaten = BTreeMap::new();
    let mut environment = Vec::new();
    let mut pairs: Vec<ExactPair> = Vec::new();
    let mut pace = None;
    let mut staffing = Vec::new();
    let mut guard_staffing = Vec::new();
    for (kind, &v) in model.kinds.iter().zip(values) {
        match kind {
            VarKind::Pace => pace = Some(v),
            VarKind::Staff { building, member } if v > 1e-9 => staffing.push((building.clone(), *member, v)),
            VarKind::Guard { member } if v > 1e-9 => guard_staffing.push((*member, v)),
            VarKind::Rate(recipe) if v > 1e-9 => {
                recipe_rates.insert(recipe.name.clone(), v);
            }
            VarKind::Units(recipe) if takes_turns(recipe) && v > 1e-9 => {
                // The units it runs on at least part of the time.
                units.insert(recipe.name.clone(), ((v - 1e-6).ceil().max(1.0)) as u32);
            }
            VarKind::Units(recipe) if v > 0.5 => {
                units.insert(recipe.name.clone(), v.round() as u32);
            }
            VarKind::Sold(name) if v > 1e-9 => {
                sold.insert(name.to_string(), v);
            }
            VarKind::Eaten(name) if v > 1e-9 => {
                eaten.insert(name.to_string(), v);
            }
            VarKind::EnvironmentPair { buildings, modes, types, option } if v > 0.5 => {
                let middle = crate::coverage::mode_temperature(modes.0)
                    .zip(crate::coverage::mode_temperature(modes.1))
                    .and_then(|(a, b)| temperature_mode(a + b));
                let covers = |zone: Zone| -> Vec<(String, u32)> {
                    types
                        .iter()
                        .enumerate()
                        .filter(|(t, _)| option.counts[zone as usize][*t] > 0)
                        .map(|(t, facility)| (facility.to_string(), option.counts[zone as usize][t]))
                        .collect()
                };
                pairs.push(ExactPair {
                    buildings: (buildings.0.to_string(), buildings.1.to_string()),
                    modes: (modes.0.to_string(), modes.1.to_string()),
                    offset: option.offset,
                    count: v.round() as u32,
                    zone_modes: [
                        Some(modes.0.to_string()),
                        middle.map(str::to_string),
                        Some(modes.1.to_string()),
                    ],
                    zone_covers: [covers(Zone::First), covers(Zone::Both), covers(Zone::Second)],
                });
            }
            VarKind::Environment { building, mode, types, option } if v > 0.5 => environment.push(ExactEnvironment {
                building: building.to_string(),
                mode: mode.to_string(),
                count: v.round() as u32,
                covers: types.iter().zip(&option.counts).filter(|(_, c)| **c > 0).map(|(t, c)| (t.to_string(), *c)).collect(),
                option: option.clone(),
            }),
            _ => {}
        }
    }
    // Units set to a recipe that doesn't run are just idle.
    units.retain(|name, _| recipe_rates.contains_key(name));
    let rate_per_second = model.earnings.iter().zip(values).map(|(c, v)| c * v).sum();
    ExactPlan {
        rate_per_second,
        objective: model.untied(value, values),
        upper_bound,
        proven_optimal,
        nodes,
        recipe_rates,
        units,
        sold,
        eaten,
        environment,
        pairs,
        pace,
        staffing,
        guard_staffing,
    }
}

/// Re-checks an [`ExactPlan`] from scratch, independently of the solver: whole units, owned units
/// per facility and level, item balances, environment coverage and, for a level-up, its pace,
/// then recomputes its earnings. Returns the recomputed coins/sec, or what's wrong.
pub fn check_plan(
    plan: &ExactPlan,
    items: &[ProductionItem],
    currency: &str,
    facility_counts: &FacilityCounts,
    module_levels: &ModuleLevels,
    level_up: Option<&LevelUp>,
) -> Result<f64, String> {
    const TOLERANCE: f64 = 1e-6;
    let all: HashMap<&str, &ProductionItem> = items.iter().map(|i| (i.name.as_str(), i)).collect();
    let mut earned = 0.0;
    let mut made: HashMap<&str, f64> = HashMap::new();
    let mut plots_needing: HashMap<(&str, &str), u32> = HashMap::new();
    // Units in use per facility and level; a recipe taking turns counts only its share of time.
    let mut units_at: HashMap<&str, Vec<(u32, f64)>> = HashMap::new();
    for (name, &rate) in &plan.recipe_rates {
        let recipe = all.get(name.as_str()).ok_or(format!("unknown recipe {name}"))?;
        if !facility_counts.can_produce(&recipe.facility, recipe.facility_level) {
            return Err(format!("{name} needs {} level {}", recipe.facility, recipe.facility_level));
        }
        if let Some((module, level)) = &recipe.module_requirement {
            if !module_levels.can_use(module, *level) {
                return Err(format!("{name} needs {module} {level}"));
            }
        }
        let units = plan.units.get(name).copied().unwrap_or(0);
        if rate * recipe.production_time > units as f64 + TOLERANCE {
            return Err(format!("{name} runs {rate}/s but has {units} units at {}s each", recipe.production_time));
        }
        let in_use = if takes_turns(recipe) { rate * recipe.production_time } else { units as f64 };
        units_at.entry(recipe.facility.as_str()).or_default().push((recipe.facility_level, in_use));
        if let Some(environment) = recipe.environment.as_deref() {
            *plots_needing.entry((recipe.facility.as_str(), environment)).or_default() += units;
        }
        *made.entry(made_item(&recipe.name, &all)).or_default() += rate * recipe.yield_amount as f64;
        if let Some(item) = recipe.byproduct.as_ref().and_then(|(resource, _)| byproduct_item(resource)) {
            *made.entry(item).or_default() += rate * recipe.byproduct.as_ref().map_or(0.0, |(_, a)| *a as f64);
        }
        if let (Some(inputs), Some(amounts)) = (&recipe.raw_materials, &recipe.required_amount) {
            for (input, &amount) in inputs.iter().zip(amounts) {
                *made.entry(input.as_str()).or_default() -= rate * amount as f64;
            }
        }
        if currency == "coins" {
            earned -= rate * recipe.cost.unwrap_or(0.0);
        }
    }
    let eff_currency = if currency == "aniipod_mega" { "aniipods" } else { currency };
    for (name, &sold) in &plan.sold {
        let item = find_item(name.as_str(), &all).ok_or(format!("unknown item {name}"))?;
        *made.entry(made_item(&item.name, &all)).or_default() -= sold;
        // An item sold for another currency (Aniimo EXP, Aniipods) leaves the balance the same
        // way, but earns nothing towards `currency`.
        earned += sold * item.earns(eff_currency);
    }
    for (name, &eaten_rate) in &plan.eaten {
        let item = find_item(name.as_str(), &all).ok_or(format!("unknown food item {name}"))?;
        let energy = item.energy.ok_or(format!("{name} has no energy but was eaten"))?;
        if energy <= 0.0 {
            return Err(format!("{name} has non-positive energy ({energy}) but was eaten"));
        }
        *made.entry(made_item(&item.name, &all)).or_default() -= eaten_rate;
    }
    let total_eaten_energy: f64 = plan.eaten.iter().filter_map(|(name, &rate)| {
        let item = find_item(name.as_str(), &all)?;
        Some(rate * item.energy.unwrap_or(0.0))
    }).sum();
    if total_eaten_energy > MAX_ANIIMO_FOOD_ENERGY_PER_SEC + TOLERANCE {
        return Err(format!("total eaten energy {total_eaten_energy:.4} exceeds limit {MAX_ANIIMO_FOOD_ENERGY_PER_SEC}"));
    }
    if let Some(level_up) = level_up {
        let pace = plan.pace.ok_or("the plan has no level-up pace")?;
        let per_second = |name: &str| pace * (LevelUp::amount(&level_up.stock, name) - LevelUp::amount(&level_up.cost, name)) / PACE_UNIT;
        for (name, _) in level_up.cost.iter().chain(&level_up.stock) {
            if name != currency {
                made.entry(name.as_str()).or_default();
            }
        }
        for (name, left) in made.iter_mut() {
            *left += per_second(name);
        }
        if earned + per_second(currency) < -TOLERANCE * earned.abs().max(1.0) {
            return Err(format!("earns {earned}/s, too little for a level-up every {} s", PACE_UNIT / pace));
        }
    }
    for (item, left) in &made {
        if *left < -TOLERANCE {
            return Err(format!("{item} is used or sold faster than it's made (short {:.6}/s)", -left));
        }
    }
    for (facility, entries) in &units_at {
        for &(level, _) in entries {
            let needed: f64 = entries.iter().filter(|(l, _)| *l >= level).map(|(_, u)| u).sum();
            let owned = facility_counts.capacity_at_level(facility, level);
            if needed > owned as f64 + TOLERANCE {
                return Err(format!("{facility}: {needed} units at level {level}+ but {owned} owned"));
            }
        }
    }
    let mut buildings_used: HashMap<&str, u32> = HashMap::new();
    let mut covered: HashMap<(&str, &str), u32> = HashMap::new();
    for env in &plan.environment {
        *buildings_used.entry(env.building.as_str()).or_default() += env.count;
        for (facility, count) in &env.covers {
            *covered.entry((facility.as_str(), env.mode.as_str())).or_default() += count * env.count;
        }
    }
    // Overlapping pairs: each uses one of both buildings, and covers a zone per temperature.
    for pair in &plan.pairs {
        *buildings_used.entry(pair.buildings.0.as_str()).or_default() += pair.count;
        *buildings_used.entry(pair.buildings.1.as_str()).or_default() += pair.count;
        let middle = crate::coverage::mode_temperature(&pair.modes.0)
            .zip(crate::coverage::mode_temperature(&pair.modes.1))
            .and_then(|(a, b)| temperature_mode(a + b));
        let modes = [Some(pair.modes.0.as_str()), middle, Some(pair.modes.1.as_str())];
        for (zone, mode) in modes.iter().enumerate() {
            let Some(mode) = mode else { continue };
            if pair.zone_modes[zone].as_deref() != Some(mode) {
                return Err(format!("pair zone {zone} says {:?}, not {mode}", pair.zone_modes[zone]));
            }
            for (facility, count) in &pair.zone_covers[zone] {
                *covered.entry((facility.as_str(), mode)).or_default() += count * pair.count;
            }
        }
    }
    for (&building, &used) in &buildings_used {
        if used > facility_counts.get_count(building) {
            return Err(format!("{used} {building} set up but {} owned", facility_counts.get_count(building)));
        }
    }
    // With the player's own Aniimo: no member works more than its day, and every environment
    // building set up has a member with its ability on it all day.
    if let Some(crew) = facility_counts.crew() {
        let mut busy = vec![0.0; crew.members.len()];
        for (name, &rate) in &plan.recipe_rates {
            let recipe = all.get(name.as_str()).ok_or(format!("unknown recipe {name}"))?;
            let Some(member) = recipe.crew else { continue };
            let slot = busy.get_mut(member).ok_or(format!("{name} is worked by roster member {member}, who isn't there"))?;
            let base_fac = crate::models::base_facility_name(&recipe.facility);
            *slot += if crew.residents.contains(&recipe.facility)
                || crew.residents.contains(base_fac)
                || crate::models::ANIIMO_RESIDENT_FACILITIES.contains(&base_fac)
            {
                plan.units.get(name).copied().unwrap_or(0) as f64
            } else {
                rate * recipe.production_time
            };
        }
        let mut staffed: HashMap<&str, f64> = HashMap::new();
        for (building, member, share) in &plan.staffing {
            let aniimo = crew.members.get(*member).ok_or(format!("{building} staffed by roster member {member}, who isn't there"))?;
            let ability = crew.environment.get(building).ok_or(format!("{building} needs no Aniimo"))?;
            if aniimo.level(ability) == 0 {
                return Err(format!("{building} staffed by roster member {member}, who has no {ability}"));
            }
            busy[*member] += share;
            *staffed.entry(building.as_str()).or_default() += share;
        }
        for (&building, &used) in &buildings_used {
            let have = staffed.get(building).copied().unwrap_or(0.0);
            if used as f64 > have + TOLERANCE {
                return Err(format!("{used} {building} set up but only {have} staffed"));
            }
        }
        let roster_guards = facility_counts.roster_guards();
        if roster_guards > 0 {
            let total_assigned_guard: f64 = plan.guard_staffing.iter().map(|&(_, v)| v).sum();
            if (total_assigned_guard - roster_guards as f64).abs() > TOLERANCE {
                return Err(format!("plan requires {roster_guards} roster guards but assigned {total_assigned_guard:.2}"));
            }
            for &(member, g_val) in &plan.guard_staffing {
                let slot = busy.get_mut(member).ok_or(format!("guard assigned to roster member {member}, who isn't there"))?;
                *slot += g_val;
            }
        }
        for (member, (&used, aniimo)) in busy.iter().zip(&crew.members).enumerate() {
            if used > aniimo.count as f64 + TOLERANCE {
                return Err(format!("roster member {member} works {used:.2} days a day (including guards) but there are {} of it", aniimo.count));
            }
        }
        if let Some(cap) = facility_counts.worker_cap() {
            let total_busy_prod = (busy.iter().sum::<f64>() - roster_guards as f64).max(0.0);
            if total_busy_prod > cap as f64 + TOLERANCE {
                return Err(format!("plan uses {total_busy_prod:.2} workers but max allowed for production is {cap}"));
            }
        }
    } else if let Some(cap) = facility_counts.worker_cap() {
        let mut busy_workers = 0.0;
        for (name, &rate) in &plan.recipe_rates {
            if let Some(recipe) = all.get(name.as_str()) {
                if recipe.workload.is_some() {
                    let in_use = if takes_turns(recipe) {
                        rate * recipe.production_time
                    } else {
                        plan.units.get(name).copied().unwrap_or(0) as f64
                    };
                    busy_workers += in_use;
                }
            }
        }
        for &used in buildings_used.values() {
            busy_workers += used as f64;
        }
        if busy_workers > cap as f64 + TOLERANCE {
            return Err(format!("plan uses {busy_workers:.2} workers but max allowed for production is {cap}"));
        }
    }
    // The measurement build lets a building mix arrangements, which no whole layout can hold, so
    // its plans are deliberately unbuildable and only their rate is of interest.
    for ((facility, environment), plots) in plots_needing {
        let have = covered.get(&(facility, environment)).copied().unwrap_or(0);
        if plots > have && !coverage_relaxed() {
            return Err(format!("{plots} {facility} plots need {environment} but {have} are covered"));
        }
    }
    let expected_rate = if eff_currency == "aniimo_food" {
        total_eaten_energy
    } else {
        earned
    };
    if (expected_rate - plan.rate_per_second).abs() > 1e-6 * expected_rate.abs().max(1.0) {
        return Err(format!("plan says {} but its calculations add up to {expected_rate}", plan.rate_per_second));
    }
    Ok(expected_rate)
}

/// A model written out for an external solver.
#[derive(Debug, Clone, Default)]
pub struct LpProblem {
    /// CPLEX LP text.
    pub lp: String,
    /// How many variables, `x0` up to `x<variables - 1>`.
    pub variables: usize,
    /// `(variable, weight)` to add back to the solver's objective to take the tie-break out of it
    /// (see [`BUILDING_TIE_BREAK`]), before using it as a floor for a later solve.
    pub tiebreak: Vec<(usize, f64)>,
}

/// Minimum number of active recipe-units required at one facility tier (used by RV18–19's
/// mandatory highest-tier E-mode processors).
#[derive(Debug, Clone, serde::Deserialize)]
pub struct RequiredFacilityTier {
    pub facility: String,
    pub level: u32,
    pub count: u32,
}

/// The model in CPLEX LP format, for solving with an external solver (a solver may leave out any
/// variable that no constraint mentions).
pub fn write_lp(
    items: &[ProductionItem],
    currency: &str,
    facility_counts: &FacilityCounts,
    module_levels: &ModuleLevels,
    goal: Goal,
) -> LpProblem {
    write_lp_with_fixed(items, currency, facility_counts, module_levels, goal, None)
}

/// Writes an exact model while keeping the given recipe/facility lines and unit counts fixed.
pub fn write_lp_with_fixed(
    items: &[ProductionItem],
    currency: &str,
    facility_counts: &FacilityCounts,
    module_levels: &ModuleLevels,
    goal: Goal,
    fixed_recipe_units: Option<&BTreeMap<String, u32>>,
) -> LpProblem {
    write_lp_with_constraints(items, currency, facility_counts, module_levels, goal, fixed_recipe_units, None, None)
}

/// Writes an exact model with locked worksheet routes and mandatory active facility tiers.
pub fn write_lp_with_constraints(
    items: &[ProductionItem],
    currency: &str,
    facility_counts: &FacilityCounts,
    module_levels: &ModuleLevels,
    goal: Goal,
    fixed_recipe_units: Option<&BTreeMap<String, u32>>,
    required_facility_tiers: Option<&[RequiredFacilityTier]>,
    min_recipe_units: Option<&BTreeMap<String, u32>>,
) -> LpProblem {
    let model = build_model(items, currency, facility_counts, module_levels, goal, fixed_recipe_units, required_facility_tiers, min_recipe_units);
    let term = |c: f64, v: usize| format!("{} {} x{v}", if c < 0.0 { "-" } else { "+" }, c.abs());
    let mut out = String::from("Maximize\n obj:");
    for (v, &c) in model.objective.iter().enumerate() {
        if c != 0.0 {
            out.push(' ');
            out.push_str(&term(c, v));
        }
    }
    out.push_str("\nSubject To\n");
    for (k, (terms, op, rhs)) in model.constraints.iter().enumerate() {
        let op = match op {
            ComparisonOp::Le => "<=",
            ComparisonOp::Ge => ">=",
            ComparisonOp::Eq => "=",
        };
        let lhs: Vec<String> = terms.iter().map(|&(v, c)| term(c, v)).collect();
        out.push_str(&format!(" c{k}: {} {op} {rhs}\n", lhs.join(" ")));
    }
    out.push_str("Bounds\n");
    for (v, &(lo, hi)) in model.bounds.iter().enumerate() {
        if hi.is_finite() {
            out.push_str(&format!(" {lo} <= x{v} <= {hi}\n"));
        } else {
            out.push_str(&format!(" x{v} >= {lo}\n"));
        }
    }
    out.push_str("General\n");
    for (v, &int) in model.integer.iter().enumerate() {
        if int {
            out.push_str(&format!(" x{v}\n"));
        }
    }
    out.push_str("End\n");
    LpProblem { lp: out, variables: model.objective.len(), tiebreak: model.tiebreak.clone() }
}

/// Builds an [`ExactPlan`] from an external solver's variable values (in [`write_lp`]'s `x0`,
/// `x1`, ... order): rounds every whole-unit variable, then re-solves the rates for exactly those
/// units, so the plan is consistent even if the solver's own values carry rounding noise.
/// `proven_optimal` and `upper_bound` are what the solver reported.
#[allow(clippy::too_many_arguments)]
pub fn plan_from_values(
    items: &[ProductionItem],
    currency: &str,
    facility_counts: &FacilityCounts,
    module_levels: &ModuleLevels,
    goal: Goal,
    values: &[f64],
    proven_optimal: bool,
    upper_bound: f64,
) -> Option<ExactPlan> {
    plan_from_values_with_fixed(items, currency, facility_counts, module_levels, goal, values, proven_optimal, upper_bound, None)
}

/// Rebuilds an external solver result using the same fixed recipe/facility lines as its model.
#[allow(clippy::too_many_arguments)]
pub fn plan_from_values_with_fixed(
    items: &[ProductionItem],
    currency: &str,
    facility_counts: &FacilityCounts,
    module_levels: &ModuleLevels,
    goal: Goal,
    values: &[f64],
    proven_optimal: bool,
    upper_bound: f64,
    fixed_recipe_units: Option<&BTreeMap<String, u32>>,
) -> Option<ExactPlan> {
    plan_from_values_with_constraints(items, currency, facility_counts, module_levels, goal, values, proven_optimal, upper_bound, fixed_recipe_units, None, None)
}

/// Rebuilds a solver result under the same worksheet locks and required active facility tiers.
#[allow(clippy::too_many_arguments)]
pub fn plan_from_values_with_constraints(
    items: &[ProductionItem],
    currency: &str,
    facility_counts: &FacilityCounts,
    module_levels: &ModuleLevels,
    goal: Goal,
    values: &[f64],
    proven_optimal: bool,
    upper_bound: f64,
    fixed_recipe_units: Option<&BTreeMap<String, u32>>,
    required_facility_tiers: Option<&[RequiredFacilityTier]>,
    min_recipe_units: Option<&BTreeMap<String, u32>>,
) -> Option<ExactPlan> {
    let model = build_model(items, currency, facility_counts, module_levels, goal, fixed_recipe_units, required_facility_tiers, min_recipe_units);
    if values.len() != model.objective.len() {
        return None;
    }
    let fixed: Vec<(f64, f64)> = model
        .bounds
        .iter()
        .zip(&model.integer)
        .zip(values)
        .map(|((&b, &int), &v)| {
            if int {
                let r = v.round().max(b.0).min(b.1);
                (r, r)
            } else {
                b
            }
        })
        .collect();
    let (value, solved) = model.relax(&fixed)?;
    Some(plan_from(&model, value, upper_bound.max(value), proven_optimal, 0, &solved, value))
}

/// What `exact` makes per second of `currency`, at its items' sell values: the Aniimo EXP or
/// Aniipods a coin plan keeps up alongside its coins.
pub fn currency_rate(exact: &ExactPlan, items: &[ProductionItem], currency: &str) -> f64 {
    let eff_currency = if currency == "aniipod_mega" { "aniipods" } else { currency };
    if eff_currency == "aniimo_food" {
        let all: HashMap<&str, &ProductionItem> = items.iter().map(|i| (i.name.as_str(), i)).collect();
        return exact
            .eaten
            .iter()
            .filter_map(|(name, &rate)| {
                let item = find_item(name.as_str(), &all)?;
                Some(rate * item.energy.unwrap_or(0.0))
            })
            .sum();
    }
    items
        .iter()
        .map(|item| exact.sold.get(&item.name).copied().unwrap_or(0.0) * item.earns(eff_currency))
        .sum()
}

/// The items `exact` makes for a priority `target` that's a currency, with how many per second:
/// the Growth items behind Aniimo EXP, or the Aniipods. Empty for coins and byproducts.
pub fn target_items(exact: &ExactPlan, items: &[ProductionItem], target: &str) -> Vec<(String, f64)> {
    if target == "coins" {
        return Vec::new();
    }
    if target == "aniimo_food" {
        return exact
            .eaten
            .iter()
            .filter(|&(_, &rate)| rate > 1e-9)
            .map(|(name, &rate)| (name.clone(), rate))
            .collect();
    }
    let eff_target = if target == "aniipod_mega" { "aniipods" } else { target };
    items
        .iter()
        .filter(|item| item.earns(eff_target) > 0.0)
        .filter_map(|item| exact.sold.get(&item.name).filter(|&&n| n > 1e-9).map(|&n| (item.name.clone(), n)))
        .collect()
}

/// Where a priority `target` other than coins comes from, as `(per second, seconds until the
/// first batch)` for each item sold for it or each recipe making it as a byproduct, so a goal can
/// count the wait before each one starts. The rates add up to [`target_rate`]. Empty for coins,
/// whose goals go by the plan's income streams instead.
pub fn target_streams(exact: &ExactPlan, items: &[ProductionItem], target: &str) -> Vec<(f64, f64)> {
    if target == "coins" {
        return Vec::new();
    }
    let all: HashMap<&str, &ProductionItem> = items.iter().map(|i| (i.name.as_str(), i)).collect();
    let lead = |name: &str| crate::optimizer::item_lead_time(name, &all, 0);
    if target == "aniimo_food" {
        return exact
            .eaten
            .iter()
            .filter_map(|(name, &rate)| {
                let item = find_item(name.as_str(), &all)?;
                let energy = item.energy.unwrap_or(0.0);
                (energy > 0.0 && rate > 1e-9).then(|| (rate * energy, lead(name)))
            })
            .collect();
    }
    let eff_target = if target == "aniipod_mega" { "aniipods" } else { target };
    let byproduct: Vec<(f64, f64)> = exact
        .recipe_rates
        .iter()
        .filter_map(|(name, rate)| match &all.get(name.as_str())?.byproduct {
            Some((resource, amount)) if resource == eff_target => Some((rate * *amount as f64, lead(name))),
            _ => None,
        })
        .collect();
    if !byproduct.is_empty() {
        return byproduct;
    }
    exact
        .sold
        .iter()
        .filter_map(|(name, &sold)| {
            let earns = all.get(name.as_str())?.earns(eff_target);
            (earns > 0.0 && sold > 0.0).then(|| (sold * earns, lead(name)))
        })
        .collect()
}

/// What `exact` makes per second of a priority `target`: coins (net of seed costs), another
/// currency ("aniimo_exp", "aniipods"), Aniimo Food ("aniimo_food"), or a byproduct ("Wood Blocks", "Mineral Sand").
pub fn target_rate(exact: &ExactPlan, items: &[ProductionItem], target: &str) -> f64 {
    if target == "aniimo_food" {
        let all: HashMap<&str, &ProductionItem> = items.iter().map(|i| (i.name.as_str(), i)).collect();
        return exact
            .eaten
            .iter()
            .filter_map(|(name, &rate)| {
                let item = find_item(name.as_str(), &all)?;
                Some(rate * item.energy.unwrap_or(0.0))
            })
            .sum();
    }
    let eff_target = if target == "aniipod_mega" { "aniipods" } else { target };
    let all: HashMap<&str, &ProductionItem> = items.iter().map(|i| (i.name.as_str(), i)).collect();
    let byproduct: f64 = exact
        .recipe_rates
        .iter()
        .filter_map(|(name, rate)| match &all.get(name.as_str())?.byproduct {
            Some((resource, amount)) if resource == eff_target => Some(rate * *amount as f64),
            _ => None,
        })
        .sum();
    if byproduct > 0.0 {
        return byproduct;
    }
    let seeds: f64 = if eff_target == "coins" {
        exact.recipe_rates.iter().filter_map(|(name, rate)| Some(rate * all.get(name.as_str())?.cost.unwrap_or(0.0))).sum()
    } else {
        0.0
    };
    currency_rate(exact, items, eff_target) - seeds
}

/// Each item's rate per second made, less what the plan's recipes use and sell, including Wood
/// Blocks and Mineral Sand (as `wood_block` and `mineral_sand`). Negative for an item drawn from
/// stock.
/// Which facilities participate in producing a priority `target` (including all raw material dependencies),
/// along with their upstream dependency depth (0 = furthest upstream raw material/root supplier, higher = downstream processor).
/// Uses longest-path relaxation to ensure facilities reached via multiple paths always receive their deepest upstream depth.
pub fn target_facility_depths(
    exact: &ExactPlan,
    items: &[ProductionItem],
    target: &str,
) -> Result<Vec<(String, u32)>, DependencyDepthError> {
    use std::collections::HashMap;
    let all: HashMap<&str, &ProductionItem> = items.iter().map(|i| (i.name.as_str(), i)).collect();
    let eff_target = if target == "aniipod_mega" { "aniipods" } else { target };

    let clean_item = |name: &str| -> String {
        let base = crate::models::base_item_name(name);
        base.strip_prefix("quick_").unwrap_or(base).to_string()
    };
    let eff_target_clean = clean_item(eff_target);

    // Map each clean item to the active recipes producing it
    let mut active_producers: HashMap<String, Vec<&ProductionItem>> = HashMap::new();
    for recipe in items {
        let runs = exact.recipe_rates.get(&recipe.name).copied().unwrap_or(0.0) > 1e-9;
        if runs {
            let main = clean_item(&recipe.name);
            active_producers.entry(main).or_default().push(recipe);
            if let Some((b, _)) = &recipe.byproduct {
                let by = clean_item(b);
                active_producers.entry(by).or_default().push(recipe);
            }
        }
    }

    // Initial root items and their initial distance from target
    let mut root_items: Vec<(String, u32)> = Vec::new();
    // facility -> longest distance from target that this facility operates at
    let mut facility_max_dist: HashMap<String, u32> = HashMap::new();

    if eff_target == "aniimo_food" {
        for (name, &rate) in &exact.eaten {
            if rate > 1e-9 {
                root_items.push((clean_item(name), 0));
            }
        }
    } else if eff_target == "coins" {
        for (name, &sold) in &exact.sold {
            if sold > 1e-9 {
                root_items.push((clean_item(name), 0));
            }
        }
    } else {
        // Byproduct or currency target
        for (name, &rate) in &exact.recipe_rates {
            if rate > 1e-9 {
                if let Some(recipe) = all.get(name.as_str()) {
                    if let Some((resource, _)) = &recipe.byproduct {
                        if clean_item(resource) == eff_target_clean {
                            facility_max_dist.entry(recipe.facility.clone()).and_modify(|d| *d = (*d).max(0)).or_insert(0);
                            if let Some(mats) = &recipe.raw_materials {
                                for mat in mats {
                                    root_items.push((clean_item(mat), 1));
                                }
                            }
                        }
                    }
                }
            }
        }
        for (name, &sold) in &exact.sold {
            if sold > 1e-9 {
                if let Some(item) = all.get(name.as_str()) {
                    if item.earns(eff_target) > 0.0 {
                        root_items.push((clean_item(name), 0));
                    }
                }
            }
        }
        // Direct item match if target is a specific item name
        if let Some(item) = find_item(eff_target, &all) {
            root_items.push((clean_item(&item.name), 0));
        }
    }

    // Phase 1: Cycle detection and Topological sort using 3-color DFS
    #[derive(Clone, Copy, PartialEq, Eq)]
    enum VisitState {
        Visiting,
        Visited,
    }

    let mut visit_states: HashMap<String, VisitState> = HashMap::new();
    let mut post_order: Vec<String> = Vec::new();

    fn dfs(
        item: &str,
        visit_states: &mut HashMap<String, VisitState>,
        post_order: &mut Vec<String>,
        active_producers: &HashMap<String, Vec<&ProductionItem>>,
        clean_item: &impl Fn(&str) -> String,
    ) -> Result<(), DependencyDepthError> {
        match visit_states.get(item) {
            Some(VisitState::Visiting) => return Err(DependencyDepthError::CycleDetected),
            Some(VisitState::Visited) => return Ok(()),
            None => {}
        }

        visit_states.insert(item.to_string(), VisitState::Visiting);

        if let Some(recipes) = active_producers.get(item) {
            for recipe in recipes {
                if let Some(mats) = &recipe.raw_materials {
                    for mat in mats {
                        let clean_mat = clean_item(mat);
                        dfs(&clean_mat, visit_states, post_order, active_producers, clean_item)?;
                    }
                }
            }
        }

        visit_states.insert(item.to_string(), VisitState::Visited);
        post_order.push(item.to_string());
        Ok(())
    }

    for (root, _) in &root_items {
        dfs(root, &mut visit_states, &mut post_order, &active_producers, &clean_item)?;
    }

    // Topological order: dependencies come after producers in post_order.reverse()
    post_order.reverse();

    // Phase 2: Longest-path relaxation on DAG
    let mut item_max_dist: HashMap<String, u32> = HashMap::new();
    for (root, dist) in &root_items {
        item_max_dist
            .entry(root.clone())
            .and_modify(|d| *d = (*d).max(*dist))
            .or_insert(*dist);
    }

    for item in &post_order {
        let curr_dist = match item_max_dist.get(item).copied() {
            Some(d) => d,
            None => continue,
        };

        if let Some(recipes) = active_producers.get(item) {
            for recipe in recipes {
                facility_max_dist
                    .entry(recipe.facility.clone())
                    .and_modify(|d| *d = (*d).max(curr_dist))
                    .or_insert(curr_dist);

                if let Some(mats) = &recipe.raw_materials {
                    for mat in mats {
                        let next_dist = curr_dist + 1;
                        if next_dist >= MAX_DEPENDENCY_DEPTH {
                            return Err(DependencyDepthError::DepthTruncated);
                        }
                        let clean_mat = clean_item(mat);
                        item_max_dist
                            .entry(clean_mat)
                            .and_modify(|d| *d = (*d).max(next_dist))
                            .or_insert(next_dist);
                    }
                }
            }
        }
    }

    let max_dist = facility_max_dist.values().copied().max().unwrap_or(0);
    // Upstream depth: 0 = furthest upstream (max_dist), higher = closer downstream
    let mut facilities: Vec<(String, u32)> = facility_max_dist
        .into_iter()
        .map(|(fac, dist)| (fac, max_dist - dist))
        .collect();

    // Deterministic sort: upstream depth ascending (0 first), then facility name alphabetically
    facilities.sort_by(|a, b| a.1.cmp(&b.1).then_with(|| a.0.cmp(&b.0)));
    Ok(facilities)
}

/// Which facilities participate in producing a priority `target` (including all raw material dependencies),
/// ordered from furthest upstream (raw materials) to furthest downstream (final processing).
pub fn target_facilities(exact: &ExactPlan, items: &[ProductionItem], target: &str) -> Vec<String> {
    target_facility_depths(exact, items, target)
        .unwrap_or_default()
        .into_iter()
        .map(|(fac, _)| fac)
        .collect()
}

pub fn net_rates(exact: &ExactPlan, items: &[ProductionItem]) -> BTreeMap<String, f64> {
    let all: HashMap<&str, &ProductionItem> = items.iter().map(|i| (i.name.as_str(), i)).collect();
    let mut net: BTreeMap<String, f64> = BTreeMap::new();
    for (name, &rate) in &exact.recipe_rates {
        let Some(recipe) = all.get(name.as_str()) else { continue };
        *net.entry(made_item(name, &all).to_string()).or_default() += rate * recipe.yield_amount as f64;
        if let Some((resource, amount)) = &recipe.byproduct {
            if let Some(item) = byproduct_item(resource) {
                *net.entry(item.to_string()).or_default() += rate * *amount as f64;
            }
        }
        if let (Some(inputs), Some(amounts)) = (&recipe.raw_materials, &recipe.required_amount) {
            for (input, &amount) in inputs.iter().zip(amounts) {
                *net.entry(input.clone()).or_default() -= rate * amount as f64;
            }
        }
    }
    for (name, &sold) in &exact.sold {
        *net.entry(name.clone()).or_default() -= sold;
    }
    for (name, &eaten) in &exact.eaten {
        *net.entry(name.clone()).or_default() -= eaten;
    }
    net
}

/// The seed cost in each unit of every item a plan uses, and the plan's total seed cost, both in
/// coins per second. A crop's seeds are shared by every unit of it that's sold, eaten or used, and what's
/// made from it carries its share on, so Rose Concentrate pays for the roses that go into it
/// rather than the few roses sold raw.
fn seed_costs_by_item<'a>(exact: &'a ExactPlan, all: &HashMap<&str, &'a ProductionItem>) -> (HashMap<&'a str, f64>, f64) {
    // Units/sec of each item sold, eaten, or used as an ingredient.
    let mut used: HashMap<&str, f64> = HashMap::new();
    for (name, &sold) in &exact.sold {
        *used.entry(name.as_str()).or_default() += sold;
    }
    for (name, &eaten) in &exact.eaten {
        *used.entry(name.as_str()).or_default() += eaten;
    }
    let recipes: Vec<(&ProductionItem, f64)> =
        exact.recipe_rates.iter().filter_map(|(name, &rate)| Some((*all.get(name.as_str())?, rate))).collect();
    for (recipe, rate) in &recipes {
        if let (Some(inputs), Some(amounts)) = (&recipe.raw_materials, &recipe.required_amount) {
            for (input, &amount) in inputs.iter().zip(amounts) {
                *used.entry(input.as_str()).or_default() += rate * amount as f64;
            }
        }
    }
    let total = recipes.iter().map(|(recipe, rate)| recipe.cost.unwrap_or(0.0) * rate).sum();
    // Recipes chain only a few deep, so passing costs along until nothing changes settles fast.
    let mut per_unit: HashMap<&str, f64> = HashMap::new();
    for _ in 0..32 {
        let mut into: HashMap<&str, f64> = HashMap::new();
        for (recipe, rate) in &recipes {
            let mut cost = recipe.cost.unwrap_or(0.0) * rate;
            if let (Some(inputs), Some(amounts)) = (&recipe.raw_materials, &recipe.required_amount) {
                for (input, &amount) in inputs.iter().zip(amounts) {
                    cost += rate * amount as f64 * per_unit.get(input.as_str()).copied().unwrap_or(0.0);
                }
            }
            *into.entry(made_item(&recipe.name, all)).or_default() += cost;
        }
        let next: HashMap<&str, f64> = into
            .into_iter()
            .filter_map(|(item, cost)| {
                let used = used.get(item).copied().unwrap_or(0.0);
                (used > 1e-12 && cost > 0.0).then(|| (item, cost / used))
            })
            .collect();
        let settled = next.len() == per_unit.len()
            && next.iter().all(|(item, cost)| per_unit.get(item).is_some_and(|c| (c - cost).abs() <= 1e-12 * cost.max(1.0)));
        per_unit = next;
        if settled {
            break;
        }
    }
    (per_unit, total)
}

pub fn to_production_plan(
    exact: &ExactPlan,
    items: &[ProductionItem],
    currency: &str,
    facility_counts: &FacilityCounts,
) -> crate::models::ProductionPlan {
    use crate::models::{EnvironmentAssignment, FacilityPlacement, PlanProduct, PlanStep, PlanStepStatus};
    let all: HashMap<&str, &ProductionItem> = items.iter().map(|i| (i.name.as_str(), i)).collect();
    let is_grower = |facility: &str| !items.iter().any(|i| i.facility == facility && i.raw_materials.is_some());

    let net = net_rates(exact, items);
    // What each made item goes to: the recipes using it, and whether the rest sells.
    let uses_of = |recipe: &ProductionItem| -> String {
        let made = made_item(&recipe.name, &all);
        let mut uses: Vec<&str> = exact
            .recipe_rates
            .keys()
            .filter_map(|name| all.get(name.as_str()))
            .filter(|r| r.raw_materials.as_ref().is_some_and(|inputs| inputs.iter().any(|i| i == made)))
            .map(|r| crate::models::base_item_name(&r.name))
            .collect();
        uses.sort_unstable();
        uses.dedup();
        let base_made = crate::models::base_item_name(made);
        let sells = exact.sold.get(made).or_else(|| exact.sold.get(base_made)).is_some_and(|&s| s > 1e-9);
        let eats = exact.eaten.get(made).or_else(|| exact.eaten.get(base_made)).is_some_and(|&e| e > 1e-9);
        // Made, not sold, not eaten, not all used up and not sellable: kept for the level-up.
        let sellable = find_item(made, &all).is_some_and(|item| item.sell_currency != "none" && item.sell_value > 0.0);
        let kept = exact.pace.is_some() && !sells && !eats && !sellable && net.get(made).or_else(|| net.get(base_made)).is_some_and(|&n| n > 1e-9);

        if uses.is_empty() {
            if eats && sells {
                "Eaten by Aniimo; the rest sells directly".to_string()
            } else if eats {
                "Eaten by Aniimo".to_string()
            } else if kept {
                "For the level-up".to_string()
            } else {
                "Sells directly".to_string()
            }
        } else {
            if eats && sells {
                format!("Used for {}; the rest is eaten and sold", uses.join(", "))
            } else if eats {
                format!("Used for {}; the rest is eaten by Aniimo", uses.join(", "))
            } else if kept {
                format!("Used for {}; the rest goes to the level-up", uses.join(", "))
            } else if sells {
                format!("Used for {}; the rest sells directly", uses.join(", "))
            } else {
                format!("Used for {}", uses.join(", "))
            }
        }
    };

    let mut facility_names: Vec<&str> = items.iter().map(|i| i.facility.as_str()).collect();
    facility_names.sort_unstable();
    facility_names.dedup();
    let mut coin_items: Vec<PlanStep> = Vec::new();
    for facility in facility_names {
        let owned = facility_counts.get_count(facility);
        if owned == 0 {
            continue;
        }
        let grower = is_grower(facility);
        let mut rows: Vec<(&ProductionItem, u32, f64)> = exact
            .units
            .iter()
            .filter_map(|(name, &units)| all.get(name.as_str()).map(|r| (*r, units)))
            .filter(|(r, _)| r.facility == facility)
            .map(|(r, units)| (r, units, exact.recipe_rates.get(&r.name).copied().unwrap_or(0.0)))
            .collect();
        rows.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.name.cmp(&b.0.name)));
        if rows.is_empty() {
            coin_items.push(PlanStep {
                item_name: None,
                facility: facility.to_string(),
                facility_count: owned,
                status: PlanStepStatus::NothingAvailable,
                reason: "Nothing it can make helps this plan".to_string(),
                is_grower: grower,
                cycle_time: None,
                environment: None,
                busy_units: None,
                crew: None,
            });
            continue;
        }
        // Recipes taking turns share units when there are more active recipes than owned machines;
        // when the player owns at least one machine per recipe, each recipe runs on its own unit.
        let is_any_shared = rows.iter().any(|(r, _, _)| takes_turns(r));
        if is_any_shared {
            if rows.len() <= owned as usize {
                // When the player owns at least one machine per recipe, each recipe runs on its own unit.
                // Ceilings on fractional LP variables could sum to > owned (e.g. 2 + 1 + 1 + 1 = 5 > 4).
                // Normalize units so each recipe gets at least 1 unit and the total does not exceed owned.
                let mut allocated: Vec<u32> = vec![1; rows.len()];
                let mut surplus = owned as usize - rows.len();
                let mut order: Vec<usize> = (0..rows.len()).collect();
                order.sort_by(|&a, &b| {
                    let load_a = rows[a].2 * rows[a].0.production_time;
                    let load_b = rows[b].2 * rows[b].0.production_time;
                    load_b.partial_cmp(&load_a).unwrap_or(std::cmp::Ordering::Equal)
                });
                for idx in order {
                    if surplus == 0 {
                        break;
                    }
                    allocated[idx] += 1;
                    surplus -= 1;
                }
                for (i, row) in rows.iter_mut().enumerate() {
                    row.1 = allocated[i];
                }
            } else {
                // More recipes than owned machines: recipes take turns sharing the machines.
                // Each recipe counts as 1 unit during its rotation turn.
                for row in rows.iter_mut() {
                    if takes_turns(row.0) {
                        row.1 = 1;
                    }
                }
            }
        }
        let shared: Vec<&str> = rows.iter().filter(|(r, _, _)| takes_turns(r)).map(|(r, _, _)| r.name.as_str()).collect();
        let sum_units: u32 = rows.iter().map(|(_, u, _)| u).sum();
        let used: u32 = sum_units.min(owned);

        for (recipe, units, rate) in rows {
            let mut reason = uses_of(recipe);
            let display_units = units.max(1);
            if takes_turns(recipe) && sum_units > owned {
                let others: Vec<&str> = shared.iter().copied().filter(|n| *n != recipe.name).collect();
                if !others.is_empty() {
                    reason = format!("{reason}; takes turns with {}", others.join(", "));
                }
            }
            if recipe.name.ends_with(crate::models::UNCOVERED_SUFFIX) {
                let base = all.get(crate::models::base_item_name(&recipe.name)).and_then(|i| i.environment.as_deref());
                let speed = base.and_then(crate::models::uncovered_efficiency).unwrap_or(1.0) * 100.0;
                let wants = base.unwrap_or("its environment");
                reason = format!("{reason}; grown without {wants} at {speed:.0}% speed");
            }
            let busy = (!grower || recipe.crew.is_some()).then(|| {
                (rate * recipe.production_time).min(display_units as f64)
            });
            coin_items.push(PlanStep {
                item_name: Some(crate::models::base_item_name(&recipe.name).to_string()),
                facility: facility.to_string(),
                facility_count: display_units,
                status: PlanStepStatus::Producing,
                reason,
                is_grower: grower,
                cycle_time: Some(recipe.production_time),
                environment: if grower { recipe.environment.clone() } else { None },
                // A roster member's row says how much of its time it really takes, gathering too.
                busy_units: busy,
                crew: recipe.crew,
            });
        }
        if owned > used {
            coin_items.push(PlanStep {
                item_name: None,
                facility: facility.to_string(),
                facility_count: owned - used,
                status: PlanStepStatus::Idle,
                reason: "No further profitable use found".to_string(),
                is_grower: grower,
                cycle_time: None,
                environment: None,
                busy_units: None,
                crew: None,
            });
        }
    }

    // One income stream per item sold, less the seed costs that went into it (see
    // `seed_costs_by_item`).
    let mut stream_map: HashMap<String, PlanProduct> = HashMap::new();
    for (name, &units) in &exact.sold {
        let base_name = crate::models::base_item_name(name);
        if let Some(item) = find_item(name.as_str(), &all) {
            if item.sell_currency == currency {
                let entry = stream_map.entry(base_name.to_string()).or_insert_with(|| PlanProduct {
                    item_name: base_name.to_string(),
                    facility: crate::models::base_facility_name(&item.facility).to_string(),
                    sell_value: item.sell_value,
                    rate_per_second: 0.0,
                    units_per_second: 0.0,
                    lead_time: crate::optimizer::item_lead_time(base_name, &all, 0),
                    total_units: 0.0,
                    total_value: 0.0,
                });
                entry.units_per_second += units;
                entry.rate_per_second += units * item.sell_value;
            }
        }
    }
    let mut income_streams: Vec<PlanProduct> = stream_map.into_values().collect();
    if currency == "coins" {
        let (per_unit, total) = seed_costs_by_item(exact, &all);
        let mut assigned = 0.0;
        for stream in &mut income_streams {
            let cost = stream.units_per_second * per_unit.get(stream.item_name.as_str()).copied().unwrap_or(0.0);
            stream.rate_per_second -= cost;
            assigned += cost;
        }
        // Seeds for anything not sold for coins (a crop only kept for a level-up, say) still come
        // out of the coins; the biggest stream takes them, so the streams add up to the rate.
        let rest = total - assigned;
        if rest > 1e-9 {
            if let Some(biggest) = income_streams.iter_mut().max_by(|a, b| {
                a.rate_per_second.partial_cmp(&b.rate_per_second).unwrap_or(std::cmp::Ordering::Equal)
            }) {
                biggest.rate_per_second -= rest;
            }
        }
    }

    let mut byproduct_rates: Vec<(String, f64, f64)> = Vec::new();
    for (name, &units) in &exact.units {
        let Some(recipe) = all.get(name.as_str()) else { continue };
        if let Some((resource, amount)) = &recipe.byproduct {
            let rate = units as f64 * *amount as f64 / recipe.production_time;
            byproduct_rates.push((resource.clone(), rate, crate::optimizer::item_lead_time(name, &all, 0)));
        }
    }

    // Environment layouts, trimmed to the plots the plan actually uses.
    let mut still_needed: HashMap<(String, String), u32> = HashMap::new();
    for (name, &units) in &exact.units {
        if let Some(recipe) = all.get(name.as_str()) {
            if let Some(environment) = &recipe.environment {
                *still_needed.entry((recipe.facility.clone(), environment.clone())).or_default() += units;
            }
        }
    }
    // Overlapping pairs show as one assignment per zone, all in the same frame so the diagram can
    // draw both buildings. Worked out before the buildings standing on their own, so the plots
    // they cover are taken off what those still have to cover.
    let mut pair_assignments: Vec<EnvironmentAssignment> = Vec::new();
    for pair in &exact.pairs {
        // Only what the plan actually grows: a zone whose plots went unused isn't worth drawing,
        // and a pair with nothing in the zone they share is really two separate buildings.
        let used: [Vec<(String, u32)>; 3] = std::array::from_fn(|zone| {
            let Some(mode) = pair.zone_modes[zone].clone() else { return Vec::new() };
            pair.zone_covers[zone]
                .iter()
                .filter_map(|(facility, covered)| {
                    let left = still_needed.entry((facility.clone(), mode.clone())).or_default();
                    let take = (*covered * pair.count).min(*left);
                    *left -= take;
                    (take > 0).then(|| (facility.clone(), take))
                })
                .collect()
        });
        let holds = |zone: usize| used[zone].iter().map(|(_, n)| n).sum::<u32>() > 0;
        let types: Vec<&str> = {
            let mut names: Vec<&str> = used.iter().flatten().map(|(f, _)| f.as_str()).collect();
            names.sort_unstable();
            names.dedup();
            names
        };
        let counts: [Vec<u32>; 3] = std::array::from_fn(|zone| {
            types
                .iter()
                .map(|facility| used[zone].iter().find(|(f, _)| f == facility).map_or(0, |(_, n)| *n))
                .collect()
        });
        let sizes = PairSizes::of(&pair.buildings.0, &pair.buildings.1);
        // A plain arrangement of the same plots, for when the tidy one can't be worked out.
        let plain = || {
            crate::coverage::pair_layout_for(sizes, &types, pair.offset, &counts).unwrap_or_default()
        };
        // Standing two buildings a measured distance apart is fiddly, and it only buys anything
        // while all three zones are growing something: with one of them empty the plan wants two
        // temperatures, which two buildings give wherever they stand. So the pair is shown as
        // separate buildings, each set to a zone that is in use, as long as each can be set to
        // the mode it is being given (the shared zone's mode is one of theirs for every pair the
        // plan can build; if some later building breaks that, the pair stands as it is).
        let zones_used: Vec<usize> = (0..3).filter(|&zone| holds(zone)).collect();
        let supports = |building: &String, mode: &String| {
            ENVIRONMENT_BUILDINGS
                .iter()
                .find(|(name, _)| name == building)
                .is_some_and(|(_, modes)| modes.contains(&mode.as_str()))
        };
        let apart: Option<Vec<(usize, &String, String)>> = (zones_used.len() < 3)
            .then(|| {
                let wanted: Vec<(usize, String)> = zones_used
                    .iter()
                    .filter_map(|&zone| pair.zone_modes[zone].clone().map(|mode| (zone, mode)))
                    .collect();
                let buildings = [&pair.buildings.0, &pair.buildings.1];
                // At most two zones are in use, so either order of the two buildings will do.
                [[0, 1], [1, 0]].into_iter().find_map(|order| {
                    wanted
                        .iter()
                        .enumerate()
                        .map(|(i, (zone, mode))| {
                            let building = buildings[order[i]];
                            supports(building, mode).then(|| (*zone, building, mode.clone()))
                        })
                        .collect::<Option<Vec<_>>>()
                })
            })
            .flatten();
        if let Some(apart) = apart {
            for (zone, building, mode) in apart {
                let layout = crate::coverage::tidy_layout(building_size(building), &used[zone])
                    .unwrap_or_else(|| plain()[zone].clone())
                    .into_iter()
                    .map(|p| FacilityPlacement { facility: p.facility, x: p.x, y: p.y, size: p.size })
                    .collect::<Vec<_>>();
                pair_assignments.push(EnvironmentAssignment {
                    building: building.clone(),
                    mode,
                    units: pair.count,
                    covered: used[zone].clone(),
                    layouts: vec![layout; pair.count as usize],
                    partner: None,
                    zone: None,
                    pair_modes: None,
                });
            }
            continue;
        }
        let layouts: [Vec<crate::coverage::Placement>; 3] =
            crate::coverage::tidy_pair_layout(sizes, &types, pair.offset, &counts).unwrap_or_else(plain);
        for zone in 0..3 {
            let (Some(mode), true) = (pair.zone_modes[zone].clone(), holds(zone)) else { continue };
            let layout: Vec<FacilityPlacement> = layouts[zone]
                .iter()
                .map(|p| FacilityPlacement { facility: p.facility.clone(), x: p.x, y: p.y, size: p.size })
                .collect();
            pair_assignments.push(EnvironmentAssignment {
                building: pair.buildings.0.clone(),
                mode,
                units: pair.count,
                covered: used[zone].clone(),
                layouts: vec![layout; pair.count as usize],
                partner: Some((pair.buildings.1.clone(), pair.offset.dx, pair.offset.dy)),
                zone: Some(zone as u8),
                pair_modes: Some((pair.modes.0.clone(), pair.modes.1.clone())),
            });
        }
    }

    // Reserve plots exactly as before, preserving priority between different devices.
    // Repartition only the plots already reserved for identical devices in the same mode.
    type Plot = crate::coverage::Placement;
    let mut standalone: Vec<(String, String, Vec<Vec<Plot>>)> = Vec::new();
    for env in &exact.environment {
        let center = building_size(&env.building) / 2.0;
        let distance = |p: &Plot| {
            let (dx, dy) = (p.x + p.size / 2.0 - center, p.y + p.size / 2.0 - center);
            dx * dx + dy * dy
        };
        let mut nearest_first = env.option.layout.clone();
        nearest_first.sort_by(|a, b| distance(a).total_cmp(&distance(b)));
        let index = standalone.iter().position(|(building, mode, _)| *building == env.building && *mode == env.mode)
            .unwrap_or_else(|| {
                standalone.push((env.building.clone(), env.mode.clone(), Vec::new()));
                standalone.len() - 1
            });
        for _ in 0..env.count {
            let layout = nearest_first.iter().filter(|placement| {
                let need = still_needed.entry((placement.facility.clone(), env.mode.clone())).or_default();
                if *need == 0 {
                    return false;
                }
                *need -= 1;
                true
            }).cloned().collect();
            standalone[index].2.push(layout);
        }
    }
    let environment_assignments = standalone.into_iter()
        .filter_map(|(building, mode, raw)| {
            let covered = plot_counts(raw.iter().flatten());
            if covered.is_empty() {
                return None;
            }
            let units = raw.len() as u32;
            let layouts = arrange_standalone(building_size(&building), raw).into_iter()
                .map(|layout| layout.into_iter()
                    .map(|p| FacilityPlacement { facility: p.facility, x: p.x, y: p.y, size: p.size })
                    .collect())
                .collect();
            Some(EnvironmentAssignment { building, mode, units, covered, layouts, partner: None, zone: None, pair_modes: None })
        })
        .chain(pair_assignments)
        .collect();

    crate::models::ProductionPlan {
        currency: currency.to_string(),
        rate_per_second: exact.rate_per_second,
        income_streams,
        coin_items,
        byproduct_rates,
        environment_assignments,
        candidates_evaluated: exact.recipe_rates.len() as u32,
        trial_solves: exact.nodes,
    }
}

fn plot_counts<'a>(plots: impl Iterator<Item = &'a crate::coverage::Placement>) -> Vec<(String, u32)> {
    let mut counts = BTreeMap::new();
    for plot in plots {
        *counts.entry(plot.facility.clone()).or_insert(0) += 1;
    }
    counts.into_iter().collect()
}

fn arrange_standalone(building: f64, raw: Vec<Vec<crate::coverage::Placement>>) -> Vec<Vec<crate::coverage::Placement>> {
    arrange_or_retain(raw, |counts| crate::coverage::tidy_layout(building, counts))
}

fn arrange_or_retain(
    raw: Vec<Vec<crate::coverage::Placement>>,
    tidy: impl Fn(&[(String, u32)]) -> Option<Vec<crate::coverage::Placement>>,
) -> Vec<Vec<crate::coverage::Placement>> {
    if raw.len() > 1 {
        let mut plots: Vec<_> = raw.iter().flatten().collect();
        plots.sort_by(|a, b| b.size.total_cmp(&a.size).then(a.facility.cmp(&b.facility)));
        let mut bins: Vec<Vec<&crate::coverage::Placement>> = vec![Vec::new(); raw.len()];
        let mut areas = vec![0.0f64; raw.len()];
        for plot in plots {
            let index = (0..bins.len()).min_by(|&i, &j| {
                let same = |index: usize| bins[index].iter().filter(|p| p.facility == plot.facility).count();
                areas[i].total_cmp(&areas[j]).then_with(|| same(i).cmp(&same(j)))
                    .then_with(|| bins[i].len().cmp(&bins[j].len())).then(i.cmp(&j))
            }).unwrap();
            bins[index].push(plot);
            areas[index] += plot.size * plot.size;
        }
        // Accept the balanced split only if every bin fits. Otherwise retain the quotas
        // and (if needed) the original valid geometry from the production packing.
        if let Some(layouts) = bins.into_iter().map(|bin| tidy(&plot_counts(bin.into_iter()))).collect::<Option<_>>() {
            return layouts;
        }
    }
    raw.into_iter().map(|layout| tidy(&plot_counts(layout.iter())).unwrap_or(layout)).collect()
}

#[cfg(test)]
mod standalone_layout_tests {
    use super::*;

    #[test]
    fn balances_selected_devices_without_changing_their_number_or_coverage() {
        let tidy = |f, w| crate::coverage::tidy_layout(1.0, &[("Farmland".into(), f), ("Woodland".into(), w)]).unwrap();
        let raw = vec![tidy(26, 5), tidy(14, 3)];
        let balanced = arrange_standalone(1.0, raw);
        assert_eq!(balanced.len(), 2);
        for layout in &balanced {
            assert_eq!(plot_counts(layout.iter()), vec![("Farmland".into(), 20), ("Woodland".into(), 4)]);
        }
    }

    #[test]
    fn failed_repacking_keeps_original_valid_layouts() {
        let dense = crate::coverage::tidy_layout(1.0, &[("Farmland".into(), 6)]).unwrap();
        let raw = vec![dense, Vec::new()];
        let fallback = arrange_or_retain(raw.clone(), |_| None);
        assert_eq!(fallback, raw);
    }
}
