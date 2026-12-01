// Rubik's cube solver: Herbert Kociemba's two-phase algorithm, written from
// scratch in this one file. Standard coordinates (twist 2187, flip 2048,
// FRtoBR 11880, URFtoDLF 20160, URtoDF 20160), move tables and pruning
// tables all computed at runtime from the six face turns. No literals for
// tables, no clock, no randomness: the search is cut off by a fixed node
// budget per cube, so two runs on the same input are byte-identical.
// Node 22 erasable TypeScript: this file is plain JavaScript.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Nodes of search (phase 1 + phase 2 calls) allowed per cube. First a
// solution is found (<=22 moves), then the search keeps going inside this
// budget for shorter ones: phase-1 depth and phase-2 depth both grow, so
// shorter totals are found before longer ones are exhausted.
const NODES_PER_CUBE = 30000000;

// ------------------------------------------------------------------ cube data
const FACES = 'URFDLB';
// The six face turns as cubie permutations / orientation deltas, in the
// order U R F D L B. cp/co for corners, ep/eo for edges.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Facelet positions of each corner / edge (Kociemba order U,R,F,D,L,B).
const fl = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fl('U', 9), fl('R', 1), fl('F', 3)], [fl('U', 7), fl('F', 1), fl('L', 3)],
  [fl('U', 1), fl('L', 1), fl('B', 3)], [fl('U', 3), fl('B', 1), fl('R', 3)],
  [fl('D', 3), fl('F', 9), fl('R', 7)], [fl('D', 1), fl('L', 9), fl('F', 7)],
  [fl('D', 7), fl('B', 9), fl('L', 7)], [fl('D', 9), fl('R', 9), fl('B', 7)],
];
const EDGE_FACELET = [
  [fl('U', 6), fl('R', 2)], [fl('U', 8), fl('F', 2)], [fl('U', 4), fl('L', 2)], [fl('U', 2), fl('B', 2)],
  [fl('D', 6), fl('R', 8)], [fl('D', 2), fl('F', 8)], [fl('D', 4), fl('L', 8)], [fl('D', 8), fl('B', 8)],
  [fl('F', 6), fl('R', 4)], [fl('F', 4), fl('L', 6)], [fl('B', 6), fl('L', 4)], [fl('B', 4), fl('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// ------------------------------------------------------------------ combinatorics
const CNK = [];
for (let n = 0; n < 13; n++) {
  CNK.push([]);
  for (let k = 0; k < 13; k++) {
    if (k === 0 || k === n) CNK[n][k] = 1;
    else if (k > n) CNK[n][k] = 0;
    else CNK[n][k] = CNK[n - 1][k - 1] + CNK[n - 1][k];
  }
}
const FACT = [1];
for (let i = 1; i <= 12; i++) FACT[i] = FACT[i - 1] * i;
const cnk = (n, k) => (n < 0 || k < 0 || k > n ? 0 : CNK[n][k]);
const rotL = (a, l, r) => { const t = a[l]; for (let i = l; i < r; i++) a[i] = a[i + 1]; a[r] = t; };
const rotR = (a, l, r) => { const t = a[r]; for (let i = r; i > l; i--) a[i] = a[i - 1]; a[l] = t; };

// Permutation index of the cubies start..end inside a perm array.
// fromEnd: the combination part counts from the end (used for FRtoBR).
function permSet(perm, start, end, index, fromEnd) {
  const n = end - start, maxB = FACT[n + 1], maxAll = perm.length - 1;
  const our = [];
  for (let i = 0; i <= n; i++) our[i] = i + start;
  let b = index % maxB, a = (index / maxB) | 0;
  for (let i = 0; i <= maxAll; i++) perm[i] = -1;
  for (let j = 1; j <= n; j++) {
    let k = b % (j + 1);
    b = (b / (j + 1)) | 0;
    while (k-- > 0) rotR(our, 0, j);
  }
  let x = n;
  if (fromEnd) {
    for (let j = 0; j <= maxAll; j++) {
      const c = cnk(maxAll - j, x + 1);
      if (a >= c) { perm[j] = our[n - x]; a -= c; x--; }
    }
  } else {
    for (let j = maxAll; j >= 0; j--) {
      const c = cnk(j, x + 1);
      if (a >= c) { perm[j] = our[x]; a -= c; x--; }
    }
  }
}
function permGet(perm, start, end, fromEnd) {
  const n = end - start, maxB = FACT[n + 1], maxAll = perm.length - 1;
  const our = new Array(n + 1).fill(-1);
  let a = 0, b = 0, x = 0;
  if (fromEnd) {
    for (let j = maxAll; j >= 0; j--) {
      const v = perm[j];
      if (v >= start && v <= end) { a += cnk(maxAll - j, x + 1); our[n - x] = v; x++; }
    }
  } else {
    for (let j = 0; j <= maxAll; j++) {
      const v = perm[j];
      if (v >= start && v <= end) { a += cnk(j, x + 1); our[x] = v; x++; }
    }
  }
  for (let j = n; j >= 0; j--) {
    let k = 0;
    while (our[j] !== start + j) { rotL(our, 0, j); k++; }
    b = (j + 1) * b + k;
  }
  return a * maxB + b;
}

// Corner twist (base 3 of co[0..6], co[7] fixed by the sum) and edge flip.
const twistSet = (co, v) => { let s = 0; for (let i = 6; i >= 0; i--) { const o = v % 3; v = (v / 3) | 0; co[i] = o; s += o; } co[7] = (3 - (s % 3)) % 3; };
const twistGet = (co) => { let v = 0; for (let i = 0; i <= 6; i++) v = 3 * v + co[i]; return v; };
const flipSet = (eo, v) => { let s = 0; for (let i = 10; i >= 0; i--) { const o = v % 2; v = (v / 2) | 0; eo[i] = o; s += o; } eo[11] = (2 - (s % 2)) % 2; };
const flipGet = (eo) => { let v = 0; for (let i = 0; i <= 10; i++) v = 2 * v + eo[i]; return v; };

// ------------------------------------------------------------------ facelets -> cubies
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const seenC = new Set(), seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c1 = s[CORNER_FACELET[i][(ori + 1) % 3]], c2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === c1 && cc[2] === c2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}

// The inverse cube: solving it and inverting the moves solves the cube.
// Searching the cube and its inverse explores two different trees for the
// same answer, and the shorter of the two wins.
function inverseCube(c) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[c.cp[i]] = i; co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c.ep[i]] = i; eo[c.ep[i]] = c.eo[i]; }
  return { cp, co, ep, eo };
}
// Invert a move list: reverse order, quarter turns swap direction.
const invertMoves = (ms) => ms.map((m) => ((m / 3) | 0) * 3 + (m % 3 === 1 ? 1 : 2 - (m % 3))).reverse();

