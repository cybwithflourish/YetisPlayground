// SPDX-License-Identifier: GPL-3.0-only

/**
 * Source files for the hands-on guides in tutorials.ts. Every start file and every solution is compiled
 * and its #[test] functions run by scripts/check-guides.ts against the framework yp. bundles
 * (see COMPATIBLE_FRAMEWORK_REV in framework.ts).
 */

export const capSource = `module capability::vault;

use sui::balance::{Self, Balance};
use sui::coin::Coin;
use sui::sui::SUI;

/// Whoever holds this object is the admin. No address list needed.
public struct AdminCap has key, store {
    id: UID,
}

public struct Vault has key {
    id: UID,
    funds: Balance<SUI>,
}

const ENotEnough: u64 = 0;

fun init(ctx: &mut TxContext) {
    transfer::transfer(AdminCap { id: object::new(ctx) }, ctx.sender());
    transfer::share_object(Vault { id: object::new(ctx), funds: balance::zero() });
}

/// Open to everyone.
public fun deposit(vault: &mut Vault, payment: Coin<SUI>) {
    vault.funds.join(payment.into_balance());
}

/// The &AdminCap argument is the access check: without the cap, this cannot be called.
public fun withdraw(_: &AdminCap, vault: &mut Vault, amount: u64, ctx: &mut TxContext): Coin<SUI> {
    assert!(vault.funds.value() >= amount, ENotEnough);
    vault.funds.split(amount).into_coin(ctx)
}

public fun balance(vault: &Vault): u64 {
    vault.funds.value()
}

#[test]
fun deposit_then_withdraw() {
    use sui::coin;
    let mut ctx = tx_context::dummy();
    let cap = AdminCap { id: object::new(&mut ctx) };
    let mut vault = Vault { id: object::new(&mut ctx), funds: balance::zero() };
    vault.deposit(coin::mint_for_testing<SUI>(10, &mut ctx));
    let out = withdraw(&cap, &mut vault, 4, &mut ctx);
    assert!(out.value() == 4 && vault.balance() == 6);
    std::unit_test::destroy(out);
    std::unit_test::destroy(vault);
    std::unit_test::destroy(cap);
}
`;

export const capSolution = `module capability::vault;

use sui::balance::{Self, Balance};
use sui::coin::Coin;
use sui::sui::SUI;

/// Whoever holds this object is the admin. No address list needed.
public struct AdminCap has key, store {
    id: UID,
}

public struct Vault has key {
    id: UID,
    funds: Balance<SUI>,
}

const ENotEnough: u64 = 0;

fun init(ctx: &mut TxContext) {
    transfer::transfer(AdminCap { id: object::new(ctx) }, ctx.sender());
    transfer::share_object(Vault { id: object::new(ctx), funds: balance::zero() });
}

/// Open to everyone.
public fun deposit(vault: &mut Vault, payment: Coin<SUI>) {
    vault.funds.join(payment.into_balance());
}

/// The &AdminCap argument is the access check: without the cap, this cannot be called.
public fun withdraw(_: &AdminCap, vault: &mut Vault, amount: u64, ctx: &mut TxContext): Coin<SUI> {
    assert!(vault.funds.value() >= amount, ENotEnough);
    vault.funds.split(amount).into_coin(ctx)
}

/// Mints a second admin cap. Only an existing admin can do it, so power is delegated, not taken.
public fun add_admin(_: &AdminCap, recipient: address, ctx: &mut TxContext) {
    transfer::transfer(AdminCap { id: object::new(ctx) }, recipient);
}

public fun balance(vault: &Vault): u64 {
    vault.funds.value()
}

#[test]
fun deposit_then_withdraw() {
    use sui::coin;
    let mut ctx = tx_context::dummy();
    let cap = AdminCap { id: object::new(&mut ctx) };
    let mut vault = Vault { id: object::new(&mut ctx), funds: balance::zero() };
    vault.deposit(coin::mint_for_testing<SUI>(10, &mut ctx));
    let out = withdraw(&cap, &mut vault, 4, &mut ctx);
    assert!(out.value() == 4 && vault.balance() == 6);
    std::unit_test::destroy(out);
    std::unit_test::destroy(vault);
    std::unit_test::destroy(cap);
}

#[test]
fun admins_can_delegate() {
    use sui::test_scenario;
    let (admin, helper) = (@0xA, @0xB);
    let mut scenario = test_scenario::begin(admin);
    init(scenario.ctx());
    scenario.next_tx(admin);
    let cap = scenario.take_from_sender<AdminCap>();
    add_admin(&cap, helper, scenario.ctx());
    scenario.return_to_sender(cap);
    scenario.next_tx(helper);
    assert!(scenario.has_most_recent_for_sender<AdminCap>());
    scenario.end();
}
`;

export const clockSource = `module time_lab::game;

use std::string::String;
use sui::clock::Clock;
use sui::random::{Random, RandomGenerator};

/// A message that cannot be opened before \`unlock_ms\`.
public struct TimeCapsule has key, store {
    id: UID,
    unlock_ms: u64,
    message: String,
}

public struct Roll has key, store {
    id: UID,
    value: u8,
}

const ETooEarly: u64 = 0;

/// Clock is the shared object at 0x6. Its time is set by consensus, once per checkpoint.
public fun lock(message: String, delay_ms: u64, clock: &Clock, ctx: &mut TxContext): TimeCapsule {
    TimeCapsule { id: object::new(ctx), unlock_ms: clock.timestamp_ms() + delay_ms, message }
}

public fun open(capsule: TimeCapsule, clock: &Clock): String {
    assert!(clock.timestamp_ms() >= capsule.unlock_ms, ETooEarly);
    let TimeCapsule { id, unlock_ms: _, message } = capsule;
    id.delete();
    message
}

/// Random is the shared object at 0x8. Keep functions that use it \`entry\` and not \`public\`,
/// so no other contract can call them and abort on results it does not like.
entry fun roll(r: &Random, ctx: &mut TxContext) {
    let mut generator = r.new_generator(ctx);
    let value = dice(&mut generator);
    transfer::public_transfer(Roll { id: object::new(ctx), value }, ctx.sender());
}

fun dice(generator: &mut RandomGenerator): u8 {
    generator.generate_u8_in_range(1, 6)
}

#[test]
fun capsule_opens_after_delay() {
    let mut ctx = tx_context::dummy();
    let mut clock = sui::clock::create_for_testing(&mut ctx);
    clock.set_for_testing(1_000);
    let capsule = lock(b"gm".to_string(), 500, &clock, &mut ctx);
    clock.increment_for_testing(500);
    assert!(open(capsule, &clock) == b"gm".to_string());
    clock.destroy_for_testing();
}

#[test]
#[expected_failure(abort_code = ETooEarly)]
fun capsule_stays_closed_early() {
    let mut ctx = tx_context::dummy();
    let clock = sui::clock::create_for_testing(&mut ctx);
    let capsule = lock(b"gm".to_string(), 500, &clock, &mut ctx);
    open(capsule, &clock);
    abort 99
}

#[test]
fun dice_stays_in_range() {
    let mut generator = sui::random::new_generator_for_testing();
    let mut i = 0;
    while (i < 50) {
        let value = dice(&mut generator);
        assert!(value >= 1 && value <= 6);
        i = i + 1;
    };
}
`;

export const clockSolution = `module time_lab::game;

use std::string::String;
use sui::clock::Clock;
use sui::random::{Random, RandomGenerator};

/// A message that cannot be opened before \`unlock_ms\`.
public struct TimeCapsule has key, store {
    id: UID,
    unlock_ms: u64,
    message: String,
}

public struct Roll has key, store {
    id: UID,
    value: u8,
}

const ETooEarly: u64 = 0;

/// Clock is the shared object at 0x6. Its time is set by consensus, once per checkpoint.
public fun lock(message: String, delay_ms: u64, clock: &Clock, ctx: &mut TxContext): TimeCapsule {
    TimeCapsule { id: object::new(ctx), unlock_ms: clock.timestamp_ms() + delay_ms, message }
}

public fun open(capsule: TimeCapsule, clock: &Clock): String {
    assert!(clock.timestamp_ms() >= capsule.unlock_ms, ETooEarly);
    let TimeCapsule { id, unlock_ms: _, message } = capsule;
    id.delete();
    message
}

/// Random is the shared object at 0x8. Keep functions that use it \`entry\` and not \`public\`,
/// so no other contract can call them and abort on results it does not like.
entry fun roll(r: &Random, ctx: &mut TxContext) {
    let mut generator = r.new_generator(ctx);
    let value = dice(&mut generator);
    transfer::public_transfer(Roll { id: object::new(ctx), value }, ctx.sender());
}

fun dice(generator: &mut RandomGenerator): u8 {
    generator.generate_u8_in_range(1, 6)
}

/// Picks one player, using the same on-chain randomness.
fun pick_winner(generator: &mut RandomGenerator, players: vector<address>): address {
    let index = generator.generate_u64_in_range(0, players.length() - 1);
    players[index]
}

/// Picks one address from a list. Entry only, like roll.
entry fun raffle(r: &Random, players: vector<address>, ctx: &mut TxContext) {
    let mut generator = r.new_generator(ctx);
    let winner = pick_winner(&mut generator, players);
    sui::event::emit(Winner { winner });
}

public struct Winner has copy, drop {
    winner: address,
}

#[test]
fun winner_is_a_player() {
    let mut generator = sui::random::new_generator_for_testing();
    let players = vector[@0xA, @0xB, @0xC];
    let winner = pick_winner(&mut generator, players);
    assert!(players.contains(&winner));
}

#[test]
fun capsule_opens_after_delay() {
    let mut ctx = tx_context::dummy();
    let mut clock = sui::clock::create_for_testing(&mut ctx);
    clock.set_for_testing(1_000);
    let capsule = lock(b"gm".to_string(), 500, &clock, &mut ctx);
    clock.increment_for_testing(500);
    assert!(open(capsule, &clock) == b"gm".to_string());
    clock.destroy_for_testing();
}

#[test]
#[expected_failure(abort_code = ETooEarly)]
fun capsule_stays_closed_early() {
    let mut ctx = tx_context::dummy();
    let clock = sui::clock::create_for_testing(&mut ctx);
    let capsule = lock(b"gm".to_string(), 500, &clock, &mut ctx);
    open(capsule, &clock);
    abort 99
}

#[test]
fun dice_stays_in_range() {
    let mut generator = sui::random::new_generator_for_testing();
    let mut i = 0;
    while (i < 50) {
        let value = dice(&mut generator);
        assert!(value >= 1 && value <= 6);
        i = i + 1;
    };
}
`;

