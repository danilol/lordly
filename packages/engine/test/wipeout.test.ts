import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/balance';
import { blastDamage, magicDamage, physicalDamage, resolveBattle } from '../src/resolve';
import type { BattleEvent, BattleLog, MatchSetup, Unit } from '../src/types';

/**
 * Until-wipeout mode (FR19, story 1.10): engagements repeat until a side is
 * wiped; statuses clear between engagements EXCEPT poison — narrated as
 * `StatusCleared` events at the seam since story 4.2, which `segments()`
 * places at the START of segments 2+; poison ticks at every natural
 * engagement end; after `BALANCE.engagementCap` engagements judging falls
 * back to FR18. Structural assertions here; golden.test.ts pins full logs.
 */
function setup(partial: Pick<MatchSetup, 'armies' | 'placements'>, seed: number, mode: MatchSetup['mode'] = 'wipeout'): MatchSetup {
  return {
    seed,
    balanceVersion: BALANCE.version,
    mode,
    tactics: { A: 'autonomous', B: 'autonomous' },
    leaders: { A: 0, B: 0 },
    ...partial,
  };
}

/** One drafted unit. Names are FR37 flavor — required data, zero gameplay effect. */
function u(cls: Unit['class'], element: Unit['element'], name: string): Unit {
  return { class: cls, element, name };
}

/** 5 knights vs 5 mercenaries, mirrored (front L/C/R + mid L/R): no healer,
 * so the knights out-grind the mercs — a hand-verifiable multi-engagement
 * wipe. Hand-derived (knight→merc 20 = 30 − floor(20/2), merc→knight 12 =
 * 26 − floor(28/2), no RPS either way; fronts have 2 actions, mids 1; melee
 * reach is COLUMN math, so mid units strike the front row, and once the
 * enemy front falls the swings spill onto the mid row).
 *
 * Story 5.11 (re-derived from the seed-0xdead trace, 2026-12-13): A's two MID
 * knights (A:3, A:4) have nobody behind them, so the Guard fall-through (AC4)
 * makes them SLASH every engagement instead of raising charges nothing tests
 * (the 4.7–5.10 behaviour, which ran this grind to 5 engagements and 55%).
 * Their swings land on B's flank mercs, so the wipe comes in FOUR:
 *   eng 1: B:0/B:2 take 3 swings each (front + mid knight) 110→50, B:1 takes
 *          2 →70; A:0/A:2 take 3 merc swings 140→104, A:1 takes 2 →116. A's
 *          mid knights are never reached (B's melee stops at A's front row).
 *   eng 2: B:0/B:2 die in pass 2 — B:0 is B's leader, so LeaderFell arms B's
 *          sober package; B:1 →30. A:0 →68, A:1 →92, A:2 →62 (a merc crit
 *          lands 18 instead of 12 on seed 0xdead).
 *   eng 3: B:1, the last front merc, dies in pass 1, so A's reach drops to
 *          B's mid mercs, which now take the ×5/4 25/hit and deal the ×3/4 9
 *          back. B:3/B:4 →35.
 *   eng 4: B:4 and B:3 both die in pass 1 — wipe.
 *          A ends 50 + 83 + 44 + 140 + 140 = 457/700 → 65% vs 0%. */
function knightsVsMercs(seed: number): MatchSetup {
  return setup(
    {
      armies: {
        A: [
          u('knight', 'fire', 'Aldric'),
          u('knight', 'water', 'Berold'),
          u('knight', 'wind', 'Cedric'),
          u('knight', 'earth', 'Doran'),
          u('knight', 'fire', 'Edmund'),
        ],
        B: [
          u('mercenary', 'earth', 'Falk'),
          u('mercenary', 'fire', 'Gorm'),
          u('mercenary', 'water', 'Hask'),
          u('mercenary', 'wind', 'Ivo'),
          u('mercenary', 'earth', 'Jarek'),
        ],
      },
      placements: {
        A: [
          { row: 'front', col: 'left' },
          { row: 'front', col: 'center' },
          { row: 'front', col: 'right' },
          { row: 'mid', col: 'left' },
          { row: 'mid', col: 'right' },
        ],
        B: [
          { row: 'front', col: 'left' },
          { row: 'front', col: 'center' },
          { row: 'front', col: 'right' },
          { row: 'mid', col: 'left' },
          { row: 'mid', col: 'right' },
        ],
      },
    },
    seed,
  );
}

