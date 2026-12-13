import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/balance';
import { resolveBattle } from '../src/resolve';
import type { MatchSetup, Unit } from '../src/types';

/**
 * Golden battles (NFR2): full BattleLog snapshots for fixed setups/seeds.
 * They guard against accidental RULE changes when tuning numbers — an
 * intentional rules/balance change re-records these deliberately
 * (`vitest -u`) with the diff reviewed event by event.
 *
 * Story 4.2 re-authored all eight as 5-slot armies (re-recorded once, at the
 * end of the era-turnover work), KEEPING each golden's scenario intent.
 * Goldens #1/#6/#7 reuse wipeout.test.ts's fixtures verbatim — their
 * engagement-by-engagement arithmetic is hand-derived there and the verdicts
 * here match those derivations exactly.
 */
function setup(
  partial: Pick<MatchSetup, 'armies' | 'placements'>,
  seed: number,
  mode: MatchSetup['mode'] = 'single',
  tactics: MatchSetup['tactics'] = { A: 'autonomous', B: 'autonomous' },
): MatchSetup {
  return {
    seed,
    balanceVersion: BALANCE.version,
    mode,
    tactics,
    leaders: { A: 0, B: 0 },
    ...partial,
  };
}

/** One drafted unit. Names are FR37 flavor — required data, zero gameplay effect. */
function u(cls: Unit['class'], element: Unit['element'], name: string): Unit {
  return { class: cls, element, name };
}

/**
 * Story 5.11: the archer goldens (#4, #5, #8) run A on `weakest`. Under the
 * amended FR9 an Autonomous archer shoots the FRONTMOST unit of its facing
 * lane, so it can no longer reach a screened back-line caster; a target tactic
 * still can (sourced: tactics bypass front-row shields). Switching A's tactic
 * — not moving units — restores each golden's original story with the same
 * hit arithmetic, and pins that tactics-reach-past-the-screen rule.
 */
const A_WEAKEST: MatchSetup['tactics'] = { A: 'weakest', B: 'autonomous' };

/** The 5-knight wall (front L/C/R + mid L/R) — shared by goldens #1/#3/#6/#7. */
const WALL: MatchSetup['placements']['A'] = [
  { row: 'front', col: 'left' },
  { row: 'front', col: 'center' },
  { row: 'front', col: 'right' },
  { row: 'mid', col: 'left' },
  { row: 'mid', col: 'right' },
];

const FIVE_KNIGHTS: Unit[] = [
  u('knight', 'fire', 'Aldric'),
  u('knight', 'water', 'Berold'),
  u('knight', 'wind', 'Cedric'),
  u('knight', 'earth', 'Doran'),
  u('knight', 'fire', 'Edmund'),
];

/** Knights vs the healing cleric column — wipeout.test.ts's `knightsVsClerics` fixture verbatim (its comment hand-derives the damage lanes and the steady state). */
const CLERIC_COLUMN = {
  armies: {
    A: [...FIVE_KNIGHTS],
    B: [u('cleric', 'earth', 'Mira'), u('cleric', 'fire', 'Nessa'), u('cleric', 'water', 'Olwen'), u('cleric', 'wind', 'Petra'), u('cleric', 'earth', 'Quinn')],
  },
  placements: {
    A: [...WALL],
    B: [
      { row: 'front', col: 'right' },
      { row: 'mid', col: 'right' },
      { row: 'back', col: 'right' },
      { row: 'back', col: 'left' },
      { row: 'back', col: 'center' },
    ],
  },
} satisfies Pick<MatchSetup, 'armies' | 'placements'>;

