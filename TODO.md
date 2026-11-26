# To-do for you (things I cannot test or decide from here)

Timings and call orders are left out on purpose: you measure those with OBS/mpv.

## A. In-game behavior to confirm
- [ ] **Chen combo window**: "becomes Vulnerable" – first stack only, or any Vulnerable application? (currently: any application)
- [ ] **Da Pan Reduce and Thicken**: per stack count, or per consumption?
- [ ] **Catcher combo shield**: which target gets it (simplified for now)?
- [ ] **Xaihi Execute Process**: confirm it lands before the combo hit in game.
- [ ] **Akekuri P3/P5 details**: re-check the numbers against the in-game text.
- [ ] **Wulfgard BS**: ordering of hit vs. status within the skill (only if the result differs in game).
- [ ] **Purrchena protection stacking**: shared chance table and stacking rules.
- [ ] **Snowshine ult Solidification**: exact trigger point.
- [ ] **Forced reaction level**: you said level 1; confirm it for every forced reaction source.
- [ ] **Antal Improviser**: restricted to skill hits? Confirm.
- [ ] **Weapon triggers on AmpGained**: does "self" match the in-game wording for each weapon?
- [ ] **Link consumption**: confirm that Links are removed at the end of the whole cast (`consumedLink` relies on this).
- [ ] **Absorb vs. consume**: confirm which operators absorb (no `InflictionConsumed` trigger) and which consume.

## B. Open assumptions (Mechanics doc §11)
- [ ] Final Strike SP = 20
- [ ] Dodge duration 0.5 s
- [ ] Enemy charge 1 s / 20 stagger placeholders
- [ ] Breach formula 50% + 50% × stacks
- [ ] Sunderblade 36 s vs. 45 s
- [ ] Estella assumptions

## C. Data to fill in
- [ ] Enemy stats (not filled in yet).
- [ ] Crit icons: assign individually as you test them (lines are commented out in icons.js).
- [ ] Icons for new effect names (Thunderlance, Thunderlance EX, Shatter, DoT labels, reaction names).
- [ ] Weapon CSV: `Handcanon` → `Handcannon` typo (the engine maps it; fix the source when convenient).
- [ ] Finish Avywenna's Expedited Delivery (left unfinished on purpose).
- [ ] Endministrator (deferred to a later batch).

## D. Decisions waiting
- [ ] "Catch up" option (per-row wait for the previous action): on hold until public opinion; not in the engine.
- [ ] Dynamic operator effect (value recomputed while active): not in the engine yet.

## E. Workflow
- [ ] Give me the small batch of operators for operators3.js (token measurement).
