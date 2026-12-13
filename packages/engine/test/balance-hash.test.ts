import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/balance';
import { contentHash } from '../src/hash';

/**
 * AD-8 guard: editing balance data without bumping BALANCE.version fails CI.
 * Changing the data changes the content hash below; the fix is the deliberate
 * two-step — bump `version` in balance.ts AND pin the new hash here. The
 * structural assertions make silent re-pinning under the same version visible
 * in review: versions are contiguous history, and the newest must match.
 */
const EXPECTED_HASHES: Record<number, string> = {
  1: 'bfce425a',
  2: '19aeaa94', // story 3.0: rpsHunts (archer hunts casters) + blastAttenuation (wipeout-scoped ×3/4)
  3: 'b67d0f84', // story 4.2: slotBudget 5 + per-class sizeClass replace armySize (AD-1); engagementCap 10 (FR19)
  4: '6d243f05', // story 4.3: role + roleRelations replace rpsBeats/rpsHunts (AD-4); +5 small classes (berserker/phalanx/ninja/valkyrie/sorceress)
  5: '69280a50', // story 4.4: RULES changed, no stat-data change (AD-8) — the fixed two-step target pipeline (FR34 tactics) + FR7 Last Stand + FR9 global range; same setup must not silently replay differently
  6: '49466cd4', // story 4.5: +leaderFallDealt (×3/4) + leaderFallTaken (×5/4) — the FR35 leader-fall sober-package physical ratios (dossier §4)
  7: 'dd4a7f6c', // story 4.6: +critMultiplier (×3/2) + dexChanceDivisor (3) — the FR36 crit/dodge tuning data (ADR 0003 §Chances)
  8: '249d336f', // story 4.7: +moves table (per-class/row RowMove) + guardHalf (×1/2) — the FR32/FR33 per-row moves + Guard shield data
  9: '57107fa9', // story 4.8: +golem class row (Brute, 2-slot monster, HP 300/VIT 36/MEN 8) — the FR38 wave-1 monster (Golem only — dragon deferred, dossier D-1b)
  10: '7d0a6a4e', // story 5.4: +5 human classes (fencer/dragonhunter/hawkman/vultan/raven) + `bolt` rows (casters lose splash, E5-D4; valkyrie Lightning + INT 18) + phalanx guard rows 1 action (E5-P2) + dragonslayer→dragon hunt (E5-P1, inert until 5.5)
  11: '7a76b29f', // story 5.5: +10 monster classes (3 beasts + the 1-slot Whelp + 6 breath dragons) + `breath` rows (E5-D7) + the `race` field on EVERY class (E5-D13 — leader eligibility becomes balance data, so all 17 shipped rows re-hash too, with zero stat changes)
  12: '7a7d6e64', // story 5.11: RULES changed, ZERO stat-data change — exactly the version-5 (story 4.4) precedent. The ranged column SECTOR + per-column screening (FR9 amended) and the Guard fall-through (FR33) are resolve/targeting CODE, and E5-D19's Archer action cut was RETIRED before ship (E5-D19a), so no row moved. The bump exists PURELY to invalidate replay: the same stored setup resolves differently now, and `formatHistoryRow` gates Replay on `balanceVersion` equality (AD-8 / story 3.2), so without it old entries would replay WRONG while still offering the button.
};

describe('balance-hash guard (AD-8)', () => {
  it('the balance content hash matches the pinned hash for the declared version', () => {
    const pinned = EXPECTED_HASHES[BALANCE.version];
    expect(pinned, `no pinned hash for balanceVersion ${BALANCE.version} — bump deliberately`).toBeDefined();
    expect(contentHash(BALANCE)).toBe(pinned);
  });

  it('BALANCE.version is the newest pinned version and the history is contiguous from 1', () => {
    const versions = Object.keys(EXPECTED_HASHES)
      .map(Number)
      .sort((a, b) => a - b);
    expect(versions[0]).toBe(1);
    expect(versions).toEqual(versions.map((_, i) => i + 1));
    expect(BALANCE.version).toBe(versions[versions.length - 1]);
  });
});