/** The mirrored earth-witch poison duel — arrows vs dots (goldens #5/#8). */
const POISON_DUEL = {
  armies: {
    A: [u('archer', 'fire', 'Lyra'), u('archer', 'water', 'Vess'), u('witch', 'earth', 'Morwen'), u('knight', 'fire', 'Kain'), u('knight', 'water', 'Aldric')],
    B: [
      u('witch', 'earth', 'Nimue'),
      u('knight', 'earth', 'Roland'),
      u('knight', 'water', 'Falk'),
      u('mercenary', 'fire', 'Gorm'),
      u('mercenary', 'earth', 'Hask'),
    ],
  },
  placements: {
    A: [
      { row: 'back', col: 'left' },
      { row: 'back', col: 'right' },
      { row: 'back', col: 'center' },
      { row: 'front', col: 'left' },
      { row: 'front', col: 'center' },
    ],
    B: [
      { row: 'back', col: 'center' },
      { row: 'front', col: 'left' },
      { row: 'front', col: 'right' },
      { row: 'front', col: 'center' },
      { row: 'mid', col: 'center' },
    ],
  },
} satisfies Pick<MatchSetup, 'armies' | 'placements'>;

describe('golden battles', () => {
  it('golden #1: knights grind through a healing cleric column (staff clamp + heal visible)', () => {
    const log = resolveBattle(setup(CLERIC_COLUMN, 0xdead));
    // Verdict matches wipeout.test.ts's hand-derived engagement-1 state
    // exactly: A loses only eng-1 staff pokes (A:3 −3, A:4 −2 → 695/700 =
    // 99%). Story 4.7: A's mid knights (A:3, A:4) Guard instead of swinging
    // at B's mid/back clerics, so B takes LESS chip than pre-4.7 — its
    // back-line heals hold the lanes even more comfortably, at 378/450 = 84%.
    const verdict = log.events[log.events.length - 1];
    if (verdict?.type === 'BattleEnded') {
      // Story 5.11: B 84 → 77 (lane-bound trades).
      expect(verdict).toEqual({ type: 'BattleEnded', winner: 'A', hpPct: { A: 99, B: 77 } });
    }
    expect(log.events.some((e) => e.type === 'UnitHealed')).toBe(true);
    expect(log).toMatchSnapshot();
  });

  it('golden #2: an HP-percentage decision — the water witch sleeps attackers, margins stay razor-thin', () => {
    const log = resolveBattle(
      setup(
        {
          armies: {
            A: [
              u('knight', 'fire', 'Kain'),
              u('mercenary', 'water', 'Brand'),
              u('archer', 'wind', 'Lyra'),
              u('mercenary', 'fire', 'Dario'),
              u('cleric', 'earth', 'Sela'),
            ],
            B: [
              u('mercenary', 'earth', 'Falk'),
              u('mercenary', 'fire', 'Gorm'),
              u('witch', 'water', 'Morwen'),
              u('knight', 'wind', 'Roland'),
              u('cleric', 'water', 'Ithil'),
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
              { row: 'back', col: 'center' },
            ],
          },
        },
        0xcafe,
      ),
    );
    // Trace-verified for 4.2's 5-slot fixture (sleep mechanics themselves are
    // pinned by roster.test): the water witch's sleeps visibly void three
    // attacker turns, and the verdict is a CLOSE exact-fraction call — B by
    // 87% to 85%, nobody dead.
    const verdict = log.events[log.events.length - 1];
    if (verdict?.type === 'BattleEnded') {
      // Story 5.11: 85/87 → 88/91. Still razor-thin and still B — the property.
      expect(verdict).toEqual({ type: 'BattleEnded', winner: 'B', hpPct: { A: 88, B: 91 } });
    }
    expect(log.events.filter((e) => e.type === 'ActionSkipped' && e.reason === 'asleep').length).toBeGreaterThanOrEqual(3);
    expect(log.events.some((e) => e.type === 'UnitDied')).toBe(false);
    expect(log).toMatchSnapshot();
  });

  it('golden #3: an exact-tie draw — mirrored knight walls, symmetric totals', () => {
    const log = resolveBattle(
      setup(
        {
          armies: {
            A: [...FIVE_KNIGHTS],
            B: [
              u('knight', 'earth', 'Falk'),
              u('knight', 'fire', 'Gorm'),
              u('knight', 'water', 'Hask'),
              u('knight', 'wind', 'Ivo'),
              u('knight', 'earth', 'Jarek'),
            ],
          },
          placements: { A: [...WALL], B: [...WALL] },
        },
        // Story 4.6: seed chosen so the all-knight mirror draws ZERO crits and
        // ZERO dodges (knights DEX 16 → 5% each). A fired crit/dodge is a
        // per-attack draw and NOT mirror-symmetric, so it would break the exact
        // tie; with none firing the mirror stays perfectly symmetric → draw.
        0xfef4,
      ),
    );
    const verdict = log.events[log.events.length - 1];
    if (verdict?.type === 'BattleEnded') expect(verdict.winner).toBe('draw');
    expect(log).toMatchSnapshot();
  });
});