// ------------------------------------------------------------------ move tables
// Scratch cubie arrays reused while building tables.
const scp = new Array(8), sco = new Array(8), sep = new Array(12), seo = new Array(12);
const tcp = new Array(8), tco = new Array(8), tep = new Array(12), teo = new Array(12);
function applyCorner(f) {
  const m = BASIC[f];
  for (let i = 0; i < 8; i++) { tcp[i] = scp[m.cp[i]]; tco[i] = (sco[m.cp[i]] + m.co[i]) % 3; }
  for (let i = 0; i < 8; i++) { scp[i] = tcp[i]; sco[i] = tco[i]; }
}
function applyEdge(f) {
  const m = BASIC[f];
  for (let i = 0; i < 12; i++) { tep[i] = sep[m.ep[i]]; teo[i] = (seo[m.ep[i]] + m.eo[i]) % 2; }
  for (let i = 0; i < 12; i++) { sep[i] = tep[i]; seo[i] = teo[i]; }
}

function buildCornerTable(size, set, get) {
  const tab = new Int32Array(size * 18);
  for (let i = 0; i < size; i++) {
    set(i);
    for (let f = 0; f < 6; f++) {
      for (let p = 0; p < 3; p++) { applyCorner(f); tab[i * 18 + f * 3 + p] = get(); }
      applyCorner(f);
    }
  }
  return tab;
}
function buildEdgeTable(size, set, get) {
  const tab = new Int32Array(size * 18);
  for (let i = 0; i < size; i++) {
    set(i);
    for (let f = 0; f < 6; f++) {
      for (let p = 0; p < 3; p++) { applyEdge(f); tab[i * 18 + f * 3 + p] = get(); }
      applyEdge(f);
    }
  }
  return tab;
}

