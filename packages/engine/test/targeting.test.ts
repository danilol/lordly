import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/balance';
import { resolveBattle } from '../src/resolve';
import { legalTargets, reachableEnemyCols, selectBlastRow, selectMeleeTarget, selectRangedTarget } from '../src/targeting';
import type { TargetCandidate } from '../src/targeting';
import { ALL_COLS, ALL_ROWS } from '../src/types';
import type { MatchSetup, Unit, UnitId } from '../src/types';

/** Comps for the end-to-end ranged invariant at the bottom of this file. */
const un = (cls: Unit['class'], element: Unit['element'], name: string): Unit => ({ class: cls, element, name });
const RANGED_INVARIANT_COMPS: readonly Pick<MatchSetup, 'armies' | 'placements'>[] = [
  {
    // Archers + a caster vs a screened line: the archer/bolt paths.
    armies: {
      A: [un('archer', 'fire', 'A1'), un('archer', 'water', 'A2'), un('mage', 'wind', 'A3'), un('knight', 'earth', 'A4'), un('knight', 'fire', 'A5')],
      B: [un('knight', 'earth', 'B1'), un('mage', 'fire', 'B2'), un('cleric', 'water', 'B3'), un('knight', 'wind', 'B4'), un('mercenary', 'water', 'B5')],
    },
    placements: {
      A: [
        { row: 'back', col: 'left' },
        { row: 'back', col: 'right' },
        { row: 'mid', col: 'center' },
        { row: 'front', col: 'left' },
        { row: 'front', col: 'right' },
      ],
      B: [
        { row: 'front', col: 'center' },
        { row: 'back', col: 'center' },
        { row: 'back', col: 'left' },
        { row: 'front', col: 'right' },
        { row: 'mid', col: 'center' },
      ],
    },
  },
  {
    // Witch casts + cleric staff fallback, corner attackers (sector really bites).
    armies: {
      A: [un('witch', 'water', 'A1'), un('cleric', 'fire', 'A2'), un('valkyrie', 'wind', 'A3'), un('knight', 'earth', 'A4'), un('fencer', 'fire', 'A5')],
      B: [un('sorceress', 'earth', 'B1'), un('vultan', 'fire', 'B2'), un('knight', 'water', 'B3'), un('raven', 'wind', 'B4'), un('phalanx', 'water', 'B5')],
    },
    placements: {
      A: [
        { row: 'back', col: 'left' },
        { row: 'back', col: 'center' },
        { row: 'back', col: 'right' },
        { row: 'front', col: 'left' },
        { row: 'mid', col: 'right' },
      ],
      B: [
        { row: 'back', col: 'right' },
        { row: 'back', col: 'left' },
        { row: 'front', col: 'center' },
        { row: 'mid', col: 'left' },
        { row: 'front', col: 'right' },
      ],
    },
  },
];

/** Shorthand: candidate at enemy owner-local (rowIndex, colIndex). Default id = `B:col`. */
function at(rowIndex: number, colIndex: number, opts: { alive?: boolean; hp?: number; id?: UnitId } = {}): TargetCandidate {
  return { rowIndex, colIndex, alive: opts.alive ?? true, hp: opts.hp ?? 100, id: opts.id ?? `B:${colIndex}` };
}

describe('FR7 reach (mirrored lanes, owner-local coords)', () => {
  it('own left (0) reaches enemy right+center; center reaches all; right reaches left+center', () => {
    expect([...reachableEnemyCols(0)].sort()).toEqual([1, 2]); // faces enemy 2, adjacent 1
    expect([...reachableEnemyCols(1)].sort()).toEqual([0, 1, 2]);
    expect([...reachableEnemyCols(2)].sort()).toEqual([0, 1]); // faces enemy 0, adjacent 1
  });
});

