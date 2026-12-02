// A two-phase Rubik's cube solver for rubiks-cube-solver-01 run 20261129.
//
// The classic Kociemba two-phase split, written my way:
//   * cubie model on a flat 20-entry state (8 corners, 12 edges); the six quarter
//     turns are source-index + orientation-delta tables, and the 18 moves of the
//     half-turn metric are built by composition.
//   * coordinates: corner twist, edge flip, E-slice choice, corner permutation,
//     UD-edge permutation; each with a move-transition table.
//   * pruning tables: BFS over (E-slice x twist), (E-slice x flip), corner
//     permutation and UD-edge permutation.
//   * search: iterative deepening over the TOTAL length, ascending. Phase-1 IDA*
//     enumerates G1 states of depth d1; each one hands the rest of the bound to
//     phase-2 IDA* over <U,D,R2,L2,F2,B2>. The first solution of a level is kept,
//     and the level above it is only run while a shorter solution is still open.
//     Every search is cut off by NODE BUDGETS, never by the clock, so the two
//     executions of one set answer byte for byte the same.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const IN_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// ------------------------------------------------------------------ 1. moves

// Six quarter turns: entry i says the cubie that lands on slot i comes from
// slot SRC[i] and gains ADD[i] on its orientation. Slots: 0-7 corners, 8-19
// edges, both in cubie order (URF UFL ULB UBR DFR DLF DBL DRB /
// UR UF UL UB DR DF DL DB FR FL BL BR).
const QC = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const QA = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const QES = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const QEA = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];
const QCORNER = (f) => QC[f];
const QAORNER = (f) => QA[f];

const NMOVES = 18;
export const SRC = new Int8Array(NMOVES * 40);
export const ADD = new Int8Array(NMOVES * 40);
const FACE_OF = new Int8Array(NMOVES);

// Special-case construction: for each face write the quarter turns straight in,
// then compose them into the half turn and the counter-clockwise quarter. Every
// move therefore holds two 20-slot blocks: [0..19] source cubie per slot and
// [20..39] the orientation added on top.
const CORNER_SRC = [QCORNER(0),QCORNER(1),QCORNER(2),QCORNER(3),QCORNER(4),QCORNER(5)];
const CORNER_ADD = [QAORNER(0),QAORNER(1),QAORNER(2),QAORNER(3),QAORNER(4),QAORNER(5)];
const EDGE_SRC = QES, EDGE_ADD = QEA;

function composeInto(dst, m, n) {
  // write "m then n" at block index dst
  const a = m * 40, b = n * 40, d = dst * 40;
  for (let i = 0; i < 20; i++) {
    const s = SRC[b + i];
    SRC[d + i] = SRC[a + s];
    ADD[d + i] = ADD[a + s] + ADD[b + i];
  }
}

{
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 8; i++) {
      SRC[(3 * f + 0) * 40 + i] = CORNER_SRC[f][i];
      ADD[(3 * f + 0) * 40 + i] = CORNER_ADD[f][i];
      SRC[(3 * f + 1) * 40 + i] = CORNER_SRC[f][i];
      ADD[(3 * f + 1) * 40 + i] = 0;
      SRC[(3 * f + 2) * 40 + i] = CORNER_SRC[f][i];
      ADD[(3 * f + 2) * 40 + i] = 0;
    }
    for (let i = 0; i < 12; i++) {
      SRC[(3 * f + 0) * 40 + 8 + i] = EDGE_SRC[f][i] + 8;
      ADD[(3 * f + 0) * 40 + 8 + i] = EDGE_ADD[f][i];
      SRC[(3 * f + 1) * 40 + 8 + i] = EDGE_SRC[f][i] + 8;
      ADD[(3 * f + 1) * 40 + 8 + i] = 0;
      SRC[(3 * f + 2) * 40 + 8 + i] = EDGE_SRC[f][i] + 8;
      ADD[(3 * f + 2) * 40 + 8 + i] = 0;
    }
    FACE_OF[3 * f + 0] = f; FACE_OF[3 * f + 1] = f; FACE_OF[3 * f + 2] = f;
  }
  for (let f = 0; f < 6; f++) {
    const i = 3 * f;
    composeInto(i + 1, i + 0, i + 0);                        // half turn
    composeInto(i + 2, i + 1, i + 0);                        // ccw quarter
  }

}

