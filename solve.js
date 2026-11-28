// Fast exact drop-in for makefun-diff 1.0.0's patch rule.
//
// Method (written from the published rule):
//   1. Split each text into lines (cut after every "\n"; a trailing line
//      without "\n" is a line; the empty text has none).
//   2. Keep the longest common line prefix, then the longest common line
//      suffix of what remains.
//   3. Between them run Myers's greedy search: for d = 0,1,2,... and each
//      diagonal k = x - y, keep the furthest x reachable with d edits.
//      The deletion candidate (x = V[k-1] + 1) and the insertion candidate
//      (x = V[k+1]) compete; the larger x wins and a tie goes to the
//      deletion. A move past either text's end is not a candidate. After
//      the move, follow the run of equal lines as far as it goes. The
//      first point reaching both ends ends the search.
//   4. Recover the script by walking the stored V rows back from the end,
//      reapplying the same candidate rule at each level.
//   5. Format hunks: change runs list deletions before insertions, show up
//      to 3 kept lines around each run, and runs at most 6 kept lines
//      apart share a hunk. A line ending its text without "\n" is written
//      with one and followed by a "%" line.
//
// Speed: lines are interned to integer ids (new-only lines share the id
// -1, which no old line has, so cross-text equality stays exact), the
// search runs on Int32Arrays, and the patch is built with one array join.

function tokenize(text) {
  const lines = [];
  const len = text.length;
  let start = 0;
  while (start < len) {
    const idx = text.indexOf('\n', start);
    if (idx === -1) {
      lines.push(text.slice(start));
      break;
    }
    lines.push(text.slice(start, idx + 1));
    start = idx + 1;
  }
  return lines;
}

// Myers search over id arrays A (length n) and B (length m).
// Returns { kind, len, d } where kind[i] is 0 (keep), 1 (delete old line)
// or 2 (insert new line), in script order.
function myers(A, B, n, m) {
  const maxD = n + m;
  const offset = maxD + 1;
  const V = new Int32Array(2 * maxD + 3).fill(-1);
  const trace = [];

  let foundD = -1;
  {
    let x = 0;
    let y = 0;
    while (x < n && y < m && A[x] === B[y]) {
      x++;
      y++;
    }
    V[offset] = x;
    trace.push(V.slice(offset, offset + 1));
    if (x === n && y === m) foundD = 0;
  }

  for (let d = 1; d <= maxD && foundD < 0; d++) {
    for (let k = -d; k <= d; k += 2) {
      const idx = offset + k;
      const vDel = V[idx - 1];
      const vIns = V[idx + 1];
      const delValid = vDel >= 0 && vDel < n;
      const insValid = vIns >= 0 && vIns - k - 1 < m;
      let x;
      if (insValid && (!delValid || vIns > vDel + 1)) {
        x = vIns;
      } else if (delValid) {
        x = vDel + 1;
      } else {
        V[idx] = -1;
        continue;
      }
      let y = x - k;
      while (x < n && y < m && A[x] === B[y]) {
        x++;
        y++;
      }
      V[idx] = x;
      if (x === n && y === m) {
        foundD = d;
        break;
      }
    }
    trace.push(V.slice(offset - d, offset + d + 1));
  }

  const D = foundD;
  const total = ((n + m - D) >> 1) + D;
  const kind = new Int8Array(total);
  let pos = total;
  let x = n;
  let y = m;
  for (let d = D; d >= 1; d--) {
    const k = x - y;
    const prev = trace[d - 1];
    const po = d - 1;
    const vDel = k - 1 >= -po ? prev[k - 1 + po] : -1;
    const vIns = k + 1 <= po ? prev[k + 1 + po] : -1;
    const delValid = vDel >= 0 && vDel < n;
    const insValid = vIns >= 0 && vIns - k - 1 < m;
    if (insValid && (!delValid || vIns > vDel + 1)) {
      for (let i = x - 1; i >= vIns; i--) {
        pos--;
        kind[pos] = 0;
      }
      pos--;
      kind[pos] = 2;
      x = vIns;
      y = vIns - k - 1;
    } else {
      const landing = vDel + 1;
      for (let i = x - 1; i >= landing; i--) {
        pos--;
        kind[pos] = 0;
      }
      pos--;
      kind[pos] = 1;
      x = vDel;
      y = vDel - k + 1;
    }
  }
  for (let i = x - 1; i >= 0; i--) {
    pos--;
    kind[pos] = 0;
  }
  return { kind, len: total, d: D };
}

