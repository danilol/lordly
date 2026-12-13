# Code review knowledge

Lessons from earlier code reviews of this repo. Review tools read this file and check every change
against each lesson. New lessons are added only after the user approves them. At most 15 lessons;
a lesson is deleted once something enforces it automatically.

Format: `- <where>: <rule>, because <why>. Spot it: <what to search for or look at>. _(added YYYY-MM-DD, from <owner>/<repo>#<PR or branch>)_`

## Lessons

- `packages/engine/src/targeting.ts`, `resolve.ts` move dispatch → `apps/web/src/flow/draftModel.ts` (`CLASS_TEXT`, guard labels) and `docs/rules.md`: any change to how units pick targets or which move a row uses must also rewrite that player-facing prose, because `apps/web/test/rules-doc.test.ts` only pins NUMBERS and the rules.md↔CLASS_TEXT match, never the prose against engine behavior, so wrong rules pass CI. Spot it: a diff that changes targeting or move selection but leaves draftModel.ts and rules.md untouched; grep them for the old rule's words (e.g. "rearmost"). _(added 2026-12-11, from danilol/lordly#story/5-11-ob64-targeting-fidelity)_
- Dossier decision IDs (`E5-Dxx`) cited in code, tests and docs: when a story retires or amends a decision partway through, grep `packages/`, `apps/` and `docs/` for that ID and its old wording, including the `balance.ts` `version` comment and test describe titles, because those comments are read as the version history and otherwise describe a rule that never shipped. Spot it: a decision ID in a comment whose wording disagrees with the code next to it or with a "retired"/"amended" note elsewhere. _(added 2026-12-11, from danilol/lordly#story/5-11-ob64-targeting-fidelity)_
- Engine test docblocks (`packages/engine/test/*.test.ts`): a comment saying a test "below" covers a case must match a real `it()` in that describe block, because a claimed-but-missing test reads as coverage and hides an untested path. Spot it: "covers", "below" or "the dynamic test" in a test comment, then check the block's `it()` titles. _(added 2026-12-11, from danilol/lordly#story/5-11-ob64-targeting-fidelity)_
- `packages/engine/sim/` balance certification (story notes, `sim.test.ts` comments, `balance-verdict.md`): base seeds for a convergence sweep must be at least `pairs × runsPerPair` apart (e.g. 1, 1000000, 9000000), because `sweep.ts` seeds each match as `baseSeed + pairIndex * runsPerPair + run`, so seeds 1/2/3 replay nearly the same battles and their agreement proves nothing. Spot it: "seeds 1/2/3" (or any adjacent base seeds) cited as independent confirmation. Enforcement option: have `sweep.ts` hash the base seed, then delete this lesson. _(added 2026-12-13, from danilol/lordly#story/5-11-ob64-targeting-fidelity)_
