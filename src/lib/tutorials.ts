// SPDX-License-Identifier: GPL-3.0-only

import type { FileMap } from './types';

export type TutorialAction = 'build' | 'test' | 'deploy' | 'interact';

export interface TutorialStep {
  title: string;
  body: string;
  file?: string;
  snippet?: string;
  /** When set, applying the checkpoint writes these files over the project. */
  files?: FileMap;
  action?: TutorialAction;
}

export interface Tutorial {
  id: string;
  title: string;
  summary: string;
  minutes: number;
  files: FileMap;
  steps: TutorialStep[];
}

const SUI = 'Sui = { git = "https://github.com/MystenLabs/sui.git", subdir = "crates/sui-framework/packages/sui-framework", rev = "framework/testnet" }';

function manifest(name: string): string {
  return `[package]
name = "${name}"
version = "0.0.1"
edition = "2024"

[addresses]
${name} = "0x0"

[dependencies]
${SUI}
`;
}

const helloSource = `module hello_move::hello {
    public fun say(): vector<u8> {
        b"Hello, Move"
    }

    #[test]
    fun say_is_hello() {
        assert!(say() == b"Hello, Move", 0);
    }
}
`;

const counterSource = `module shared_counter::counter {
    use sui::transfer::share_object;

    public struct Counter has key {
        id: UID,
        value: u64,
    }

    public fun step(value: u64): u64 {
        value + 1
    }

    public fun create(ctx: &mut TxContext) {
        share_object(Counter { id: object::new(ctx), value: 0 })
    }

    public fun increment(counter: &mut Counter) {
        counter.value = step(counter.value);
    }

    public fun value(counter: &Counter): u64 {
        counter.value
    }

    #[test]
    fun step_adds_one() {
        assert!(step(1) == 2, 0);
    }
}
`;

const coinSource = `#[allow(deprecated_usage)]
module playground_coin::myc {
    use sui::coin::{Self, TreasuryCap};

    public struct MYC has drop {}

    fun init(witness: MYC, ctx: &mut TxContext) {
        let (treasury, metadata) = coin::create_currency(
            witness,
            9,
            b"MYC",
            b"Playground Coin",
            b"A coin minted from Yeti's Playground",
            option::none(),
            ctx,
        );
        transfer::public_freeze_object(metadata);
        transfer::public_transfer(treasury, ctx.sender());
    }

    public fun mint(
        cap: &mut TreasuryCap<MYC>,
        amount: u64,
        recipient: address,
        ctx: &mut TxContext,
    ) {
        coin::mint_and_transfer(cap, amount, recipient, ctx);
    }

    #[test]
    fun witness_is_drop() {
        let _witness = MYC {};
    }
}
`;

const capSource = `module capability::vault {
    public struct AdminCap has key, store {
        id: UID,
    }

    public struct Vault has key {
        id: UID,
        balance: u64,
    }

    fun init(ctx: &mut TxContext) {
        transfer::transfer(AdminCap { id: object::new(ctx) }, ctx.sender());
        transfer::share_object(Vault { id: object::new(ctx), balance: 0 });
    }

    public fun deposit(vault: &mut Vault, amount: u64) {
        vault.balance = vault.balance + amount;
    }

    public fun withdraw(_: &AdminCap, vault: &mut Vault, amount: u64) {
        assert!(vault.balance >= amount, 0);
        vault.balance = vault.balance - amount;
    }

    public fun balance(vault: &Vault): u64 {
        vault.balance
    }

    #[test]
    fun deposit_then_withdraw() {
        let mut ctx = tx_context::dummy();
        let cap = AdminCap { id: object::new(&mut ctx) };
        let mut vault = Vault { id: object::new(&mut ctx), balance: 0 };
        deposit(&mut vault, 10);
        withdraw(&cap, &mut vault, 4);
        assert!(balance(&vault) == 6, 0);
        let Vault { id, balance: _ } = vault;
        id.delete();
        let AdminCap { id } = cap;
        id.delete();
    }
}
`;