/** Golden #1's comp grown to the 5-slot era: knights that can't break through
 * healing (clerics AGI 10 act before knights AGI 8). B's two extra clerics
 * stack the BACK line (back-left/back-center: 2 actions each → 8 cleric
 * actions × 30 heal), which fully offsets the five knights' chip. Hand-derived
 * damage lanes (knight→cleric 24 = 30 − floor(12/2), neutral RPS):
 *   B:0 (front-right) absorbs A:0×2 + A:1×2 = 96/eng — A's front-right knight
 *   A:2 reaches cols {left,center}, whose sole occupants are the back-row
 *   clerics, facing column left → B:3 absorbs A:2×2 = 48/eng.
 *
 * Story 4.7: A's two MID knights (A:3, A:4) now Guard-half instead of
 * swinging at B:0/B:3 (the Knight's per-row move table) — each raises a
 * charge every engagement that nothing physical ever tests (B's clerics never
 * melee), so both simply expire (`GuardEnded`) unconsumed at the natural end.
 * B therefore takes LESS chip than pre-4.7 (was 120/72 per lane, now 96/48),
 * so its healers offset it even more comfortably — still nobody EVER dies,
 * only the cap (10) ends it. Cleric staff pokes (min-clamped 1 dmg,
 * rearmost-in-reach → A's mid knights) chip A:3/A:4 a little every engagement
 * — unaffected by A's Guard change (Guard shields against PHYSICAL SINGLE-
 * TARGET hits landing on A's own cells; it does nothing to what A's knights
 * themselves take). After 10 engagements A holds
 * 140×3 + 128 + 128 = 676/700 → 96%; B holds 30+90+90+66+90 = 366/450 → 81%. */
function knightsVsClerics(seed: number, mode: MatchSetup['mode'] = 'wipeout'): MatchSetup {
  return setup(
    {
      armies: {
        A: [
          u('knight', 'fire', 'Aldric'),
          u('knight', 'water', 'Berold'),
          u('knight', 'wind', 'Cedric'),
          u('knight', 'earth', 'Doran'),
          u('knight', 'fire', 'Edmund'),
        ],
        B: [
          u('cleric', 'earth', 'Mira'),
          u('cleric', 'fire', 'Nessa'),
          u('cleric', 'water', 'Olwen'),
          u('cleric', 'wind', 'Petra'),
          u('cleric', 'earth', 'Quinn'),
        ],
      },
      placements: {
        A: [
          { row: 'front', col: 'left' },
          { row: 'front', col: 'center' },
          { row: 'front', col: 'right' },
          { row: 'mid', col: 'left' },
          { row: 'mid', col: 'right' },
        ],
        B: [
          { row: 'front', col: 'right' },
          { row: 'mid', col: 'right' },
          { row: 'back', col: 'right' },
          { row: 'back', col: 'left' },
          { row: 'back', col: 'center' },
        ],
      },
    },
    seed,
    mode,
  );
}

/** Mirror clerics (back row 3 + mid 2): heals (30) outpace staff bonks
 * (cleric→cleric 8 − 6 = 2) — nobody ever wipes (cap-fallback comp). */
function mirrorClerics(seed: number): MatchSetup {
  const army = [
    u('cleric', 'fire', 'Rhea'),
    u('cleric', 'water', 'Sela'),
    u('cleric', 'wind', 'Tamsin'),
    u('cleric', 'earth', 'Una'),
    u('cleric', 'fire', 'Vesna'),
  ] as const;
  const placement = [
    { row: 'back', col: 'left' },
    { row: 'back', col: 'center' },
    { row: 'back', col: 'right' },
    { row: 'mid', col: 'left' },
    { row: 'mid', col: 'right' },
  ] as const;
  return setup(
    {
      armies: { A: army.map((unit) => ({ ...unit })), B: army.map((unit) => ({ ...unit })) },
      placements: { A: placement.map((p) => ({ ...p })), B: placement.map((p) => ({ ...p })) },
    },
    seed,
  );
}

