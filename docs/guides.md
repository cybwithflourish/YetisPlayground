<!-- SPDX-License-Identifier: GPL-3.0-only -->

# Guides

The home page lists 14 hands-on guides. Each one opens as its own project, with the guide beside the editor. This page only tells you how to use them. The lessons stay in the editor, so they are not copied here.

Theory on each guide is short, and the **Read more** links go to docs.sui.io (or the Move Book for language topics). Then **Practice** is a sequence of steps.

## How a guide behaves

- The home filters are All, Fundamentals, Tokens & NFTs, On-chain patterns, and Transactions & TS. Six cards show until you expand the list.
- Opening a card creates a project and loads `?tutorial=` for that guide.
- **Theory** and **Practice** are tabs. Practice shows the step count.
- A step can include tasks, a hint behind a disclosure, and a snippet.
- **Apply checkpoint** writes that step's files into the project. **Apply solution** writes the known-good answer. Both say which files they replace.
- **Check my work** runs the package tests.
- A step can also offer Build, Test, Deploy, or Interact. Those run the same actions as the bar.
- On a coarse pointer (a phone), applying a checkpoint does not focus the editor, so the on-screen keyboard stays down.

> On a phone: the guide does not open by itself, even from a tutorial link. Open it from the menu. It is a bottom sheet over the lower part of the editor (at least 45% of the frame, at most 78%). From 768px to 1099px it floats. At 1100px and wider it docks beside the code, which is the comfortable way to follow a lesson. See [Mobile](mobile.md).

## Fundamentals

| Guide | Level | Time | What you practice |
| --- | --- | --- | --- |
| Hello Move | Beginner | 8 min | A module, a public function, and a unit test. |
| Shared Counter | Beginner | 12 min | A shared object anyone can write to, with an owner-only reset. |
| Objects & ownership | Beginner | 15 min | Owned, shared, frozen, and wrapped objects in one module. |
| Dynamic fields | Intermediate | 15 min | Typed fields and child objects added after an object exists. |
| Transfer to object | Intermediate | 15 min | Send objects to an object id and receive them with Receiving. |

## Tokens & NFTs

| Guide | Level | Time | What you practice |
| --- | --- | --- | --- |
| Custom coin (Currency standard) | Beginner | 15 min | Register a coin in the Coin Registry, then mint and burn it. |
| Object Display | Intermediate | 12 min | Tell wallets and explorers how to render your objects. |
| NFTs & Kiosk | Intermediate | 20 min | Mint an NFT, list it in a Kiosk, and sell it under a TransferPolicy. |
| Closed-loop & regulated tokens | Advanced | 20 min | Loyalty points with a TokenPolicy, plus a coin with a deny list. |

## On-chain patterns

| Guide | Level | Time | What you practice |
| --- | --- | --- | --- |
| Capability pattern | Beginner | 12 min | An admin cap gates withdrawals from a shared vault. |
| Flash loans (hot potato) | Intermediate | 15 min | Borrow and repay in one transaction, enforced by a receipt with no abilities. |
| Clock & randomness | Intermediate | 15 min | A time capsule with Clock and a fair dice roll with Random. |
| Package upgrades | Advanced | 18 min | Versioned shared objects, migrations, and UpgradeCap policies. |

## Transactions & TS

| Guide | Level | Time | What you practice |
| --- | --- | --- | --- |
| Programmable transactions (PTBs) | Intermediate | 20 min | Chain SplitCoins, two Move calls, and a transfer in one TypeScript transaction. |
