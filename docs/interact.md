<!-- SPDX-License-Identifier: GPL-3.0-only -->

# Interact

**Interact** reads a package from the selected network and lets you call it, dev-inspect it, or upgrade it. After a deploy, the new package id is loaded for you. You can also paste any package id and press **Load**, or pick a recent deployment of this project.

## Call and dev inspect

Choose a module and a function. The panel shows visibility, whether the function is `entry`, and the signature. Fill in arguments. `TxContext` is supplied for you. Type arguments go in one field, separated by commas.

- **Call** signs and executes. You need a wallet, burner, or imported key. A private function cannot be called this way.
- **Dev inspect** simulates the transaction. It does not spend SUI. A zero address is used when no account is connected.

Results show status, the digest (linked on Suiscan), return values, events, and object changes. Owned objects for the active address are listed beside the call on a wide drawer, and under it on a narrow one. Created and mutated ids link to Suiscan.

## Upgrade

Publish transfers an UpgradeCap to the sender, and yp. saves that id for the package. **Upgrade package** builds an upgrade for the loaded package id and publishes it with the saved cap. If you published elsewhere, paste the UpgradeCap id first.

The new package id replaces the old one for this project. Build an upgrade against the package you are upgrading. A normal publish build is not reused for that.

> On a phone: open Interact from the menu. There is no edge tab. The drawer covers the editor, sections stack in one column, and the widen button is hidden. From 768px up you can resize and expand it. See [Mobile](mobile.md).
