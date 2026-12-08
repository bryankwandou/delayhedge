# dh_attest

Pinocchio program (no Anchor) that makes DelayHedge market resolution auditable.
The $PREDICT pm-AMM (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) lets only the market
authority resolve. Before resolving, that authority calls `attest` here and publishes the
flight evidence in a PDA, one per market, that can never be overwritten.

## Instruction 0: attest

Accounts:

| # | account | flags |
|---|---------|-------|
| 0 | authority | signer, writable, payer |
| 1 | market | read-only; owner must be pm-AMM; bytes 8..40 must equal authority |
| 2 | attestation PDA `["attest", market]` | writable, must not exist yet |
| 3 | system program | |

Data (little-endian): `tag u8 = 0 | outcome u8 | scheduled_arrival i64 | actual_arrival i64 | delay_minutes i32 | uri_len u8 | uri[uri_len]`
- outcome 1 = arrived >= threshold late or cancelled (actual_arrival = 0 if cancelled); 2 = on time (actual_arrival must be non-zero)
- uri: UTF-8, at most 120 bytes; data length must match exactly

## Attestation account (216 bytes, rent-exempt, owned by this program)

| offset | field |
|--------|-------|
| 0 | version u8 (=1) |
| 1 | outcome u8 |
| 2 | market [32] |
| 34 | authority [32] |
| 66 | scheduled_arrival i64 |
| 74 | actual_arrival i64 |
| 82 | delay_minutes i32 |
| 86 | attested_at i64 (Clock unix_timestamp) |
| 94 | bump u8 |
| 95 | uri_len u8 |
| 96 | uri [120], zero padded |

## Errors (Custom code)

1 InvalidTag, 2 InvalidData, 3 MissingSigner, 4 MarketNotPmAmm, 5 MarketTooShort,
6 NotMarketAuthority, 7 BadPda, 8 AlreadyAttested, 9 BadOutcome, 10 UriTooLong,
11 BadSystemProgram, 12 NotWritable.

## Build and test

Devnet has SIMD-0500 active (SBPF v0/v1/v2 rejected); platform-tools v1.52/v1.57 crash on this machine.

```
cargo build-sbf --tools-version v1.54 --arch v3
cd tests-svm && cargo test      # LiteSVM, runs the exact target/deploy/dh_attest.so
```

Clients: `app/src/attest.ts` (web3.js) and `app/scripts/attest.cjs` (operator CLI).