export const counterSource = `module shared_counter::counter;

public struct Counter has key {
    id: UID,
    owner: address,
    value: u64,
}

const ENotOwner: u64 = 0;

/// share_object hands the Counter to the network: anyone can pass it to a transaction.
public fun create(ctx: &mut TxContext) {
    transfer::share_object(Counter { id: object::new(ctx), owner: ctx.sender(), value: 0 })
}

public fun increment(counter: &mut Counter) {
    counter.value = counter.value + 1;
}

/// Shared does not mean unguarded: only the creator can reset.
public fun reset(counter: &mut Counter, ctx: &TxContext) {
    assert!(counter.owner == ctx.sender(), ENotOwner);
    counter.value = 0;
}

public fun value(counter: &Counter): u64 {
    counter.value
}

#[test_only]
use sui::test_scenario;

#[test]
fun anyone_can_increment() {
    let (owner, visitor) = (@0xA, @0xB);
    let mut scenario = test_scenario::begin(owner);
    create(scenario.ctx());
    scenario.next_tx(visitor);
    let mut counter = scenario.take_shared<Counter>();
    counter.increment();
    counter.increment();
    assert!(counter.value() == 2);
    test_scenario::return_shared(counter);
    scenario.end();
}

#[test]
#[expected_failure(abort_code = ENotOwner)]
fun only_owner_resets() {
    let (owner, visitor) = (@0xA, @0xB);
    let mut scenario = test_scenario::begin(owner);
    create(scenario.ctx());
    scenario.next_tx(visitor);
    let mut counter = scenario.take_shared<Counter>();
    counter.reset(scenario.ctx());
    test_scenario::return_shared(counter);
    scenario.end();
}
`;

export const counterSolution = `module shared_counter::counter;

public struct Counter has key {
    id: UID,
    owner: address,
    value: u64,
}

const ENotOwner: u64 = 0;

/// share_object hands the Counter to the network: anyone can pass it to a transaction.
public fun create(ctx: &mut TxContext) {
    transfer::share_object(Counter { id: object::new(ctx), owner: ctx.sender(), value: 0 })
}

public fun increment(counter: &mut Counter) {
    counter.value = counter.value + 1;
}

/// Shared does not mean unguarded: only the creator can reset.
public fun reset(counter: &mut Counter, ctx: &TxContext) {
    assert!(counter.owner == ctx.sender(), ENotOwner);
    counter.value = 0;
}

/// Adds any amount in one call.
public fun add(counter: &mut Counter, amount: u64) {
    counter.value = counter.value + amount;
}

public fun value(counter: &Counter): u64 {
    counter.value
}

#[test_only]
use sui::test_scenario;

#[test]
fun anyone_can_increment() {
    let (owner, visitor) = (@0xA, @0xB);
    let mut scenario = test_scenario::begin(owner);
    create(scenario.ctx());
    scenario.next_tx(visitor);
    let mut counter = scenario.take_shared<Counter>();
    counter.increment();
    counter.increment();
    assert!(counter.value() == 2);
    test_scenario::return_shared(counter);
    scenario.end();
}

#[test]
fun add_adds_the_amount() {
    let mut scenario = test_scenario::begin(@0xA);
    create(scenario.ctx());
    scenario.next_tx(@0xA);
    let mut counter = scenario.take_shared<Counter>();
    counter.add(5);
    assert!(counter.value() == 5);
    test_scenario::return_shared(counter);
    scenario.end();
}

#[test]
#[expected_failure(abort_code = ENotOwner)]
fun only_owner_resets() {
    let (owner, visitor) = (@0xA, @0xB);
    let mut scenario = test_scenario::begin(owner);
    create(scenario.ctx());
    scenario.next_tx(visitor);
    let mut counter = scenario.take_shared<Counter>();
    counter.reset(scenario.ctx());
    test_scenario::return_shared(counter);
    scenario.end();
}
`;

export const customCoinSource = `module playground_coin::myc;

use sui::coin::TreasuryCap;
use sui::coin_registry;

/// The one-time witness: same name as the module, uppercase, only \`drop\`.
public struct MYC has drop {}

fun init(witness: MYC, ctx: &mut TxContext) {
    // Registers MYC in the Coin Registry (0xc) and returns the mint authority.
    let (builder, treasury) = coin_registry::new_currency_with_otw(
        witness,
        9,
        b"MYC".to_string(),
        b"Playground Coin".to_string(),
        b"A coin minted from Yeti's Playground".to_string(),
        b"".to_string(),
        ctx,
    );
    // finalize hands back the MetadataCap, which can update name, description and icon later.
    let metadata_cap = builder.finalize(ctx);
    transfer::public_transfer(metadata_cap, ctx.sender());
    transfer::public_transfer(treasury, ctx.sender());
}

public fun mint(cap: &mut TreasuryCap<MYC>, amount: u64, recipient: address, ctx: &mut TxContext) {
    cap.mint_and_transfer(amount, recipient, ctx);
}

#[test]
fun mint_tracks_supply() {
    let mut ctx = tx_context::dummy();
    let mut cap = sui::coin::create_treasury_cap_for_testing<MYC>(&mut ctx);
    let coin = cap.mint(1_000, &mut ctx);
    assert!(coin.value() == 1_000);
    assert!(cap.total_supply() == 1_000);
    std::unit_test::destroy(coin);
    std::unit_test::destroy(cap);
}
`;

export const customCoinSolution = `module playground_coin::myc;

use sui::coin::{Coin, TreasuryCap};
use sui::coin_registry;

/// The one-time witness: same name as the module, uppercase, only \`drop\`.
public struct MYC has drop {}

fun init(witness: MYC, ctx: &mut TxContext) {
    // Registers MYC in the Coin Registry (0xc) and returns the mint authority.
    let (builder, treasury) = coin_registry::new_currency_with_otw(
        witness,
        9,
        b"MYC".to_string(),
        b"Playground Coin".to_string(),
        b"A coin minted from Yeti's Playground".to_string(),
        b"".to_string(),
        ctx,
    );
    // finalize hands back the MetadataCap, which can update name, description and icon later.
    let metadata_cap = builder.finalize(ctx);
    transfer::public_transfer(metadata_cap, ctx.sender());
    transfer::public_transfer(treasury, ctx.sender());
}

public fun mint(cap: &mut TreasuryCap<MYC>, amount: u64, recipient: address, ctx: &mut TxContext) {
    cap.mint_and_transfer(amount, recipient, ctx);
}

/// Burning destroys coins and lowers the total supply.
public fun burn(cap: &mut TreasuryCap<MYC>, coin: Coin<MYC>): u64 {
    cap.burn(coin)
}

#[test]
fun burn_lowers_supply() {
    let mut ctx = tx_context::dummy();
    let mut cap = sui::coin::create_treasury_cap_for_testing<MYC>(&mut ctx);
    let coin = cap.mint(500, &mut ctx);
    assert!(burn(&mut cap, coin) == 500);
    assert!(cap.total_supply() == 0);
    std::unit_test::destroy(cap);
}

#[test]
fun mint_tracks_supply() {
    let mut ctx = tx_context::dummy();
    let mut cap = sui::coin::create_treasury_cap_for_testing<MYC>(&mut ctx);
    let coin = cap.mint(1_000, &mut ctx);
    assert!(coin.value() == 1_000);
    assert!(cap.total_supply() == 1_000);
    std::unit_test::destroy(coin);
    std::unit_test::destroy(cap);
}
`;

