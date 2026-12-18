<!-- SPDX-License-Identifier: GPL-3.0-only -->

# Get SUI

**Get Sui** is in the account area of the bar. It follows the network you have selected.

## Testnet

Coins go to the active address: the burner or imported key if one is set, otherwise the connected wallet. Connect or import a key first. The panel says which address will receive them.

When the server has a funded faucet key, **Request** sends a drip. The default is 1 SUI (`FAUCET_AMOUNT_MIST` defaults to `1000000000`). An address can receive one drip each 24 hours. If a request is already in flight, the button waits. The faucet wallet itself must hold at least 3 SUI or the drip is not offered.

If the server has no faucet key, the request button is hidden and the panel says the in-app drip is off. **Need more? Open the Sui faucet** links to [https://faucet.sui.io](https://faucet.sui.io). A burner also has a **Request testnet SUI** link in the account menu.

A successful drip shows the transaction on Suiscan and the new balance.

## Mainnet

Mainnet SUI is real money. There is no faucet for it. The panel links to Payfrica at [https://bridge.payfrica.xyz](https://bridge.payfrica.xyz).

## Server setup

The drip stays off until the deployment has a testnet key. Copy `.env.example` to `.env.local`:

```bash
FAUCET_PRIVATE_KEY=
FAUCET_AMOUNT_MIST=1000000000
```

`FAUCET_PRIVATE_KEY` pays the drip. Leave it empty and the request button stays hidden. Do not commit a real key.

> On a phone: Get Sui is inside the top menu, and the panel opens full width there. It works the same as on a desktop. See [Mobile](mobile.md).