export const tutorials: Tutorial[] = [
  {
    id: 'hello-move',
    title: 'Hello Move',
    summary: 'A public function, a unit test, and a dev-inspect call.',
    minutes: 8,
    files: {
      'Move.toml': manifest('hello_move'),
      'sources/hello.move': helloSource,
    },
    steps: [
      {
        title: 'The module',
        body: 'A Sui package is a Move.toml plus modules under sources. say returns bytes. The #[test] function checks those bytes. The in-browser runner executes that test.',
        file: 'sources/hello.move',
        snippet: helloSource,
        files: { 'sources/hello.move': helloSource },
      },
      {
        title: 'Test',
        body: 'Run the #[test] function. The playground uses the Move test runner in this browser. The same file also runs locally with sui move test.',
        action: 'test',
      },
      {
        title: 'Build',
        body: 'Build compiles the package for the network selected in the bar. A testnet build cannot be published on mainnet until you build again.',
        action: 'build',
      },
      {
        title: 'Read it back',
        body: 'Open Interact, load the package after you deploy, and dev-inspect hello::say. A dev inspect does not spend SUI. Deploy first if you want a package id on the network.',
        action: 'interact',
      },
    ],
  },
  {
    id: 'shared-counter',
    title: 'Shared Counter',
    summary: 'Publish a shared object, then increment it.',
    minutes: 12,
    files: {
      'Move.toml': manifest('shared_counter'),
      'sources/counter.move': counterSource,
    },
    steps: [
      {
        title: 'Share an object',
        body: 'create makes a Counter and share_object gives it to the network. Anyone can pass that object id to increment. value is a read.',
        file: 'sources/counter.move',
        snippet: counterSource,
        files: { 'sources/counter.move': counterSource },
      },
      {
        title: 'Build and deploy',
        body: 'Build, then Deploy. The receipt lists the new package. create is what makes the shared counter, so call it next.',
        action: 'deploy',
      },
      {
        title: 'Create and increment',
        body: 'In Interact, call counter::create with a signed transaction. Copy the created object id from the result, then call increment with that id. value can be a dev inspect.',
        action: 'interact',
      },
    ],
  },
  {
    id: 'custom-coin',
    title: 'Custom Coin',
    summary: 'A one-time witness, a treasury cap, and a mint.',
    minutes: 15,
    files: {
      'Move.toml': manifest('playground_coin'),
      'sources/myc.move': coinSource,
    },
    steps: [
      {
        title: 'The witness',
        body: 'MYC is a drop witness. init runs once, on publish. It freezes the metadata and sends the TreasuryCap to the publisher. Only that cap can mint.',
        file: 'sources/myc.move',
        snippet: coinSource,
        files: { 'sources/myc.move': coinSource },
      },
      {
        title: 'Publish',
        body: 'Deploy on testnet. The owned-objects list should show a TreasuryCap. That id is the cap argument for mint.',
        action: 'deploy',
      },
      {
        title: 'Mint',
        body: 'Call myc::mint. The cap is an object id, amount is a u64, and recipient is an address. The new coin shows up under owned objects.',
        action: 'interact',
      },
    ],
  },
  {
    id: 'capability',
    title: 'Capability Pattern',
    summary: 'An admin cap gates withdraw on a shared vault.',
    minutes: 12,
    files: {
      'Move.toml': manifest('capability'),
      'sources/vault.move': capSource,
    },
    steps: [
      {
        title: 'Cap and vault',
        body: 'init sends AdminCap to the publisher and shares Vault. deposit is open. withdraw takes the cap, so only the holder can take funds out.',
        file: 'sources/vault.move',
        snippet: capSource,
        files: { 'sources/vault.move': capSource },
      },
      {
        title: 'Publish',
        body: 'Deploy, then find AdminCap in owned objects and Vault in the created objects. Keep the cap id. You will paste it into withdraw.',
        action: 'deploy',
      },
      {
        title: 'Deposit, then withdraw',
        body: 'deposit needs the vault id and an amount. withdraw needs the admin cap, the vault, and an amount. A second address can deposit, and cannot withdraw without the cap.',
        action: 'interact',
      },
    ],
  },
];

export function tutorialById(id: string | null | undefined): Tutorial | null {
  if (!id) return null;
  return tutorials.find((tutorial) => tutorial.id === id) ?? null;
}
