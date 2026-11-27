// Faster drop-in for makefun-diff 1.0.0: returns exactly its patch string for
// every input { old, new }. Same greedy Myers search, same tie-break (deletion
// preferred on equal reach), same patch format; the speed comes from integer
// line IDs, typed-array frontiers, and allocation-free inner loops.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;

// Op codes for the edit script.
const KEEP = 0;
const DEL = 1;
const INS = 2;

/** Split a text into line parts and integer IDs. parts[i] is line i's text
 *  without its newline; the last line is "bare" when the text is non-empty
 *  and does not end in '\n'. Line identity includes newline presence, so
 *  newline lines and bare lines draw IDs from separate maps sharing one
 *  counter. */
function tokenize(text, mapNl, mapBare, counter) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const bare = parts[last] !== '';
  const len = last + (bare ? 1 : 0);
  const ids = new Int32Array(len);
  for (let i = 0; i < last; i++) {
    const part = parts[i];
    let id = mapNl.get(part);
    if (id === undefined) {
      id = counter.next++;
      mapNl.set(part, id);
    }
    ids[i] = id;
  }
  if (bare) {
    const part = parts[last];
    let id = mapBare.get(part);
    if (id === undefined) {
      id = counter.next++;
      mapBare.set(part, id);
    }
    ids[last] = id;
  }
  return { parts, ids, len, bare };
}

/** Greedy Myers search over A[a0..a1) and B[b0..b1) (integer line IDs),
 *  mirroring makefun-diff's conventions exactly: X = last consumed old index
 *  in middle coordinates (-1 for none), diagonal k = X - Y, deletion
 *  candidate X+1 from diagonal k-1, insertion candidate X from diagonal k+1,
 *  deletion wins ties, no edge pruning, snake after every move, first path
 *  reaching both ends wins. Returns the op stream in reverse order as
 *  parallel arrays (op codes and middle-coordinate line indices). */
function myers(A, a0, N, B, b0, M) {
  const maxEdit = N + M;
  const offset = maxEdit + 1;
  // Frontiers indexed by k + offset; -2 marks "no path". Every slot in the
  // active range is written each d (a value or -2), so no clearing pass runs.
  let prev = new Int32Array(2 * maxEdit + 3).fill(-2);
  let curr = new Int32Array(2 * maxEdit + 3).fill(-2);
  // Per-d backtrack records: pre-snake X and the chosen move (1 = deletion).
  const preX = [];
  const choice = [];

  // d = 0: snake from (-1, -1) on diagonal 0.
  let x = -1;
  let y = -1;
  while (x + 1 < N && y + 1 < M && A[a0 + x + 1] === B[b0 + y + 1]) {
    x++;
    y++;
  }
  preX.push(new Int32Array([-1]));
  choice.push(new Uint8Array([0]));
  if (x + 1 >= N && y + 1 >= M) return backtrack(preX, choice, 0, 0, x);

  prev[offset] = x;
  for (let d = 1; d <= maxEdit; d++) {
    const pre = new Int32Array(d + 1);
    const cho = new Uint8Array(d + 1);
    preX.push(pre);
    choice.push(cho);
    for (let k = -d, j = 0; k <= d; k += 2, j++) {
      const remX = prev[offset + k - 1];
      const addX = prev[offset + k + 1];
      const canRemove = remX !== -2 && remX + 1 < N;
      const canAdd = addX !== -2 && addX - k < M;
      if (!canRemove && !canAdd) {
        curr[offset + k] = -2;
        continue;
      }
      const byDeletion = canRemove ? remX + 1 : -2;
      const byInsertion = canAdd ? addX : -2;
      let cx;
      if (byDeletion >= byInsertion) {
        cx = byDeletion;
        cho[j] = 1;
      } else {
        cx = byInsertion;
        cho[j] = 0;
      }
      pre[j] = cx;
      let cy = cx - k;
      let sx = cx;
      while (sx + 1 < N && cy + 1 < M && A[a0 + sx + 1] === B[b0 + cy + 1]) {
        sx++;
        cy++;
      }
      curr[offset + k] = sx;
      if (sx + 1 >= N && cy + 1 >= M) return backtrack(preX, choice, d, k, sx);
    }
    const swap = prev;
    prev = curr;
    curr = swap;
  }
  throw new Error('makefun-diff: the search ended without reaching both ends');
}