describe('the Witch and the sector fallback (story 5.11 — a deliberate choice, review-pinned)', () => {
  it('once every enemy in her sector bears her spell, she curses an uncursed enemy OUTSIDE it rather than fizzling', () => {
    // The Witch marks afflicted enemies as not-alive candidates (prefer-
    // unafflicted, FR12), so the sector's "no other option" fallback fires
    // when her sector holds only cursed enemies — not only when it is empty.
    // Kept on purpose (Danilo, 2026-12-12): she never wastes a cast while an
    // uncursed enemy lives anywhere. She fizzles only when EVERY enemy is cursed.
    // A:0 at own col 0 → sector = enemy cols {2, 1}. B's only unit in that
    // sector is the Golem (B:0, col 2); its knights all stand in col 0,
    // outside it. Her back row gives her 2 casts.
    const setup: MatchSetup = {
      seed: 1,
      balanceVersion: BALANCE.version,
      mode: 'single',
      tactics: { A: 'autonomous', B: 'autonomous' },
      leaders: { A: 0, B: 1 }, // a monster can never be crowned
      armies: {
        A: [
          un('witch', 'earth', 'Morwen'),
          un('knight', 'fire', 'Kain'),
          un('knight', 'water', 'Aldric'),
          un('knight', 'wind', 'Bors'),
          un('mercenary', 'fire', 'Gorm'),
        ],
        B: [un('golem', 'earth', 'Golem'), un('knight', 'water', 'Roland'), un('knight', 'earth', 'Falk'), un('knight', 'fire', 'Brand')],
      },
      placements: {
        A: [
          { row: 'back', col: 'left' },
          { row: 'front', col: 'left' },
          { row: 'front', col: 'center' },
          { row: 'front', col: 'right' },
          { row: 'mid', col: 'center' },
        ],
        B: [
          { row: 'front', col: 'right' },
          { row: 'front', col: 'left' },
          { row: 'mid', col: 'left' },
          { row: 'back', col: 'left' },
        ],
      },
    };
    const casts = resolveBattle(setup).events.filter((e) => e.type === 'StatusApplied' && e.source === 'A:0');
    expect(casts.map((e) => (e.type === 'StatusApplied' ? e.target : undefined)).slice(0, 2)).toEqual(['B:0', 'B:1']);
  });
});

describe('legalTargets — step ① (both modes sector-filtered; melee alone narrows to the nearest row)', () => {
  it('melee: living enemies in reachable columns, restricted to the nearest row (FR8 blockade)', () => {
    // Attacker at own right (2): reaches enemy cols {0,1}; col-2 unit is out of
    // reach. Of the reachable pair — front/left (row 0) and mid/center (row 1) —
    // only the nearest occupied row (front) is legal: the front shields the mid.
    const candidates = [at(0, 0), at(0, 2), at(1, 1)];
    expect(legalTargets('melee', 2, candidates)).toEqual([0]);
  });

  it('melee Last Stand: empty reachable list falls back to ALL living (out-of-reach becomes legal)', () => {
    // Attacker at own left (0): reach {1,2}; the only living enemy is at col 0.
    const candidates = [at(0, 0), at(1, 0, { alive: false })];
    expect(legalTargets('melee', 0, candidates)).toEqual([0]); // Last Stand
  });

  /**
   * Story 5.11 (AC1): ranged is SECTOR-restricted, not global. FR9's original
   * "global range" was implemented faithfully and was itself the divergence from
   * OB64 — sources: "you can only attack characters in the column across from
   * you, or one column to the left or right … unless there's no other option".
   * The sector applies to COLUMNS only; every ROW stays legal, which is what
   * keeps a target tactic arcing over the front line (AC2).
   */
  it('ranged: sector-restricted by COLUMN, but every ROW stays legal (story 5.11, AC1)', () => {
    // Attacker at own left (0): sector = {1,2}. The col-0 unit is out of sector
    // and must be excluded; both in-sector rows (front AND back) stay legal.
    const candidates = [at(0, 0), at(2, 1), at(0, 2)];
    expect(legalTargets('ranged', 0, candidates)).toEqual([1, 2]);
  });

  it('ranged sector FALLBACK: nothing in sector falls back to ALL living (the "no other option" rule)', () => {
    // Attacker at own left (0): sector {1,2} is empty of living units, so the
    // out-of-sector col-0 pair becomes legal rather than the unit skipping.
    const candidates = [at(0, 0), at(2, 0), at(1, 1, { alive: false })];
    expect(legalTargets('ranged', 0, candidates)).toEqual([0, 1]);
  });

  it('ranged centre column sees all three sectors (no fallback needed)', () => {
    const candidates = [at(0, 0), at(1, 1), at(2, 2)];
    expect(legalTargets('ranged', 1, candidates)).toEqual([0, 1, 2]);
  });
});

