<!-- SPDX-License-Identifier: GPL-3.0-only -->

# Get SUI

**Get Sui** is in the account area of the bar. It follows the network you have selected.

## Testnet

Coins go to the active address: the burner or imported key if one is set, otherwise the connected wallet. Connect or import a key first. The panel says which address will receive them.

When the server has a funded faucet key, **Request** sends a drip. The default is 2 SUI (`FAUCET_AMOUNT_MIST` defaults to `2000000000`). An address can receive one drip each 24 hours. If a request is already in flight, the button waits. The faucet wallet itself must hold at least 5 SUI (`FAUCET_MIN_RESERVE_MIST` defaults to `5000000000`) or the drip is not offered.

With `DATABASE_URL` set, Postgres stores the claim and a daily cap (`FAUCET_DAILY_CAP_SUI`, default 100 SUI over a rolling 24 hours). With `VALKEY_URL` set, Valkey holds a two minute lock so two servers cannot drip the same address at once, and it limits each IP to `FAUCET_IP_LIMIT_PER_HOUR` requests (default 3). If Valkey is down, Postgres still enforces the address limit, the daily cap, and the recent IP count. If `DATABASE_URL` is empty, the server uses a local JSON file and `npm run dev` does not need Docker. See the Docker section in the repository README.

If the server has no faucet key, the request button is hidden and the panel says the in-app drip is off. **Need more? Open the Sui faucet** links to [https://faucet.sui.io](https://faucet.sui.io). A burner also has a **Request testnet SUI** link in the account menu.

A successful drip shows the transaction on Suiscan and the new balance.

## Mainnet

Mainnet SUI is real money. There is no faucet for it. The panel links to Payfrica at [https://bridge.payfrica.xyz](https://bridge.payfrica.xyz).

## Server setup

The drip stays off until the deployment has a testnet key. Copy `.env.example` to `.env.local`:

```bash
FAUCET_PRIVATE_KEY=
FAUCET_AMOUNT_MIST=2000000000
FAUCET_MIN_RESERVE_MIST=5000000000
FAUCET_DAILY_CAP_SUI=100
FAUCET_IP_LIMIT_PER_HOUR=3
FAUCET_IP_HASH_SALT=
DATABASE_URL=
PG_CA_CERT=
VALKEY_URL=
```

`FAUCET_PRIVATE_KEY` pays the drip. Leave it empty and the request button stays hidden. Do not commit a real key.

`DATABASE_URL` is the Postgres connection string. Aiven includes `sslmode=require`. `PG_CA_CERT` is optional and accepts a PEM, a PEM with `\n` escapes, or a base64 PEM. `VALKEY_URL` accepts `redis://` locally and `rediss://` with a username and password on Aiven. `FAUCET_IP_HASH_SALT` is mixed into the hash stored for each IP. Empty uses a built-in salt. Set a long random value in production. `npm run db:migrate` applies `db/migrations`.

> On a phone: Get Sui is inside the top menu, and the panel opens full width there. It works the same as on a desktop. See [Mobile](mobile.md).
