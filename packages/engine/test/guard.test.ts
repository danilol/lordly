import { test } from '@fast-check/vitest';
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/balance';
import { resolveBattle } from '../src/resolve';
import type { MatchSetup, Row, Unit, UnitClass, UnitId } from '../src/types';
import { matchSetupArb } from './arbitraries';

/**
 * Story 4.7 — the Full/Half Guard shield (FR33, dossier §4, REVISED by Danilo
 * 2026-07-19: a damage shield, not the dossier's original redirect). Pins:
 * `GuardRaised` on raise, consumption (`GuardEnded`) on a LANDED hit — self OR
 * the ally directly behind — Full negate / Half halve+re-clamp, one-shot
 * (unshielded again until re-raised), magic/dodge bypass, and natural-end
 * expiry of an unconsumed charge.
 */
function setup(partial: Pick<MatchSetup, 'armies' | 'placements'>, o: Partial<Pick<MatchSetup, 'seed' | 'mode' | 'tactics' | 'leaders'>> = {}): MatchSetup {
  return {
    seed: o.seed ?? 7,
    balanceVersion: BALANCE.version,
    mode: o.mode ?? 'single',
    tactics: o.tactics ?? { A: 'autonomous', B: 'autonomous' },
    leaders: o.leaders ?? { A: 0, B: 0 },
    ...partial,
  };
}

const u = (cls: Unit['class'], element: Unit['element'], name: string): Unit => ({ class: cls, element, name });

