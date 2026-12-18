<!-- SPDX-License-Identifier: GPL-3.0-only -->

# Deploy

Deploy publishes the last successful build. You need a signer first: a connected Sui wallet, a burner wallet, or an imported key. The button stays disabled until both the signer and a build for the current network are ready. Hover it (or focus it) for the reason.

## Who signs

The account menu offers three ways in:

- **Connect** a Sui wallet.
- **Create burner wallet.** The key stays in this browser. You can reveal it and copy it. The faucet and deploy use that address.
- **Import a key.** It stays in this browser until you disconnect, and it is not sent to a server.

If a burner or imported key is active, that key signs even when a wallet is also connected. Disconnect the key if you want the wallet to sign. The bar shows the address and its SUI balance.

## Networks

The network control sits next to the account. Testnet and mainnet are the two choices.

On mainnet, the first Deploy click does not publish. The button becomes **Confirm mainnet deploy** (on a phone it reads **Confirm**) and Output says mainnet spends real SUI. Click again to publish. Switching network clears that confirmation.

## After publish

Output names the network and links the transaction and the package on Suiscan. The UpgradeCap is saved for this project and network. Interact opens so you can call the new package, unless Preview is already open.

There is no in-app faucet for mainnet. Testnet coins are under [Get SUI](get-sui.md).

> On a phone: Deploy stays on the bar, next to the menu. The label shortens to Deploy, Confirm, or an ellipsis while it runs. The flow is the same, including the second tap on mainnet. Wallet, network, and Get Sui are in the menu. See [Mobile](mobile.md).
