/**
 * FR7 reach, FR9 ranged sector (amended by story 5.11 — it read "global range"
 * until then), and FR34 tactics — the fixed two-step target pipeline (story 4.4). Pure position/HP math over owner-local coordinates
 * (AD-11). The two grids face each other with mirrored lanes: own column index
 * `i` faces enemy owner-local column index `2 − i` (the PRD's "your left column
 * faces the enemy's right").
 *
 * The pipeline is exactly two steps, in order:
 *   ① `legalTargets` — build the legal-target list. BOTH modes are column-sector
 *      filtered with a no-other-option fallback; only melee additionally narrows
 *      to the nearest occupied row (the FR8 blockade).
 *   ② `applyTactic` — apply the army-wide tactic (FR34) over that list.
 * A tactic NEVER expands melee reach; Last Stand is the only reach relaxation,
 * and only when nothing is reachable. Everything here is deterministic — no
 * randomness (FR20): weakest/strongest ties and the leader/autonomous fallbacks
 * all resolve through the Autonomous priority rank.
 */

import type { Placement, Tactic, UnitClass, UnitId } from './types';

/**
 * A targeting candidate: enemy owner-local position (AD-11), liveness, current
 * HP (for weakest/strongest), and id (for the leader tactic). `UnitState`
 * structurally satisfies this, so resolve.ts passes its units directly — no
 * projection allocation (story 2.0 hot-path lesson).
 */
export interface TargetCandidate {
  rowIndex: number;
  colIndex: number;
  alive: boolean;
  hp: number;
  id: UnitId;
}

/**
 * The cells a unit's body occupies (story 4.8 device revision, 2026-07-20):
 * EVERY unit — small or monster — occupies exactly ONE cell, its placement.
 * A monster is a single-cell unit that costs 2 slots and, at PLACEMENT time,
 * reserves all 8 king-move neighbors (validated in `validate.ts`) — it does
 * NOT physically occupy a second cell (the earlier 2-cell "footprint"/"GOL
 * body" model, dossier §2, was replaced at Danilo's direction). `cls` is now
 * unused but kept for call-site stability.
 */
export function footprintCells(_cls: UnitClass, anchor: Placement): Placement[] {
  return [{ ...anchor }];
}

/** Both modes are column-sector filtered; melee alone narrows to the nearest row. */
export type TargetingMode = 'melee' | 'ranged';

/**
 * The enemy owner-local column indices a unit at `ownColIndex` can act on: its
 * facing column `2 − i` plus adjacent columns. Corner units reach two enemy
 * columns; the center unit reaches all three.
 *
 * This is OB64's **column sector** rule and it governs BOTH modes since story
 * 5.11 — melee via FR7 reach, ranged via FR9's amended sector (it was
 * melee-only while FR9 read "global range"). Sourced: "you can only attack
 * characters in the column across from you, or one column to the left or right
 * … unless there's no other option" — the trailing clause is the fallback both
 * modes implement in `legalTargets`, NOT a hard block.
 */
export function reachableEnemyCols(ownColIndex: number): readonly number[] {
  const facing = 2 - ownColIndex;
  const cols = [facing];
  if (facing - 1 >= 0) cols.push(facing - 1);
  if (facing + 1 <= 2) cols.push(facing + 1);
  return cols;
}

/**
 * Step ① — the legal-target list (FR34), returning indices into `candidates`.
 * - `melee`: living enemies in reachable columns (FR7), restricted to the
 *   NEAREST occupied row — the FR8 blockade: a living front unit shields the
 *   rows behind it, so melee can never strike past the front line **even under
 *   a target tactic** (Danilo, 2026-07-18 — a melee unit physically cannot reach
 *   the back row; the dossier §4 "target tactics dissolve rows" holds only for
 *   ranged/magic, which arc over the front). When nothing is reachable, it falls
 *   back to ALL living enemies (still nearest-row) — the **Last Stand** rule
 *   (FR7): a melee unit whose reach is empty may target out-of-reach enemies, so
 *   a battle never stalls with living units unable to act.
 * - `ranged`: living enemies in the same COLUMN SECTOR (story 5.11, FR9
 *   amended — it read "global range" until then, which was the divergence from
 *   OB64), with the same no-other-option fallback. **Every ROW stays legal**:
 *   PER-COLUMN SCREENING (see `rangedCmp`) is a PREFERENCE, deliberately not a
 *   legality filter, because a target tactic must still be able to reach a
 *   screened unit — sourced: under Leader "the Left Archer will shoot them
 *   immediately, bypassing front-row shields".
 *
 * The melee/ranged difference is therefore exactly ONE thing since 5.11: melee
 * narrows to the nearest occupied row, ranged does not.
 *
 * CONTRACT: returned indices are positional into `candidates` as passed;
 * callers projecting their own unit list must keep the projection parallel.
 */