describe('golden battles (story 1.6 — full roster era)', () => {
  it('golden #4: the caster duel — archers soften the back line, a bolt takes the kill through a Half Guard skirmish (story 5.4 re-record)', () => {
    const log = resolveBattle(
      setup(
        {
          armies: {
            A: [
              u('archer', 'fire', 'Lyra'),
              u('archer', 'water', 'Vess'),
              u('mage', 'wind', 'Magnus'),
              u('knight', 'fire', 'Kain'),
              u('mercenary', 'water', 'Brand'),
            ],
            B: [
              u('mage', 'earth', 'Osric'),
              u('mage', 'fire', 'Aldous'),
              u('knight', 'water', 'Roland'),
              u('knight', 'earth', 'Falk'),
              u('mercenary', 'fire', 'Gorm'),
            ],
          },
          placements: {
            A: [
              { row: 'back', col: 'left' },
              { row: 'back', col: 'right' },
              { row: 'back', col: 'center' },
              { row: 'front', col: 'center' },
              { row: 'front', col: 'left' },
            ],
            B: [
              { row: 'back', col: 'left' },
              { row: 'back', col: 'right' },
              { row: 'front', col: 'center' },
              { row: 'mid', col: 'left' },
              { row: 'mid', col: 'right' },
            ],
          },
        },
        7,
        'single',
        A_WEAKEST,
      ),
    );
    // Re-recorded for story 5.11 (A on `weakest` — see A_WEAKEST), audited
    // event by event 2026-12-11. The hit arithmetic is unchanged from the 5.4
    // derivation: A's archers pick B's two 80-hp mages through the screen —
    // A:0 → B:1, A:1 → B:0 — 30/shot (20 ×3/2 hunt); A:2's bolt takes the
    // 80/80 tie on B:1 (the ranged column chain) for 19 (mage→mage). B:1:
    // 80 −30 −19 (pass 1) −30 (pass 2) = 1, and A:2's pass-2 bolt finishes it
    // — ONE kill; B:0 SURVIVES at 35, so there is NO LeaderFell.
    //
    // B stays Autonomous, so its casters now shoot down their facing LANES
    // (5.11): B:0 bolts A:1 for 18 twice, but B:1 bolts the front merc A:4
    // (23) instead of an archer and dies before its second cast.
    //
    // Story 4.7's Guard beat still shows: B:3 (Knight, mid-left) Guard-halves
    // on pass 1 — shielding B:0 directly behind it — so A:1's pass-2 arrow
    // at B:0 (would-be 30) lands 15 with `redirectedFrom: 'B:3'` and the
    // charge's `GuardEnded` right after. Verdict: A 403/510 = 79%,
    // B 369/550 = 67%.
    expect(log.events.filter((e) => e.type === 'UnitDied').map((e) => e.unit)).toEqual(['B:1']);
    expect(log.events.some((e) => e.type === 'LeaderFell')).toBe(false); // B:0 (B's leader) survives on 35 hp
    const killingBolt = log.events.filter((e) => e.type === 'UnitAttacked' && e.source === 'A:2')[1];
    if (killingBolt?.type === 'UnitAttacked') {
      expect(killingBolt.kind).toBe('bolt');
      expect(killingBolt.targets).toEqual([{ unit: 'B:1', damage: 19, hpAfter: 0, outcome: 'hit' }]);
      expect(log.events[log.events.indexOf(killingBolt) + 1]?.type).toBe('UnitDied'); // B:1
    }
    const guardedArrow = log.events.find((e) => e.type === 'UnitAttacked' && e.redirectedFrom === 'B:3');
    expect(guardedArrow).toBeDefined();
    if (guardedArrow?.type === 'UnitAttacked') {
      expect(guardedArrow.kind).toBe('arrow');
      expect(guardedArrow.targets).toEqual([{ unit: 'B:0', damage: 15, hpAfter: 35, outcome: 'hit' }]); // 30 halved, re-clamped
    }
    const verdict4 = log.events[log.events.length - 1];
    expect(verdict4).toEqual({ type: 'BattleEnded', winner: 'A', hpPct: { A: 79, B: 67 } }); // story 5.11: A 80 → 79 (B:1's bolt lands on the 110-hp merc, not an archer)
    expect(log).toMatchSnapshot();
  });

  it('golden #5: the poison duel — mirrored earth witches, ticks land but the arrows kill first', () => {
    const log = resolveBattle(setup(POISON_DUEL, 5, 'single', A_WEAKEST));
    // Trace-verified for the 5-slot fixture (each tick hand-checked at
    // poisonDamage 15: archer 90→75, witch 85→70, merc 110→95): three
    // non-fatal ticks at the natural end, while B's witch falls to the
    // hunt-boosted arrows (×3/2) mid-engagement — her death comes from a
    // UnitAttacked, never a tick. B:0 (the witch) is B's default leader, so her
    // fall fires LeaderFell(B) and arms B's sober package (story 4.5, FR35):
    // B's melee then deals ×3/4 and takes ×5/4 physical, nudging the verdict
    // from the pre-4.5 76%/70% to 78%/69% (A survives a touch better, B a touch
    // worse). Poison/magic are untouched — the physical-only penalty.
    // Story 5.11: A runs `weakest` (A_WEAKEST) — an Autonomous archer would now
    // hit B's front knights in its lane and never reach the witch. The archers
    // take her in four 28-damage arrows; 3 ticks, all non-fatal, as before.
    // Verdict B 69 → 67 (B's lane-bound melee trades differently).
    expect(log.events.filter((e) => e.type === 'PoisonTicked').length).toBe(3);
    expect(log.events.some((e) => e.type === 'PoisonTicked' && e.hpAfter === 0)).toBe(false);
    expect(log.events.filter((e) => e.type === 'UnitDied').map((e) => e.unit)).toEqual(['B:0']);
    expect(log.events.filter((e) => e.type === 'LeaderFell')).toEqual([{ type: 'LeaderFell', side: 'B', unit: 'B:0' }]);
    expect(log.events[log.events.length - 1]).toEqual({ type: 'BattleEnded', winner: 'A', hpPct: { A: 78, B: 67 } });
    expect(log).toMatchSnapshot();
  });
});