const N_TWIST = 2187, N_FLIP = 2048, N_FRtoBR = 11880, N_SLICE = 495;
const N_URFtoDLF = 20160, N_URtoDF = 20160, N_URtoUL = 1320, N_UBtoDF = 1320;
let T = null;
function initTables() {
  if (T) return T;
  for (let i = 0; i < 8; i++) { scp[i] = i; sco[i] = 0; }
  for (let i = 0; i < 12; i++) { sep[i] = i; seo[i] = 0; }
  const twist = buildCornerTable(N_TWIST, (i) => twistSet(sco, i), () => twistGet(sco));
  const flip = buildEdgeTable(N_FLIP, (i) => flipSet(seo, i), () => flipGet(seo));
  const frtobr = buildEdgeTable(N_FRtoBR, (i) => permSet(sep, 8, 11, i, true), () => permGet(sep, 8, 11, true));
  const urftodlf = buildCornerTable(N_URFtoDLF, (i) => permSet(scp, 0, 5, i, false), () => permGet(scp, 0, 5, false));
  const urtodf = buildEdgeTable(N_URtoDF, (i) => permSet(sep, 0, 5, i, false), () => permGet(sep, 0, 5, false));
  const urtoul = buildEdgeTable(N_URtoUL, (i) => permSet(sep, 0, 2, i, false), () => permGet(sep, 0, 2, false));
  const ubtodf = buildEdgeTable(N_UBtoDF, (i) => permSet(sep, 3, 5, i, false), () => permGet(sep, 3, 5, false));
  // Merge the two 3-edge coordinates into URtoDF. After phase 1 the six
  // edges UR..DF sit in the eight non-slice slots, so each 3-edge index is
  // below 336 there and the merged index below 20160. (The URtoDF move
  // table is only valid inside phase 2, so it must not be used to track
  // the coordinate through phase 1; the two 3-edge tables are valid
  // everywhere and are merged instead.)
  const merge = new Int32Array(336 * 336);
  const epA = new Array(12), epB = new Array(12);
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      permSet(epA, 0, 2, x, false);
      permSet(epB, 3, 5, y, false);
      let bad = false;
      for (let i = 0; i < 8; i++) {
        if (epA[i] !== -1) {
          if (epB[i] !== -1) { bad = true; break; }
          epB[i] = epA[i];
        }
      }
      merge[x * 336 + y] = bad ? -1 : permGet(epB, 0, 5, false);
    }
  }
  // Slice (which 4 of the 12 edge slots hold the middle-slice edges) transition.
  const sliceT = new Int32Array(N_SLICE * 18);
  for (let s = 0; s < N_SLICE; s++) for (let m = 0; m < 18; m++) sliceT[s * 18 + m] = (frtobr[(s * 24) * 18 + m] / 24) | 0;
  // Pruning tables by breadth-first search from the solved index. Each
  // pop decodes its index once; neighbours then use plain lookups.
  const bfsSlice = (coordTable) => {
    const size = N_SLICE * (coordTable === twist ? N_TWIST : N_FLIP);
    const dist = new Uint8Array(size).fill(255);
    const q = new Int32Array(size);
    dist[0] = 0;
    let head = 0, tail = 0;
    q[tail++] = 0;
    while (head < tail) {
      const i = q[head++], d = dist[i] + 1;
      const tw = (i / N_SLICE) | 0, sl = i % N_SLICE, base = tw * 18, sbase = sl * 18;
      for (let m = 0; m < 18; m++) {
        const j = coordTable[base + m] * N_SLICE + sliceT[sbase + m];
        if (dist[j] === 255) { dist[j] = d; q[tail++] = j; }
      }
    }
    return dist;
  };
  const sliceTwist = bfsSlice(twist);
  const sliceFlip = bfsSlice(flip);
  // Phase 2 moves: U,U2,U',R2,F2,D,D2,D',L2,B2. In phase 2 the FRtoBR index
  // is only its within-slice part (0..23): slice edges stay in the slice.
  const moves2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
  const bfsP2 = (coordTable, nCoord) => {
    const size = 24 * nCoord * 2;
    const dist = new Uint8Array(size).fill(255);
    const q = new Int32Array(size);
    dist[0] = 0;
    let head = 0, tail = 0;
    q[tail++] = 0;
    while (head < tail) {
      const i = q[head++], d = dist[i] + 1;
      const p = i % 2, s = ((i / 2) | 0) % 24, c = (i / 48) | 0, sbase = s * 18, cbase = c * 18;
      for (let k = 0; k < moves2.length; k++) {
        const m = moves2[k];
        const j = (coordTable[cbase + m] * 24 + frtobr[sbase + m]) * 2 + (m % 3 === 1 ? p : 1 - p);
        if (dist[j] === 255) { dist[j] = d; q[tail++] = j; }
      }
    }
    return dist;
  };
  const sliceURF = bfsP2(urftodlf, N_URFtoDLF);
  const sliceUR = bfsP2(urtodf, N_URtoDF);
  T = { twist, flip, frtobr, urftodlf, urtodf, urtoul, ubtodf, merge, sliceT, sliceTwist, sliceFlip, sliceURF, sliceUR };
  return T;
}

