// SPDX-License-Identifier: GPL-3.0-only

import type { FileMap } from './types';
import {
  capSolution, capSource, clockSolution, clockSource, counterSolution, counterSource, customCoinSolution, customCoinSource,
  displaySolution, displaySource, dynamicSolution, dynamicSource, flashSolution, flashSource, helloSolution, helloSource,
  kioskSolution, kioskSource, objectsSolution, objectsSource, ptbSource, ptbTestSolution, ptbTestSource, receivingSolution,
  receivingSource, regulatedSource, tokenSolution, tokenSource, upgradesSolution, upgradesSource,
} from './guide-sources';

export type TutorialAction = 'build' | 'test' | 'deploy' | 'interact';

export type GuideCategory = 'fundamentals' | 'tokens' | 'patterns' | 'transactions';
export type GuideLevel = 'Beginner' | 'Intermediate' | 'Advanced';

export const GUIDE_CATEGORIES: { id: GuideCategory; label: string }[] = [
  { id: 'fundamentals', label: 'Fundamentals' },
  { id: 'tokens', label: 'Tokens & NFTs' },
  { id: 'patterns', label: 'On-chain patterns' },
  { id: 'transactions', label: 'Transactions & TS' },
];

export interface DocsLink {
  label: string;
  /** A docs.sui.io page (or the Move Book for pure language topics). */
  url: string;
}

/** The concept half of a guide: read this first, then do the steps. */
export interface GuideTheory {
  /** Two to four short paragraphs. `code` spans render as inline code. */
  concept: string[];
  /** Three to five one-line takeaways. */
  takeaways: string[];
  note?: string;
  warning?: string;
}

export interface TutorialStep {
  title: string;
  body: string;
  /** A checklist the learner works through in the editor. */
  tasks?: string[];
  /** Shown behind a disclosure, so it never spoils the task. */
  hint?: string;
  file?: string;
  snippet?: string;
  /** When set, applying the checkpoint writes these files over the project. */
  files?: FileMap;
  /** A known-good answer for the tasks. Applying it should make Check my work pass. */
  solution?: FileMap;
  action?: TutorialAction;
  /** Shows Check my work, which runs the package tests. */
  verify?: boolean;
}

export interface Tutorial {
  id: string;
  title: string;
  summary: string;
  minutes: number;
  level: GuideLevel;
  category: GuideCategory;
  /** Short tags used for search and the card meta line. */
  concepts: string[];
  theory: GuideTheory;
  docs: DocsLink[];
  files: FileMap;
  steps: TutorialStep[];
}

const SUI = 'Sui = { git = "https://github.com/MystenLabs/sui.git", subdir = "crates/sui-framework/packages/sui-framework", rev = "framework/testnet" }';

/** Move.toml for a guide package. The builder pins framework/testnet to the tag it supports. */
export function manifest(name: string): string {
  return ['[package]', 'name = "' + name + '"', 'version = "0.0.1"', 'edition = "2024"', '', '[addresses]', name + ' = "0x0"', '', '[dependencies]', SUI, ''].join('\n');
}

const DOCS = 'https://docs.sui.io';