/** Three mid-row mages screened by a front knight pair vs a five-cleric wall
 * (front-right + mid-right + the whole back row). The clerics out-heal the
 * caster chip and the mages are unreachable behind their screen, so NOBODY
 * ever dies: the battle runs the full `engagementCap` (10) and every
 * engagement the three mages fire on B's back line. No witch anywhere → no
 * weaken, and magic never crits, so every target's damage is EXACTLY the raw
 * damage function's number.
 *
 * ORIGINALLY (story 4.12) this was the cross-engagement BLAST-attenuation
 * fixture — the mages blasted the fullest enemy row and the pin was that the
 * wipeout ×3/4 still applied at engagement 10. Story 5.4 (E5-D4) retired the
 * blast from the roster, so these mages fire single-target `bolt` and the
 * fixture now serves the pin's successor: the bolt is NEVER attenuated, in
 * either mode, engagement 1 through the last. `blastDamage`'s own mode split
 * survives at the arithmetic level only (reserved data — no class rides it). */
function magesVsClerics(seed: number, mode: MatchSetup['mode'] = 'wipeout'): MatchSetup {
  return setup(
    {
      armies: {
        A: [u('mage', 'fire', 'Alaric'), u('mage', 'water', 'Bram'), u('mage', 'wind', 'Caius'), u('knight', 'earth', 'Doran'), u('knight', 'fire', 'Emrys')],
        B: [
          u('cleric', 'earth', 'Faye'),
          u('cleric', 'fire', 'Gwen'),
          u('cleric', 'water', 'Hale'),
          u('cleric', 'wind', 'Isolde'),
          u('cleric', 'earth', 'Jonas'),
        ],
      },
      placements: {
        A: [
          { row: 'mid', col: 'left' },
          { row: 'mid', col: 'center' },
          { row: 'mid', col: 'right' },
          { row: 'front', col: 'left' },
          { row: 'front', col: 'right' },
        ],
        B: [
          { row: 'front', col: 'right' },
          { row: 'mid', col: 'right' },
          { row: 'back', col: 'right' },
          { row: 'back', col: 'left' },
          { row: 'back', col: 'center' },
        ],
      },
    },
    seed,
    mode,
  );
}

/** Splits a log into per-engagement segments (each ending with its
 * EngagementEnded). The seam's StatusCleared events (story 4.2) are emitted
 * AFTER an EngagementEnded, so they open the NEXT segment. */
function segments(log: BattleLog): BattleEvent[][] {
  const out: BattleEvent[][] = [];
  let current: BattleEvent[] = [];
  for (const e of log.events) {
    if (e.type === 'BattleStarted' || e.type === 'BattleEnded') continue;
    current.push(e);
    if (e.type === 'EngagementEnded') {
      out.push(current);
      current = [];
    }
  }
  return out;
}