describe('Full Guard (Phalanx) shields itself AND the ally directly behind it — ONE raise per engagement (E5-P2)', () => {
  // A:0 = Phalanx front-center (guard-full — 1 action since story 5.4/E5-P2:
  // the second same-engagement raise only re-armed a spent one-shot, so the
  // extra action was a phantom and the dossier removed it);
  // A:1 = archer mid-center, the ally DIRECTLY BEHIND A:0 (row+1, same col) —
  // designated A's leader so B's archer (tactic 'leader') always snipes it
  // directly, regardless of Autonomous priority. B's clerics also inherit
  // 'leader' (army-wide tactic) so their staff fallback hunts A:1 too.
  const FULL_GUARD_ALLY_BEHIND = {
    armies: {
      A: [
        u('phalanx', 'fire', 'Bram'),
        u('archer', 'water', 'Vess'),
        u('knight', 'wind', 'Cedric'),
        u('knight', 'earth', 'Doran'),
        u('mercenary', 'fire', 'Edmund'),
      ],
      B: [u('archer', 'earth', 'Falk'), u('cleric', 'fire', 'Gorm'), u('cleric', 'water', 'Hask'), u('cleric', 'wind', 'Ivo'), u('cleric', 'earth', 'Jarek')],
    },
    placements: {
      A: [
        { row: 'front', col: 'center' },
        { row: 'mid', col: 'center' },
        { row: 'front', col: 'left' },
        { row: 'front', col: 'right' },
        { row: 'mid', col: 'left' },
      ],
      B: [
        { row: 'back', col: 'center' },
        { row: 'back', col: 'left' },
        { row: 'back', col: 'right' },
        { row: 'mid', col: 'left' },
        { row: 'mid', col: 'right' },
      ],
    },
  } satisfies Pick<MatchSetup, 'armies' | 'placements'>;

  const log = resolveBattle(setup(FULL_GUARD_ALLY_BEHIND, { seed: 1, tactics: { A: 'autonomous', B: 'leader' }, leaders: { A: 1, B: 0 } }));

  it('raises on the Phalanx front-row action (no attack, no UnitAttacked)', () => {
    const raises = log.events.filter((e) => e.type === 'GuardRaised' && e.unit === 'A:0');
    expect(raises.length).toBeGreaterThanOrEqual(1);
  });

  it('negates a landed hit on the ally BEHIND it to exactly 0, attributing the block via redirectedFrom — and the charge is spent (GuardEnded)', () => {
    const guardedHit = log.events.find((e) => e.type === 'UnitAttacked' && e.redirectedFrom === 'A:0');
    expect(guardedHit).toBeDefined();
    if (guardedHit?.type === 'UnitAttacked') {
      // The ATTACKED unit stays A:1 (no redirect) — only the guardian id differs.
      expect(guardedHit.targets).toEqual([{ unit: 'A:1', damage: 0, hpAfter: expect.any(Number), outcome: 'hit' }]);
      const i = log.events.indexOf(guardedHit);
      expect(log.events[i + 1]).toEqual({ type: 'GuardEnded', unit: 'A:0' });
    }
  });

  it('raises exactly ONCE per engagement (E5-P2: guard rows carry 1 action — no same-engagement re-arm exists anymore)', () => {
    const raises = log.events.filter((e) => e.type === 'GuardRaised' && e.unit === 'A:0');
    expect(raises.length).toBe(1);
  });

  it('re-arms at the ENGAGEMENT seam (wipeout): the FR19 action reset restores the guard row, so a fresh charge rises next engagement', () => {
    const wipeout = resolveBattle(
      setup(FULL_GUARD_ALLY_BEHIND, { seed: 1, mode: 'wipeout', tactics: { A: 'autonomous', B: 'leader' }, leaders: { A: 1, B: 0 } }),
    );
    const engagements = wipeout.events.filter((e) => e.type === 'EngagementEnded').length;
    expect(engagements).toBeGreaterThanOrEqual(2); // the clerics can't kill fast — the seam is reached
    const raises = wipeout.events.filter((e) => e.type === 'GuardRaised' && e.unit === 'A:0').length;
    expect(raises).toBeGreaterThanOrEqual(2); // one per engagement while the Phalanx lives — never two in one
    expect(raises).toBeLessThanOrEqual(engagements);
  });

  it("a charge unconsumed by the engagement's natural end expires (GuardEnded, no shell lifecycle rule)", () => {
    // Nothing physical ever tests this charge: the enemy is an all-caster
    // side whose bolts are MAGIC (they ignore Guard) and snipe A's rearmost
    // row anyway. The one raise must still close with a GuardEnded — the
    // explicit natural-end expiry, before EngagementEnded.
    const expiry = resolveBattle(
      setup({
        armies: {
          A: [
            u('phalanx', 'fire', 'Bram'),
            u('knight', 'water', 'Vess'),
            u('knight', 'wind', 'Cedric'),
            u('knight', 'earth', 'Doran'),
            u('knight', 'fire', 'Edmund'),
          ],
          B: [u('mage', 'earth', 'Falk'), u('mage', 'fire', 'Gorm'), u('mage', 'water', 'Hask'), u('mage', 'wind', 'Ivo'), u('mage', 'earth', 'Jarek')],
        },
        placements: {
          A: [
            // The Phalanx guards from FRONT-CENTER with a knight at MID-CENTER
            // directly behind it. Story 5.11 re-derived this fixture twice over:
            // (a) the ally behind is now REQUIRED for the guard to raise at all
            // (AC4 — mid-center used to be empty here, which would make the
            // Phalanx attack instead), and (b) the old comment justified the
            // layout by "ranged: rearmost first", which 5.11 replaced — enemy
            // bolts now take the frontmost unit of their facing lane
            // (E5-D20a). That is harmless for this test:
            // the charge is consumed only by a PHYSICAL single-target hit, and
            // bolts are magic, so the assertion below ("magic never consumed
            // it") is exactly what still holds.
            { row: 'front', col: 'center' },
            { row: 'front', col: 'left' },
            { row: 'front', col: 'right' },
            { row: 'mid', col: 'center' },
            { row: 'mid', col: 'right' },
          ],
          B: [
            { row: 'back', col: 'left' },
            { row: 'back', col: 'center' },
            { row: 'back', col: 'right' },
            { row: 'mid', col: 'left' },
            { row: 'mid', col: 'center' },
          ],
        },
      }),
    );
    expect(expiry.events.some((e) => e.type === 'UnitAttacked' && e.redirectedFrom !== undefined)).toBe(false); // magic never consumed it
    const raises = expiry.events.filter((e) => e.type === 'GuardRaised' && e.unit === 'A:0');
    const ends = expiry.events.filter((e) => e.type === 'GuardEnded' && e.unit === 'A:0');
    expect(raises.length).toBe(1);
    expect(ends.length).toBe(1); // the natural-end expiry — the only way this charge can end
    const engEndIdx = expiry.events.findIndex((e) => e.type === 'EngagementEnded');
    expect(expiry.events.indexOf(ends[0] as (typeof expiry.events)[number])).toBeLessThan(engEndIdx);
  });
});