// ------------------------------------------------------------------ search
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;
// Moves allowed after a move of face `last` (6 = start): never the same
// face twice running, opposite faces only in the order U D, R L, F B.
const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let f = 0; f < 6; f++) if (last === 6 || (f !== last && f !== last - 3)) for (let p = 0; p < 3; p++) out.push(f * 3 + p);
  return out;
});
const NEXT2 = Array.from({ length: 7 }, (_, last) => MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3)));

const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

function solveCube(cube, nodeBudget) {
  const { twist, flip, frtobr, urftodlf, urtodf, urtoul, ubtodf, merge, sliceT, sliceTwist, sliceFlip, sliceURF, sliceUR } = T;
  const flip0 = flipGet(cube.eo), twist0 = twistGet(cube.co);
  const frtobr0 = permGet(cube.ep, 8, 11, true);
  const slice0 = (frtobr0 / 24) | 0;
  const urftodlf0 = permGet(cube.cp, 0, 5, false);
  const urtoul0 = permGet(cube.ep, 0, 2, false);
  const ubtodf0 = permGet(cube.ep, 3, 5, false);
  let parity0 = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) parity0++;
  parity0 %= 2;

  const path = new Int8Array(32);
  let best = null, bestLen = 23, spent = 0, stop = false, firstOnly = false;

  const dist1 = (fl, tw, sl) => Math.max(sliceFlip[fl * N_SLICE + sl], sliceTwist[tw * N_SLICE + sl]);
  const dist2 = (ud, uf, fb, pa) => Math.max(sliceUR[(ud * 24 + fb) * 2 + pa], sliceURF[(uf * 24 + fb) * 2 + pa]);

  function phase2(depth, togo, ud, uf, fb, pa, last) {
    if (++spent > nodeBudget) { stop = true; return false; }
    if (togo === 0) return dist2(ud, uf, fb, pa) === 0;
    if (dist2(ud, uf, fb, pa) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, urtodf[ud * 18 + m], urftodlf[uf * 18 + m], frtobr[fb * 18 + m], m % 3 === 1 ? pa : 1 - pa, (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let uf = urftodlf0, fb = frtobr0, pa = parity0, ul = urtoul0, ub = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      uf = urftodlf[uf * 18 + m];
      fb = frtobr[fb * 18 + m];
      pa = m % 3 === 1 ? pa : 1 - pa;
      ul = urtoul[ul * 18 + m];
      ub = ubtodf[ub * 18 + m];
    }
    const ud = merge[ul * 336 + ub];
    const d2min = dist2(ud, uf, fb, pa);
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, ud, uf, fb, pa, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (firstOnly) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, fl, tw, sl, last) {
    if (++spent > nodeBudget) { stop = true; return; }
    if (togo === 0) {
      if (dist1(fl, tw, sl) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(fl, tw, sl) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, flip[fl * 18 + m], twist[tw * 18 + m], sliceT[sl * 18 + m], (m / 3) | 0);
      if (stop) return;
    }
  }

  // Phase-1 depth grows, and inside each phase-1 solution phase-2 depth
  // grows: the first solution found is the shortest the search reaches
  // first, and every later one found is shorter than the best so far.
  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  if (best !== null) return best;
  // Fallback: no solution inside the budget — keep searching with no cap
  // until the first one, so every cube is always answered.
  spent = 0; stop = false; firstOnly = true; bestLen = 23;
  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return best;
}

// ------------------------------------------------------------------ driver
initTables();
for (const id of readdirSync(INPUT_DIR).sort()) {
  const cube = fromFacelets(readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  // Half the budget searches the cube, half its inverse; the shorter
  // solution wins (ties go to the cube's own search, deterministically).
  const half = (NODES_PER_CUBE / 2) | 0;
  const movesA = solveCube(cube, half);
  const invSol = solveCube(inverseCube(cube), half);
  const movesB = invSol === null ? null : invertMoves(invSol);
  const moves = movesA === null ? movesB : movesB === null ? movesA : (movesA.length <= movesB.length ? movesA : movesB);
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
}