export function legalTargets(mode: TargetingMode, attackerColIndex: number, candidates: readonly TargetCandidate[]): number[] {
  const living: number[] = [];
  candidates.forEach((c, i) => {
    if (c.alive) living.push(i);
  });
  const sector = reachableEnemyCols(attackerColIndex);
  if (mode === 'ranged') {
    const inSector = living.filter((i) => sector.includes((candidates[i] as TargetCandidate).colIndex));
    return inSector.length > 0 ? inSector : living; // sector, or the no-other-option fallback
  }
  const reach = sector;
  const reachable = living.filter((i) => reach.includes((candidates[i] as TargetCandidate).colIndex));
  const pool = reachable.length > 0 ? reachable : living; // reach, or FR7 Last Stand
  // FR8 blockade: only the nearest occupied row of the pool is legal for melee.
  const nearestRow = Math.min(...pool.map((i) => (candidates[i] as TargetCandidate).rowIndex));
  return pool.filter((i) => (candidates[i] as TargetCandidate).rowIndex === nearestRow);
}

/**
 * An Autonomous priority comparator: returns <0 when candidate `a` outranks `b`
 * (a is the preferred Autonomous target). Allocation-free — the sim harness and
 * property tests resolve thousands of battles, so the per-action hot path stays
 * projection-free (story 2.0 lesson); a rank-array-per-candidate would churn GC.
 */
export type RankCmp = (a: TargetCandidate, b: TargetCandidate) => number;

/**
 * Step ② — apply the army-wide tactic over the legal list, returning the chosen
 * index or `undefined` (empty list → the action is spent with no effect). `cmp`
 * is the Autonomous priority comparator (`autonomousCmp` for melee,
 * `rangedCmp` for ranged — which adds per-column screening) — the single source of deterministic
 * tie-breaking (FR20 — no new randomness):
 * - `autonomous`: the `cmp` best.
 * - `weakest` / `strongest`: min / max absolute current HP, ties → `cmp`.
 * - `leader`: the enemy leader (`leaderId`) when it is in the legal list, else
 *   `autonomous` — "Attack Leader when legal, else Autonomous until the path
 *   clears" (FR34).
 */
export function applyTactic(
  legal: readonly number[],
  candidates: readonly TargetCandidate[],
  tactic: Tactic,
  cmp: RankCmp,
  leaderId?: UnitId,
): number | undefined {
  if (legal.length === 0) return undefined;
  // Autonomous best over an HP filter (`keep`): single pass, no allocation.
  const bestOf = (keep: (c: TargetCandidate) => boolean): number => {
    let best = -1;
    for (const i of legal) {
      const c = candidates[i] as TargetCandidate;
      if (!keep(c)) continue;
      if (best === -1 || cmp(c, candidates[best] as TargetCandidate) < 0) best = i;
    }
    return best;
  };
  switch (tactic) {
    case 'autonomous':
      return bestOf(() => true);
    case 'leader': {
      const found = legal.find((i) => (candidates[i] as TargetCandidate).id === leaderId);
      return found !== undefined ? found : bestOf(() => true);
    }
    case 'weakest':
    case 'strongest': {
      let targetHp = (candidates[legal[0] as number] as TargetCandidate).hp;
      for (const i of legal) {
        const hp = (candidates[i] as TargetCandidate).hp;
        if (tactic === 'weakest' ? hp < targetHp : hp > targetHp) targetHp = hp;
      }
      return bestOf((c) => c.hp === targetHp); // ties fall back to the Autonomous priority (FR20)
    }
  }
}

/**
 * The base Autonomous priority: **nearest row first**, then the FR8 column chain
 * (facing → center → attacker's-view left). Every unit occupies one cell, so its
 * row is simply `rowIndex`; front = 0, back = 2. Used directly by melee.
 */
function autonomousCmp(attackerColIndex: number): RankCmp {
  const facing = 2 - attackerColIndex;
  return (a, b) =>
    a.rowIndex - b.rowIndex ||
    (a.colIndex === facing ? 0 : 1) - (b.colIndex === facing ? 0 : 1) ||
    Math.abs(a.colIndex - 1) - Math.abs(b.colIndex - 1) ||
    2 - a.colIndex - (2 - b.colIndex);
}