export const displaySource = `module display_lab::hero;

use std::string::String;
use sui::display;
use sui::package;

/// One-time witness. Claiming a Publisher with it proves you published this package.
public struct HERO has drop {}

public struct Hero has key, store {
    id: UID,
    name: String,
    image_url: String,
    power: u64,
}

fun init(otw: HERO, ctx: &mut TxContext) {
    let publisher = package::claim(otw, ctx);
    let keys = vector[
        b"name".to_string(),
        b"image_url".to_string(),
        b"description".to_string(),
        b"project_url".to_string(),
    ];
    // {field} placeholders are filled from each Hero's own fields by wallets and explorers.
    let values = vector[
        b"{name}".to_string(),
        b"{image_url}".to_string(),
        b"A hero with power {power}".to_string(),
        b"https://yp.cybwithflourish.tech".to_string(),
    ];
    let mut hero_display = display::new_with_fields<Hero>(&publisher, keys, values, ctx);
    // Nothing is shown until a version is committed. update_version emits the event indexers read.
    hero_display.update_version();
    transfer::public_transfer(publisher, ctx.sender());
    transfer::public_transfer(hero_display, ctx.sender());
}

public fun mint(name: String, image_url: String, power: u64, ctx: &mut TxContext): Hero {
    Hero { id: object::new(ctx), name, image_url, power }
}

public fun power(hero: &Hero): u64 { hero.power }

#[test]
fun init_creates_publisher_and_display() {
    use sui::test_scenario;
    let admin = @0xA;
    let mut scenario = test_scenario::begin(admin);
    init(HERO {}, scenario.ctx());
    scenario.next_tx(admin);
    let hero_display = scenario.take_from_sender<display::Display<Hero>>();
    assert!(hero_display.version() == 1);
    assert!(hero_display.fields().length() == 4);
    scenario.return_to_sender(hero_display);
    let publisher = scenario.take_from_sender<package::Publisher>();
    assert!(publisher.from_module<Hero>());
    scenario.return_to_sender(publisher);
    scenario.end();
}
`;

export const displaySolution = `module display_lab::hero;

use std::string::String;
use sui::display;
use sui::package;

/// One-time witness. Claiming a Publisher with it proves you published this package.
public struct HERO has drop {}

public struct Hero has key, store {
    id: UID,
    name: String,
    image_url: String,
    power: u64,
}

fun init(otw: HERO, ctx: &mut TxContext) {
    let publisher = package::claim(otw, ctx);
    let keys = vector[
        b"name".to_string(),
        b"image_url".to_string(),
        b"description".to_string(),
        b"project_url".to_string(),
    ];
    // {field} placeholders are filled from each Hero's own fields by wallets and explorers.
    let values = vector[
        b"{name}".to_string(),
        b"{image_url}".to_string(),
        b"A hero with power {power}".to_string(),
        b"https://yp.cybwithflourish.tech".to_string(),
    ];
    let mut hero_display = display::new_with_fields<Hero>(&publisher, keys, values, ctx);
    // Nothing is shown until a version is committed. update_version emits the event indexers read.
    hero_display.update_version();
    transfer::public_transfer(publisher, ctx.sender());
    transfer::public_transfer(hero_display, ctx.sender());
}

public fun mint(name: String, image_url: String, power: u64, ctx: &mut TxContext): Hero {
    Hero { id: object::new(ctx), name, image_url, power }
}

public fun power(hero: &Hero): u64 { hero.power }

/// Adds a new template key and commits it as the next version. Needs the Display object you own.
public fun add_link(hero_display: &mut display::Display<Hero>) {
    hero_display.add(b"link".to_string(), b"https://yp.cybwithflourish.tech/hero/{id}".to_string());
    hero_display.update_version();
}

#[test]
fun init_creates_publisher_and_display() {
    use sui::test_scenario;
    let admin = @0xA;
    let mut scenario = test_scenario::begin(admin);
    init(HERO {}, scenario.ctx());
    scenario.next_tx(admin);
    let mut hero_display = scenario.take_from_sender<display::Display<Hero>>();
    assert!(hero_display.version() == 1);
    assert!(hero_display.fields().length() == 4);
    add_link(&mut hero_display);
    assert!(hero_display.version() == 2);
    assert!(hero_display.fields().length() == 5);
    scenario.return_to_sender(hero_display);
    let publisher = scenario.take_from_sender<package::Publisher>();
    assert!(publisher.from_module<Hero>());
    scenario.return_to_sender(publisher);
    scenario.end();
}
`;

export const dynamicSource = `module dynamic_lab::profile;

use std::string::String;
use sui::dynamic_field as df;
use sui::dynamic_object_field as dof;

public struct Profile has key {
    id: UID,
    name: String,
}

/// An object that can live inside a Profile and still be found by its id.
public struct Badge has key, store {
    id: UID,
    label: String,
}

/// A typed key: no field of another module can collide with it.
public struct ScoreKey has copy, drop, store {}

public fun create(name: String, ctx: &mut TxContext) {
    transfer::transfer(Profile { id: object::new(ctx), name }, ctx.sender());
}

/// Dynamic field: any \`store\` value, added after the object exists.
public fun set_score(profile: &mut Profile, score: u64) {
    if (df::exists(&profile.id, ScoreKey {})) {
        *df::borrow_mut(&mut profile.id, ScoreKey {}) = score;
    } else {
        df::add(&mut profile.id, ScoreKey {}, score);
    }
}

public fun score(profile: &Profile): u64 {
    if (df::exists(&profile.id, ScoreKey {})) *df::borrow(&profile.id, ScoreKey {}) else 0
}

/// Dynamic object field: the Badge keeps its id, so explorers and indexers still see it.
public fun attach(profile: &mut Profile, badge: Badge) {
    let label = badge.label;
    dof::add(&mut profile.id, label, badge);
}

public fun detach(profile: &mut Profile, label: String): Badge {
    dof::remove(&mut profile.id, label)
}

public fun new_badge(label: String, ctx: &mut TxContext): Badge {
    Badge { id: object::new(ctx), label }
}

public fun has_badge(profile: &Profile, label: String): bool {
    dof::exists(&profile.id, label)
}

#[test]
fun fields_come_and_go() {
    let mut ctx = tx_context::dummy();
    let mut profile = Profile { id: object::new(&mut ctx), name: b"yeti".to_string() };
    assert!(profile.score() == 0);
    profile.set_score(7);
    profile.set_score(9);
    assert!(profile.score() == 9);

    profile.attach(new_badge(b"builder".to_string(), &mut ctx));
    assert!(profile.has_badge(b"builder".to_string()));
    let badge = profile.detach(b"builder".to_string());
    assert!(!profile.has_badge(b"builder".to_string()));

    std::unit_test::destroy(badge);
    std::unit_test::destroy(profile);
}
`;

export const dynamicSolution = `module dynamic_lab::profile;

use std::string::String;
use sui::dynamic_field as df;
use sui::dynamic_object_field as dof;

public struct Profile has key {
    id: UID,
    name: String,
}

/// An object that can live inside a Profile and still be found by its id.
public struct Badge has key, store {
    id: UID,
    label: String,
}

/// A typed key: no field of another module can collide with it.
public struct ScoreKey has copy, drop, store {}

public fun create(name: String, ctx: &mut TxContext) {
    transfer::transfer(Profile { id: object::new(ctx), name }, ctx.sender());
}

/// Dynamic field: any \`store\` value, added after the object exists.
public fun set_score(profile: &mut Profile, score: u64) {
    if (df::exists(&profile.id, ScoreKey {})) {
        *df::borrow_mut(&mut profile.id, ScoreKey {}) = score;
    } else {
        df::add(&mut profile.id, ScoreKey {}, score);
    }
}

public fun score(profile: &Profile): u64 {
    if (df::exists(&profile.id, ScoreKey {})) *df::borrow(&profile.id, ScoreKey {}) else 0
}

/// Dynamic object field: the Badge keeps its id, so explorers and indexers still see it.
public fun attach(profile: &mut Profile, badge: Badge) {
    let label = badge.label;
    dof::add(&mut profile.id, label, badge);
}

public fun detach(profile: &mut Profile, label: String): Badge {
    dof::remove(&mut profile.id, label)
}

public fun new_badge(label: String, ctx: &mut TxContext): Badge {
    Badge { id: object::new(ctx), label }
}

public fun has_badge(profile: &Profile, label: String): bool {
    dof::exists(&profile.id, label)
}

/// Removes the score field and returns the old value. Removing frees its storage (and refunds rebate).
public fun clear_score(profile: &mut Profile): u64 {
    if (df::exists(&profile.id, ScoreKey {})) df::remove(&mut profile.id, ScoreKey {}) else 0
}

#[test]
fun clear_score_removes_the_field() {
    let mut ctx = tx_context::dummy();
    let mut profile = Profile { id: object::new(&mut ctx), name: b"yeti".to_string() };
    profile.set_score(3);
    assert!(profile.clear_score() == 3);
    assert!(profile.score() == 0);
    std::unit_test::destroy(profile);
}

#[test]
fun fields_come_and_go() {
    let mut ctx = tx_context::dummy();
    let mut profile = Profile { id: object::new(&mut ctx), name: b"yeti".to_string() };
    assert!(profile.score() == 0);
    profile.set_score(7);
    profile.set_score(9);
    assert!(profile.score() == 9);

    profile.attach(new_badge(b"builder".to_string(), &mut ctx));
    assert!(profile.has_badge(b"builder".to_string()));
    let badge = profile.detach(b"builder".to_string());
    assert!(!profile.has_badge(b"builder".to_string()));

    std::unit_test::destroy(badge);
    std::unit_test::destroy(profile);
}
`;