describe('golden battles (story 1.10 — until-wipeout mode)', () => {
  it('golden #6: the multi-engagement wipe — knights grind mercs down over four engagements', () => {
    const log = resolveBattle(
      setup(
        {
          armies: {
            A: [...FIVE_KNIGHTS],
            B: [
              u('mercenary', 'earth', 'Falk'),
              u('mercenary', 'fire', 'Gorm'),
              u('mercenary', 'water', 'Hask'),
              u('mercenary', 'wind', 'Ivo'),
              u('mercenary', 'earth', 'Jarek'),
            ],
          },
          placements: { A: [...WALL], B: [...WALL] },
        },
        0xdead,
        'wipeout',
      ),
    );
    // wipeout.test.ts's `knightsVsMercs` fixture verbatim — the mercs are ground
    // out over FOUR engagements (five from 4.7 to 5.10). B:0 (front-left) is B's
    // default leader: its fall in engagement 2 arms B's sober package (story 4.5,
    // FR35), so B's mercs then deal ×3/4 physical. Story 5.11: A's mid knights
    // have nobody behind them, so they slash instead of Guarding (AC4) — the
    // grind runs a beat faster, A holds 457/700 → 65% vs 0% (derivation in
    // wipeout.test.ts).
    expect(log.events.filter((e) => e.type === 'EngagementEnded').length).toBe(4);
    expect(log.events.filter((e) => e.type === 'LeaderFell')).toEqual([{ type: 'LeaderFell', side: 'B', unit: 'B:0' }]);
    const verdict = log.events[log.events.length - 1];
    expect(verdict).toEqual({ type: 'BattleEnded', winner: 'A', hpPct: { A: 65, B: 0 } });
    expect(log).toMatchSnapshot();
  });

  it('golden #7: the cap fallback — a healing equilibrium runs all ten engagements, then FR18 judges', () => {
    const log = resolveBattle(setup(CLERIC_COLUMN, 0xdead, 'wipeout'));
    // wipeout.test.ts hand-derives the steady state — story 4.7: A's mid
    // knights Guard instead of attacking B's mid/back clerics, so B takes
    // less chip than pre-4.7 and its heals hold even more comfortably; no
    // death is ever possible: the BALANCE.engagementCap (10 since 4.2) fires
    // and FR18 judges A ahead 96% (676/700 after the accumulating staff
    // pokes) to 81% (366/450).
    expect(log.events.filter((e) => e.type === 'EngagementEnded').length).toBe(BALANCE.engagementCap);
    expect(log.events.some((e) => e.type === 'UnitDied')).toBe(false);
    const verdict = log.events[log.events.length - 1];
    // Story 5.11: 96/81 → 98/77 (same shift as the wipeout.test equilibrium fixture).
    expect(verdict).toEqual({ type: 'BattleEnded', winner: 'A', hpPct: { A: 98, B: 77 } });
    expect(log).toMatchSnapshot();
  });

  it('golden #8: persisting poison — the earth-witch duel across engagements (FR19 Witch synergy)', () => {
    const log = resolveBattle(setup(POISON_DUEL, 5, 'wipeout', A_WEAKEST));
    // golden #5's comp in wipeout is the poison showcase — dots re-tick at every
    // natural engagement end and compound into a FATAL tick (a PoisonTicked
    // hpAfter 0). A's `weakest` tactic lets its two archers reach past B's screen
    // to its witch; B:0 (B's witch) is B's default leader, so her early fall arms B's
    // sober package (story 4.5, FR35) — B's melee then deals ×3/4 and takes ×5/4
    // physical. Story 4.6 (ADR 0003): the archers/knights now draw dodge/crit
    // per physical shot (2 crits, 4 dodges on this seed), which shifts the grind
    // — B collapses at engagement 4 (was 5 at 4.5, 6 pre-4.5), 15 ticks land, one
    // A knight (A:4) is lost, and A ends 36% vs 0%. Poison still survives every
    // StatusCleared seam across all engagements.
    // Story 5.11: A runs `weakest` (A_WEAKEST, same reason as #5). B now
    // collapses at engagement 5, 12 ticks land, A:4 is still the one A loss —
    // to a FATAL tick — and A ends 37% vs 0%.
    expect(log.events.filter((e) => e.type === 'EngagementEnded').length).toBe(5);
    expect(log.events.filter((e) => e.type === 'PoisonTicked').length).toBe(12);
    expect(log.events.flatMap((e) => (e.type === 'UnitDied' && e.unit.startsWith('A:') ? [e.unit] : []))).toEqual(['A:4']);
    expect(log.events.some((e) => e.type === 'PoisonTicked' && e.hpAfter === 0)).toBe(true);
    expect(log.events.filter((e) => e.type === 'LeaderFell')).toEqual([{ type: 'LeaderFell', side: 'B', unit: 'B:0' }]);
    expect(log.events[log.events.length - 1]).toEqual({ type: 'BattleEnded', winner: 'A', hpPct: { A: 37, B: 0 } });
    expect(log).toMatchSnapshot();
  });
});