describe('wipeout mode (FR19)', () => {
  it('engagement 1 is bit-identical to the single-mode battle — the loop must not perturb the stream (FR20)', () => {
    const single = resolveBattle(knightsVsClerics(0xdead, 'single'));
    const wipeout = resolveBattle(knightsVsClerics(0xdead, 'wipeout'));
    const firstEnd = wipeout.events.findIndex((e) => e.type === 'EngagementEnded');
    // Single's log = BattleStarted + engagement 1 + EngagementEnded (+ BattleEnded).
    expect(wipeout.events.slice(0, firstEnd + 1)).toEqual(single.events.slice(0, -1));
  });

  it('continues past engagement 1 and ends the battle when a side is wiped', () => {
    const log = resolveBattle(knightsVsMercs(0xdead));
    const segs = segments(log);
    // Hand-verified structure (see knightsVsMercs's derivation above): the mercs
    // are ground out over FOUR engagements. Story 5.11 made it four, down from
    // five: A's mid knights have nobody behind them, so the Guard fall-through
    // (AC4) turns their wasted Guard raises into real slashes every engagement —
    // the dominated-Guard fix showing up in a battle outcome. B:0 (front-left) is
    // B's DEFAULT leader (index 0): it falls in engagement 2, arming B's sober
    // package (story 4.5, FR35) — from then on B's surviving mercs deal ×3/4
    // PHYSICAL and take ×5/4. A's own leader never falls, so A is never
    // penalised. A ends 65% vs 0%.
    expect(segs.length).toBe(4);
    for (const id of ['B:0', 'B:1', 'B:2', 'B:3', 'B:4']) {
      expect(log.events.some((e) => e.type === 'UnitDied' && e.unit === id)).toBe(true);
    }
    // Exactly one leader falls (B's, once) — the once-per-side guard holds.
    expect(log.events.filter((e) => e.type === 'LeaderFell')).toEqual([{ type: 'LeaderFell', side: 'B', unit: 'B:0' }]);
    const verdict = log.events[log.events.length - 1];
    expect(verdict).toEqual({ type: 'BattleEnded', winner: 'A', hpPct: { A: 65, B: 0 } });
    // The wiping engagement is the last — nothing resolves after a wipe.
    expect(segs[3]?.[segs[3].length - 1]).toMatchObject({ type: 'EngagementEnded', engagement: 4 });
  });

  it('the equilibrium comp proves the cap is the termination guarantee — heals fully offset chip damage', () => {
    // Golden #1's comp in wipeout, story 4.7: A's mid knights Guard instead of
    // attacking B's mid/back clerics (derivation on the fixture above) — B's
    // healers offset the lighter chip even more comfortably than pre-4.7.
    // Hand-verified: no death is ever possible, the cap fires at 10 with A
    // ahead 96% to 81%.
    const log = resolveBattle(knightsVsClerics(0xdead));
    const segs = segments(log);
    expect(segs.length).toBe(BALANCE.engagementCap);
    expect(log.events.some((e) => e.type === 'UnitDied')).toBe(false);
    // Story 5.11: 96/81 → 98/77. Same cap-fallback property (10 engagements, zero
    // deaths); A takes less chip and B more, because the clerics' staff fallback
    // is lane-bound now and A's mid knights swing instead of guarding nobody.
    expect(log.events[log.events.length - 1]).toEqual({ type: 'BattleEnded', winner: 'A', hpPct: { A: 98, B: 77 } });
  });

  it('EngagementEnded numbers run 1..N and PassStarted restarts at 1 in every engagement', () => {
    const log = resolveBattle(knightsVsClerics(0xdead));
    const segs = segments(log);
    segs.forEach((seg, i) => {
      const end = seg[seg.length - 1];
      expect(end).toMatchObject({ type: 'EngagementEnded', engagement: i + 1 });
      const firstPass = seg.find((e) => e.type === 'PassStarted');
      // Every engagement has passes (actions were replenished) and restarts
      // at 1 — the find-by-type skips the seam's StatusCleared openers.
      expect(firstPass).toMatchObject({ type: 'PassStarted', pass: 1 });
    });
  });

  it('a battle nobody can win runs exactly BALANCE.engagementCap engagements, then judges by FR18', () => {
    const log = resolveBattle(mirrorClerics(0xbeef));
    const segs = segments(log);
    expect(segs.length).toBe(BALANCE.engagementCap);
    expect(log.events.some((e) => e.type === 'UnitDied')).toBe(false);
    expect(log.events[log.events.length - 1]?.type).toBe('BattleEnded');
  });

  it('the bolt is NEVER wipeout-attenuated (story 5.4): the same unattenuated magic number in BOTH modes, engagement 1 through the last — while blastDamage keeps its mode split', () => {
    // The FR10 blastAttenuation compensated the blast's whole-row coverage
    // compounding across engagements. The 5.4 bolt (E5-D4) gave that coverage
    // up, so it deliberately does NOT attenuate — `magicDamage` in both
    // modes. `blastDamage`'s own mode split stays pinned here at the
    // arithmetic level (the rule is reserved data — no class rides it now).
    expect(blastDamage('mage', 'cleric', false, 'wipeout')).toBeLessThan(blastDamage('mage', 'cleric', false, 'single'));
    const boltNumber = magicDamage('mage', 'cleric'); // 30 − floor(24/2) = 18, no relation

    // Every A-sourced bolt target's damage, per engagement (no witch → no
    // weaken; magic never crits → the event value is the raw magicDamage).
    const aBoltDamagesPerSeg = (mode: MatchSetup['mode']): number[][] =>
      segments(resolveBattle(magesVsClerics(0xdead, mode))).map((seg) =>
        seg
          .filter((e): e is Extract<BattleEvent, { type: 'UnitAttacked' }> => e.type === 'UnitAttacked' && e.kind === 'bolt' && e.source.startsWith('A'))
          .flatMap((e) => e.targets.map((t) => t.damage)),
      );

    // WIPEOUT: every bolt in every engagement — first through last — lands
    // the SAME unattenuated number (the compounding seam never re-prices it).
    const wipeoutSegs = aBoltDamagesPerSeg('wipeout');
    expect(wipeoutSegs.length).toBeGreaterThanOrEqual(2); // the healing column survives at least one seam
    for (const [i, dmgs] of wipeoutSegs.entries()) {
      expect(dmgs.length, `engagement ${i + 1} has A bolts`).toBeGreaterThan(0);
      expect(
        dmgs.every((d) => d === boltNumber),
        `engagement ${i + 1} bolt damages all unattenuated`,
      ).toBe(true);
    }

    // SINGLE: identical number — the bolt has NO mode split at all.
    const singleSegs = aBoltDamagesPerSeg('single');
    expect(singleSegs[0]!.length).toBeGreaterThan(0);
    expect(singleSegs[0]!.every((d) => d === boltNumber)).toBe(true);
  });

  /**
   * FR19's cross-engagement row-AoE attenuation pin (story 5.10) — the
   * SUCCESSOR to story 4.12's blast version, and the reason this test exists at
   * all. 4.12 proved `blastAttenuation` ×3/4 still applied at the
   * `engagementCap` boundary, not just on the first hit; story 5.4 (E5-D4) then
   * left NO class carrying a `blast` row, so that fixture could no longer be
   * built from real data and was replaced by the bolt NO-attenuation pin above.
   * Correct, but it meant nothing proved a row-AoE's wipeout attenuation
   * survived to the cap any more — and 5.5's `breath` is exactly that: the only
   * wipeout-attenuated row-AoE in the game, pinned in `roster.test.ts` on its
   * FIRST hit only. This closes the gap.
   *
   * The fixture is a mirrored dragon pair screened by a phalanx (the shape
   * `roster.test.ts` uses for breath arithmetic, put into wipeout): back corners
   * are 2 columns apart so neither dragon is a king-move neighbour of the other,
   * their reservation rings clear the mid row, and front/center takes the
   * phalanx — the only human, so the only legal leader. Perfectly symmetric, so
   * nobody can win: it runs the FULL cap and judges a draw, with both dragons
   * breathing in every single engagement.
   *
   * Breath damage is STAT-derived (STR vs VIT), never HP-derived, so the number
   * is CONSTANT across the whole battle — which is what makes "every breath in
   * every engagement" a legitimate equality assertion rather than a range check.
   */
  it('WIPEOUT breath attenuation holds at EVERY engagement through the cap, not just the first (FR19 compounding — the 4.12 blast pin’s successor)', () => {
    const dragons = () => [u('emberdrake', 'fire', 'Cindrath'), u('cragmaw', 'earth', 'Korvassa'), u('phalanx', 'water', 'Bram')];
    const cells = (): MatchSetup['placements']['A'] => [
      { row: 'back', col: 'left' },
      { row: 'back', col: 'right' },
      { row: 'front', col: 'center' },
    ];
    const build = (mode: MatchSetup['mode']): MatchSetup => ({
      ...setup({ armies: { A: dragons(), B: dragons() }, placements: { A: cells(), B: cells() } }, 0xdead, mode),
      leaders: { A: 2, B: 2 }, // the phalanx — dragonkind can never be crowned (E5-D13)
    });
    const breathDamagesPerSeg = (mode: MatchSetup['mode']): number[][] =>
      segments(resolveBattle(build(mode))).map((seg) =>
        seg
          .filter((e): e is Extract<BattleEvent, { type: 'UnitAttacked' }> => e.type === 'UnitAttacked' && e.kind === 'breath')
          .flatMap((e) => e.targets.map((t) => t.damage)),
      );

    // Each side's fullest row is its BACK pair, so every breath hits both enemy
    // dragons. Unattenuated (single): emberdrake 34 − 13 = 21 / 34 − 15 = 19;
    // cragmaw 30 − 13 = 17 / 30 − 15 = 15. Attenuated (wipeout) = floor(×3/4):
    // 15 / 14 / 12 / 11.
    const SINGLE_SET = [21, 19, 17, 15];
    const WIPEOUT_SET = [15, 14, 12, 11];

    const wipeoutSegs = breathDamagesPerSeg('wipeout');
    // The whole point: this runs to the CAP, so "still attenuated at the end"
    // is a claim about engagement 10, not about engagement 2.
    expect(wipeoutSegs).toHaveLength(BALANCE.engagementCap);
    for (const [i, dmgs] of wipeoutSegs.entries()) {
      expect(dmgs.length, `engagement ${i + 1} has breaths`).toBeGreaterThan(0);
      expect(new Set(dmgs), `engagement ${i + 1} breath damages are ATTENUATED`).toEqual(new Set(WIPEOUT_SET));
    }

    // The discriminator: the same fixture in SINGLE mode lands the unattenuated
    // numbers, so the assertion above is pinning the mode split — not just
    // whatever arithmetic breath happens to do.
    const singleSegs = breathDamagesPerSeg('single');
    expect(singleSegs[0]!.length).toBeGreaterThan(0);
    expect(new Set(singleSegs[0]), 'single-mode breath is UNattenuated').toEqual(new Set(SINGLE_SET));
  });

  it('poison persists across engagements and ticks at every natural engagement end', () => {
    // Golden #5's comp grown to 5v5: mirrored earth witches poison each
    // other's sides in engagement 1 (each targets the other, rearmost-in-
    // reach, then a second victim on pass 2). A's hunt-boosted archers
    // (4×28) kill B's witch by the end of engagement 1, but her poison has
    // already stuck — it survives the seam and ticks again at every natural
    // end while its carriers (A's untouched back line) live.
    const log = resolveBattle(
      setup(
        {
          armies: {
            A: [
              u('archer', 'fire', 'Kestrel'),
              u('archer', 'water', 'Lark'),
              u('witch', 'earth', 'Morgause'),
              u('knight', 'fire', 'Osric'),
              u('knight', 'water', 'Percival'),
            ],
            B: [
              u('witch', 'earth', 'Nimue'),
              u('knight', 'earth', 'Ragnar'),
              u('knight', 'water', 'Sigurd'),
              u('mercenary', 'fire', 'Torvald'),
              u('mercenary', 'water', 'Ulf'),
            ],
          },
          placements: {
            A: [
              { row: 'back', col: 'left' },
              { row: 'back', col: 'right' },
              { row: 'back', col: 'center' },
              { row: 'front', col: 'left' },
              { row: 'front', col: 'right' },
            ],
            B: [
              { row: 'back', col: 'center' },
              { row: 'front', col: 'left' },
              { row: 'front', col: 'right' },
              { row: 'mid', col: 'left' },
              { row: 'mid', col: 'right' },
            ],
          },
        },
        5,
      ),
    );
    const segs = segments(log);
    // Story 5.11: the wipe now takes SIX engagements, not four, with ticks in five
    // of them (the grind is slower because lane-bound archers no longer focus
    // fire). The property under test is unchanged and still the point: poison
    // OUTLIVES ITS CASTER — B's witch dies early and her poison keeps ticking
    // after. The cap-boundary question is a different fixture, pinned below.
    expect(segs).toHaveLength(6);
    const segsWithTicks = segs.filter((seg) => seg.some((e) => e.type === 'PoisonTicked'));
    expect(segsWithTicks).toHaveLength(5);
  });

  /**
   * Poison persistence at the CAP boundary (story 5.10) — the other half of
   * FR19's compounding claim, alongside the breath-attenuation pin above.
   *
   * The test above proves poison outlives its caster, but its battle ends by
   * wipe at engagement 4, so it says nothing about engagement 10. Story 4.12
   * noted that gap parenthetically and left it; the pre-PvP verdict closes it,
   * because "statuses compound across a 10-engagement wipeout" is precisely the
   * FR19 property link-play will inherit.
   *
   * A perfectly mirrored witch + 2 clerics + 2 phalanx stall: the clerics
   * out-heal the poison chip, the phalanxes Guard, nobody can break through, so
   * NOBODY EVER DIES and the battle runs the full cap to an even judged draw.
   * The witch on each side re-casts every engagement, so the afflicted set ramps
   * (4 ticks in engagement 1, 8 in the second, then all 10 units from the third
   * on) and never empties. Deterministic across seeds — verified at 0xdead, 1
   * and 7, identical every time.
   */
  it('poison survives every seam through to the engagement CAP — a 10-engagement stall ticks in all 10 (FR19 compounding)', () => {
    const army = (): Unit[] => [
      u('witch', 'earth', 'Morgause'),
      u('cleric', 'water', 'Alys'),
      u('cleric', 'fire', 'Bede'),
      u('phalanx', 'wind', 'Cadoc'),
      u('phalanx', 'earth', 'Dunstan'),
    ];
    const cells = (): MatchSetup['placements']['A'] => [
      { row: 'back', col: 'center' },
      { row: 'back', col: 'left' },
      { row: 'back', col: 'right' },
      { row: 'front', col: 'left' },
      { row: 'front', col: 'right' },
    ];
    const log = resolveBattle(setup({ armies: { A: army(), B: army() }, placements: { A: cells(), B: cells() } }, 0xdead));
    const segs = segments(log);

    // The stall premise: the full cap, and not one death — so every engagement
    // genuinely had poisoned units alive to tick.
    expect(segs).toHaveLength(BALANCE.engagementCap);
    expect(log.events.some((e) => e.type === 'UnitDied')).toBe(false);

    // The property: poison ticks in EVERY engagement, first through last. The
    // last one is the assertion that did not exist before this story.
    const ticksPerSeg = segs.map((seg) => seg.filter((e) => e.type === 'PoisonTicked').length);
    for (const [i, n] of ticksPerSeg.entries()) {
      expect(n, `engagement ${i + 1} of ${BALANCE.engagementCap} ticks poison`).toBeGreaterThan(0);
    }
    // And it never decays to a trickle: by the third engagement every unit on
    // the board is afflicted (5 per side) and stays that way to the cap.
    expect(ticksPerSeg[0]).toBe(4);
    expect(ticksPerSeg[ticksPerSeg.length - 1]).toBe(10);
  });

  it('weaken does not persist between engagements — the status is cleared at the boundary (FR19)', () => {
    // A's fire witch (AGI 26, back-right, 2 actions) weakens under FR9 global
    // range: each engagement she casts on the rearmost living enemies, landing
    // weaken on B:0 (back-center). While weakened, B:0's melee swing at the
    // front-center knight A:3 is HALVED — 8 = floor(physicalDamage(knight,
    // knight)/2). The FR19 between-engagement reset then clears the status:
    // a `StatusCleared { unit: B:0, spell: 'weaken' }` fires at the engagement
    // boundary (story 4.2's log-driven clear) — the direct evidence that
    // weaken does not carry over. (The witch re-weakens the same rearmost unit
    // at the top of every engagement, so the cleared-then-reapplied cycle is
    // exactly what the StatusCleared/StatusApplied pair records.)
    const log = resolveBattle(
      setup(
        {
          armies: {
            A: [
              u('archer', 'fire', 'Vale'),
              u('archer', 'water', 'Wren'),
              u('witch', 'fire', 'Xanthe'),
              u('knight', 'earth', 'Yorick'),
              u('knight', 'wind', 'Zane'),
            ],
            B: [
              u('knight', 'fire', 'Bram'),
              u('knight', 'earth', 'Corwin'),
              u('knight', 'water', 'Dietrich'),
              u('knight', 'wind', 'Ebbe'),
              u('knight', 'fire', 'Falkor'),
            ],
          },
          placements: {
            A: [
              { row: 'back', col: 'center' },
              { row: 'back', col: 'left' },
              { row: 'back', col: 'right' },
              { row: 'front', col: 'center' },
              { row: 'mid', col: 'center' },
            ],
            B: [
              // Story 5.11: B:0 and B:1 SWAPPED cells. The witch faces column 1 and
              // now takes that lane's frontmost occupant, so the weaken lands on
              // whoever holds front-centre — putting B:0 there keeps every unit id
              // in the assertions below meaningful instead of renaming them all.
              { row: 'front', col: 'center' },
              { row: 'back', col: 'center' },
              { row: 'front', col: 'right' },
              { row: 'mid', col: 'right' },
              { row: 'back', col: 'right' },
            ],
          },
        },
        0xdead,
      ),
    );
    // Walk the log tracking live weaken statuses (applied on StatusApplied,
    // cleared at the engagement boundary — the reset under test).
    const weakened = new Set<string>();
    const hitsOnA3ByWeakenedB0: { damage: number; weak: boolean }[] = [];
    let clearedWeakenOnB0 = false;
    for (const e of log.events) {
      if (e.type === 'StatusApplied' && e.spell === 'weaken') weakened.add(e.target);
      if (e.type === 'StatusCleared' && e.spell === 'weaken') {
        weakened.delete(e.unit);
        if (e.unit === 'B:0') clearedWeakenOnB0 = true; // the FR19 reset, log-driven
      }
      if (e.type === 'UnitAttacked' && e.source === 'B:0') {
        for (const t of e.targets) {
          if (t.unit === 'A:3') hitsOnA3ByWeakenedB0.push({ damage: t.damage, weak: weakened.has('B:0') });
        }
      }
    }
    const full = physicalDamage('knight', 'knight');
    const halved = physicalDamage('knight', 'knight', true);
    expect(halved).toBe(Math.floor(full / 2)); // weaken really halves (FR16)
    // While weakened, B:0's swing at A:3 is halved …
    expect(hitsOnA3ByWeakenedB0).toContainEqual({ damage: halved, weak: true });
    // … and the status is cleared at the engagement boundary (does not persist).
    expect(clearedWeakenOnB0).toBe(true);
  });

  it('sleep does not persist between engagements — the same target can be slept again (no-stack proves the clear)', () => {
    // Golden #2's comp grown to 5v5: B's water witch (back-right, reach
    // {left, center}) sleeps A's back-line archers in engagement 1 — facing
    // column left first (A:4), then the unaffected back-center (A:2). FR16:
    // the same spell never stacks and the witch prefers unaffected targets —
    // a sleep landing on the SAME unit in a later engagement (or a slept
    // archer taking a real action again) is only possible if the status
    // cleared in between.
    const log = resolveBattle(
      setup(
        {
          armies: {
            A: [
              u('knight', 'fire', 'Gareth'),
              u('mercenary', 'water', 'Hilda'),
              u('archer', 'wind', 'Jora'),
              u('mercenary', 'fire', 'Idris'),
              u('archer', 'earth', 'Kell'),
            ],
            B: [
              u('mercenary', 'earth', 'Lunn'),
              u('mercenary', 'fire', 'Marek'),
              u('witch', 'water', 'Ondine'),
              u('knight', 'water', 'Pike'),
              u('mercenary', 'wind', 'Njal'),
            ],
          },
          placements: {
            A: [
              { row: 'front', col: 'center' },
              { row: 'front', col: 'left' },
              { row: 'back', col: 'center' },
              { row: 'front', col: 'right' },
              { row: 'back', col: 'left' },
            ],
            B: [
              { row: 'front', col: 'center' },
              { row: 'mid', col: 'left' },
              { row: 'back', col: 'right' },
              { row: 'front', col: 'left' },
              { row: 'front', col: 'right' },
            ],
          },
        },
        0xcafe,
      ),
    );
    const segs = segments(log);
    expect(segs.length).toBeGreaterThanOrEqual(2);
    const sleepTargetsPerSeg = segs.map(
      (seg) => new Set(seg.filter((e) => e.type === 'StatusApplied' && e.spell === 'sleep').map((e) => (e.type === 'StatusApplied' ? e.target : ''))),
    );
    const seenBefore = new Set<string>();
    let resleptOrActed = false;
    sleepTargetsPerSeg.forEach((targets, i) => {
      if (i > 0) {
        for (const t of targets) if (seenBefore.has(t)) resleptOrActed = true;
        // ...or a previously slept unit takes a real action this engagement.
        for (const t of seenBefore) {
          if (segs[i]?.some((e) => (e.type === 'UnitAttacked' && e.source === t) || (e.type === 'ActionSkipped' && e.unit === t && e.reason === 'idle'))) {
            resleptOrActed = true;
          }
        }
      }
      for (const t of targets) seenBefore.add(t);
    });
    expect(seenBefore.size).toBeGreaterThan(0);
    expect(resleptOrActed).toBe(true);
  });
});