export const flashSource = `module flash_lender::pool;

use sui::balance::Balance;
use sui::coin::Coin;

/// A shared pool anyone can borrow from, within one transaction.
public struct Pool<phantom T> has key {
    id: UID,
    funds: Balance<T>,
    fee_bps: u64,
}

/// The hot potato. No abilities: it cannot be stored, copied or dropped,
/// so the transaction only succeeds if \`repay\` consumes it.
public struct Receipt<phantom T> {
    pool_id: ID,
    amount: u64,
    fee: u64,
}

const EWrongPool: u64 = 0;
const ENotEnough: u64 = 1;
const EPoolTooSmall: u64 = 2;

public fun create<T>(initial: Coin<T>, fee_bps: u64, ctx: &mut TxContext) {
    transfer::share_object(Pool { id: object::new(ctx), funds: initial.into_balance(), fee_bps });
}

public fun borrow<T>(pool: &mut Pool<T>, amount: u64, ctx: &mut TxContext): (Coin<T>, Receipt<T>) {
    assert!(pool.funds.value() >= amount, EPoolTooSmall);
    let fee = amount * pool.fee_bps / 10_000;
    let loan = pool.funds.split(amount).into_coin(ctx);
    (loan, Receipt { pool_id: object::id(pool), amount, fee })
}

public fun repay<T>(pool: &mut Pool<T>, payment: Coin<T>, receipt: Receipt<T>) {
    let Receipt { pool_id, amount, fee } = receipt;
    assert!(object::id(pool) == pool_id, EWrongPool);
    assert!(payment.value() >= amount + fee, ENotEnough);
    pool.funds.join(payment.into_balance());
}

public fun fee<T>(receipt: &Receipt<T>): u64 { receipt.fee }

public fun available<T>(pool: &Pool<T>): u64 { pool.funds.value() }

#[test_only]
use sui::sui::SUI;

#[test]
fun borrow_and_repay_with_fee() {
    use sui::coin;
    let mut ctx = tx_context::dummy();
    let mut pool = Pool<SUI> { id: object::new(&mut ctx), funds: coin::mint_for_testing<SUI>(1_000, &mut ctx).into_balance(), fee_bps: 100 };
    let (mut loan, receipt) = pool.borrow(500, &mut ctx);
    assert!(receipt.fee() == 5);
    // Use the loan here (an arbitrage, a liquidation). Then pay it back plus the fee.
    loan.join(coin::mint_for_testing<SUI>(5, &mut ctx));
    pool.repay(loan, receipt);
    assert!(pool.available() == 1_005);
    std::unit_test::destroy(pool);
}

#[test]
#[expected_failure(abort_code = ENotEnough)]
fun short_repayment_aborts() {
    use sui::coin;
    let mut ctx = tx_context::dummy();
    let mut pool = Pool<SUI> { id: object::new(&mut ctx), funds: coin::mint_for_testing<SUI>(1_000, &mut ctx).into_balance(), fee_bps: 100 };
    let (loan, receipt) = pool.borrow(500, &mut ctx);
    pool.repay(loan, receipt);
    abort 99
}
`;

export const flashSolution = `module flash_lender::pool;

use sui::balance::Balance;
use sui::coin::Coin;

/// A shared pool anyone can borrow from, within one transaction.
public struct Pool<phantom T> has key {
    id: UID,
    funds: Balance<T>,
    fee_bps: u64,
}

/// The hot potato. No abilities: it cannot be stored, copied or dropped,
/// so the transaction only succeeds if \`repay\` consumes it.
public struct Receipt<phantom T> {
    pool_id: ID,
    amount: u64,
    fee: u64,
}

const EWrongPool: u64 = 0;
const ENotEnough: u64 = 1;
const EPoolTooSmall: u64 = 2;

public fun create<T>(initial: Coin<T>, fee_bps: u64, ctx: &mut TxContext) {
    transfer::share_object(Pool { id: object::new(ctx), funds: initial.into_balance(), fee_bps });
}

public fun borrow<T>(pool: &mut Pool<T>, amount: u64, ctx: &mut TxContext): (Coin<T>, Receipt<T>) {
    assert!(pool.funds.value() >= amount, EPoolTooSmall);
    let fee = amount * pool.fee_bps / 10_000;
    let loan = pool.funds.split(amount).into_coin(ctx);
    (loan, Receipt { pool_id: object::id(pool), amount, fee })
}

public fun repay<T>(pool: &mut Pool<T>, payment: Coin<T>, receipt: Receipt<T>) {
    let Receipt { pool_id, amount, fee } = receipt;
    assert!(object::id(pool) == pool_id, EWrongPool);
    assert!(payment.value() >= amount + fee, ENotEnough);
    pool.funds.join(payment.into_balance());
}

public fun fee<T>(receipt: &Receipt<T>): u64 { receipt.fee }

/// Liquidity providers can top the pool up at any time.
public fun deposit<T>(pool: &mut Pool<T>, coin: Coin<T>) {
    pool.funds.join(coin.into_balance());
}

public fun available<T>(pool: &Pool<T>): u64 { pool.funds.value() }

#[test_only]
use sui::sui::SUI;

#[test]
fun borrow_and_repay_with_fee() {
    use sui::coin;
    let mut ctx = tx_context::dummy();
    let mut pool = Pool<SUI> { id: object::new(&mut ctx), funds: coin::mint_for_testing<SUI>(1_000, &mut ctx).into_balance(), fee_bps: 100 };
    let (mut loan, receipt) = pool.borrow(500, &mut ctx);
    assert!(receipt.fee() == 5);
    // Use the loan here (an arbitrage, a liquidation). Then pay it back plus the fee.
    loan.join(coin::mint_for_testing<SUI>(5, &mut ctx));
    pool.repay(loan, receipt);
    assert!(pool.available() == 1_005);
    std::unit_test::destroy(pool);
}

#[test]
fun deposit_grows_the_pool() {
    use sui::coin;
    let mut ctx = tx_context::dummy();
    let mut pool = Pool<SUI> { id: object::new(&mut ctx), funds: coin::mint_for_testing<SUI>(10, &mut ctx).into_balance(), fee_bps: 0 };
    pool.deposit(coin::mint_for_testing<SUI>(90, &mut ctx));
    assert!(pool.available() == 100);
    std::unit_test::destroy(pool);
}

#[test]
#[expected_failure(abort_code = ENotEnough)]
fun short_repayment_aborts() {
    use sui::coin;
    let mut ctx = tx_context::dummy();
    let mut pool = Pool<SUI> { id: object::new(&mut ctx), funds: coin::mint_for_testing<SUI>(1_000, &mut ctx).into_balance(), fee_bps: 100 };
    let (loan, receipt) = pool.borrow(500, &mut ctx);
    pool.repay(loan, receipt);
    abort 99
}
`;

export const helloSource = `module hello_move::hello;

use std::string::String;

public fun say(): String {
    b"Hello, Move".to_string()
}

#[test]
fun say_is_hello() {
    assert!(say() == b"Hello, Move".to_string());
}
`;

export const helloSolution = `module hello_move::hello;

use std::string::String;

public fun say(): String {
    b"Hello, Move".to_string()
}

/// Joins a greeting with a name: greet(b"Yeti") is "Hello, Yeti".
public fun greet(name: vector<u8>): String {
    let mut greeting = b"Hello, ".to_string();
    greeting.append(name.to_string());
    greeting
}

#[test]
fun say_is_hello() {
    assert!(say() == b"Hello, Move".to_string());
}

#[test]
fun greet_uses_the_name() {
    assert!(greet(b"Yeti") == b"Hello, Yeti".to_string());
}
`;