describe('golden battles (story 4.6 — crits & dodge)', () => {
  it('golden #9: one battle exercising every draw-consuming path — confusion (A1/A2), dodge (A3), crit (A4)', () => {
    // ADR 0003's verification contract: a single seed-identity golden that
    // traverses confused-misfire AND dodge AND crit, so any reorder or
    // miscount of the frozen battle-stream draws shows up as a snapshot diff.
    // A wind Witch confuses B's front; the ninjas (DEX 30 — 10% each) supply
    // the crits and dodges. Seed 1 fires all three (verified).
    const log = resolveBattle(
      setup(
        {
          armies: {
            A: [
              u('witch', 'wind', 'Sylwen'),
              u('ninja', 'fire', 'Kage'),
              u('ninja', 'water', 'Rin'),
              u('knight', 'earth', 'Doran'),
              u('archer', 'fire', 'Lyra'),
            ],
            B: [
              u('ninja', 'fire', 'Taki'),
              u('ninja', 'water', 'Yuki'),
              u('knight', 'wind', 'Cedric'),
              u('mercenary', 'earth', 'Gorm'),
              u('archer', 'water', 'Vess'),
            ],
          },
          placements: {
            A: [
              { row: 'back', col: 'center' },
              { row: 'front', col: 'left' },
              { row: 'front', col: 'center' },
              { row: 'front', col: 'right' },
              { row: 'mid', col: 'left' },
            ],
            B: [...WALL],
          },
        },
        1,
        'wipeout',
      ),
    );
    // All three draw-consuming paths are present in this one battle.
    expect(log.events.some((e) => e.type === 'ActionMisfired')).toBe(true); // A1/A2 (confusion)
    const outcomes = log.events.flatMap((e) => (e.type === 'UnitAttacked' ? e.targets.map((t) => t.outcome) : []));
    expect(outcomes).toContain('crit'); // A4
    expect(outcomes).toContain('dodged'); // A3
    // A dodge always deals 0; a crit/hit never does.
    for (const e of log.events) {
      if (e.type !== 'UnitAttacked') continue;
      for (const t of e.targets) if (t.outcome === 'dodged') expect(t.damage).toBe(0);
    }
    expect(log).toMatchSnapshot();
  });
});