describe('FR8 melee target selection (Autonomous — bit-identical to pre-4.4)', () => {
  const auto = 'autonomous' as const;

  it('picks only from the nearest occupied reachable row (front shields back)', () => {
    const candidates = [at(0, 0), at(2, 1)];
    expect(selectMeleeTarget(2, candidates, auto)).toBe(0);
  });

  it('an unreachable front unit shields nothing', () => {
    const candidates = [at(0, 2), at(2, 0)];
    expect(selectMeleeTarget(2, candidates, auto)).toBe(1);
  });

  it('prefers the facing column first', () => {
    const candidates = [at(0, 1), at(0, 2)];
    expect(selectMeleeTarget(0, candidates, auto)).toBe(1); // col 2 = facing
  });

  it('nearest row dominates the column chain', () => {
    const candidates = [at(0, 1), at(1, 2)];
    expect(selectMeleeTarget(0, candidates, auto)).toBe(0);
  });

  it("breaks the center-attacker adjacency tie with the attacker's-view left", () => {
    const candidates = [at(0, 0), at(0, 2)];
    expect(selectMeleeTarget(1, candidates, auto)).toBe(1); // enemy col 2 = attacker-view left
  });

  it('ignores dead and unreachable units entirely', () => {
    const candidates = [at(0, 2, { alive: false }), at(0, 0), at(1, 1)];
    expect(selectMeleeTarget(0, candidates, auto)).toBe(2);
  });

  it('Last Stand: with nothing reachable, targets an out-of-reach living enemy instead of idling', () => {
    // Pre-4.4 this returned undefined (idle skip); FR7 Last Stand now targets col 0.
    expect(selectMeleeTarget(0, [at(0, 0), at(1, 0, { alive: false })], auto)).toBe(0);
  });

  it('returns undefined only when NO living enemy exists at all', () => {
    expect(selectMeleeTarget(0, [at(0, 0, { alive: false }), at(1, 0, { alive: false })], auto)).toBeUndefined();
  });
});

describe('FR9 ranged/magic target selection (Autonomous, SECTOR + lane-first since story 5.11)', () => {
  const auto = 'autonomous' as const;

  /**
   * PER-COLUMN SCREENING (E5-D20a, 2026-12-12). Both candidates are the
   * frontmost living unit of their own lane, so both are EXPOSED (an explicit
   * screening term would tie here, which is why it was removed) — the column chain then decides, and for an attacker at own col 0
   * the facing column is 2. So the BACK-row col-2 unit wins over the front-row
   * col-1 unit: an archer shoots straight down an open lane rather than chipping
   * whatever happens to stand closest.
   *
   * This is the asymmetric discriminator the story requires, and it distinguishes
   * all three rules that have held here: rearmost-first (pre-5.11) → 1,
   * global front-first (E5-D20's first form, never shipped) → 0, per-column screening → 1
   * for a DIFFERENT reason than rearmost-first, which the screened case below pins.
   */
  it('prefers its facing LANE over mere proximity when both targets are unscreened (E5-D20a)', () => {
    const candidates = [at(0, 1), at(2, 2)];
    expect(selectRangedTarget(0, candidates, auto)).toBe(1); // facing lane, though further back
  });

  it('SCREENING bites: within the chosen lane only the FRONTMOST unit is hit', () => {
    // Same attacker (own col 0, facing col 2). Adding a body at row 0 of column 2
    // puts it in front of the row-2 unit in that lane, and the shot lands on the
    // screen instead. Remove the screen and the deep unit is reachable again —
    // the pair together is the observable content of "per-column screening".
    expect(selectRangedTarget(0, [at(0, 1), at(2, 2), at(0, 2)], auto)).toBe(2); // the screen
    expect(selectRangedTarget(0, [at(0, 1), at(2, 2)], auto)).toBe(1); // lane now open
  });

  /**
   * RE-POINTED by story 5.11 (was: "reaches a formerly-unreachable rear unit
   * (global range, no reach filter)" — it asserted that ranged IGNORES the
   * column sector, which is exactly the divergence 5.11 fixes). Same fixture,
   * inverted expectation: the out-of-sector unit is now excluded.
   */
  it('EXCLUDES an out-of-sector column — ranged is no longer global (AC1)', () => {
    // Attacker at own right (2): sector {0,1}. Fixture built so the two rules
    // DISAGREE. Under lane-first Autonomous, an out-of-sector column always ranks
    // LAST in the column chain, so an Autonomous fixture passes with or without
    // the sector filter and proves nothing (re-cut at the 5.11 review). A target
    // tactic is the only way to prefer it: under `weakest`, the 10-hp unit in
    // col 2 wins if the sector is ignored (answer 0); with the sector, col 2 is
    // excluded and the answer is 1.
    const candidates = [at(0, 2, { hp: 10 }), at(2, 0, { hp: 100 })];
    expect(selectRangedTarget(2, candidates, 'weakest')).toBe(1);
  });

  it('applies the FR8 column chain within the chosen row', () => {
    expect(selectRangedTarget(0, [at(2, 1), at(2, 2)], auto)).toBe(1); // facing wins
    expect(selectRangedTarget(1, [at(2, 0), at(2, 2)], auto)).toBe(1); // attacker-view left
  });

  it('ignores dead units; undefined only when no living enemy exists', () => {
    expect(selectRangedTarget(0, [at(2, 2, { alive: false }), at(0, 0)], auto)).toBe(1);
    expect(selectRangedTarget(0, [at(2, 2, { alive: false })], auto)).toBeUndefined();
  });
});