describe('Half Guard (Knight) halves a landed hit, re-clamped to minDamage — and is a ONE-SHOT (the next hit that same engagement is unshielded)', () => {
  // A:0 = Knight mid-center (guard-half, 1 action — no re-arm this engagement).
  // B fields five clerics under 'leader' (staff fallback bonks A:0 directly,
  // clamped to 1 pre-guard) — two staff pokes land on A:0 in the SAME pass: the
  // first is guarded (re-clamped to 1), the second is NOT (charge already spent).
  //
  // Story 5.11: A:4 sits at BACK-CENTER, directly behind A:0. That placement is
  // now LOAD-BEARING, not incidental — a Guard row with no living ally behind it
  // falls through to an attack (AC4), so without someone at back-center this
  // Knight would never raise a charge and the whole block would test nothing.
  const HALF_GUARD_OWN_CELL = {
    armies: {
      A: [
        u('knight', 'fire', 'Bram'),
        u('archer', 'water', 'Vess'),
        u('knight', 'wind', 'Cedric'),
        u('knight', 'earth', 'Doran'),
        u('mercenary', 'fire', 'Edmund'),
      ],
      B: [u('cleric', 'earth', 'Falk'), u('cleric', 'fire', 'Gorm'), u('cleric', 'water', 'Hask'), u('cleric', 'wind', 'Ivo'), u('cleric', 'earth', 'Jarek')],
    },
    placements: {
      A: [
        { row: 'mid', col: 'center' },
        { row: 'front', col: 'center' },
        { row: 'front', col: 'left' },
        { row: 'front', col: 'right' },
        { row: 'back', col: 'center' }, // behind A:0 — required for it to guard at all (5.11 AC4)
      ],
      B: [
        { row: 'back', col: 'center' },
        { row: 'back', col: 'left' },
        { row: 'back', col: 'right' },
        { row: 'mid', col: 'left' },
        { row: 'mid', col: 'right' },
      ],
    },
  } satisfies Pick<MatchSetup, 'armies' | 'placements'>;

  // Seed re-picked 2 → 15 by story 5.11. The targeting change alters which cells
  // the clerics poke, which shifts every downstream A3/A4 draw, so seed 2 no
  // longer produces the shape BOTH tests below need. 15 was found by scanning for
  // the full conjunction rather than by relaxing either assertion: a guarded hit
  // that is a plain `hit` clamped to minDamage, then `GuardEnded`, then a second
  // hit on the same cell that is UNSHIELDED (no `redirectedFrom`) and also a
  // plain 1-damage `hit`. (Seed 13 satisfied the one-shot half but landed the
  // guarded hit as a `crit`, which would have meant weakening the outcome
  // assertion — not done.)
  const log = resolveBattle(setup(HALF_GUARD_OWN_CELL, { seed: 15, tactics: { A: 'autonomous', B: 'leader' }, leaders: { A: 0, B: 0 } }));

  it('shields its OWN cell (guardian === target) — a pre-guard 1-damage staff bonk re-clamps to minDamage (1), not 0', () => {
    const guardedHit = log.events.find((e) => e.type === 'UnitAttacked' && e.redirectedFrom === 'A:0');
    expect(guardedHit).toBeDefined();
    if (guardedHit?.type === 'UnitAttacked') {
      expect(guardedHit.targets).toEqual([{ unit: 'A:0', damage: BALANCE.formulas.minDamage, hpAfter: expect.any(Number), outcome: 'hit' }]);
    }
  });

  it('one-shot: the very next staff bonk on the same cell, same engagement, is UNSHIELDED (full 1 damage, no redirectedFrom)', () => {
    const guardedIdx = log.events.findIndex((e) => e.type === 'UnitAttacked' && e.redirectedFrom === 'A:0');
    expect(log.events[guardedIdx + 1]).toEqual({ type: 'GuardEnded', unit: 'A:0' });
    const nextHit = log.events.slice(guardedIdx + 2).find((e) => e.type === 'UnitAttacked' && e.targets.some((t) => t.unit === 'A:0'));
    expect(nextHit).toBeDefined();
    if (nextHit?.type === 'UnitAttacked') {
      expect(nextHit.redirectedFrom).toBeUndefined();
      expect(nextHit.targets[0]?.damage).toBe(BALANCE.formulas.minDamage); // unshielded — the plain clamp, not a halved re-clamp
    }
  });

  it("A:0's mid budget is 1 action — exactly one GuardRaised the whole engagement (no re-arm to test here)", () => {
    expect(log.events.filter((e) => e.type === 'GuardRaised' && e.unit === 'A:0')).toHaveLength(1);
  });
});