/**
 * The ranged Autonomous priority: **the facing LANE first, then depth within
 * that lane.** Column chain (facing → center → attacker's-view left), then
 * nearest row.
 *
 * This IS the per-column screening rule, expressed in the form that has no dead
 * branch. "You cannot shoot through a body standing in front of your target, in
 * that target's own column" and "pick the lane first, then its frontmost
 * occupant" describe the same function: the frontmost living unit of a lane is
 * by definition the only unscreened one, and the row term selects exactly it.
 * An explicit `screened(a) - screened(b)` term was written first and then
 * REMOVED after a mutation check proved it could never change an outcome —
 * disabling it failed no test, because within a lane the row tie-break already
 * picks the frontmost. Shipping a provably inert comparison term would have been
 * a defect, not extra safety.
 *
 * **Story 5.11, decision E5-D20a (amends E5-D20; Danilo-approved 2026-12-12).** The first form was a
 * GLOBAL front-first row preference — row before column. It swept badly: six
 * archetypes out of or near the band and `gale` at 14% single, because any comp
 * screening a caster became untouchable while every ranged comp collapsed.
 * Swapping the precedence to lane-before-row is both gentler and closer to the
 * sources: "if there is anyone **in your column** behind you, ranged attacks are
 * affected" is a per-lane statement, not a whole-board row preference. An archer
 * shoots straight down its facing lane — deep if that lane is open, into the
 * screen if it is not.
 *
 * NOT a legality filter: `legalTargets` keeps every row legal so
 * `leader`/`weakest`/`strongest` can still reach a screened unit, which the
 * sources require ("bypassing front-row shields" under Leader).
 */
function rangedCmp(attackerColIndex: number): RankCmp {
  const facing = 2 - attackerColIndex;
  return (a, b) =>
    (a.colIndex === facing ? 0 : 1) - (b.colIndex === facing ? 0 : 1) ||
    Math.abs(a.colIndex - 1) - Math.abs(b.colIndex - 1) ||
    2 - a.colIndex - (2 - b.colIndex) ||
    a.rowIndex - b.rowIndex;
}

/**
 * Convenience for single-target melee (FR8): legal list (reach + Last Stand)
 * then the tactic. Returns the chosen index into `candidates` or `undefined`.
 */
export function selectMeleeTarget(attackerColIndex: number, candidates: readonly TargetCandidate[], tactic: Tactic, leaderId?: UnitId): number | undefined {
  const legal = legalTargets('melee', attackerColIndex, candidates);
  return applyTactic(legal, candidates, tactic, autonomousCmp(attackerColIndex), leaderId);
}

/**
 * Convenience for single-target ranged/magic (FR9): global legal list then the
 * tactic. Used by Archer attacks, the Cleric's staff fallback, and Witch casts
 * (the Witch passes an already prefer-unafflicted-filtered candidate set).
 */
export function selectRangedTarget(attackerColIndex: number, candidates: readonly TargetCandidate[], tactic: Tactic, leaderId?: UnitId): number | undefined {
  const legal = legalTargets('ranged', attackerColIndex, candidates);
  return applyTactic(legal, candidates, tactic, rangedCmp(attackerColIndex), leaderId);
}

/**
 * FR10 blast row selection: the row containing the MOST living candidates,
 * ties broken toward the REARMOST row; reach is ignored entirely. Returns the
 * winning rowIndex, or `undefined` when no candidate lives. Reused with
 * own-side candidates for a confused Mage's "own fullest row" (FR16). Every
 * unit (small or monster) occupies exactly one cell, so it counts once, at
 * its `rowIndex`.
 *
 * The tactic interaction (D-2c) lives in resolve.ts: under `leader` the blast
 * targets the leader's ROW (AoE treats the leader as focal point); under every
 * other tactic — and when the leader is not alive — it keeps this rule.
 */
export function selectBlastRow(candidates: readonly TargetCandidate[]): number | undefined {
  const counts = [0, 0, 0];
  for (const c of candidates) {
    if (!c.alive) continue;
    counts[c.rowIndex] = (counts[c.rowIndex] ?? 0) + 1;
  }
  let best: number | undefined;
  for (let row = 0; row < 3; row++) {
    const count = counts[row] as number;
    if (count === 0) continue;
    if (best === undefined || count >= (counts[best] as number)) best = row; // >= → rearmost wins ties
  }
  return best;
}