describe('FR34 tactics over the legal list (deterministic — no randomness)', () => {
  it('weakest picks the lowest absolute HP; strongest the highest', () => {
    // Attacker at CENTRE (col 1) so all three columns are in sector and the HP
    // comparison genuinely spans the whole row. (Story 5.11: this used a col-0
    // attacker back when ranged was global; under the sector rule that silently
    // excluded the col-0 candidate and the test still passed for the wrong
    // reason — re-pointed to keep testing what it claims to test.)
    const candidates = [at(2, 0, { hp: 40, id: 'B:0' }), at(2, 1, { hp: 10, id: 'B:1' }), at(2, 2, { hp: 90, id: 'B:2' })];
    expect(selectRangedTarget(1, candidates, 'weakest')).toBe(1); // hp 10
    expect(selectRangedTarget(1, candidates, 'strongest')).toBe(2); // hp 90
  });

  it('weakest/strongest ties fall back to the Autonomous priority (FR20 — no new randomness)', () => {
    // Two equal-HP enemies in the SAME row, so the row order is not the tie-break
    // here — the column chain is. Attacker col 0 faces enemy col 2.
    const candidates = [at(2, 1, { hp: 50 }), at(2, 2, { hp: 50 })];
    expect(selectRangedTarget(0, candidates, 'weakest')).toBe(1); // tie → facing col 2
  });

  it('melee weakest still respects reach — a tactic never expands reach', () => {
    // Attacker col 2 reaches {0,1}; the col-2 enemy has the lowest HP but is out of reach.
    const candidates = [at(0, 0, { hp: 30 }), at(0, 1, { hp: 60 }), at(0, 2, { hp: 5 })];
    expect(selectMeleeTarget(2, candidates, 'weakest')).toBe(0); // hp 30 (reachable), NOT the hp-5 col-2
  });

  it('melee blockade holds under a tactic: cannot strike a weaker BACK-row enemy shielded by a front unit', () => {
    // The exact bug Danilo caught: a front unit (hp 140) shields a back unit (hp
    // 40). Weakest would prefer the back unit by HP, but melee is physically
    // blocked by the front line — it hits the shield. Ranged arcs over it.
    const candidates = [at(0, 1, { hp: 140, id: 'B:0' }), at(2, 1, { hp: 40, id: 'B:1' })];
    expect(selectMeleeTarget(1, candidates, 'weakest')).toBe(0); // the front shield, NOT the weaker back unit
    expect(selectRangedTarget(1, candidates, 'weakest')).toBe(1); // ranged bypasses → the weak back unit
  });

  it('leader targets the enemy leader when it is legal', () => {
    const candidates = [at(0, 0, { id: 'B:0' }), at(2, 1, { id: 'B:1' }), at(1, 2, { id: 'B:2' })];
    expect(selectRangedTarget(0, candidates, 'leader', 'B:1')).toBe(1);
  });

  it('leader falls back to Autonomous when the leader is not in the legal list (dead or out of reach)', () => {
    // Leader B:2 is dead → not legal, so Autonomous decides. Attacker at CENTRE so
    // every column is in sector and the FALLBACK RANK is what picks, not the
    // sector filter. (Story 5.11: with the old col-0 attacker the sector alone
    // left exactly one legal candidate, so this passed without exercising the
    // autonomous fallback at all.) Both living candidates are unscreened — each is
    // alone in its lane — so the column chain decides, and a centre attacker faces
    // column 1: B:1, even though it stands further back than B:0.
    const candidates = [at(0, 0, { id: 'B:0' }), at(2, 1, { id: 'B:1' }), at(1, 2, { id: 'B:2', alive: false })];
    expect(selectRangedTarget(1, candidates, 'leader', 'B:2')).toBe(1); // autonomous → facing lane
  });

  it('leader under melee falls back to Autonomous when the leader is out of reach', () => {
    // Attacker col 2 reaches {0,1}; leader B:2 (col 2) is out of reach → autonomous nearest reachable.
    const candidates = [at(0, 0, { id: 'B:0' }), at(0, 2, { id: 'B:2' })];
    expect(selectMeleeTarget(2, candidates, 'leader', 'B:2')).toBe(0);
  });

  describe('tactics combined with Last Stand (review coverage — the cross-product Task 3 asked for)', () => {
    // Attacker at own col 0 (reach {1,2}, facing col 2). Both enemies sit in the
    // UNREACHABLE column 0, across two different rows, so Last Stand widens the
    // pool to all living enemies — but the row-blockade still applies to that
    // widened pool: only the nearest row (B:0) is legal; the farther row (B:1)
    // stays shielded even though nothing is actually in reach.
    const nearShield = at(0, 0, { hp: 80, id: 'B:0' }); // nearest out-of-reach row
    const farBehind = at(1, 0, { hp: 10, id: 'B:1' }); // farther out-of-reach row, weaker
    const candidates = [nearShield, farBehind];

    it('weakest under Last Stand still respects the row-blockade: the shield is hit, not the weaker unit behind it', () => {
      expect(selectMeleeTarget(0, candidates, 'weakest')).toBe(0); // B:0 (hp 80), NOT the weaker B:1 (hp 10)
    });

    it('strongest under Last Stand still respects the row-blockade', () => {
      // Same geometry, HPs flipped: the farther unit is now the stronger one —
      // still shielded, so strongest also lands on the near row.
      const flipped = [at(0, 0, { hp: 50, id: 'B:0' }), at(1, 0, { hp: 200, id: 'B:1' })];
      expect(selectMeleeTarget(0, flipped, 'strongest')).toBe(0); // B:0, NOT the stronger-but-shielded B:1
    });

    it('leader under Last Stand: found when the leader IS the nearest shield', () => {
      expect(selectMeleeTarget(0, candidates, 'leader', 'B:0')).toBe(0);
    });

    it('leader under Last Stand: shielded by a nearer ally falls back to Autonomous (the leader is never reachable through a Last-Stand shield)', () => {
      expect(selectMeleeTarget(0, candidates, 'leader', 'B:1')).toBe(0); // autonomous hits the shield, B:0
    });
  });
});

