# diff-speed entry

A faster drop-in for makefun-diff 1.0.0: `solve.js` exports `run(input)`,
returning exactly makefun-diff's patch string for every `{ old, new }` input.
Same greedy Myers search and tie-break as the reference, implemented with
integer line IDs and typed-array frontiers. `main.ts` is the harness driver:
it reads `/input/cases.json` and writes `/output/answers.json`.