/**
 * The Guard replay invariant (FR33), reconstructed from the event log across
 * ARBITRARY battles (matchSetupArb) — this is the tool that actually proves
 * one-shot-ness, own-cell/ally-behind shielding, magic bypass, and dodge
 * non-consumption hold everywhere, not just in the two hand-picked fixtures
 * above (mirrors the crit-dodge.test.ts AC4 end-to-end property pattern).
 */
describe('Guard shield replay invariant holds across ARBITRARY battles (matchSetupArb)', () => {
  let sawFull = false;
  let sawHalf = false;
  let sawAllyBehind = false;

  test.prop(
    [matchSetupArb],
    // Default 100 runs made the "ally directly behind" sub-case (needs two
    // specific smalls stacked in one column, one Guard-capable) flaky after
    // story 4.8's arbitrary started spending some armies' slots on monsters
    // instead of smalls — 500 runs brings its observation odds back up.
    { numRuns: 500 },
  )(
    'every redirectedFrom names a unit whose Guard charge was LIVE at that moment, tier-consistent damage, never on magic/dodge',
    (s) => {
      const log = resolveBattle(s);
      const roster = new Map<UnitId, { class: UnitClass; row: Row }>();
      const started = log.events[0];
      if (started?.type === 'BattleStarted') {
        for (const unit of started.units) roster.set(unit.id, { class: unit.class, row: unit.placement.row });
      }

      const live = new Set<UnitId>();
      for (const e of log.events) {
        if (e.type === 'GuardRaised') {
          const info = roster.get(e.unit);
          if (info) expect(['guard-full', 'guard-half']).toContain(BALANCE.classes[info.class].moves[info.row]);
          live.add(e.unit);
        }
        if (e.type === 'GuardEnded') {
          expect(live.has(e.unit), `GuardEnded for ${e.unit} with no live charge`).toBe(true);
          live.delete(e.unit);
        }
        if (e.type === 'UnitAttacked') {
          // Magic (blast) never Guards — structurally, since Guard is gated on
          // the ADR-0003 physical dodge/crit roll, which blast never carries.
          if (e.kind === 'blast') expect(e.redirectedFrom).toBeUndefined();
          if (e.redirectedFrom !== undefined) {
            expect(live.has(e.redirectedFrom), `redirectedFrom ${e.redirectedFrom} not live`).toBe(true);
            const info = roster.get(e.redirectedFrom);
            const tier = info ? BALANCE.classes[info.class].moves[info.row] : undefined;
            for (const t of e.targets) {
              expect(t.outcome).not.toBe('dodged'); // a dodge never reaches the guard check
              if (tier === 'guard-full') {
                sawFull = true;
                expect(t.damage).toBe(0);
              } else if (tier === 'guard-half') {
                sawHalf = true;
                expect(t.damage).toBeGreaterThanOrEqual(BALANCE.formulas.minDamage);
              }
              if (t.unit !== e.redirectedFrom) sawAllyBehind = true;
            }
          }
          // A dodged target's own event is never itself the guarded attribution
          // (single-target physical events carry exactly one target).
          for (const t of e.targets) {
            if (t.outcome === 'dodged') expect(e.redirectedFrom).toBeUndefined();
          }
        }
      }
    },
    40_000, // 500 runs (up from the default 100, see above) needs more than vitest's 5000ms default. Measured instrumented-idle: ~209ms vs the 100-run properties' ~58-85ms — 40s keeps a ≥190× load margin, same order as their 20s (story 5.0 + review)
  );

  it('the generated cases above actually exercised BOTH Guard tiers and the ally-behind case (branch reachability)', () => {
    expect(sawFull, 'no Full Guard block observed across the whole matchSetupArb property run').toBe(true);
    expect(sawHalf, 'no Half Guard block observed across the whole matchSetupArb property run').toBe(true);
    expect(sawAllyBehind, 'no ally-behind Guard block observed (only own-cell) across the whole matchSetupArb property run').toBe(true);
  });
});