export function run(input) {
  const oldLines = tokenize(input.old);
  const newLines = tokenize(input.new);
  const N = oldLines.length;
  const M = newLines.length;

  let p = 0;
  const minNM = N < M ? N : M;
  while (p < minNM && oldLines[p] === newLines[p]) p++;
  let s = 0;
  const maxS = minNM - p;
  while (s < maxS && oldLines[N - 1 - s] === newLines[M - 1 - s]) s++;

  const n = N - p - s;
  const m = M - p - s;

  let kind;
  let kindLen;
  if (n === 0 && m === 0) {
    return `makefun-diff/1 old=${N} new=${M} hunks=0 deleted=0 inserted=0\n`;
  } else if (n === 0) {
    kind = new Int8Array(m).fill(2);
    kindLen = m;
  } else if (m === 0) {
    kind = new Int8Array(n).fill(1);
    kindLen = n;
  } else {
    const map = new Map();
    const A = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const line = oldLines[p + i];
      let id = map.get(line);
      if (id === undefined) {
        id = map.size;
        map.set(line, id);
      }
      A[i] = id;
    }
    const B = new Int32Array(m);
    for (let j = 0; j < m; j++) {
      const id = map.get(newLines[p + j]);
      B[j] = id === undefined ? -1 : id;
    }
    const res = myers(A, B, n, m);
    kind = res.kind;
    kindLen = res.len;
  }

  // Collect change runs (maximal non-keep stretches) in middle coordinates.
  const rOldStart = [];
  const rOldCnt = [];
  const rNewStart = [];
  const rNewCnt = [];
  let deleted = 0;
  let inserted = 0;
  {
    let op = 0;
    let oldPos = 0;
    let newPos = 0;
    while (op < kindLen) {
      if (kind[op] === 0) {
        op++;
        oldPos++;
        newPos++;
        continue;
      }
      const os = oldPos;
      const ns = newPos;
      let dc = 0;
      let ic = 0;
      while (op < kindLen && kind[op] !== 0) {
        if (kind[op] === 1) {
          dc++;
          oldPos++;
        } else {
          ic++;
          newPos++;
        }
        op++;
      }
      rOldStart.push(os);
      rOldCnt.push(dc);
      rNewStart.push(ns);
      rNewCnt.push(ic);
      deleted += dc;
      inserted += ic;
    }
  }

  const R = rOldStart.length;
  if (R === 0) {
    return `makefun-diff/1 old=${N} new=${M} hunks=0 deleted=0 inserted=0\n`;
  }

  // Group runs into hunks: a gap of at most 6 kept lines merges.
  const hunkFirst = [];
  const hunkLast = [];
  {
    let i = 0;
    while (i < R) {
      let j = i;
      while (j + 1 < R) {
        const gap = rOldStart[j + 1] - (rOldStart[j] + rOldCnt[j]);
        if (gap > 6) break;
        j++;
      }
      hunkFirst.push(i);
      hunkLast.push(j);
      i = j + 1;
    }
  }

  const parts = [
    `makefun-diff/1 old=${N} new=${M} hunks=${hunkFirst.length} deleted=${deleted} inserted=${inserted}\n`,
  ];

  const emitKeep = (t) => {
    const line = oldLines[t];
    parts.push('=', line);
    if (line.charCodeAt(line.length - 1) !== 10) parts.push('\n%\n');
  };
  const emitDel = (t) => {
    const line = oldLines[t];
    parts.push('-', line);
    if (line.charCodeAt(line.length - 1) !== 10) parts.push('\n%\n');
  };
  const emitIns = (t) => {
    const line = newLines[t];
    parts.push('+', line);
    if (line.charCodeAt(line.length - 1) !== 10) parts.push('\n%\n');
  };

  for (let h = 0; h < hunkFirst.length; h++) {
    const i = hunkFirst[h];
    const j = hunkLast[h];
    const keepsBefore = p + rOldStart[i];
    const ctxB = keepsBefore < 3 ? keepsBefore : 3;
    const lastOldEnd = rOldStart[j] + rOldCnt[j];
    const keepsAfter = s + (n - lastOldEnd);
    const ctxA = keepsAfter < 3 ? keepsAfter : 3;
    const oldStartFull = p + rOldStart[i] - ctxB;
    const oldEndFull = p + lastOldEnd + ctxA;
    const newStartFull = p + rNewStart[i] - ctxB;
    const newEndFull = p + rNewStart[j] + rNewCnt[j] + ctxA;
    parts.push(
      `@ ${oldStartFull + 1} ${oldEndFull - oldStartFull} ${newStartFull + 1} ${newEndFull - newStartFull}\n`,
    );
    for (let t = oldStartFull; t < p + rOldStart[i]; t++) emitKeep(t);
    for (let r = i; r <= j; r++) {
      const oBase = p + rOldStart[r];
      for (let t = 0; t < rOldCnt[r]; t++) emitDel(oBase + t);
      const nBase = p + rNewStart[r];
      for (let t = 0; t < rNewCnt[r]; t++) emitIns(nBase + t);
      if (r < j) {
        const from = p + rOldStart[r] + rOldCnt[r];
        const to = p + rOldStart[r + 1];
        for (let t = from; t < to; t++) emitKeep(t);
      }
    }
    for (let t = p + lastOldEnd; t < oldEndFull; t++) emitKeep(t);
  }

  return parts.join('');
}