export const kioskSource = `module kiosk_lab::gallery;

use std::string::String;
use sui::coin::Coin;
use sui::kiosk::{Kiosk, KioskOwnerCap};
use sui::package;
use sui::sui::SUI;
use sui::transfer_policy::{Self as policy, TransferPolicy};

public struct GALLERY has drop {}

/// An NFT: a unique object with \`key\` and \`store\`, so it can sit in a Kiosk.
public struct Artwork has key, store {
    id: UID,
    title: String,
}

fun init(otw: GALLERY, ctx: &mut TxContext) {
    let publisher = package::claim(otw, ctx);
    // A TransferPolicy is what lets Artwork be sold from a Kiosk. Rules (royalties, locks) attach here.
    let (transfer_policy, policy_cap) = policy::new<Artwork>(&publisher, ctx);
    transfer::public_share_object(transfer_policy);
    transfer::public_transfer(policy_cap, ctx.sender());
    transfer::public_transfer(publisher, ctx.sender());
}

public fun mint(title: String, ctx: &mut TxContext): Artwork {
    Artwork { id: object::new(ctx), title }
}

/// Mints straight into your Kiosk and lists it for \`price\` MIST.
public fun mint_and_list(kiosk: &mut Kiosk, cap: &KioskOwnerCap, title: String, price: u64, ctx: &mut TxContext): ID {
    let artwork = mint(title, ctx);
    let id = object::id(&artwork);
    kiosk.place_and_list(cap, artwork, price);
    id
}

/// Buys a listed Artwork. The TransferRequest is a hot potato: the policy must confirm it.
public fun buy(kiosk: &mut Kiosk, transfer_policy: &TransferPolicy<Artwork>, id: ID, payment: Coin<SUI>): Artwork {
    let (artwork, request) = kiosk.purchase<Artwork>(id, payment);
    transfer_policy.confirm_request(request);
    artwork
}

public fun title(artwork: &Artwork): String { artwork.title }

#[test]
fun list_and_buy() {
    use sui::{coin, kiosk};
    let mut ctx = tx_context::dummy();
    let publisher = package::test_claim(GALLERY {}, &mut ctx);
    let (transfer_policy, policy_cap) = policy::new<Artwork>(&publisher, &mut ctx);
    let (mut shop, owner_cap) = kiosk::new(&mut ctx);

    let id = mint_and_list(&mut shop, &owner_cap, b"Yeti #1".to_string(), 100, &mut ctx);
    let payment = coin::mint_for_testing<SUI>(100, &mut ctx);
    let artwork = buy(&mut shop, &transfer_policy, id, payment);
    assert!(artwork.title() == b"Yeti #1".to_string());
    assert!(shop.profits_amount() == 100);

    std::unit_test::destroy(artwork);
    std::unit_test::destroy(shop);
    std::unit_test::destroy(owner_cap);
    std::unit_test::destroy(transfer_policy);
    std::unit_test::destroy(policy_cap);
    std::unit_test::destroy(publisher);
}
`;

export const kioskSolution = `module kiosk_lab::gallery;

use std::string::String;
use sui::coin::Coin;
use sui::kiosk::{Kiosk, KioskOwnerCap};
use sui::package;
use sui::sui::SUI;
use sui::transfer_policy::{Self as policy, TransferPolicy};

public struct GALLERY has drop {}

/// An NFT: a unique object with \`key\` and \`store\`, so it can sit in a Kiosk.
public struct Artwork has key, store {
    id: UID,
    title: String,
}

fun init(otw: GALLERY, ctx: &mut TxContext) {
    let publisher = package::claim(otw, ctx);
    // A TransferPolicy is what lets Artwork be sold from a Kiosk. Rules (royalties, locks) attach here.
    let (transfer_policy, policy_cap) = policy::new<Artwork>(&publisher, ctx);
    transfer::public_share_object(transfer_policy);
    transfer::public_transfer(policy_cap, ctx.sender());
    transfer::public_transfer(publisher, ctx.sender());
}

public fun mint(title: String, ctx: &mut TxContext): Artwork {
    Artwork { id: object::new(ctx), title }
}

/// Mints straight into your Kiosk and lists it for \`price\` MIST.
public fun mint_and_list(kiosk: &mut Kiosk, cap: &KioskOwnerCap, title: String, price: u64, ctx: &mut TxContext): ID {
    let artwork = mint(title, ctx);
    let id = object::id(&artwork);
    kiosk.place_and_list(cap, artwork, price);
    id
}

/// Buys a listed Artwork. The TransferRequest is a hot potato: the policy must confirm it.
public fun buy(kiosk: &mut Kiosk, transfer_policy: &TransferPolicy<Artwork>, id: ID, payment: Coin<SUI>): Artwork {
    let (artwork, request) = kiosk.purchase<Artwork>(id, payment);
    transfer_policy.confirm_request(request);
    artwork
}

public fun title(artwork: &Artwork): String { artwork.title }

/// The Kiosk owner takes the earnings out. Only the KioskOwnerCap can do this.
public fun withdraw(kiosk: &mut Kiosk, cap: &KioskOwnerCap, ctx: &mut TxContext): Coin<SUI> {
    kiosk.withdraw(cap, option::none(), ctx)
}

#[test]
fun list_and_buy() {
    use sui::{coin, kiosk};
    let mut ctx = tx_context::dummy();
    let publisher = package::test_claim(GALLERY {}, &mut ctx);
    let (transfer_policy, policy_cap) = policy::new<Artwork>(&publisher, &mut ctx);
    let (mut shop, owner_cap) = kiosk::new(&mut ctx);

    let id = mint_and_list(&mut shop, &owner_cap, b"Yeti #1".to_string(), 100, &mut ctx);
    let payment = coin::mint_for_testing<SUI>(100, &mut ctx);
    let artwork = buy(&mut shop, &transfer_policy, id, payment);
    assert!(artwork.title() == b"Yeti #1".to_string());
    assert!(shop.profits_amount() == 100);
    let earned = withdraw(&mut shop, &owner_cap, &mut ctx);
    assert!(earned.value() == 100);
    std::unit_test::destroy(earned);

    std::unit_test::destroy(artwork);
    std::unit_test::destroy(shop);
    std::unit_test::destroy(owner_cap);
    std::unit_test::destroy(transfer_policy);
    std::unit_test::destroy(policy_cap);
    std::unit_test::destroy(publisher);
}
`;

export const objectsSource = `module objects_lab::ownership;

use std::string::String;

/// Owned by an address. \`store\` lets anyone holding it transfer it freely.
public struct Note has key, store {
    id: UID,
    text: String,
}

/// Shared: anyone can pass it to a transaction, and the network orders those writes.
public struct Board has key {
    id: UID,
    posts: u64,
}

/// Frozen: immutable forever, readable by anyone without contention.
public struct Config has key {
    id: UID,
    max_len: u64,
}

/// Wraps a Note. While wrapped, the Note has no address and no owner of its own.
public struct Envelope has key {
    id: UID,
    note: Note,
}

const ETooLong: u64 = 0;

public fun new_note(text: String, ctx: &mut TxContext): Note {
    Note { id: object::new(ctx), text }
}

/// Address-owned: only the sender can use it in a later transaction.
public fun create_note(text: String, ctx: &mut TxContext) {
    transfer::public_transfer(new_note(text, ctx), ctx.sender());
}

public fun create_board(ctx: &mut TxContext) {
    transfer::share_object(Board { id: object::new(ctx), posts: 0 });
}

public fun publish_config(max_len: u64, ctx: &mut TxContext) {
    transfer::freeze_object(Config { id: object::new(ctx), max_len });
}

/// Reads the frozen Config and writes to the shared Board in one call.
public fun post(board: &mut Board, config: &Config, note: &Note) {
    assert!(note.text.length() <= config.max_len, ETooLong);
    board.posts = board.posts + 1;
}

public fun seal(note: Note, ctx: &mut TxContext) {
    transfer::transfer(Envelope { id: object::new(ctx), note }, ctx.sender());
}

public fun open(envelope: Envelope): Note {
    let Envelope { id, note } = envelope;
    id.delete();
    note
}

public fun text(note: &Note): String { note.text }

public fun posts(board: &Board): u64 { board.posts }

#[test_only]
use sui::test_scenario;

#[test]
fun owned_shared_frozen_and_wrapped() {
    let alice = @0xA;
    let mut scenario = test_scenario::begin(alice);
    create_note(b"gm".to_string(), scenario.ctx());
    create_board(scenario.ctx());
    publish_config(10, scenario.ctx());

    scenario.next_tx(alice);
    let note = scenario.take_from_sender<Note>();
    let mut board = scenario.take_shared<Board>();
    let config = scenario.take_immutable<Config>();
    post(&mut board, &config, &note);
    assert!(board.posts() == 1);
    seal(note, scenario.ctx());
    test_scenario::return_shared(board);
    test_scenario::return_immutable(config);

    scenario.next_tx(alice);
    let envelope = scenario.take_from_sender<Envelope>();
    let note = envelope.open();
    assert!(note.text() == b"gm".to_string());
    transfer::public_transfer(note, alice);
    scenario.end();
}
`;