describe('golden battles (story 4.7 — per-row moves and Guard)', () => {
  it('golden #10: a Full Guard negates an arrow aimed at the ally directly behind the Phalanx', () => {
    // A:0 = Phalanx front-center (guard-full, dossier §4) — shields itself AND
    // the ally directly behind it, A:1 (archer, mid-center). A:1 is A's
    // designated leader; B's tactic 'leader' makes its archer (and its
    // clerics' staff fallback) hunt A:1 directly, guaranteeing the shielded
    // cell gets hit (guard.test.ts verifies this fixture's mechanics in
    // isolation; this golden pins the FULL battle log).
    //
    // Re-recorded for story 5.4 (E5-P2: guard rows carry 1 action, so the
    // Phalanx raises ONCE per engagement — the pass-2 re-arm beat is gone),
    // audited event by event 2026-07-28. The headline beat is UNCHANGED:
    // B:0's pass-2 arrow at A:1 is negated to 0 via A:0's charge, GuardEnded
    // riding right after. Verdict now A 616/620 = 99%, B 384/450 = 85%.
    const matchSetup: MatchSetup = {
      ...setup(
        {
          armies: {
            A: [
              u('phalanx', 'fire', 'Bram'),
              u('archer', 'water', 'Vess'),
              u('knight', 'wind', 'Cedric'),
              u('knight', 'earth', 'Doran'),
              u('mercenary', 'fire', 'Edmund'),
            ],
            B: [
              u('archer', 'earth', 'Falk'),
              u('cleric', 'fire', 'Gorm'),
              u('cleric', 'water', 'Hask'),
              u('cleric', 'wind', 'Ivo'),
              u('cleric', 'earth', 'Jarek'),
            ],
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
        },
        1,
      ),
      tactics: { A: 'autonomous', B: 'leader' },
      leaders: { A: 1, B: 0 },
    };
    const resolved = resolveBattle(matchSetup);
    const guardedHit = resolved.events.find((e) => e.type === 'UnitAttacked' && e.redirectedFrom === 'A:0');
    expect(guardedHit).toBeDefined();
    if (guardedHit?.type === 'UnitAttacked') {
      // The Phalanx's own cell stays untouched — only the ally BEHIND it (A:1)
      // is the actual target, taking the negated 0 (no redirect, ADR-0003-safe).
      expect(guardedHit.targets).toEqual([{ unit: 'A:1', damage: 0, hpAfter: expect.any(Number), outcome: 'hit' }]);
    }
    expect(resolved.events.filter((e) => e.type === 'GuardRaised' && e.unit === 'A:0').length).toBeGreaterThanOrEqual(1);
    expect(resolved.events.filter((e) => e.type === 'GuardEnded' && e.unit === 'A:0').length).toBeGreaterThanOrEqual(1);
    expect(resolved).toMatchSnapshot();
  });
});

describe('golden battles (story 4.8 — monsters in the engine)', () => {
  it('golden #11: the Golem blocks melee at its FRONT cell (a shielded ally never reached) and acts from its front anchor', () => {
    // A single-cell Golem at front-LEFT (device revision: a monster is one
    // cell that reserves its 8 king-move neighbors). The knight at mid-RIGHT
    // is the "shielded ally" this golden pins: a DIFFERENT column from the
    // Golem, but still in the B mercenary's reach pool (front-center reaches
    // all 3 A columns) — melee's nearest-occupied-row blockade (FR8) never
    // reaches past the Golem's front row to it.
    const matchSetup: MatchSetup = {
      ...setup(
        {
          armies: {
            A: [u('golem', 'earth', 'Ogham'), u('knight', 'fire', 'Kain'), u('knight', 'water', 'Roland'), u('knight', 'wind', 'Doran')],
            B: [
              u('archer', 'fire', 'Falk'),
              u('archer', 'water', 'Vess'),
              u('cleric', 'earth', 'Nessa'),
              u('cleric', 'wind', 'Petra'),
              u('mercenary', 'fire', 'Gorm'),
            ],
          },
          placements: {
            A: [
              { row: 'front', col: 'left' }, // the single-cell Golem
              { row: 'mid', col: 'right' }, // the shielded ally — a different column, same reach pool
              { row: 'back', col: 'center' },
              { row: 'back', col: 'right' },
            ],
            B: [
              { row: 'back', col: 'left' },
              { row: 'back', col: 'right' },
              { row: 'back', col: 'center' },
              { row: 'mid', col: 'center' },
              { row: 'front', col: 'center' },
            ],
          },
        },
        1,
      ),
      leaders: { A: 1, B: 0 }, // A:0 is the Golem — a monster can never be crowned (device-reported follow-up)
    };
    const log = resolveBattle(matchSetup);
    // B's mercenary (front-center, melee) reaches all 3 of A's columns and
    // faces the Golem's front cell directly — the Golem blocks that column
    // like any other front-row unit, no special-casing needed (dossier
    // §2) — and every melee swing lands on it, NEVER on the knight
    // shielded behind it (deeper row, different column, same reach pool).
    const meleeHits = log.events.filter((e) => e.type === 'UnitAttacked' && e.source === 'B:4');
    expect(meleeHits.length).toBe(2);
    for (const hit of meleeHits) if (hit.type === 'UnitAttacked') expect(hit.targets.map((t) => t.unit)).toEqual(['A:0']);
    // The Golem always acts from its ANCHOR row (front): 2 actions, 'slash'
    // move-kind — not the 1-action mid count its derived rear cell would
    // imply if acting were read from the wrong row (dossier §2, D-2f).
    const golemActs = log.events.filter((e) => e.type === 'UnitAttacked' && e.source === 'A:0');
    expect(golemActs.length).toBe(BALANCE.classes.golem.actions.front);
    for (const a of golemActs) if (a.type === 'UnitAttacked') expect(a.kind).toBe(BALANCE.classes.golem.moves.front);
    expect(log.events.some((e) => e.type === 'UnitDied')).toBe(false);
    expect(log.events[log.events.length - 1]).toEqual({ type: 'BattleEnded', winner: 'A', hpPct: { A: 94, B: 90 } });
    expect(log).toMatchSnapshot();
  });
});