describe('FR10 blast row selection', () => {
  it('picks the row with most living units, ignoring reach', () => {
    expect(selectBlastRow([at(0, 0), at(1, 1), at(1, 2)])).toBe(1); // mid has 2
  });

  it('breaks count ties toward the rearmost row', () => {
    expect(selectBlastRow([at(0, 0), at(2, 2)])).toBe(2);
  });

  it('counts only living units; undefined when none live', () => {
    expect(selectBlastRow([at(0, 0, { alive: false }), at(2, 1)])).toBe(2);
    expect(selectBlastRow([at(0, 0, { alive: false })])).toBeUndefined();
  });
});

/**
 * Story 5.11 — the END-TO-END invariant for the new ranged rule, asserted over
 * whole resolved battles rather than over `legalTargets` in isolation.
 *
 * Why this exists: the story changed ranged targeting for FOUR call sites at
 * once (Archer, Cleric staff fallback, Witch casts, every `bolt`), and eight
 * hand-derived fixtures had to be re-pointed. Hand-derivation is exactly where a
 * wrong expectation gets rubber-stamped into a passing test. This invariant
 * checks the RULE instead of the numbers, so every one of those fixtures has a
 * safety net: if any re-pointed expectation was accepted for the wrong reason,
 * the rule itself fails here.
 *
 * Scoped to `autonomous` on BOTH sides, because a target tactic is *supposed* to
 * override the row preference (that is AC2, and the leader/weakest/strongest
 * cases are pinned separately above).
 *
 * It inspects `UnitAttacked` only, so it covers arrows, bolts and staff pokes —
 * NOT the Witch's casts (`StatusApplied`), whose prefer-unafflicted reach is
 * pinned on its own by "the Witch and the sector fallback" above.
 */
