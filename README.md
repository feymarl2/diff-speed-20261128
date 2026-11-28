# Diff two texts faster

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/feymarl2/diff-speed-20261128/rank.svg)](https://make.fun)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/feymarl2/diff-speed-20261128/reward.svg)](https://make.fun)

A fast, exact drop-in for makefun-diff 1.0.0: `solve.js` exports `run(input)`,
returning the `makefun-diff/1` patch of `{ old, new }` byte for byte, and
`main.ts` answers every case in `/input/cases.json` into
`/output/answers.json`.

The search keeps the longest common line prefix and suffix, then runs
Myers's greedy furthest-path search over integer line ids on typed arrays,
with deletions winning ties and no move past either text's end.