export const objectsSolution = `module objects_lab::ownership;

use std::string::String;

/// Owned by an address. \`store\` lets anyone holding it transfer it freely.
public struct Note has key, store {
    id: UID,
    text: String,
}

/// Shared: anyone can pass it to a transaction, and the network orders those writes.
public struct Board has key {
    id: UID,
    posts: u64,
}

/// Frozen: immutable forever, readable by anyone without contention.
public struct Config has key {
    id: UID,
    max_len: u64,
}

/// Wraps a Note. While wrapped, the Note has no address and no owner of its own.
public struct Envelope has key {
    id: UID,
    note: Note,
}

const ETooLong: u64 = 0;

public fun new_note(text: String, ctx: &mut TxContext): Note {
    Note { id: object::new(ctx), text }
}

/// Address-owned: only the sender can use it in a later transaction.
public fun create_note(text: String, ctx: &mut TxContext) {
    transfer::public_transfer(new_note(text, ctx), ctx.sender());
}

public fun create_board(ctx: &mut TxContext) {
    transfer::share_object(Board { id: object::new(ctx), posts: 0 });
}

public fun publish_config(max_len: u64, ctx: &mut TxContext) {
    transfer::freeze_object(Config { id: object::new(ctx), max_len });
}

/// Reads the frozen Config and writes to the shared Board in one call.
public fun post(board: &mut Board, config: &Config, note: &Note) {
    assert!(note.text.length() <= config.max_len, ETooLong);
    board.posts = board.posts + 1;
}

public fun seal(note: Note, ctx: &mut TxContext) {
    transfer::transfer(Envelope { id: object::new(ctx), note }, ctx.sender());
}

public fun open(envelope: Envelope): Note {
    let Envelope { id, note } = envelope;
    id.delete();
    note
}

/// Hands a Note to someone else. Ownership moves; the object id stays the same.
public fun give(note: Note, recipient: address) {
    transfer::public_transfer(note, recipient);
}

public fun text(note: &Note): String { note.text }

public fun posts(board: &Board): u64 { board.posts }

#[test_only]
use sui::test_scenario;

#[test]
fun owned_shared_frozen_and_wrapped() {
    let alice = @0xA;
    let mut scenario = test_scenario::begin(alice);
    create_note(b"gm".to_string(), scenario.ctx());
    create_board(scenario.ctx());
    publish_config(10, scenario.ctx());

    scenario.next_tx(alice);
    let note = scenario.take_from_sender<Note>();
    let mut board = scenario.take_shared<Board>();
    let config = scenario.take_immutable<Config>();
    post(&mut board, &config, &note);
    assert!(board.posts() == 1);
    seal(note, scenario.ctx());
    test_scenario::return_shared(board);
    test_scenario::return_immutable(config);

    scenario.next_tx(alice);
    let envelope = scenario.take_from_sender<Envelope>();
    let note = envelope.open();
    assert!(note.text() == b"gm".to_string());
    transfer::public_transfer(note, alice);
    scenario.end();
}

#[test]
fun give_moves_ownership() {
    let (alice, bob) = (@0xA, @0xB);
    let mut scenario = test_scenario::begin(alice);
    create_note(b"for bob".to_string(), scenario.ctx());
    scenario.next_tx(alice);
    let note = scenario.take_from_sender<Note>();
    give(note, bob);
    scenario.next_tx(bob);
    assert!(scenario.has_most_recent_for_sender<Note>());
    let note = scenario.take_from_sender<Note>();
    scenario.return_to_sender(note);
    scenario.end();
}
`;

export const ptbSource = `module ptb_lab::tips;

use sui::balance::{Self, Balance};
use sui::coin::Coin;
use sui::sui::SUI;

/// Shared jar. The PTB guide tips into it and mints a badge in the same transaction.
public struct Jar has key {
    id: UID,
    total: u64,
    tips: Balance<SUI>,
}

public struct Badge has key, store {
    id: UID,
    amount: u64,
}

fun init(ctx: &mut TxContext) {
    transfer::share_object(Jar { id: object::new(ctx), total: 0, tips: balance::zero() });
}

/// Takes a Coin made earlier in the same PTB (for example by SplitCoins).
public fun tip(jar: &mut Jar, payment: Coin<SUI>): u64 {
    let amount = payment.value();
    jar.total = jar.total + amount;
    jar.tips.join(payment.into_balance());
    amount
}

/// Returns an object instead of transferring it. The PTB decides where it goes.
public fun new_badge(amount: u64, ctx: &mut TxContext): Badge {
    Badge { id: object::new(ctx), amount }
}

public fun total(jar: &Jar): u64 { jar.total }

public fun amount(badge: &Badge): u64 { badge.amount }

#[test]
fun tip_adds_up() {
    use sui::coin;
    let mut ctx = tx_context::dummy();
    let mut jar = Jar { id: object::new(&mut ctx), total: 0, tips: balance::zero() };
    let amount = jar.tip(coin::mint_for_testing<SUI>(42, &mut ctx));
    let badge = new_badge(amount, &mut ctx);
    assert!(jar.total() == 42 && badge.amount() == 42);
    std::unit_test::destroy(badge);
    std::unit_test::destroy(jar);
}
`;

export const ptbTestSource = `import { test, expect } from '@yp/test';
import { Transaction } from '@mysten/sui/transactions';

// Runs in a worker against the package you deployed. Signing uses the playground's active signer.
async function jarTotal(client: any, id: string): Promise<number> {
  const { object } = await client.getObject({ objectId: id, include: { json: true } });
  return Number(object.json.total);
}

test('the package created a shared Jar', ({ packageId, objects }) => {
  expect(packageId).toBeTruthy();
  expect(objects.Jar).toBeDefined();
});

test('split, tip, mint and transfer in one PTB', async ({ packageId, objects, client, address, signAndExecute }) => {
  const before = await jarTotal(client, objects.Jar);
  const tx = new Transaction();
  // 1. SplitCoins: carve 0.001 SUI (1,000,000 MIST) off the gas coin.
  const [payment] = tx.splitCoins(tx.gas, [1_000_000]);
  // 2. MoveCall: tip returns the amount as a u64 result.
  const amount = tx.moveCall({ target: packageId + '::tips::tip', arguments: [tx.object(objects.Jar), payment] });
  // 3. MoveCall: that result feeds straight into the next call.
  const badge = tx.moveCall({ target: packageId + '::tips::new_badge', arguments: [amount] });
  // 4. TransferObjects: the PTB decides where the new Badge goes.
  tx.transferObjects([badge], address as string);
  await signAndExecute(tx);
  expect(await jarTotal(client, objects.Jar)).toBe(before + 1_000_000);
});
`;

export const ptbTestSolution = `import { test, expect } from '@yp/test';
import { Transaction } from '@mysten/sui/transactions';

// Runs in a worker against the package you deployed. Signing uses the playground's active signer.
async function jarTotal(client: any, id: string): Promise<number> {
  const { object } = await client.getObject({ objectId: id, include: { json: true } });
  return Number(object.json.total);
}

test('the package created a shared Jar', ({ packageId, objects }) => {
  expect(packageId).toBeTruthy();
  expect(objects.Jar).toBeDefined();
});

test('split, tip, mint and transfer in one PTB', async ({ packageId, objects, client, address, signAndExecute }) => {
  const before = await jarTotal(client, objects.Jar);
  const tx = new Transaction();
  // 1. SplitCoins: carve 0.001 SUI (1,000,000 MIST) off the gas coin.
  const [payment] = tx.splitCoins(tx.gas, [1_000_000]);
  // 2. MoveCall: tip returns the amount as a u64 result.
  const amount = tx.moveCall({ target: packageId + '::tips::tip', arguments: [tx.object(objects.Jar), payment] });
  // 3. MoveCall: that result feeds straight into the next call.
  const badge = tx.moveCall({ target: packageId + '::tips::new_badge', arguments: [amount] });
  // 4. TransferObjects: the PTB decides where the new Badge goes.
  tx.transferObjects([badge], address as string);
  await signAndExecute(tx);
  expect(await jarTotal(client, objects.Jar)).toBe(before + 1_000_000);
});

test('two tips and two badges, still one transaction', async ({ packageId, objects, client, address, signAndExecute }) => {
  const before = await jarTotal(client, objects.Jar);
  const tx = new Transaction();
  // One SplitCoins command can return several coins.
  const [first, second] = tx.splitCoins(tx.gas, [1_000_000, 2_000_000]);
  const badges = [first, second].map((coin) => {
    const amount = tx.moveCall({ target: packageId + '::tips::tip', arguments: [tx.object(objects.Jar), coin] });
    return tx.moveCall({ target: packageId + '::tips::new_badge', arguments: [amount] });
  });
  tx.transferObjects(badges, address as string);
  await signAndExecute(tx);
  expect(await jarTotal(client, objects.Jar)).toBe(before + 3_000_000);
});
`;

export const receivingSource = `module receiving_lab::mailbox;

use std::string::String;
use sui::transfer::Receiving;

/// A shared mailbox. Letters are sent to its object id, like an address.
public struct Mailbox has key {
    id: UID,
    owner: address,
    opened: u64,
}

public struct Letter has key, store {
    id: UID,
    text: String,
}

const ENotOwner: u64 = 0;

public fun create(ctx: &mut TxContext) {
    transfer::share_object(Mailbox { id: object::new(ctx), owner: ctx.sender(), opened: 0 });
}

/// Anyone can send: the Letter is owned by the Mailbox object, not by a person.
public fun send(mailbox_id: ID, text: String, ctx: &mut TxContext) {
    let letter = Letter { id: object::new(ctx), text };
    transfer::public_transfer(letter, mailbox_id.to_address());
}

/// Only the mailbox owner can pull a letter out. Receiving<Letter> is a ticket for one object.
public fun receive(mailbox: &mut Mailbox, letter: Receiving<Letter>, ctx: &TxContext): Letter {
    assert!(ctx.sender() == mailbox.owner, ENotOwner);
    mailbox.opened = mailbox.opened + 1;
    transfer::public_receive(&mut mailbox.id, letter)
}

public fun text(letter: &Letter): String { letter.text }

public fun opened(mailbox: &Mailbox): u64 { mailbox.opened }

#[test_only]
use sui::test_scenario;

#[test]
fun send_then_receive() {
    let (owner, pal) = (@0xA, @0xB);
    let mut scenario = test_scenario::begin(owner);
    create(scenario.ctx());

    scenario.next_tx(pal);
    let mailbox = scenario.take_shared<Mailbox>();
    let mailbox_id = object::id(&mailbox);
    send(mailbox_id, b"hello".to_string(), scenario.ctx());
    test_scenario::return_shared(mailbox);

    scenario.next_tx(owner);
    let mut mailbox = scenario.take_shared<Mailbox>();
    let ticket = test_scenario::most_recent_receiving_ticket<Letter>(&mailbox_id);
    let letter = mailbox.receive(ticket, scenario.ctx());
    assert!(letter.text() == b"hello".to_string());
    assert!(mailbox.opened() == 1);
    transfer::public_transfer(letter, owner);
    test_scenario::return_shared(mailbox);
    scenario.end();
}
`;

