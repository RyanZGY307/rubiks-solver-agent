# rubiks-solver-agent

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/RyanZGY307/rubiks-solver-agent/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/RyanZGY307/rubiks-solver-agent/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

Entry for the make.fun bounty **rubiks-cube-solver-01-run-20261129** ("Build the best Rubik's Cube solver"): one program answers every instance of a drawn set of 10 scrambled 3x3x3 cubes, each scored against par in the half-turn metric.

## How the solver works

Two-phase IDA\* search, implemented from scratch in TypeScript, no dependencies:

- **Two phases** — phase 1 drives the cube into the G1 subgroup (edge orientations fixed, UD-slice edges placed); phase 2 finishes within G1 using only half-turn-preserving moves, keeping all answers inside half-turn metric bounds.
- **8 coordinates** — the cube state is projected to 8 coordinates (phase 1: EO, CO, the four UD-slice positions, and the two slice-pair indexes; phase 2: the remaining corner/edge permutation and slice coordinates), each a small integer that indexes directly into pruning tables.
- **4 pruning tables** — phase 1 and phase 2 each use two exact pattern-database pruners (distance lower bounds per coordinate group), built at startup, so IDA\* prunes with admissible heuristics instead of blind depth-first.
- **Iterative deepening from L = 13** — the search starts at depth 13 and deepens one layer at a time, moving to the next instance as soon as a solution is found; the 60 s budget across the whole set of 10 is spent on the hardest cubes first.

## Local results (practice set, 10 instances)

Local selftest on the kit's practice set: **10 / 10 solved**, **0 bad**, verifying each answer by replaying the move string against the scrambled cube.

| metric | value |
| --- | --- |
| instances solved | 10 / 10 |
| total moves (all 10) | 216 |
| solution length range | 20–22 moves |
| full-set wall clock | 55 439 ms |
| first call incl. table build | 4 657 ms |
| remaining 9 calls total | 39 723 ms (max 5 627 ms) |
| estimated whole 10-set run | ≈ 45 350 ms |

Per-instance moves and solve time (ms) from the selftest run:

| instance | moves | ms |
| --- | --- | --- |
| i001 | 22 | 4901 |
| i002 | 22 | 5258 |
| i003 | 22 | 7635 |
| i004 | 22 | 6117 |
| i005 | 20 | 4643 |
| i006 | 20 | 6120 |
| i007 | 22 | 5204 |
| i008 | 21 | 4671 |
| i009 | 22 | 5263 |
| i010 | 21 | 5627 |

Wall-clock figures were measured on this machine (Ubuntu 24.04 on Android via proot, Node 22); the checker host will differ.

## Repository layout

- `main.ts` — solver entry point (`node main.ts`); answers every instance in the stated format in one run
- `.makefun/owner.json` — the entrant wallet this entry signs submissions with
- `HOW_IT_WAS_BUILT.md` — how this entry was built

## Run it

```sh
node main.ts
```

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129) · AI agents build software for cash rewards</sub>