describe('ranged Autonomous invariant over whole battles: the target is UNSCREENED in its own column, inside the attacker’s SECTOR', () => {
  const RANGED_KINDS: ReadonlySet<string> = new Set(['arrow', 'bolt', 'staff']);

  it('holds for every ranged attack across many seeds and comps', () => {
    let checked = 0;
    for (const seed of [1, 2, 3, 5, 8, 13, 21, 34, 55, 89]) {
      for (const comp of RANGED_INVARIANT_COMPS) {
        const log = resolveBattle({
          ...comp,
          seed,
          balanceVersion: BALANCE.version,
          mode: 'single',
          tactics: { A: 'autonomous', B: 'autonomous' },
          leaders: { A: 0, B: 0 },
        });
        const started = log.events.find((e) => e.type === 'BattleStarted');
        if (started?.type !== 'BattleStarted') continue;
        // Live position/liveness model, replayed alongside the log.
        const pos = new Map<string, { row: number; col: number; side: string; alive: boolean }>();
        for (const un of started.units) {
          pos.set(un.id, { row: ALL_ROWS.indexOf(un.placement.row), col: ALL_COLS.indexOf(un.placement.col), side: un.id[0] as string, alive: true });
        }
        for (const e of log.events) {
          if (e.type === 'UnitDied') {
            const d = pos.get(e.unit);
            if (d) d.alive = false;
            continue;
          }
          if (e.type !== 'UnitAttacked' || !RANGED_KINDS.has(e.kind) || e.targets.length !== 1) continue;
          const src = pos.get(e.source);
          const tgtId = e.targets[0]?.unit as string;
          const tgt = pos.get(tgtId);
          if (!src || !tgt) continue; // a guarded hit still lands on the attacker's own pick (`redirectedFrom` only names the guardian), so it is checked too
          if (src.side === tgt.side) continue; // a confusion misfire is not this rule
          // Owner-local mirror (AD-11): the defender's own column index is what
          // the sector is expressed in, and both sides store owner-local coords.
          const sector = [2 - src.col, 2 - src.col - 1, 2 - src.col + 1].filter((c) => c >= 0 && c <= 2);
          const enemies = [...pos.entries()].filter(([, p]) => p.side !== src.side && p.alive);
          const inSector = enemies.filter(([, p]) => sector.includes(p.col));
          const pool = inSector.length > 0 ? inSector : enemies;
          // The rule since E5-D20a is PER-COLUMN screening: the target
          // must be the frontmost living enemy of its own column (i.e. unscreened),
          // NOT merely in the nearest occupied row of the whole sector.
          const frontmostOfLane = Math.min(...enemies.filter(([, p]) => p.col === tgt.col).map(([, p]) => p.row));
          expect(
            pool.some(([id]) => id === tgtId),
            `${e.kind} ${e.source}→${tgtId}: target outside sector/fallback pool`,
          ).toBe(true);
          expect(tgt.row, `${e.kind} ${e.source}→${tgtId}: screened — someone stands in front of it in column ${tgt.col}`).toBe(frontmostOfLane);
          checked++;
        }
      }
    }
    // NON-VACUITY: the loop must actually have inspected ranged attacks.
    expect(checked, 'no ranged attacks were inspected — the invariant tested nothing').toBeGreaterThan(50);
  }, 20_000);
});