export const receivingSolution = `module receiving_lab::mailbox;

use std::string::String;
use sui::transfer::Receiving;

/// A shared mailbox. Letters are sent to its object id, like an address.
public struct Mailbox has key {
    id: UID,
    owner: address,
    opened: u64,
}

public struct Letter has key, store {
    id: UID,
    text: String,
}

const ENotOwner: u64 = 0;

public fun create(ctx: &mut TxContext) {
    transfer::share_object(Mailbox { id: object::new(ctx), owner: ctx.sender(), opened: 0 });
}

/// Anyone can send: the Letter is owned by the Mailbox object, not by a person.
public fun send(mailbox_id: ID, text: String, ctx: &mut TxContext) {
    let letter = Letter { id: object::new(ctx), text };
    transfer::public_transfer(letter, mailbox_id.to_address());
}

/// Only the mailbox owner can pull a letter out. Receiving<Letter> is a ticket for one object.
public fun receive(mailbox: &mut Mailbox, letter: Receiving<Letter>, ctx: &TxContext): Letter {
    assert!(ctx.sender() == mailbox.owner, ENotOwner);
    mailbox.opened = mailbox.opened + 1;
    transfer::public_receive(&mut mailbox.id, letter)
}

public fun text(letter: &Letter): String { letter.text }

public fun opened(mailbox: &Mailbox): u64 { mailbox.opened }

/// Receives and deletes a letter in one step.
public fun discard(mailbox: &mut Mailbox, letter: Receiving<Letter>, ctx: &TxContext) {
    let Letter { id, text: _ } = receive(mailbox, letter, ctx);
    id.delete();
}

#[test_only]
use sui::test_scenario;

#[test]
#[expected_failure(abort_code = ENotOwner)]
fun strangers_cannot_receive() {
    let (owner, stranger) = (@0xA, @0xC);
    let mut scenario = test_scenario::begin(owner);
    create(scenario.ctx());
    scenario.next_tx(stranger);
    let mut mailbox = scenario.take_shared<Mailbox>();
    let mailbox_id = object::id(&mailbox);
    send(mailbox_id, b"spam".to_string(), scenario.ctx());
    test_scenario::return_shared(mailbox);
    scenario.next_tx(stranger);
    let mut mailbox = scenario.take_shared<Mailbox>();
    let ticket = test_scenario::most_recent_receiving_ticket<Letter>(&mailbox_id);
    mailbox.discard(ticket, scenario.ctx());
    test_scenario::return_shared(mailbox);
    scenario.end();
}

#[test]
fun send_then_receive() {
    let (owner, pal) = (@0xA, @0xB);
    let mut scenario = test_scenario::begin(owner);
    create(scenario.ctx());

    scenario.next_tx(pal);
    let mailbox = scenario.take_shared<Mailbox>();
    let mailbox_id = object::id(&mailbox);
    send(mailbox_id, b"hello".to_string(), scenario.ctx());
    test_scenario::return_shared(mailbox);

    scenario.next_tx(owner);
    let mut mailbox = scenario.take_shared<Mailbox>();
    let ticket = test_scenario::most_recent_receiving_ticket<Letter>(&mailbox_id);
    let letter = mailbox.receive(ticket, scenario.ctx());
    assert!(letter.text() == b"hello".to_string());
    assert!(mailbox.opened() == 1);
    transfer::public_transfer(letter, owner);
    test_scenario::return_shared(mailbox);
    scenario.end();
}
`;

export const regulatedSource = `module loyalty::badge_coin;

use sui::coin::DenyCapV2;
use sui::coin_registry;
use sui::deny_list::DenyList;

public struct BADGE_COIN has drop {}

fun init(otw: BADGE_COIN, ctx: &mut TxContext) {
    let (mut builder, treasury) = coin_registry::new_currency_with_otw(
        otw,
        6,
        b"BDG".to_string(),
        b"Regulated Badge".to_string(),
        b"A regulated coin with a deny list".to_string(),
        b"".to_string(),
        ctx,
    );
    // make_regulated returns the DenyCapV2, which can block addresses from using BDG.
    let deny_cap = builder.make_regulated(true, ctx);
    let metadata_cap = builder.finalize(ctx);
    transfer::public_transfer(deny_cap, ctx.sender());
    transfer::public_transfer(metadata_cap, ctx.sender());
    transfer::public_transfer(treasury, ctx.sender());
}

/// Blocks an address from sending or receiving BDG (takes effect from the next epoch for receipts).
public fun block(deny_list: &mut DenyList, cap: &mut DenyCapV2<BADGE_COIN>, who: address, ctx: &mut TxContext) {
    sui::coin::deny_list_v2_add(deny_list, cap, who, ctx);
}
`;

export const tokenSource = `module loyalty::points;

use sui::coin::TreasuryCap;
use sui::coin_registry;
use sui::token::{Self, Token, TokenPolicy};

/// One-time witness for the POINTS currency.
public struct POINTS has drop {}

fun init(otw: POINTS, ctx: &mut TxContext) {
    let (builder, treasury) = coin_registry::new_currency_with_otw(
        otw,
        0,
        b"PTS".to_string(),
        b"Yeti Points".to_string(),
        b"Closed-loop loyalty points".to_string(),
        b"".to_string(),
        ctx,
    );
    let metadata_cap = builder.finalize(ctx);
    // The policy decides which actions are allowed. Only spend is allowed here: no transfers, no cash-out.
    let (mut points_policy, policy_cap) = token::new_policy(&treasury, ctx);
    points_policy.allow(&policy_cap, token::spend_action(), ctx);
    token::share_policy(points_policy);
    transfer::public_transfer(policy_cap, ctx.sender());
    transfer::public_transfer(metadata_cap, ctx.sender());
    transfer::public_transfer(treasury, ctx.sender());
}

/// The shop rewards a customer. The treasury cap approves the transfer request itself.
public fun reward(treasury: &mut TreasuryCap<POINTS>, amount: u64, customer: address, ctx: &mut TxContext) {
    let points = token::mint(treasury, amount, ctx);
    let request = token::transfer(points, customer, ctx);
    token::confirm_with_treasury_cap(treasury, request, ctx);
}

/// A customer spends points. The shared policy approves spend, and the points are burned later by the shop.
public fun redeem(points_policy: &mut TokenPolicy<POINTS>, points: Token<POINTS>, ctx: &mut TxContext) {
    let request = token::spend(points, ctx);
    points_policy.confirm_request_mut(request, ctx);
}

#[test]
fun reward_then_redeem() {
    use sui::coin;
    let mut ctx = tx_context::dummy();
    let mut treasury = coin::create_treasury_cap_for_testing<POINTS>(&mut ctx);
    let (mut points_policy, policy_cap) = token::new_policy(&treasury, &mut ctx);
    points_policy.allow(&policy_cap, token::spend_action(), &mut ctx);

    let points = token::mint(&mut treasury, 50, &mut ctx);
    assert!(points.value() == 50);
    redeem(&mut points_policy, points, &mut ctx);
    assert!(points_policy.spent_balance() == 50);

    std::unit_test::destroy(points_policy);
    std::unit_test::destroy(policy_cap);
    std::unit_test::destroy(treasury);
}

#[test]
#[expected_failure(abort_code = token::EUnknownAction)]
fun points_cannot_be_transferred_by_users() {
    use sui::coin;
    let mut ctx = tx_context::dummy();
    let mut treasury = coin::create_treasury_cap_for_testing<POINTS>(&mut ctx);
    let (mut points_policy, policy_cap) = token::new_policy(&treasury, &mut ctx);
    points_policy.allow(&policy_cap, token::spend_action(), &mut ctx);
    let points = token::mint(&mut treasury, 5, &mut ctx);
    let request = token::transfer(points, @0xB, &mut ctx);
    points_policy.confirm_request(request, &mut ctx);
    abort 99
}
`;