export const G1_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U U2 U' D D2 D' R2 L2 F2 B2
const G1_FACE = new Int8Array(G1_MOVES.length);
for (let i = 0; i < G1_MOVES.length; i++) G1_FACE[i] = FACE_OF[G1_MOVES[i]];
const FACES = 'URFDLB';
const SUFFIX = ['', '2', "'"];
export const moveName = (m) => FACES[FACE_OF[m]] + SUFFIX[m % 3];

// A state is two parallel arrays: which cubie sits in each slot, and that
// cubie's orientation. Keeping them apart keeps the move tables cheap: the
// permutation alone is a gather, the orientation is a gather plus a delta.
export function apply(sp, so, m, dp, doa) {
  const b = m * 40;
  for (let i = 0; i < 8; i++) {
    const s = SRC[b + i];
    dp[i] = sp[s];
    doa[i] = (so[s] + ADD[b + i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    const s = SRC[b + 8 + i];
    dp[8 + i] = sp[s];
    doa[8 + i] = (so[s] + ADD[b + 8 + i]) % 2;
  }
}
const isSolvedState = (sp, so) => {
  for (let i = 0; i < 20; i++) if (sp[i] !== i || so[i] !== 0) return false;
  return true;
};

// ------------------------------------------------------------- 2. coordinates

export const CNK = (() => {
  const t = new Int16Array(13 * 13);
  for (let n = 0; n < 13; n++) for (let k = 0; k <= n; k++)
    t[n * 13 + k] = (k === 0 || k === n) ? 1 : t[(n - 1) * 13 + k - 1] + t[(n - 1) * 13 + k];
  return (n, k) => (k < 0 || k > n ? 0 : t[n * 13 + k]);
})();

const N_TWIST = 2187, N_FLIP = 2048, N_ESLICE = 495, N_PERM8 = 40320;
export const twistOf = (so) => { let t = 0, p = 1; for (let i = 0; i < 7; i++) { t += so[i] * p; p *= 3; } return t; };
export const flipOf = (so) => { let t = 0, p = 1; for (let i = 0; i < 11; i++) { t += so[8 + i] * p; p *= 2; } return t; };
const esliceRank = (bits) => { let r = 0, c = 0; for (let i = 0; i < 12; i++) if (bits & (1 << i)) { c++; r += CNK(i, c); } return r; };
export const esliceOf = (sp) => { let b = 0; for (let i = 0; i < 12; i++) if (sp[8 + i] >= 8) b |= 1 << i; return esliceRank(b); };

export function permIndex8(arr) {
  let idx = 0;
  for (let i = 0; i < 7; i++) {
    let c = 0;
    for (let j = i + 1; j < 8; j++) if (arr[j] < arr[i]) c++;
    idx = idx * (8 - i) + c;
  }
  return idx;
}
export function permDecode8(idx, out) {
  // The index is a mixed-radix Lehmer code whose least significant digit sits
  // at i = 6, so the digits come off in reverse and the cubies are placed from
  // slot 0 up, each taking the d-th still-free cubie.
  const c = new Int8Array(8);
  for (let i = 6; i >= 0; i--) {
    c[i] = idx % (8 - i);
    idx = (idx / (8 - i)) | 0;
  }
  const avail = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = 0; i < 8; i++) {
    out[i] = avail[c[i]];
    avail.splice(c[i], 1);
  }
}

// ------------------------------------------------------------ 3. tables (BFS)

export const TW = new Int16Array(N_TWIST * NMOVES);
export const FL = new Int16Array(N_FLIP * NMOVES);
export const ES = new Int16Array(N_ESLICE * NMOVES);
export const CP = new Int32Array(N_PERM8 * G1_MOVES.length);
export const UD = new Int32Array(N_PERM8 * G1_MOVES.length);

function buildTransitionTables() {
  const co = new Int8Array(8), eo = new Int8Array(12), out = new Int8Array(12);
  for (let tv = 0; tv < N_TWIST; tv++) {
    let x = tv, s = 0;
    for (let i = 0; i < 7; i++) { co[i] = x % 3; s += co[i]; x = (x / 3) | 0; }
    co[7] = (3 - (s % 3)) % 3;
    for (let m = 0; m < NMOVES; m++) {
      const b = m * 40;
      for (let i = 0; i < 8; i++) out[i] = co[SRC[b + i]] + ADD[b + i];
      let y = 0, p = 1;
      for (let i = 0; i < 7; i++) { y += (out[i] % 3) * p; p *= 3; }
      TW[tv * NMOVES + m] = y;
    }
  }
  for (let fv = 0; fv < N_FLIP; fv++) {
    let x = fv, s = 0;
    for (let i = 0; i < 11; i++) { eo[i] = x % 2; s += eo[i]; x = (x / 2) | 0; }
    eo[11] = s & 1;
    for (let m = 0; m < NMOVES; m++) {
      const b = m * 40 + 8;
      for (let i = 0; i < 12; i++) out[i] = eo[SRC[b + i] - 8] + ADD[b + i];
      let y = 0, p = 1;
      for (let i = 0; i < 11; i++) { y += (out[i] % 2) * p; p *= 2; }
      FL[fv * NMOVES + m] = y;
    }
  }
  const bits = new Int8Array(12);
  for (let ev = 0; ev < N_ESLICE; ev++) {
    bits.fill(0);
    let r = ev;
    for (let j = 4; j >= 1; j--) {
      let i = j - 1;
      while (CNK(i + 1, j) <= r) i++;
      bits[i] = 1;
      r -= CNK(i, j);
    }
    for (let m = 0; m < NMOVES; m++) {
      const b = m * 40 + 8;
      // bits[] marks the SLOTS holding E-slice cubies. A move sends the cubie
      // of slot j to the slot i whose source is j, so the new slot set is the
      // image of bits under that slot map.
      let nb = 0;
      for (let i = 0; i < 12; i++) if (bits[SRC[b + i] - 8]) nb |= 1 << i;
      ES[ev * NMOVES + m] = esliceRank(nb);
    }
  }
  const p = new Int8Array(8), ep = new Int8Array(8), q = new Int8Array(8);
  for (let idx = 0; idx < N_PERM8; idx++) {
    permDecode8(idx, p);      // which corner sits in each corner slot
    permDecode8(idx, ep);     // which UD edge sits in each UD-edge slot
    for (let j = 0; j < G1_MOVES.length; j++) {
      const m = G1_MOVES[j], b = m * 40;
      for (let i = 0; i < 8; i++) q[i] = p[SRC[b + i]];
      CP[idx * G1_MOVES.length + j] = permIndex8(q);
      for (let i = 0; i < 8; i++) q[i] = ep[SRC[b + 8 + i] - 8];
      UD[idx * G1_MOVES.length + j] = permIndex8(q);
    }
  }
  const p4 = new Int8Array(4), q4 = new Int8Array(4);
  for (let idx = 0; idx < 24; idx++) {
    permDecode4(idx, p4);     // which E-slice edge sits in each E-slice slot
    for (let j = 0; j < G1_MOVES.length; j++) {
      const b = G1_MOVES[j] * 40;
      for (let i = 0; i < 4; i++) q4[i] = p4[SRC[b + 16 + i] - 16];
      EP4[idx * G1_MOVES.length + j] = permIndex4(q4);
    }
  }
}
export function buildEp4Distances() {
  D_EP4.fill(255, 0, 24);
  const q = new Int32Array(24);
  let head = 0, tail = 0;
  D_EP4[0] = 0; q[tail++] = 0;
  while (head < tail) {
    const cur = q[head++], d = D_EP4[cur];
    for (let i = 0; i < G1_MOVES.length; i++) {
      const ni = EP4[cur * G1_MOVES.length + i];
      if (D_EP4[ni] === 255) { D_EP4[ni] = d + 1; q[tail++] = ni; }
    }
  }
}

export const D_ST = new Uint8Array(N_ESLICE * N_TWIST);
export const D_SF = new Uint8Array(N_ESLICE * N_FLIP);
export const D_CP = new Uint8Array(N_PERM8);
export const D_UD = new Uint8Array(N_PERM8);
export const EP4 = new Int16Array(24 * G1_MOVES.length);
export const D_EP4 = new Uint8Array(24);
// The four E-slice edges (edge slots 8..11 of the cubie array). G1 moves keep
// this set of four slots, so their internal order is a 4! coordinate that phase
// 2 must also drive to zero before the cube is actually solved.
export function permIndex4(arr) {
  let idx = 0;
  for (let i = 0; i < 3; i++) {
    let c = 0;
    for (let j = i + 1; j < 4; j++) if (arr[j] < arr[i]) c++;
    idx = idx * (4 - i) + c;
  }
  return idx;
}
function permDecode4(idx, out) {
  // Mixed-radix Lehmer code over 4 slots: digits at i=0..2 use radices 4,3,2
  // and the last digit is forced to 0. It must still be WRITTEN to out[3]:
  // `out` is a caller-owned scratch array reused across indices, so leaving
  // slot 3 untouched leaks the previous call's value and corrupts every EP4
  // table row that depends on it.
  for (let i = 3; i >= 0; i--) {
    out[i] = idx % (4 - i);
    idx = (idx / (4 - i)) | 0;
  }
  const used = [false, false, false, false];
  for (let i = 0; i < 4; i++) {
    let c = out[i], v = 0;
    while (true) { if (!used[v]) { if (c === 0) break; c--; } v++; }
    out[i] = v; used[v] = true;
  }
  return out;
}
export const eslice4Of = (sp) => permIndex4([sp[16] - 8, sp[17] - 8, sp[18] - 8, sp[19] - 8]);

// Distance over a product of two independent coordinates, each with its own
// move table: the outer coordinate groups the entries, the inner one strides
// inside a group. Unreachable combinations stay 255 and prune the search.
function bfs2(table, stride, transA, transB, groups) {
  const total = groups * stride;
  table.fill(255, 0, total);
  const q = new Int32Array(total);
  let head = 0, tail = 0;
  table[0] = 0; q[tail++] = 0;
  while (head < tail) {
    const cur = q[head++], d = table[cur];
    const a = (cur / stride) | 0, b = cur % stride;
    const ta = a * NMOVES, tb = b * NMOVES;
    for (let m = 0; m < NMOVES; m++) {
      const ni = transA[ta + m] * stride + transB[tb + m];
      if (table[ni] === 255) { table[ni] = d + 1; q[tail++] = ni; }
    }
  }
}
function bfs2Start(table, stride, transA, transB, groups, start) {
  const total = groups * stride;
  table.fill(255, 0, total);
  const q = new Int32Array(total);
  let head = 0, tail = 0;
  table[start] = 0; q[tail++] = start;
  while (head < tail) {
    const cur = q[head++], d = table[cur];
    const a = (cur / stride) | 0, b = cur % stride;
    const ta = a * NMOVES, tb = b * NMOVES;
    for (let m = 0; m < NMOVES; m++) {
      const ni = transA[ta + m] * stride + transB[tb + m];
      if (table[ni] === 255) { table[ni] = d + 1; q[tail++] = ni; }
    }
  }
}
function bfs1(table, trans, nTrans) {
  table.fill(255, 0, N_PERM8);
  const q = new Int32Array(N_PERM8);
  let head = 0, tail = 0;
  table[0] = 0; q[tail++] = 0;
  while (head < tail) {
    const cur = q[head++], d = table[cur], base = cur * nTrans;
    for (let i = 0; i < nTrans; i++) {
      const ni = trans[base + i];
      if (table[ni] === 255) { table[ni] = d + 1; q[tail++] = ni; }
    }
  }
}

// --------------------------------------------------------------- 4. the search

const ST = [];
for (let i = 0; i <= 14; i++) ST.push([new Int8Array(20), new Int8Array(20)]);
const PATH = new Int8Array(40);
let nodes = 0, cap = 0;
let best = null, bestLen = 99;

// Phase 1's goal in terms of the state itself: edge cubies are stored as plain
// indices (UR UF UL UB DR DF DL DB = 0..7, FR FL BL BR = 8..11), so the eight
// U/D edge slots (positions 8..15) must hold U/D cubies and the four E-slice
// slots (positions 16..19) E-slice cubies. The E-slice coordinate cannot
// express this, because its identity is the rank of the solved slot set (494),
// not 0.
function g1Solved(sp) {
  for (let i = 0; i < 8; i++) if (sp[8 + i] > 7) return false;
  for (let i = 8; i < 12; i++) if (sp[8 + i] < 8) return false;
  return true;
}

function phase2(cp, ud, ep, off, depth, bound) {
  if (cp === 0 && ud === 0 && ep === 0) {
    best = PATH.slice(0, off + depth);
    bestLen = off + depth;
    return true;
  }
  if (depth + 1 > bound) return false;
  const cpBase = cp * G1_MOVES.length, udBase = ud * G1_MOVES.length, epBase = ep * G1_MOVES.length;
  for (let i = 0; i < G1_MOVES.length; i++) {
    if (depth > 0 && G1_FACE[i] === FACE_OF[PATH[off + depth - 1]]) continue;
    const ncp = CP[cpBase + i], nud = UD[udBase + i], nep = EP4[epBase + i];
    let h = D_CP[ncp];
    if (D_UD[nud] > h) h = D_UD[nud];
    if (D_EP4[nep] > h) h = D_EP4[nep];
    if (h === 255 || depth + 1 + h > bound) continue;
    if (++nodes > cap) return false;
    PATH[off + depth] = G1_MOVES[i];
    if (phase2(ncp, nud, nep, off, depth + 1, bound)) return true;
  }
  return false;
}

export function phase1(t, f, e, lastFace, depth, bound, total) {
  if (t === 0 && f === 0 && g1Solved(ST[depth][0])) {
    const [sp] = ST[depth];
    const cpa = sp.slice(0, 8), uda = sp.slice(8, 16), epa = [sp[16] - 8, sp[17] - 8, sp[18] - 8, sp[19] - 8];
    // Every G1 state must get its own phase-2 attempt: the first one reached
    // may need more moves than the remaining bound (or blow the node budget).
    // Returning phase 2's verdict here would end the whole search on one try.
    if (phase2(permIndex8(cpa), permIndex8(uda), permIndex4(epa), depth, 0, total - depth)) return true;
  }
  if (depth >= bound) return false;
  const twBase = t * NMOVES, flBase = f * NMOVES, esBase = e * NMOVES;
  for (let m = 0; m < NMOVES; m++) {
    if (depth > 0 && FACE_OF[m] === lastFace) continue;
    const nt = TW[twBase + m], nf = FL[flBase + m], ne = ES[esBase + m];
    const a = D_ST[ne * N_TWIST + nt], b = D_SF[ne * N_FLIP + nf];
    const h = a > b ? a : b;
    if (h === 255 || depth + 1 + h > bound) continue;
    if (++nodes > cap) return false;
    PATH[depth] = m;
    apply(ST[depth][0], ST[depth][1], m, ST[depth + 1][0], ST[depth + 1][1]);
    if (phase1(nt, nf, ne, FACE_OF[m], depth + 1, bound, total)) return true;
  }
  return false;
}

// Phase-1 endpoints (G1 states) collected once per cube, then replayed against
// every total-length bound. The old shape re-walked the same depth-12 tree once
// per total length, which burned the wall budget on identical work.
const G1_SP = [], G1_DEP = [], G1_MV = [];

function collect1(t, f, e, lastFace, depth, bound) {
  if (t === 0 && f === 0 && g1Solved(ST[depth][0])) {
    if (G1_SP.length < MAX_G1) {
      G1_SP.push(ST[depth][0].slice());
      G1_DEP.push(depth);
      G1_MV.push(Int8Array.from(PATH.subarray(0, depth)));
    }
    return;
  }
  if (depth >= bound) return;
  const twBase = t * NMOVES, flBase = f * NMOVES, esBase = e * NMOVES;
  for (let m = 0; m < NMOVES; m++) {
    if (depth > 0 && FACE_OF[m] === lastFace) continue;
    const nt = TW[twBase + m], nf = FL[flBase + m], ne = ES[esBase + m];
    const a = D_ST[ne * N_TWIST + nt], b = D_SF[ne * N_FLIP + nf];
    const h = a > b ? a : b;
    if (h === 255 || depth + 1 + h > bound) continue;
    if (++nodes > cap) return;
    PATH[depth] = m;
    apply(ST[depth][0], ST[depth][1], m, ST[depth + 1][0], ST[depth + 1][1]);
    collect1(nt, nf, ne, FACE_OF[m], depth + 1, bound);
  }
}

export function solveCube(st) {
  ensureTables();
  const t = twistOf(st[1]), f = flipOf(st[1]), e = esliceOf(st[0]);
  G1_SP.length = 0; G1_DEP.length = 0; G1_MV.length = 0;
  nodes = 0; cap = CAP_P1;
  ST[0][0].set(st[0]);
  ST[0][1].set(st[1]);
  collect1(t, f, e, -1, 0, 12);
  const n = G1_SP.length;
  if (n === 0) return null;
  // Stable counting sort by phase-1 depth: shorter prefixes are tried first at
  // every total length, so the first hit is the shortest one found.
  const order = new Int32Array(n);
  const cnt = new Int32Array(14);
  for (let k = 0; k < n; k++) cnt[G1_DEP[k]]++;
  let s = 0;
  for (let d = 0; d <= 12; d++) { const c = cnt[d]; cnt[d] = s; s += c; }
  for (let k = 0; k < n; k++) order[cnt[G1_DEP[k]]++] = k;
  for (let L = 13; L <= 30; L++) {
    let budget = CAP_L;
    for (let k = 0; k < n; k++) {
      const idx = order[k], d = G1_DEP[idx];
      if (d > L) break;
      if (d + 1 > L) continue;
      const sp = G1_SP[idx];
      nodes = 0; cap = budget;
      best = null;
      bestLen = 99;
      PATH.set(G1_MV[idx], 0);
      if (phase2(permIndex8(sp.subarray(0, 8)), permIndex8(sp.subarray(8, 16)),
                 permIndex4([sp[16] - 8, sp[17] - 8, sp[18] - 8, sp[19] - 8]), d, 0, L - d)) {
        return best;
      }
      budget -= nodes;
      if (budget <= 0) break;
    }
  }
  return null;
}
const MAX_G1 = 40000;
const CAP_P1 = 2000000;
const CAP_L = 300000;
const CAP_LOW = 400000;
const CAP_HIGH = 3000000;

// ------------------------------------------------------------- 5. facelets

const FACES_ORDER = 'URFDLB';
const f = (face, n) => 9 * FACES_ORDER.indexOf(face) + n - 1;
// Which three facelets carry each corner sticker set, and which two carry each
// edge one, in the same order the colour names are written below.
const CORNER_F = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_F = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_C = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_C = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

export function parseCube(s) {
  const st = [new Int8Array(20), new Int8Array(20)];
  for (let i = 0; i < 8; i++) {
    const f = CORNER_F[i];
    const l = [s[f[0]], s[f[1]], s[f[2]]];
    let hit = 0;
    for (let j = 0; j < 8; j++) {
      const c = CORNER_C[j];
      for (let o = 0; o < 3; o++) {
        // sticker n of the cubie sits on facelet (n + o) mod 3 of this slot
        if (l[(0 + o) % 3] === c[0] && l[(1 + o) % 3] === c[1] && l[(2 + o) % 3] === c[2]) hit = j * 3 + o;
      }
    }
    st[0][i] = (hit / 3) | 0;
    st[1][i] = hit % 3;
  }
  for (let i = 0; i < 12; i++) {
    const f = EDGE_F[i];
    const l = [s[f[0]], s[f[1]]];
    let hit = 0;
    for (let j = 0; j < 12; j++) {
      const c = EDGE_C[j];
      if (l[0] === c[0] && l[1] === c[1]) hit = j * 2;
      else if (l[0] === c[1] && l[1] === c[0]) hit = j * 2 + 1;
    }
    st[0][8 + i] = (hit / 2) | 0;
    st[1][8 + i] = hit % 2;
  }
  return st;
}

let tablesReady = false;
const ESLICE_SOLVED = 494;
function ensureTables() {
  if (tablesReady) return;
  buildTransitionTables();
  bfs2Start(D_ST, N_TWIST, ES, TW, N_ESLICE, ESLICE_SOLVED * N_TWIST);
  bfs2Start(D_SF, N_FLIP, ES, FL, N_ESLICE, ESLICE_SOLVED * N_FLIP);
  bfs1(D_CP, CP, G1_MOVES.length);
  bfs1(D_UD, UD, G1_MOVES.length);
  buildEp4Distances();
  tablesReady = true;
}

function main() {
  ensureTables();
  for (const id of readdirSync(IN_DIR).sort()) {
    const cubeText = readFileSync(join(IN_DIR, id, 'cube.txt'), 'utf8').trim();
    const moves = solveCube(parseCube(cubeText));
    const text = (moves ?? []).map(moveName).join(' ') + '\n';
    mkdirSync(join(OUT_DIR, id), { recursive: true });
    writeFileSync(join(OUT_DIR, id, 'solution.txt'), text);
  }
}

if (!process.env.NO_MAIN) main();