/**
 * Story 5.11 (AC4) — a Guard row with NOBODY BEHIND IT attacks instead.
 *
 * The defect Danilo reported: guarding is *strictly dominated* when there is no
 * ally to shield. A lone Phalanx spends every action raising a one-shot charge,
 * emits no `UnitAttacked` ever, deals zero damage, and loses on the FR18
 * HP-fraction judgement — "it's super weak to guard no one until you die."
 *
 * The rule: when a `guard-full`/`guard-half` row has no LIVING same-side ally
 * directly behind it (row + 1, same column), the unit performs its class's
 * attack instead (`attackMoveOf` → the class's back-row move, guaranteed to be a
 * real attack by the E5-D12a back-row-Guard data invariant). A guard still
 * shields ITSELF when it does raise, so this is about the wasted-action case, not
 * about self-protection.
 *
 * The lone-survivor case Danilo described is the SAME branch: the last unit alive
 * has nothing behind it by definition. The "switches MID-BATTLE" test below
 * covers it — the ally behind dies mid-battle and the Phalanx switches to attacking.
 */
describe('a Guard row with no living ally behind it ATTACKS instead (story 5.11, AC4)', () => {
  // A:0 = Phalanx front-CENTER (guard-full). Mid-center is deliberately EMPTY,
  // so nothing is behind it; the rest of A fills other cells. B is five clerics
  // (staff pokes only, min-damage) so nothing on A dies and the picture is static.
  const NOBODY_BEHIND = {
    armies: {
      A: [
        u('phalanx', 'fire', 'Bram'),
        u('knight', 'wind', 'Cedric'),
        u('knight', 'earth', 'Doran'),
        u('mercenary', 'fire', 'Edmund'),
        u('mercenary', 'water', 'Fulk'),
      ],
      B: [u('cleric', 'earth', 'Falk'), u('cleric', 'fire', 'Gorm'), u('cleric', 'water', 'Hask'), u('cleric', 'wind', 'Ivo'), u('cleric', 'earth', 'Jarek')],
    },
    placements: {
      A: [
        { row: 'front', col: 'center' }, // A:0 phalanx — mid/center stays EMPTY
        { row: 'front', col: 'left' },
        { row: 'front', col: 'right' },
        { row: 'mid', col: 'left' },
        { row: 'mid', col: 'right' },
      ],
      B: [
        { row: 'back', col: 'center' },
        { row: 'back', col: 'left' },
        { row: 'back', col: 'right' },
        { row: 'mid', col: 'left' },
        { row: 'mid', col: 'right' },
      ],
    },
  } satisfies Pick<MatchSetup, 'armies' | 'placements'>;

  const log = resolveBattle(setup(NOBODY_BEHIND, { seed: 3 }));

  it('raises NO guard — the wasted-action loop is gone', () => {
    expect(log.events.filter((e) => e.type === 'GuardRaised' && e.unit === 'A:0')).toEqual([]);
  });

  it('attacks with its class back-row move instead (Phalanx → bash)', () => {
    const attacks = log.events.filter((e) => e.type === 'UnitAttacked' && e.source === 'A:0');
    expect(attacks.length).toBeGreaterThan(0);
    for (const a of attacks) expect(a.type === 'UnitAttacked' && a.kind).toBe('bash');
  });

  it('an ENEMY in the mirrored "behind" cell does not count — only a same-side ally does', () => {
    // Both sides use owner-local coordinates, so B's mid-centre has the same
    // (rowIndex 1, colIndex 1) as the empty cell behind A:0. Moving a B cleric
    // there must change nothing: A:0 still has no ALLY behind it and still bashes.
    const enemyMirrored = {
      ...NOBODY_BEHIND,
      placements: { ...NOBODY_BEHIND.placements, B: [{ row: 'mid', col: 'center' }, ...NOBODY_BEHIND.placements.B.slice(1)] },
    } as Pick<MatchSetup, 'armies' | 'placements'>;
    const mirrored = resolveBattle(setup(enemyMirrored, { seed: 3 }));
    expect(mirrored.events.some((e) => e.type === 'GuardRaised' && e.unit === 'A:0')).toBe(false);
    expect(mirrored.events.some((e) => e.type === 'UnitAttacked' && e.source === 'A:0')).toBe(true);
  });

  it('the guard row still raises when an ally IS behind it (the rule is conditional, not a removal)', () => {
    // Same Phalanx, one unit moved into mid/center so something is behind it.
    const allyBehind = {
      ...NOBODY_BEHIND,
      placements: { ...NOBODY_BEHIND.placements, A: [{ row: 'front', col: 'center' }, { row: 'mid', col: 'center' }, ...NOBODY_BEHIND.placements.A.slice(2)] },
    } as Pick<MatchSetup, 'armies' | 'placements'>;
    const guarded = resolveBattle(setup(allyBehind, { seed: 3 }));
    expect(guarded.events.filter((e) => e.type === 'GuardRaised' && e.unit === 'A:0').length).toBeGreaterThan(0);
    expect(guarded.events.filter((e) => e.type === 'UnitAttacked' && e.source === 'A:0')).toEqual([]);
  });

  it('switches MID-BATTLE: guards while the ally behind lives, bashes once it dies (the lone-survivor case)', () => {
    // A:0 Phalanx front-center with a Knight (A:1, 140 hp — A's lowest) behind
    // it. B runs `weakest`, so its two mages bolt A:1 through the screen, and
    // magic passes straight through the shield. Wipeout gives the switch room:
    // on seed 1 the Phalanx guards in engagement 1, the Knight falls in
    // engagement 2, and the Phalanx bashes later in that same engagement.
    const DYING_ALLY = {
      armies: {
        A: [
          u('phalanx', 'fire', 'Bram'),
          u('knight', 'wind', 'Cedric'),
          u('phalanx', 'earth', 'Hald'),
          u('phalanx', 'water', 'Orm'),
          u('phalanx', 'wind', 'Tove'),
        ],
        B: [u('mage', 'fire', 'Aldous'), u('mage', 'fire', 'Osric'), u('cleric', 'earth', 'Ivo'), u('cleric', 'earth', 'Jarek'), u('cleric', 'earth', 'Lenn')],
      },
      placements: {
        A: [
          { row: 'front', col: 'center' }, // A:0 the guard
          { row: 'mid', col: 'center' }, // A:1 the ally behind it
          { row: 'front', col: 'left' },
          { row: 'front', col: 'right' },
          { row: 'mid', col: 'left' },
        ],
        B: [
          { row: 'back', col: 'left' },
          { row: 'back', col: 'right' },
          { row: 'back', col: 'center' },
          { row: 'mid', col: 'left' },
          { row: 'mid', col: 'right' },
        ],
      },
    } satisfies Pick<MatchSetup, 'armies' | 'placements'>;
    const events = resolveBattle(setup(DYING_ALLY, { seed: 1, mode: 'wipeout', tactics: { A: 'autonomous', B: 'weakest' }, leaders: { A: 0, B: 2 } })).events;
    const death = events.findIndex((e) => e.type === 'UnitDied' && e.unit === 'A:1');
    expect(death, 'the ally behind must die mid-battle — re-probe the fixture').toBeGreaterThan(0);
    const before = events.slice(0, death);
    const after = events.slice(death);
    // Before the death: it guards and never attacks.
    expect(before.some((e) => e.type === 'GuardRaised' && e.unit === 'A:0')).toBe(true);
    expect(before.some((e) => e.type === 'UnitAttacked' && e.source === 'A:0')).toBe(false);
    // After it: it never guards again, and every action is a bash.
    expect(after.some((e) => e.type === 'GuardRaised' && e.unit === 'A:0')).toBe(false);
    const bashes = after.filter((e) => e.type === 'UnitAttacked' && e.source === 'A:0');
    expect(bashes.length).toBeGreaterThan(0);
    for (const b of bashes) expect(b.type === 'UnitAttacked' && b.kind).toBe('bash');
  });
});