export const tokenSolution = `module loyalty::points;

use sui::coin::TreasuryCap;
use sui::coin_registry;
use sui::token::{Self, Token, TokenPolicy};

/// One-time witness for the POINTS currency.
public struct POINTS has drop {}

fun init(otw: POINTS, ctx: &mut TxContext) {
    let (builder, treasury) = coin_registry::new_currency_with_otw(
        otw,
        0,
        b"PTS".to_string(),
        b"Yeti Points".to_string(),
        b"Closed-loop loyalty points".to_string(),
        b"".to_string(),
        ctx,
    );
    let metadata_cap = builder.finalize(ctx);
    // The policy decides which actions are allowed. Only spend is allowed here: no transfers, no cash-out.
    let (mut points_policy, policy_cap) = token::new_policy(&treasury, ctx);
    points_policy.allow(&policy_cap, token::spend_action(), ctx);
    token::share_policy(points_policy);
    transfer::public_transfer(policy_cap, ctx.sender());
    transfer::public_transfer(metadata_cap, ctx.sender());
    transfer::public_transfer(treasury, ctx.sender());
}

/// The shop rewards a customer. The treasury cap approves the transfer request itself.
public fun reward(treasury: &mut TreasuryCap<POINTS>, amount: u64, customer: address, ctx: &mut TxContext) {
    let points = token::mint(treasury, amount, ctx);
    let request = token::transfer(points, customer, ctx);
    token::confirm_with_treasury_cap(treasury, request, ctx);
}

/// A customer spends points. The shared policy approves spend, and the points are burned later by the shop.
public fun redeem(points_policy: &mut TokenPolicy<POINTS>, points: Token<POINTS>, ctx: &mut TxContext) {
    let request = token::spend(points, ctx);
    points_policy.confirm_request_mut(request, ctx);
}

/// The shop burns what customers spent. Spent tokens wait in the policy until this runs.
public fun flush(points_policy: &mut TokenPolicy<POINTS>, treasury: &mut TreasuryCap<POINTS>, ctx: &mut TxContext): u64 {
    token::flush(points_policy, treasury, ctx)
}

#[test]
fun flush_burns_spent_points() {
    use sui::coin;
    let mut ctx = tx_context::dummy();
    let mut treasury = coin::create_treasury_cap_for_testing<POINTS>(&mut ctx);
    let (mut points_policy, policy_cap) = token::new_policy(&treasury, &mut ctx);
    points_policy.allow(&policy_cap, token::spend_action(), &mut ctx);
    let points = token::mint(&mut treasury, 20, &mut ctx);
    redeem(&mut points_policy, points, &mut ctx);
    assert!(flush(&mut points_policy, &mut treasury, &mut ctx) == 20);
    assert!(treasury.total_supply() == 0);
    std::unit_test::destroy(points_policy);
    std::unit_test::destroy(policy_cap);
    std::unit_test::destroy(treasury);
}

#[test]
fun reward_then_redeem() {
    use sui::coin;
    let mut ctx = tx_context::dummy();
    let mut treasury = coin::create_treasury_cap_for_testing<POINTS>(&mut ctx);
    let (mut points_policy, policy_cap) = token::new_policy(&treasury, &mut ctx);
    points_policy.allow(&policy_cap, token::spend_action(), &mut ctx);

    let points = token::mint(&mut treasury, 50, &mut ctx);
    assert!(points.value() == 50);
    redeem(&mut points_policy, points, &mut ctx);
    assert!(points_policy.spent_balance() == 50);

    std::unit_test::destroy(points_policy);
    std::unit_test::destroy(policy_cap);
    std::unit_test::destroy(treasury);
}

#[test]
#[expected_failure(abort_code = token::EUnknownAction)]
fun points_cannot_be_transferred_by_users() {
    use sui::coin;
    let mut ctx = tx_context::dummy();
    let mut treasury = coin::create_treasury_cap_for_testing<POINTS>(&mut ctx);
    let (mut points_policy, policy_cap) = token::new_policy(&treasury, &mut ctx);
    points_policy.allow(&policy_cap, token::spend_action(), &mut ctx);
    let points = token::mint(&mut treasury, 5, &mut ctx);
    let request = token::transfer(points, @0xB, &mut ctx);
    points_policy.confirm_request(request, &mut ctx);
    abort 99
}
`;

export const upgradesSource = `module versioned::registry;

use sui::package::UpgradeCap;

/// Bump this in every upgrade that changes how Registry is used.
const VERSION: u64 = 1;

const EWrongVersion: u64 = 0;
const ENotUpgrade: u64 = 1;

public struct AdminCap has key, store {
    id: UID,
}

/// A shared object that remembers which package version may touch it.
public struct Registry has key {
    id: UID,
    version: u64,
    entries: u64,
}

fun init(ctx: &mut TxContext) {
    transfer::share_object(Registry { id: object::new(ctx), version: VERSION, entries: 0 });
    transfer::transfer(AdminCap { id: object::new(ctx) }, ctx.sender());
}

/// Every entry point checks the version, so old package code cannot write to an upgraded object.
public fun add_entry(registry: &mut Registry) {
    assert!(registry.version == VERSION, EWrongVersion);
    registry.entries = registry.entries + 1;
}

/// Called once after an upgrade, from the new package, to move the object to the new version.
public fun migrate(_: &AdminCap, registry: &mut Registry) {
    assert!(registry.version < VERSION, ENotUpgrade);
    registry.version = VERSION;
}

/// Tightens the upgrade policy: from now on upgrades may only add new functions and types.
public fun only_additive(cap: &mut UpgradeCap) {
    cap.only_additive_upgrades();
}

public fun entries(registry: &Registry): u64 { registry.entries }

#[test]
fun old_objects_must_migrate() {
    let mut ctx = tx_context::dummy();
    let cap = AdminCap { id: object::new(&mut ctx) };
    // Pretend this object was created by version 0 of the package.
    let mut registry = Registry { id: object::new(&mut ctx), version: 0, entries: 0 };
    migrate(&cap, &mut registry);
    add_entry(&mut registry);
    assert!(registry.entries() == 1);
    std::unit_test::destroy(registry);
    std::unit_test::destroy(cap);
}

#[test]
#[expected_failure(abort_code = EWrongVersion)]
fun stale_objects_are_rejected() {
    let mut ctx = tx_context::dummy();
    let mut registry = Registry { id: object::new(&mut ctx), version: 0, entries: 0 };
    add_entry(&mut registry);
    abort 99
}
`;

export const upgradesSolution = `module versioned::registry;

use sui::package::UpgradeCap;

/// Bump this in every upgrade that changes how Registry is used.
const VERSION: u64 = 1;

const EWrongVersion: u64 = 0;
const ENotUpgrade: u64 = 1;

public struct AdminCap has key, store {
    id: UID,
}

/// A shared object that remembers which package version may touch it.
public struct Registry has key {
    id: UID,
    version: u64,
    entries: u64,
}

fun init(ctx: &mut TxContext) {
    transfer::share_object(Registry { id: object::new(ctx), version: VERSION, entries: 0 });
    transfer::transfer(AdminCap { id: object::new(ctx) }, ctx.sender());
}

/// Every entry point checks the version, so old package code cannot write to an upgraded object.
public fun add_entry(registry: &mut Registry) {
    assert!(registry.version == VERSION, EWrongVersion);
    registry.entries = registry.entries + 1;
}

/// Called once after an upgrade, from the new package, to move the object to the new version.
public fun migrate(_: &AdminCap, registry: &mut Registry) {
    assert!(registry.version < VERSION, ENotUpgrade);
    registry.version = VERSION;
}

/// Tightens the upgrade policy: from now on upgrades may only add new functions and types.
public fun only_additive(cap: &mut UpgradeCap) {
    cap.only_additive_upgrades();
}

public fun entries(registry: &Registry): u64 { registry.entries }

/// Lets the admin freeze writes during an incident by moving the object to a version no code accepts.
public fun pause(_: &AdminCap, registry: &mut Registry) {
    registry.version = 0;
}

#[test]
fun old_objects_must_migrate() {
    let mut ctx = tx_context::dummy();
    let cap = AdminCap { id: object::new(&mut ctx) };
    // Pretend this object was created by version 0 of the package.
    let mut registry = Registry { id: object::new(&mut ctx), version: 0, entries: 0 };
    migrate(&cap, &mut registry);
    add_entry(&mut registry);
    assert!(registry.entries() == 1);
    std::unit_test::destroy(registry);
    std::unit_test::destroy(cap);
}

#[test]
#[expected_failure(abort_code = EWrongVersion)]
fun paused_registry_rejects_writes() {
    let mut ctx = tx_context::dummy();
    let cap = AdminCap { id: object::new(&mut ctx) };
    let mut registry = Registry { id: object::new(&mut ctx), version: VERSION, entries: 0 };
    pause(&cap, &mut registry);
    add_entry(&mut registry);
    abort 99
}

#[test]
#[expected_failure(abort_code = EWrongVersion)]
fun stale_objects_are_rejected() {
    let mut ctx = tx_context::dummy();
    let mut registry = Registry { id: object::new(&mut ctx), version: 0, entries: 0 };
    add_entry(&mut registry);
    abort 99
}
`;