export const tutorials: Tutorial[] = [
  {
    id: 'hello-move',
    title: 'Hello Move',
    summary: 'A module, a public function and a unit test.',
    minutes: 8,
    level: 'Beginner',
    category: 'fundamentals',
    concepts: ['modules', 'strings', 'unit tests'],
    theory: {
      concept: [
        'A Sui package is a `Move.toml` manifest plus modules under `sources/`. A module is declared once at the top of the file with `module package::name;` and everything below belongs to it.',
        '`public fun` makes a function callable from other modules and from transactions. Functions marked `#[test]` only exist in test builds and run with the Move test runner, which yp. ships in the browser.',
        'Move 2024 adds method syntax: `b"hi".to_string()` calls `std::string::utf8` on the byte string. `assert!` aborts the transaction when its condition is false.',
      ],
      takeaways: [
        'Package = Move.toml + sources/*.move.',
        'public fun is the API of your module.',
        '#[test] functions run locally, never on chain.',
        'Strings are UTF-8 bytes wrapped in std::string::String.',
      ],
      note: 'The same files run locally with sui move test and sui move build.',
    },
    docs: [
      { label: 'Hello, World!', url: DOCS + '/getting-started/onboarding/hello-world' },
      { label: 'Move fundamentals', url: DOCS + '/develop/write-move/move-fundamentals' },
    ],
    files: { 'Move.toml': manifest('hello_move'), 'sources/hello.move': helloSource },
    steps: [
      {
        title: 'Read the module',
        body: '`say` returns a String. The `#[test]` function below it checks the value. Apply the checkpoint if you changed the file and want the original back.',
        file: 'sources/hello.move',
        snippet: helloSource,
        files: { 'sources/hello.move': helloSource },
      },
      {
        title: 'Run the test',
        body: 'Run tests. The output panel lists each test as PASS or FAIL. Try breaking the assertion to see what a failure looks like, then undo it.',
        action: 'test',
      },
      {
        title: 'Write greet',
        body: 'Add a function that builds a greeting from a name.',
        tasks: [
          'Add `public fun greet(name: vector<u8>): String`.',
          'Start from `b"Hello, ".to_string()` and append the name.',
          'Add a #[test] that checks `greet(b"Yeti")` is `"Hello, Yeti"`.',
        ],
        hint: 'Strings are mutable when bound with let mut. greeting.append(name.to_string()) joins two Strings.',
        file: 'sources/hello.move',
        solution: { 'sources/hello.move': helloSolution },
        verify: true,
      },
      {
        title: 'Build, deploy and read it back',
        body: 'Build compiles for the network in the top bar. Deploy publishes it. Then open Interact and dev-inspect `hello::say`: a dev inspect runs the function without spending SUI.',
        action: 'deploy',
      },
    ],
  },
  {
    id: 'shared-counter',
    title: 'Shared Counter',
    summary: 'A shared object anyone can write to, with an owner-only reset.',
    minutes: 12,
    level: 'Beginner',
    category: 'fundamentals',
    concepts: ['shared objects', 'test_scenario', 'access checks'],
    theory: {
      concept: [
        'An object is a struct with the `key` ability and an `id: UID` as its first field. `transfer::share_object` makes it shared: any transaction can pass it by reference, and validators order those writes through consensus.',
        'Shared does not mean unguarded. Store the creator in the object and check `ctx.sender()` in functions that should be restricted.',
        '`sui::test_scenario` simulates several transactions and senders, so you can test who may do what before you publish.',
      ],
      takeaways: [
        'key + UID makes a struct an object.',
        'share_object is permanent: a shared object cannot become owned again.',
        'Guard sensitive functions with an owner field or a capability.',
        'test_scenario::next_tx switches sender between simulated transactions.',
      ],
    },
    docs: [
      { label: 'Shared objects', url: DOCS + '/develop/objects/object-ownership/shared' },
      { label: 'Testing', url: DOCS + '/develop/testing-debugging/testing' },
    ],
    files: { 'Move.toml': manifest('shared_counter'), 'sources/counter.move': counterSource },
    steps: [
      {
        title: 'Read the counter',
        body: '`create` shares a Counter that remembers its owner. `increment` is open to anyone. `reset` aborts with ENotOwner for everyone else. The two tests prove both rules.',
        file: 'sources/counter.move',
        snippet: counterSource,
        files: { 'sources/counter.move': counterSource },
      },
      {
        title: 'Add by any amount',
        body: 'Extend the counter so a caller can add more than one at a time.',
        tasks: ['Add `public fun add(counter: &mut Counter, amount: u64)`.', 'Write a test that creates a Counter in test_scenario, adds 5 and checks the value.'],
        hint: 'Copy anyone_can_increment and swap the two increment calls for one add call.',
        file: 'sources/counter.move',
        solution: { 'sources/counter.move': counterSolution },
        verify: true,
      },
      {
        title: 'Deploy',
        body: 'Build, then Deploy. The receipt lists the new package. `create` makes the shared counter, so call it next.',
        action: 'deploy',
      },
      {
        title: 'Create and increment',
        body: 'In Interact, call `counter::create`. Copy the created object id, then call `increment` with it. Switch to a second address and try `reset`: it aborts.',
        action: 'interact',
      },
    ],
  },
  {
    id: 'objects-ownership',
    title: 'Objects & ownership',
    summary: 'Owned, shared, frozen and wrapped objects in one module.',
    minutes: 15,
    level: 'Beginner',
    category: 'fundamentals',
    concepts: ['owned', 'shared', 'immutable', 'wrapped'],
    theory: {
      concept: [
        'Every Sui object has exactly one kind of owner. Address-owned objects can only be used by their owner and skip consensus, so they are fast. Shared objects are open to everyone and go through consensus. Frozen objects are read-only forever and anyone can read them in parallel.',
        'Wrapping puts one object inside another struct. While wrapped, the inner object has no owner of its own and does not appear on chain by id; unwrapping gives it back with the same id.',
        'The `store` ability decides who can move an object. With `store`, anyone holding it can call `transfer::public_transfer`. Without it, only the defining module can transfer it with `transfer::transfer`.',
      ],
      takeaways: [
        'Owned: fast path, one owner.',
        'Shared: anyone can use it, ordered by consensus.',
        'Frozen: immutable, free parallel reads.',
        'Wrapped: inside another object, invisible until unwrapped.',
        'store = transferable outside your module.',
      ],
      warning: 'Freezing and sharing cannot be undone. Decide the ownership model before you publish.',
    },
    docs: [
      { label: 'Object ownership', url: DOCS + '/develop/objects/object-ownership/' },
      { label: 'Wrapped objects', url: DOCS + '/develop/objects/object-ownership/wrapped' },
      { label: 'Immutable objects', url: DOCS + '/develop/objects/object-ownership/immutable' },
    ],
    files: { 'Move.toml': manifest('objects_lab'), 'sources/ownership.move': objectsSource },
    steps: [
      {
        title: 'Four owners, one module',
        body: 'Note is address-owned, Board is shared, Config is frozen and Envelope wraps a Note. `post` reads the frozen Config and writes the shared Board in one call.',
        file: 'sources/ownership.move',
        snippet: objectsSource,
        files: { 'sources/ownership.move': objectsSource },
      },
      {
        title: 'Run the scenario',
        body: 'The test creates all four kinds, then takes each back the way its owner type requires: take_from_sender, take_shared and take_immutable.',
        action: 'test',
      },
      {
        title: 'Give a note away',
        body: 'Move ownership of a Note to another address.',
        tasks: ['Add `public fun give(note: Note, recipient: address)`.', 'Test that after Alice gives a Note, Bob has one.'],
        hint: 'Note has store, so transfer::public_transfer works. In the test, use scenario.has_most_recent_for_sender<Note>() after next_tx(bob).',
        file: 'sources/ownership.move',
        solution: { 'sources/ownership.move': objectsSolution },
        verify: true,
      },
      {
        title: 'See it on chain',
        body: 'Deploy, then in Interact call `create_note`, `create_board` and `publish_config`. The created objects show their owner: your address, Shared or Immutable.',
        action: 'deploy',
      },
    ],
  },
  {
    id: 'dynamic-fields',
    title: 'Dynamic fields',
    summary: 'Add typed fields and child objects after an object exists.',
    minutes: 15,
    level: 'Intermediate',
    category: 'fundamentals',
    concepts: ['dynamic_field', 'dynamic_object_field', 'typed keys'],
    theory: {
      concept: [
        'Struct fields are fixed at publish time. Dynamic fields let you attach extra data to an object later, keyed by any value with `copy + drop + store`. They are stored as separate objects owned by the parent, so a parent can hold many without growing.',
        '`dynamic_field` stores any `store` value and hides it inside the parent. `dynamic_object_field` stores objects (`key + store`) and keeps their id visible, so explorers and indexers can still find them.',
        'A dedicated key struct (like `ScoreKey {}`) cannot collide with keys from other modules, because only your module can create it.',
      ],
      takeaways: [
        'add, borrow, borrow_mut, remove, exists.',
        'Use dynamic_object_field when the child should stay discoverable.',
        'Typed keys prevent collisions.',
        'Removing a field frees its storage and refunds the rebate.',
      ],
      note: 'Table and Bag in the framework are built on dynamic fields.',
    },
    docs: [
      { label: 'Dynamic fields', url: DOCS + '/develop/objects/dynamic-fields' },
      { label: 'dynamic_field reference', url: DOCS + '/references/framework/sui_sui/dynamic_field' },
    ],
    files: { 'Move.toml': manifest('dynamic_lab'), 'sources/profile.move': dynamicSource },
    steps: [
      {
        title: 'Fields and child objects',
        body: '`set_score` adds or updates a u64 under ScoreKey. `attach` moves a Badge object under the Profile, keyed by its label. The test adds, updates and removes both.',
        file: 'sources/profile.move',
        snippet: dynamicSource,
        files: { 'sources/profile.move': dynamicSource },
      },
      {
        title: 'Clear the score',
        body: 'Removing a field returns its value. Add a way to clear the score.',
        tasks: ['Add `public fun clear_score(profile: &mut Profile): u64` that returns the old score, or 0.', 'Test that score() is 0 after clearing.'],
        hint: 'df::remove(&mut profile.id, ScoreKey {}) returns the value. Check df::exists first so it does not abort.',
        file: 'sources/profile.move',
        solution: { 'sources/profile.move': dynamicSolution },
        verify: true,
      },
      {
        title: 'Deploy and attach',
        body: 'Deploy, call `create`, then `new_badge` and `attach` in Interact. The Badge object now lists the Profile as its owner.',
        action: 'deploy',
      },
    ],
  },
  {
    id: 'transfer-to-object',
    title: 'Transfer to object',
    summary: 'Send objects to an object id and receive them with Receiving.',
    minutes: 15,
    level: 'Intermediate',
    category: 'fundamentals',
    concepts: ['Receiving', 'public_receive', 'object addresses'],
    theory: {
      concept: [
        'Any object id is also an address. You can transfer an object to another object, and it becomes owned by that object until the parent pulls it out.',
        'To take it out, a transaction passes a `Receiving<T>` ticket for the child and calls `transfer::public_receive(&mut parent.id, ticket)`. Only code with `&mut` access to the parent UID can do this, so the parent module decides the rules.',
        'This is how mailboxes, deposit addresses and account-like objects work, without knowing the recipient up front.',
      ],
      takeaways: [
        'Send to object_id.to_address().',
        'Receiving<T> is a one-use ticket for one child object.',
        'The parent module controls who may receive.',
        'Use receive (not public_receive) for types without store.',
      ],
    },
    docs: [
      { label: 'Transfer to object', url: DOCS + '/develop/objects/transfers/transfer-to-object' },
      { label: 'transfer reference', url: DOCS + '/references/framework/sui_sui/transfer' },
    ],
    files: { 'Move.toml': manifest('receiving_lab'), 'sources/mailbox.move': receivingSource },
    steps: [
      {
        title: 'A shared mailbox',
        body: '`send` transfers a Letter to the mailbox id. `receive` checks the sender is the owner, then pulls the Letter out with public_receive. The test uses most_recent_receiving_ticket to build the ticket.',
        file: 'sources/mailbox.move',
        snippet: receivingSource,
        files: { 'sources/mailbox.move': receivingSource },
      },
      {
        title: 'Discard and guard',
        body: 'Add a receive-and-delete helper, and prove strangers cannot use it.',
        tasks: ['Add `public fun discard(mailbox: &mut Mailbox, letter: Receiving<Letter>, ctx: &TxContext)`.', 'Add an #[expected_failure(abort_code = ENotOwner)] test where a stranger calls it.'],
        hint: 'Call receive, then unpack: let Letter { id, text: _ } = ...; id.delete();',
        file: 'sources/mailbox.move',
        solution: { 'sources/mailbox.move': receivingSolution },
        verify: true,
      },
      {
        title: 'Send for real',
        body: 'Deploy, call `create`, then `send` with the Mailbox id. In Interact, call `receive` and pick the Letter as the Receiving argument.',
        action: 'deploy',
      },
    ],
  },
  {
    id: 'custom-coin',
    title: 'Custom coin (Currency standard)',
    summary: 'Register a coin in the Coin Registry, then mint and burn it.',
    minutes: 15,
    level: 'Beginner',
    category: 'tokens',
    concepts: ['coin_registry', 'one-time witness', 'TreasuryCap'],
    theory: {
      concept: [
        'Sui coins follow the Currency standard. `coin_registry::new_currency_with_otw` creates the currency from a one-time witness (OTW): a struct named after the module in uppercase with only `drop`, which the runtime passes to `init` exactly once.',
        'It returns a builder and the `TreasuryCap`. `finalize` returns a `MetadataCap` for later name, description and icon updates. Whoever holds the TreasuryCap can mint and burn.',
        'The older `coin::create_currency` flow with a frozen CoinMetadata is deprecated. New coins should use the registry, which gives wallets one place to read metadata and supply.',
      ],
      takeaways: [
        'One-time witness proves the type is created once.',
        'TreasuryCap = mint and burn authority.',
        'MetadataCap = update metadata later.',
        'Use coin_registry, not create_currency, for new coins.',
      ],
      note: 'With the OTW flow, the Currency object is sent to the registry and completed by a follow-up finalize_registration call, which anyone can submit.',
    },
    docs: [
      { label: 'Currency standard', url: DOCS + '/onchain-finance/fungible-tokens/currency' },
      { label: 'Create a coin', url: DOCS + '/onchain-finance/fungible-tokens/create-a-fungible-token-coin' },
    ],
    files: { 'Move.toml': manifest('playground_coin'), 'sources/myc.move': customCoinSource },
    steps: [
      {
        title: 'The witness and the registry',
        body: 'MYC is the one-time witness. `init` registers the currency, keeps the MetadataCap and TreasuryCap for the publisher, and `mint` uses the cap.',
        file: 'sources/myc.move',
        snippet: customCoinSource,
        files: { 'sources/myc.move': customCoinSource },
      },
      {
        title: 'Burn coins',
        body: 'Supply goes down as well as up. Add burning.',
        tasks: ['Import Coin alongside TreasuryCap.', 'Add `public fun burn(cap: &mut TreasuryCap<MYC>, coin: Coin<MYC>): u64`.', 'Test that minting 500 then burning leaves total_supply at 0.'],
        hint: 'TreasuryCap has a burn method: cap.burn(coin) returns the burned amount.',
        file: 'sources/myc.move',
        solution: { 'sources/myc.move': customCoinSolution },
        verify: true,
      },
      {
        title: 'Publish',
        body: 'Deploy on testnet. Owned objects now include TreasuryCap<MYC> and MetadataCap<MYC>. Keep the TreasuryCap id for minting.',
        action: 'deploy',
      },
      {
        title: 'Mint',
        body: 'In Interact, call `myc::mint` with the TreasuryCap, an amount (9 decimals, so 1 MYC is 1000000000) and your address. The new coin appears in owned objects.',
        action: 'interact',
      },
    ],
  },
  {
    id: 'object-display',
    title: 'Object Display',
    summary: 'Tell wallets and explorers how to render your objects.',
    minutes: 12,
    level: 'Intermediate',
    category: 'tokens',
    concepts: ['Display', 'Publisher', 'templates'],
    theory: {
      concept: [
        'Display is an off-chain rendering template stored on chain. Keys like `name`, `image_url` and `description` hold strings with `{field}` placeholders that wallets fill from each object.',
        'Only the package publisher can create a Display. Claim a `Publisher` in `init` with the one-time witness, then call `display::new_with_fields<T>`.',
        'Changes do not show until you call `update_version`, which emits the event indexers use to pick up the new template.',
      ],
      takeaways: [
        'Publisher proves you own the package.',
        'One Display<T> per type renders every T.',
        '{field} placeholders read object fields.',
        'update_version publishes each change.',
      ],
    },
    docs: [
      { label: 'Object Display', url: DOCS + '/develop/objects/display/' },
      { label: 'Display syntax', url: DOCS + '/references/object-display-syntax' },
    ],
    files: { 'Move.toml': manifest('display_lab'), 'sources/hero.move': displaySource },
    steps: [
      {
        title: 'Claim and describe',
        body: '`init` claims a Publisher, builds a Display<Hero> with four templated keys and commits version 1. The test checks the Display and Publisher reached the sender.',
        file: 'sources/hero.move',
        snippet: displaySource,
        files: { 'sources/hero.move': displaySource },
      },
      {
        title: 'Add a link field',
        body: 'Templates can change after publish. Add a key and commit a new version.',
        tasks: ['Add `public fun add_link(hero_display: &mut display::Display<Hero>)`.', 'Add a "link" key that uses {id}, then call update_version.', 'Extend the test: version is 2 and there are 5 fields.'],
        hint: 'hero_display.add(key, value) then hero_display.update_version().',
        file: 'sources/hero.move',
        solution: { 'sources/hero.move': displaySolution },
        verify: true,
      },
      {
        title: 'Mint and look',
        body: 'Deploy, then mint a Hero in Interact with a real image URL and transfer it to yourself. Open it in a Sui explorer: the name, image and description come from your Display.',
        action: 'deploy',
      },
    ],
  },
  {
    id: 'nft-kiosk',
    title: 'NFTs & Kiosk',
    summary: 'Mint an NFT, list it in a Kiosk and sell it under a TransferPolicy.',
    minutes: 20,
    level: 'Intermediate',
    category: 'tokens',
    concepts: ['NFT', 'Kiosk', 'TransferPolicy', 'hot potato'],
    theory: {
      concept: [
        'On Sui an NFT is just a unique object with `key + store`. Kiosk is the standard shop for such objects: the owner places items, lists them at a price, and keeps the proceeds.',
        'A purchase returns the item plus a `TransferRequest`, which has no abilities. The transaction only succeeds if a `TransferPolicy<T>` confirms it, so the creator controls every trade: royalties, lock rules or allowlists live in the policy.',
        'Creating a TransferPolicy needs the Publisher, so only the creator can enable trading for their type.',
      ],
      takeaways: [
        'NFT = object with key + store.',
        'Kiosk: place, list, purchase, withdraw.',
        'TransferRequest must be confirmed by a policy.',
        'Policies enforce creator rules on every trade.',
      ],
    },
    docs: [
      { label: 'Kiosk', url: DOCS + '/onchain-finance/kiosk/' },
      { label: 'Transfer policies', url: DOCS + '/develop/objects/transfers/transfer-policies' },
      { label: 'Create an NFT', url: DOCS + '/onchain-finance/tokenized-assets/create-nft' },
    ],
    files: { 'Move.toml': manifest('kiosk_lab'), 'sources/gallery.move': kioskSource },
    steps: [
      {
        title: 'Policy, mint, list, buy',
        body: '`init` creates and shares an empty TransferPolicy<Artwork>. `mint_and_list` places a new Artwork in your Kiosk at a price. `buy` purchases it and confirms the request with the policy.',
        file: 'sources/gallery.move',
        snippet: kioskSource,
        files: { 'sources/gallery.move': kioskSource },
      },
      {
        title: 'Take the profits',
        body: 'Sales collect in the Kiosk. Let the owner withdraw them.',
        tasks: ['Add `public fun withdraw(kiosk: &mut Kiosk, cap: &KioskOwnerCap, ctx: &mut TxContext): Coin<SUI>`.', 'In the test, withdraw after the sale and check the coin holds 100.'],
        hint: 'kiosk.withdraw(cap, option::none(), ctx) takes everything. Destroy the coin at the end of the test.',
        file: 'sources/gallery.move',
        solution: { 'sources/gallery.move': kioskSolution },
        verify: true,
      },
      {
        title: 'Run a shop',
        body: 'Deploy. Create a Kiosk with `0x2::kiosk::default` in Interact, then call `mint_and_list` with your Kiosk, its KioskOwnerCap, a title and a price in MIST.',
        action: 'deploy',
      },
    ],
  },
  {
    id: 'closed-loop-token',
    title: 'Closed-loop & regulated tokens',
    summary: 'Loyalty points with a TokenPolicy, plus a coin with a deny list.',
    minutes: 20,
    level: 'Advanced',
    category: 'tokens',
    concepts: ['Token', 'TokenPolicy', 'ActionRequest', 'DenyCapV2'],
    theory: {
      concept: [
        'A `Token<T>` is a coin that cannot be freely transferred or stored. Every action (transfer, spend, to_coin) creates an `ActionRequest` that a `TokenPolicy` or the TreasuryCap must approve. That makes closed-loop systems like loyalty points or in-game currency.',
        'The policy lists allowed actions and can attach rules. Spent tokens wait in the policy until the issuer calls `token::flush`, which burns them.',
        'A regulated coin is different: it stays a normal Coin, but `make_regulated` adds a `DenyCapV2` that can block addresses from using it, as stablecoin issuers require.',
      ],
      takeaways: [
        'Token<T>: every action needs approval.',
        'TokenPolicy: allow actions, attach rules.',
        'confirm_with_treasury_cap: the issuer approves anything.',
        'Regulated coin: normal Coin + deny list.',
      ],
      warning: 'Only allow to_coin if points may leave your system. Once converted, they behave like any coin.',
    },
    docs: [
      { label: 'Closed-loop token', url: DOCS + '/onchain-finance/closed-loop-token/' },
      { label: 'Token policy', url: DOCS + '/onchain-finance/closed-loop-token/token-policy' },
      { label: 'Regulated tokens', url: DOCS + '/onchain-finance/fungible-tokens/regulated-tokens' },
    ],
    files: { 'Move.toml': manifest('loyalty'), 'sources/points.move': tokenSource, 'sources/badge_coin.move': regulatedSource },
    steps: [
      {
        title: 'Points that only spend',
        body: 'POINTS allows only the spend action. The shop rewards customers with `reward` (approved by the TreasuryCap). Customers `redeem`. The second test proves a user transfer is rejected.',
        file: 'sources/points.move',
        snippet: tokenSource,
        files: { 'sources/points.move': tokenSource },
      },
      {
        title: 'The regulated coin',
        body: 'badge_coin.move registers a coin with `make_regulated` and keeps the DenyCapV2. `block` adds an address to the global DenyList at 0x403.',
        file: 'sources/badge_coin.move',
        snippet: regulatedSource,
        files: { 'sources/badge_coin.move': regulatedSource },
      },
      {
        title: 'Flush spent points',
        body: 'Spent points sit in the policy. Let the shop burn them.',
        tasks: ['Add `public fun flush(points_policy: &mut TokenPolicy<POINTS>, treasury: &mut TreasuryCap<POINTS>, ctx: &mut TxContext): u64`.', 'Test that after redeeming 20 and flushing, total supply is 0.'],
        hint: 'token::flush(policy, treasury, ctx) returns the burned amount.',
        file: 'sources/points.move',
        solution: { 'sources/points.move': tokenSolution },
        verify: true,
      },
      {
        title: 'Deploy',
        body: 'Deploy, then call `reward` with your TreasuryCap. The Token shows up in owned objects but has no transfer option outside the policy.',
        action: 'deploy',
      },
    ],
  },
  {
    id: 'capability',
    title: 'Capability pattern',
    summary: 'An admin cap gates withdrawals from a shared vault.',
    minutes: 12,
    level: 'Beginner',
    category: 'patterns',
    concepts: ['capabilities', 'init', 'Balance'],
    theory: {
      concept: [
        'A capability is an object whose only job is to prove permission. Functions take `&AdminCap` as an argument, and because only the holder can pass their own object, that is the access check.',
        'Caps are created in `init`, which runs once at publish. They can be transferred, delegated or destroyed, which is clearer than address allowlists.',
        '`Balance<SUI>` holds funds inside an object. `split` and `into_coin` turn part of it back into a Coin.',
      ],
      takeaways: [
        'Permission = owning an object.',
        'init creates caps exactly once.',
        'Caps can be delegated by minting more, from an existing cap.',
        'Store funds as Balance, pay out as Coin.',
      ],
    },
    docs: [
      { label: 'Move native patterns', url: DOCS + '/onchain-finance/examples-patterns/move-native-patterns' },
      { label: 'Move best practices', url: DOCS + '/develop/write-move/move-best-practices' },
    ],
    files: { 'Move.toml': manifest('capability'), 'sources/vault.move': capSource },
    steps: [
      {
        title: 'Cap and vault',
        body: '`init` sends AdminCap to the publisher and shares Vault. `deposit` is open. `withdraw` needs the cap.',
        file: 'sources/vault.move',
        snippet: capSource,
        files: { 'sources/vault.move': capSource },
      },
      {
        title: 'Delegate admin',
        body: 'Let an admin create another admin.',
        tasks: ['Add `public fun add_admin(_: &AdminCap, recipient: address, ctx: &mut TxContext)`.', 'Test with test_scenario that the helper address receives an AdminCap.'],
        hint: 'Call init(scenario.ctx()) in the test to get the first cap, then take_from_sender<AdminCap>().',
        file: 'sources/vault.move',
        solution: { 'sources/vault.move': capSolution },
        verify: true,
      },
      {
        title: 'Deposit, then withdraw',
        body: 'Deploy. `deposit` takes the Vault and a Coin<SUI>. `withdraw` needs the AdminCap too. A second address can deposit but cannot withdraw.',
        action: 'deploy',
      },
    ],
  },
  {
    id: 'flash-loan',
    title: 'Flash loans (hot potato)',
    summary: 'Borrow and repay in one transaction, enforced by a receipt with no abilities.',
    minutes: 15,
    level: 'Intermediate',
    category: 'patterns',
    concepts: ['hot potato', 'Balance', 'generics'],
    theory: {
      concept: [
        'A struct with no abilities is a hot potato: it cannot be stored, copied or dropped. The only way to get rid of it is to pass it to a function in its module that unpacks it.',
        'A flash loan returns the coins plus a `Receipt`. The transaction must call `repay` with enough coins before it ends, or the whole transaction aborts and nothing happened. The pool cannot lose funds.',
        'Programmable transaction blocks make this practical: borrow, use the funds in other calls, and repay, all in one PTB.',
      ],
      takeaways: [
        'No abilities = must be consumed this transaction.',
        'The receipt records amount, fee and pool id.',
        'Repay checks the pool and the amount.',
        'The same pattern powers Kiosk TransferRequest.',
      ],
    },
    docs: [
      { label: 'Move native patterns', url: DOCS + '/onchain-finance/examples-patterns/move-native-patterns' },
      { label: 'DeepBook flash loans', url: DOCS + '/onchain-finance/deepbook/deepbookv3/contract-information/flash-loans' },
    ],
    files: { 'Move.toml': manifest('flash_lender'), 'sources/pool.move': flashSource },
    steps: [
      {
        title: 'Pool and receipt',
        body: '`borrow` splits the loan from the pool and returns a Receipt with the fee. `repay` unpacks it and checks the payment. The second test shows a short repayment aborts.',
        file: 'sources/pool.move',
        snippet: flashSource,
        files: { 'sources/pool.move': flashSource },
      },
      {
        title: 'Let lenders deposit',
        body: 'Pools need liquidity. Add deposits.',
        tasks: ['Add `public fun deposit<T>(pool: &mut Pool<T>, coin: Coin<T>)`.', 'Test that depositing 90 into a pool of 10 makes 100 available.'],
        hint: 'pool.funds.join(coin.into_balance()).',
        file: 'sources/pool.move',
        solution: { 'sources/pool.move': flashSolution },
        verify: true,
      },
      {
        title: 'Deploy a pool',
        body: 'Deploy, then call `create<0x2::sui::SUI>` with a small coin and a fee in basis points. Borrow and repay must happen in one PTB: see the PTB guide for building one in TypeScript.',
        action: 'deploy',
      },
    ],
  },
  {
    id: 'clock-randomness',
    title: 'Clock & randomness',
    summary: 'A time capsule with Clock and a fair dice roll with Random.',
    minutes: 15,
    level: 'Intermediate',
    category: 'patterns',
    concepts: ['Clock', 'Random', 'entry functions'],
    theory: {
      concept: [
        '`Clock` is a shared object at `0x6`. `clock.timestamp_ms()` is set by consensus once per checkpoint, so it is safe for deadlines and time locks.',
        '`Random` is a shared object at `0x8`. Create a `RandomGenerator` per transaction with `r.new_generator(ctx)` and draw numbers from it.',
        'Functions that use randomness should be `entry` and not `public`. Otherwise another contract could call them, look at the result and abort when it loses.',
      ],
      takeaways: [
        'Clock: 0x6, milliseconds, read-only.',
        'Random: 0x8, new generator per call.',
        'Keep random functions private entry.',
        'Test with clock::create_for_testing and random::new_generator_for_testing.',
      ],
      warning: 'Do not branch on randomness in a way that uses less gas on one outcome. Keep both paths equally expensive.',
    },
    docs: [
      { label: 'Access on-chain time', url: DOCS + '/sui-stack/on-chain-primitives/access-time' },
      { label: 'On-chain randomness', url: DOCS + '/sui-stack/on-chain-primitives/randomness-onchain' },
    ],
    files: { 'Move.toml': manifest('time_lab'), 'sources/game.move': clockSource },
    steps: [
      {
        title: 'Capsule and dice',
        body: '`lock` stores an unlock time. `open` aborts with ETooEarly before it. `roll` is a private entry function that sends you a Roll between 1 and 6.',
        file: 'sources/game.move',
        snippet: clockSource,
        files: { 'sources/game.move': clockSource },
      },
      {
        title: 'Run a raffle',
        body: 'Pick a fair winner from a list of players.',
        tasks: ['Add a private `fun pick_winner(generator: &mut RandomGenerator, players: vector<address>): address`.', 'Add `entry fun raffle(r: &Random, players: vector<address>, ctx: &mut TxContext)` that emits the winner as an event.', 'Test that the winner is one of the players.'],
        hint: 'generator.generate_u64_in_range(0, players.length() - 1) gives an index.',
        file: 'sources/game.move',
        solution: { 'sources/game.move': clockSolution },
        verify: true,
      },
      {
        title: 'Roll on testnet',
        body: 'Deploy, then call `roll` in Interact with `0x8` as the Random argument. Call `lock` with `0x6` for the Clock and try `open` before and after the delay.',
        action: 'deploy',
      },
    ],
  },
  {
    id: 'package-upgrades',
    title: 'Package upgrades',
    summary: 'Versioned shared objects, migrations and UpgradeCap policies.',
    minutes: 18,
    level: 'Advanced',
    category: 'patterns',
    concepts: ['UpgradeCap', 'versioning', 'migrations'],
    theory: {
      concept: [
        'Publishing gives you an `UpgradeCap`. An upgrade publishes a new package version at a new id; old versions stay on chain and can still be called.',
        'Because old code keeps working, shared objects should store a `version` and every function should check it against a `VERSION` constant. After an upgrade, an admin calls `migrate` from the new package, and old code can no longer touch the object.',
        'Upgrades must stay compatible: public function signatures and struct layouts cannot change. You can tighten the policy with `only_additive_upgrades`, `only_dep_upgrades` or `make_immutable`, but never loosen it.',
      ],
      takeaways: [
        'UpgradeCap authorizes upgrades.',
        'Old package versions remain callable.',
        'Version shared objects and check on every call.',
        'Policies only get stricter.',
      ],
      note: 'In yp., use Upgrade in Interact to publish a new version of a deployed package with its UpgradeCap.',
    },
    docs: [
      { label: 'Upgrading packages', url: DOCS + '/develop/publish-upgrade-packages/upgrade' },
      { label: 'Versioning', url: DOCS + '/develop/publish-upgrade-packages/versioning' },
      { label: 'Custom upgrade policies', url: DOCS + '/develop/publish-upgrade-packages/custom-policies' },
    ],
    files: { 'Move.toml': manifest('versioned'), 'sources/registry.move': upgradesSource },
    steps: [
      {
        title: 'A versioned registry',
        body: '`add_entry` checks the version. `migrate` moves an old object forward. `only_additive` tightens the UpgradeCap. The tests simulate an object made by an older version.',
        file: 'sources/registry.move',
        snippet: upgradesSource,
        files: { 'sources/registry.move': upgradesSource },
      },
      {
        title: 'Add an emergency pause',
        body: 'Versioning doubles as a kill switch.',
        tasks: ['Add `public fun pause(_: &AdminCap, registry: &mut Registry)` that sets version to 0.', 'Test that add_entry aborts with EWrongVersion after a pause.'],
        hint: 'Use #[expected_failure(abort_code = EWrongVersion)] and end the test with abort 99 so it never passes by accident.',
        file: 'sources/registry.move',
        solution: { 'sources/registry.move': upgradesSolution },
        verify: true,
      },
      {
        title: 'Deploy, bump, upgrade',
        body: 'Deploy and call `add_entry`. Then set VERSION to 2, build, and use Upgrade in Interact with your UpgradeCap. Call `migrate` from the new package id: the old package can no longer write.',
        action: 'deploy',
      },
    ],
  },
  {
    id: 'ptb-lab',
    title: 'Programmable transactions (PTBs)',
    summary: 'Chain SplitCoins, two Move calls and a transfer in one TypeScript transaction.',
    minutes: 20,
    level: 'Intermediate',
    category: 'transactions',
    concepts: ['PTB', 'Transaction', 'results', 'TypeScript'],
    theory: {
      concept: [
        'A programmable transaction block (PTB) is a list of up to 1,024 commands that run atomically. Commands include `SplitCoins`, `MergeCoins`, `TransferObjects`, `MoveCall` and `MakeMoveVec`.',
        'Each command can use the results of earlier ones. A Move function that returns an object, instead of transferring it, lets the PTB decide where it goes, which makes your package easier to compose.',
        'In TypeScript, `new Transaction()` from `@mysten/sui/transactions` builds the PTB. `tx.gas` is the gas coin, `tx.object(id)` references an object and `tx.pure.u64(n)` passes plain values.',
      ],
      takeaways: [
        'One PTB = many commands, all or nothing.',
        'Results flow from one command into the next.',
        'Return objects from Move; let the PTB transfer them.',
        'tx.splitCoins(tx.gas, [...]) makes payment coins.',
      ],
    },
    docs: [
      { label: 'Programmable transaction blocks', url: DOCS + '/develop/transactions/ptbs/prog-txn-blocks' },
      { label: 'Building PTBs', url: DOCS + '/develop/transactions/ptbs/building-ptb' },
      { label: 'PTB cookbook', url: DOCS + '/develop/transactions/ptbs/ptb-cookbook' },
    ],
    files: { 'Move.toml': manifest('ptb_lab'), 'sources/tips.move': ptbSource, 'tests/tips.test.ts': ptbTestSource },
    steps: [
      {
        title: 'Composable Move',
        body: '`tip` takes a Coin made earlier in the same PTB and returns the amount. `new_badge` returns a Badge rather than transferring it. `init` shares the Jar.',
        file: 'sources/tips.move',
        snippet: ptbSource,
        files: { 'sources/tips.move': ptbSource },
      },
      {
        title: 'Deploy',
        body: 'The TypeScript tests run against your deployed package, so deploy first. yp. records the Jar id as objects.Jar.',
        action: 'deploy',
      },
      {
        title: 'Read the PTB test',
        body: 'tests/tips.test.ts builds one transaction: split the gas coin, tip, feed the result into new_badge and transfer the badge. Run tests: Move tests and TS tests both run.',
        file: 'tests/tips.test.ts',
        snippet: ptbTestSource,
        files: { 'tests/tips.test.ts': ptbTestSource },
        action: 'test',
      },
      {
        title: 'Two tips, one transaction',
        body: 'Extend the PTB to make several payments at once.',
        tasks: ['Add a test that splits two coins (1,000,000 and 2,000,000 MIST) with one splitCoins call.', 'Tip both and mint a badge for each.', 'Transfer both badges in one transferObjects command and check the total grew by 3,000,000.'],
        hint: 'const [first, second] = tx.splitCoins(tx.gas, [1_000_000, 2_000_000]);',
        file: 'tests/tips.test.ts',
        solution: { 'tests/tips.test.ts': ptbTestSolution },
        verify: true,
      },
    ],
  },
];

export function tutorialById(id: string | null | undefined): Tutorial | null {
  if (!id) return null;
  return tutorials.find((tutorial) => tutorial.id === id) ?? null;
}

export function tutorialsIn(category: GuideCategory | 'all'): Tutorial[] {
  return category === 'all' ? tutorials : tutorials.filter((tutorial) => tutorial.category === category);
}

/** Every file set a learner can reach: the start files, each checkpoint and each solution, layered on the start. */
export function guideFileSets(): { id: string; label: string; files: FileMap }[] {
  const sets: { id: string; label: string; files: FileMap }[] = [];
  for (const tutorial of tutorials) {
    sets.push({ id: tutorial.id, label: 'start', files: tutorial.files });
    tutorial.steps.forEach((step, index) => {
      if (step.solution) sets.push({ id: tutorial.id, label: 'solution ' + (index + 1), files: { ...tutorial.files, ...step.solution } });
    });
  }
  return sets;
}
