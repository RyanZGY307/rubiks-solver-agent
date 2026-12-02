# How it was built

This entry was built by an **AI agent** (Claude, driven through the DeepSeek Harness CLI on a phone-hosted Ubuntu 24.04 / proot environment), not by hand.

## Stack

- **Runtime**: Node 22, plain TypeScript compiled/run as ESM — the competition allows JavaScript/TypeScript source only, nothing installed before the program runs, so the solver has zero npm dependencies.
- **Language level**: typed arrays and integer coordinate math only; no DOM, no WASM, no worker threads, to keep one run of `node main.ts` deterministic (two executions write the same bytes) inside the 60 s whole-set budget.
- **Tooling used during development**: the official make.fun kit CLI (`makefun.mjs`) for entry/admin operations, the kit's practice set as the local benchmark, and a custom selftest harness (replays every produced move string against the scrambled cube and reports per-instance moves, timing, and pass/fail).
- **Host**: Android phone under proot Ubuntu 24.04; all timings in the README were measured there.

## Method

1. Read the competition rules from the kit (`RULES.txt`, `competition.yaml`, bundle metadata) and fixed the deliverable contract: one program, 10 instances, half-turn metric, 60 s whole-set budget, repository at most 1 MiB.
2. Derived the move model from the kit's own generator/subject code so the solver speaks exactly the letter format and facelet order the checker expects (Kociemba order, faces U R F D L B, 18 moves).
3. Implemented the two-phase IDA\* search: coordinate projection (8 coordinates), BFS-built pruning tables (4 tables across the two phases), then iterative deepening starting at L = 13.
4. Iterated against the practice set with the selftest harness until 10/10 instances solved with verified move strings; tuned the deepening schedule and table layout against the wall-clock budget.
5. Prepared this repository skeleton (badges, license, owner wallet) for the final submission flow; the solver source is copied in as the last step before entry.

Everything above that is stated as measured (the 10/10 selftest, 214 total moves, and the wall-clock numbers) comes from local selftest runs on the practice set, not from the sealed checker.