/** Walk the recorded predecessors from (d, k, x) back to the start, emitting
 *  ops in reverse. */
function backtrack(preX, choice, d, k, x) {
  const ops = [];
  const idx = [];
  for (;;) {
    const j = (k + d) >> 1;
    const cx = preX[d][j];
    // Snake keeps: old lines cx+1 .. x.
    for (let i = x; i > cx; i--) {
      ops.push(KEEP);
      idx.push(i);
    }
    if (d === 0) break;
    if (choice[d][j] === 1) {
      ops.push(DEL);
      idx.push(cx);
      x = cx - 1;
      k = k - 1;
    } else {
      ops.push(INS);
      idx.push(cx - k);
      x = cx;
      k = k + 1;
    }
    d--;
  }
  return { ops, idx };
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const mapNl = new Map();
  const mapBare = new Map();
  const counter = { next: 0 };
  const a = tokenize(input.old, mapNl, mapBare, counter);
  const b = tokenize(input.new, mapNl, mapBare, counter);
  const n = a.len;
  const m = b.len;
  const A = a.ids;
  const B = b.ids;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  const lim = n < m ? n : m;
  while (prefix < lim && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  const limS = (n - prefix < m - prefix ? n - prefix : m - prefix);
  while (suffix < limS && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;

  // Build the change list directly from the op stream: prefix keeps, the
  // middle edit script, suffix keeps. A change is a stretch of deletions and
  // insertions between kept lines, at old line o and new line p.
  const changes = [];
  let deleted = 0;
  let inserted = 0;
  let o = prefix;
  let p = prefix;
  let cur = null;
  const mid = myers(A, prefix, n - suffix - prefix, B, prefix, m - suffix - prefix);
  const ops = mid.ops;
  const idx = mid.idx;
  for (let t = ops.length - 1; t >= 0; t--) {
    const op = ops[t];
    if (op === KEEP) {
      o++;
      p++;
      cur = null;
    } else if (op === DEL) {
      if (cur === null) {
        cur = { o, p, dels: 0, ins: 0 };
        changes.push(cur);
      }
      cur.dels++;
      o++;
      deleted++;
    } else {
      if (cur === null) {
        cur = { o, p, dels: 0, ins: 0 };
        changes.push(cur);
      }
      cur.ins++;
      p++;
      inserted++;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h === undefined ? undefined : h[h.length - 1];
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const aParts = a.parts;
  const bParts = b.parts;
  const aBareAt = a.bare ? n - 1 : -1;
  const bBareAt = b.bare ? m - 1 : -1;
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = first.o - CONTEXT > 0 ? first.o - CONTEXT : 0;
    const newStart = first.p - (first.o - oldStart);
    const afterRaw = n - (last.o + last.dels);
    const after = afterRaw < CONTEXT ? afterRaw : CONTEXT;
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(at === aBareAt ? `=${aParts[at]}\n%\n` : `=${aParts[at]}\n`);
      for (let i = 0; i < c.dels; i++) {
        const li = c.o + i;
        out.push(li === aBareAt ? `-${aParts[li]}\n%\n` : `-${aParts[li]}\n`);
      }
      for (let i = 0; i < c.ins; i++) {
        const li = c.p + i;
        out.push(li === bBareAt ? `+${bParts[li]}\n%\n` : `+${bParts[li]}\n`);
      }
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(at === aBareAt ? `=${aParts[at]}\n%\n` : `=${aParts[at]}\n`);
  }
  return out.join('');
}
