-- SPDX-License-Identifier: GPL-3.0-only
-- Claim state and the audit log. schema_migrations is created by scripts/db-migrate.ts.

CREATE TABLE IF NOT EXISTS faucet_claims (
  address text PRIMARY KEY,
  claimed_at timestamptz NOT NULL,
  pending boolean NOT NULL DEFAULT false,
  digest text,
  amount_mist bigint NOT NULL CHECK (amount_mist > 0),
  claim_token text
);

CREATE TABLE IF NOT EXISTS faucet_requests (
  id bigserial PRIMARY KEY,
  address text NOT NULL,
  ip_hash text NOT NULL,
  amount_mist bigint NOT NULL CHECK (amount_mist > 0),
  status text NOT NULL CHECK (status IN ('pending', 'sent', 'failed')),
  digest text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS faucet_requests_created_at_idx
  ON faucet_requests (created_at);

CREATE INDEX IF NOT EXISTS faucet_requests_ip_hash_created_at_idx
  ON faucet_requests (ip_hash, created_at);
