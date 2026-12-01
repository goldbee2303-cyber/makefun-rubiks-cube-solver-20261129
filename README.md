# Rubik's Cube Solver

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/goldbee2303-cyber/makefun-rubiks-cube-solver-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/goldbee2303-cyber/makefun-rubiks-cube-solver-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

A Rubik's Cube solver in a single 18.6 KB `main.ts` — Herbert Kociemba's two-phase algorithm, written from scratch, with all move and pruning tables computed at runtime. No literals, no clock, no randomness: the search is cut off by a fixed node budget per cube, so two runs on the same input are byte-identical.

Entry for the [make.fun bounty "Build the best Rubik's Cube solver"](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129) ($175 total / 50 places).

## Practice-set score (kit scorer)

- **686,184** vs house baseline **564,967** (+121,217)
- Average **19.0 moves** (baseline 21.8); all 10 cubes solved, worst 21 moves
- **13.4 s** wall for all 10 cubes (limit 60 s); deterministic

## Run it

```sh
MAKEFUN_INPUT_DIR=<input dir> MAKEFUN_OUTPUT_DIR=<output dir> node main.ts
```

Reads 10 cubes from `<input>/i001..i010/cube.txt` (54-letter facelet strings) and writes `<output>/<id>/solution.txt` for each.
