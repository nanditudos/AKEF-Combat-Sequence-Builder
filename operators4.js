// Operators, batch 4: Argent Flow, Laevatain, Typhoeus, Kay.
// Assumptions are marked "assumption". Timings inside skills are NOT measured yet: unless a comment says otherwise every hit of a cast lands at its start.
// Talents that only heal/shield are not modeled (heals only raise TreatmentGranted). Cooldowns are informational. One enemy only.
(function () {
  const E = globalThis.Endfield, { mod } = E, K = E.opkit, { batk, P } = K, { dmg, atk, intensity, give } = E.dsl;
  const operators = E.data.operators;
  const hit = (ability, element, category, multiplier, extra = {}) => ability.hit({ element, category, multiplier, ...extra });
  const FOREVER = 3600; // stacks without a duration in the descriptions

  // =============================== Argent Flow (6 star Guard) ===============================
  // Sunderization lives on the enemy but belongs to him: operator.flags.sunder = { stacks, expires, records }.
  const SUNDER_MAX = 12, SUNDER_DURATION = 60;
  const sunderStacks = (owner, now) => (owner.flags.sunder && owner.flags.sunder.expires > now ? owner.flags.sunder.stacks : 0);
  const addSunder = (simulation, owner, count, now) => {
    let sunder = owner.flags.sunder;
    if (!sunder || sunder.expires <= now) sunder = owner.flags.sunder = { stacks: 0, expires: 0, records: [] };
    sunder.expires = now + SUNDER_DURATION; // every stack shares the refreshed duration
    for (let i = 0; i < count && sunder.stacks < SUNDER_MAX; i++) { sunder.stacks++; sunder.records.push(simulation.logEffect('Enemy', 'Sunderization', { end: sunder.expires, stack: true })); }
    for (const record of sunder.records) record.end = sunder.expires;
  };
  const detonateSunder = (simulation, owner) => {
    const stacks = sunderStacks(owner, simulation.now);
    if (!stacks) return;
    for (const record of owner.flags.sunder.records) simulation.endEffect(record);
    owner.flags.sunder = null;
    const ability = simulation.contextFor(owner, 'Status');
    const perPoint = 0.006 * (owner.potential >= 5 ? 1.2 : 1); // Springvolt Galore: +0.6% explosion DMG per point of his Arts Intensity (P5: x1.2)
    hit(ability, 'Electric', 'Status', stacks * 3.3 * (1 + perPoint * ability.snapshotAttacker().artsIntensity), { subtype: 'ExtraHit', label: 'Sunderization explosion' });
    // the 40% (P1: 50%) splash to other enemies is not simulated (one enemy)
  };
  operators.ArgentFlow = {
    stars: 6, ultimateEnergyCost: 80, name: 'Argent Flow', class: 'Guard', element: 'Electric', weaponType: 'Sword', mainAttribute: 'WIL', secondaryAttribute: 'STR', verified: false,
    baseStats: { HP: 5495, ATK: 318, STR: 121, AGL: 93, INT: 93, WIL: 178 },
    passives: [{ name: 'Talent: WIL +60', modifiers: [mod('WIL', 60)] }, P(2, mod('WIL', 20), intensity(16)), P(4, mod('UltimateEnergyCost', -0.15))],
    // Zenith of Voltmancy: his Electrification also raises ALL damage taken (the engine's allDamageTaken option)
    reactionOptions: (ability, element) => (element === 'Electric' ? { allDamageTaken: true } : undefined),
    triggers: [
      // ... and gives Sunderization stacks equal to the Electrification level (max 12, 60s)
      { on: 'ReactionApplied', when: ({ event }) => event.name === 'Electrification', apply: ({ event, owner, simulation, now }) => addSunder(simulation, owner, event.level, now) },
      // Crush damage x1.2 (P1: x1.4) against a target with Sunderization (any operator's Crush, assumption), then everything detonates
      { on: 'CrushDamage', by: 'any', when: ({ owner, now }) => sunderStacks(owner, now) > 0, apply: ({ event, owner }) => { event.bonus = (1 + event.bonus) * (owner.potential >= 1 ? 1.4 : 1.2) - 1; } },
      { on: 'PhysicalStatusApplied', by: 'any', when: ({ event, owner, now }) => event.kind === 'Crush' && sunderStacks(owner, now) > 0, apply: ({ owner, simulation }) => detonateSunder(simulation, owner) },
    ],
    kit: {
      basicAttackElement: 'Physical',
      basicAttackSequence: batk([0.50, 0.55, 1.00, 1.40, 1.35], 23),
      battleSkill: { *run(ability) {
        const operator = ability.operator, p3 = ability.potential >= 3;
        ability.spendSkillPoints(100);
        if (operator.hasEffect('Bolt Rush', ability.now)) { // enhanced by the combo skill; assumption: one cast uses it up
          ability.removeEffect(operator, 'Bolt Rush');
          ability.setLabel('Bolt Rush');
          // Springvolt Galore: the team gains Arts Intensity (assumption: before the Electrification, so his own Intensity already counts)
          ability.simulation.giveEffect(give('team', 'Springvolt Galore', [intensity(45 + (ability.potential >= 5 ? 15 : 0))], 20), { owner: operator, now: ability.now, event: {} });
          const stacks = ability.consumeInfliction('Electric');
          ability.applyReaction('Electric', 1 + stacks); // forced Electrification, level 1 + consumed stacks (base level 1 assumed); no initial hit
          if (p3 && stacks > 0) ability.addStacks(operator, 'Bolt Rush: Electric DMG', stacks, { modifiers: [dmg(0.06, 'Electric')], duration: 25, maxStacks: 6 }); // P3
          hit(ability, 'Electric', 'BattleSkill', 7.0); // assumption: after the Electrification, so it benefits from it
          ability.dealStagger(10);
          if (stacks > 0) ability.applyVulnerable(1);
        } else {
          hit(ability, 'Physical', 'BattleSkill', 3.5);
          ability.dealStagger(10);
          ability.applyPhysicalStatus('Lift');
        }
      } },
      comboSkill: {
        cooldown: 18, windowTriggers: [{ on: 'VulnerableApplied' }], // like Chen: every Vulnerable application (assumption)
        *run(ability) {
          hit(ability, 'Electric', 'ComboSkill', 3.6);
          ability.dealStagger(10);
          ability.applyInfliction('Electric', 1); // final sequence
          ability.applyEffect('Bolt Rush', [], 20); // the next Battle Skill becomes Bolt Rush
          ability.gainUltimateEnergy(10);
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(80);
        // against an enemy that cannot be lifted the charge ends early (timing only; to be measured)
        hit(ability, 'Electric', 'Ultimate', 1.75); // charge (assumption: one hit)
        hit(ability, 'Electric', 'Ultimate', 5.0); // Cleansing Cleave
        ability.applyInfliction('Electric', 1);
        hit(ability, 'Electric', 'Ultimate', 7.5); // Ground Pierce
        ability.dealStagger(10);
        ability.applyPhysicalStatus('Crush');
      } },
    },
  };

  // =============================== Laevatain (6 star Striker) ===============================
  const FLAME = 'Melting Flame', FRAGMENT_TICKS = 4; // assumption: the Magma Fragment ticks 4 times
  const addFlames = (ctx, count) => {
    const operator = ctx.operator, before = operator.stackCount(FLAME, ctx.now);
    ctx.addStacks(operator, FLAME, count, { modifiers: [], duration: FOREVER, maxStacks: 4 });
    if (before < 4 && operator.stackCount(FLAME, ctx.now) >= 4) ctx.applyEffect('Scorching Heart', [mod('IgnoreResistance', 20, ['Heat'])], 20); // reaching 4 stacks
  };
  const absorbHeat = ({ owner, simulation }) => { // the controlled operator's Final Strike / Finisher
    const ctx = simulation.contextFor(owner, 'BattleSkill'), stacks = ctx.absorbInfliction('Heat');
    if (stacks > 0) addFlames(ctx, stacks);
  };
  operators.Laevatain = {
    stars: 6, ultimateEnergyCost: 300, name: 'Laevatain', class: 'Striker', element: 'Heat', weaponType: 'Sword', mainAttribute: 'INT', secondaryAttribute: 'STR', verified: false,
    baseStats: { HP: 5495, ATK: 318, STR: 121, AGL: 99, INT: 177, WIL: 89 },
    initialFlags: { extended: 0 },
    passives: [{ name: 'Talent: INT +60', modifiers: [mod('INT', 60)] }, P(2, mod('INT', 20), dmg(0.15, 'BasicAttack')), P(4, mod('UltimateEnergyCost', -0.15))],
    triggers: [
      { on: 'FinalStrike', by: 'any', apply: absorbHeat },
      { on: 'Finisher', by: 'any', apply: absorbHeat }, // (absorbing from defeated enemies is not simulated)
      // Re-Ignition: below 40% HP -> 90% Protection for 8s (the regeneration is not modeled), once per 120s
      { on: 'OperatorAttacked', cooldown: 120, when: ({ event }) => event.hpAfter < 40, apply: ({ owner, simulation }) => simulation.contextFor(owner, 'BattleSkill').applyProtection(owner, 0.9, 8) },
      // P5: every enemy defeated during the ultimate lengthens it by 1s (max +7s)
      { on: 'EnemyDefeated', by: 'any', when: ({ owner, now }) => owner.potential >= 5 && owner.inForm('Twilight', now) && owner.flags.extended < 7,
        apply: ({ owner, simulation }) => { if (simulation.contextFor(owner, 'Ultimate').extendForm(1)) owner.flags.extended += 1; } },
    ],
    kit: {
      basicAttackElement: 'Heat',
      basicAttackSequence: batk([0.36, 0.54, 0.56, 0.88, 1.19], 18),
      forms: { Twilight: { label: 'ULT', basicAttackSequence: (potential) => {
        const sequence = batk([1.46, 1.82, 2.60, 4.56].map((m) => m * (potential >= 5 ? 1.2 : 1)), 18); // assumption: the final stagger is the normal one
        sequence[2].after = (ability) => ability.applyInfliction('Heat', 1); // SEQ 3 applies Heat Infliction
        return sequence;
      } } },
      battleSkill: { *run(ability) {
        const operator = ability.operator, ultimate = operator.inForm('Twilight', ability.now), p1 = ability.potential >= 1, p3 = ability.potential >= 3;
        ability.spendSkillPoints(100);
        const charged = operator.stackCount(FLAME, ability.now) >= 4;
        if (charged) ability.consumeStacks(operator, FLAME); // assumption: consumed at the start, the fragment's hit then grants 1 new stack
        if (ultimate) { // enhanced while the ultimate is active
          hit(ability, 'Heat', 'BattleSkill', 3.3); ability.dealStagger(10);
          hit(ability, 'Heat', 'BattleSkill', 3.7); ability.dealStagger(10);
        } else {
          hit(ability, 'Heat', 'BattleSkill', 1.4); ability.dealStagger(10); // explosion
          for (let i = 0; i < FRAGMENT_TICKS; i++) hit(ability, 'Heat', 'BattleSkill', 0.14, { subtype: 'DoT' }); // assumption: 4 ticks, all at the cast start
        }
        addFlames(ability, 1);
        if (charged) {
          hit(ability, 'Heat', 'BattleSkill', (ultimate ? 9.0 : 7.7) * (p1 ? 1.2 : 1)); ability.dealStagger(10); // additional attack
          ability.applyReaction('Heat', 1, { duration: 5 * (p3 ? 1.5 : 1), dotScale: p3 ? 1.5 : 1 }); // forced Combustion, level 1 assumed
          ability.gainUltimateEnergy(100);
          if (p1) ability.returnSkillPoints(20);
        }
      } },
      comboSkill: {
        cooldown: 9, windowTriggers: [{ on: 'ReactionApplied', when: ({ event }) => event.name === 'Combustion' || event.name === 'Corrosion' }],
        *run(ability) {
          hit(ability, 'Heat', 'ComboSkill', 5.4);
          ability.dealStagger(10);
          addFlames(ability, 1);
          ability.gainUltimateEnergy(25); // 1 enemy
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(300);
        ability.takeControl(); // she becomes the controlled operator
        ability.operator.flags.extended = 0;
        ability.enterForm('Twilight', 15); // skills cast meanwhile do not shorten it
      } },
    },
  };

  // =============================== Typhoeus (6 star Striker) ===============================
  // Aerial Basic Attacks (ABATK) are the operator's own button. Signs and Hunting Arrows are stacks.
  const SIGN = 'Sign', ARROW = 'Hunting Arrow', HOVER_DURATION = 8; // assumption: Hovering lasts 8s
  const gainSigns = (simulation, owner, count, now) => {
    const before = owner.stackCount(SIGN, now);
    owner.addStacks(SIGN, count, { modifiers: [], duration: FOREVER, maxStacks: 8 }, now);
    if (before < 8 && owner.stackCount(SIGN, now) >= 8) simulation.contextFor(owner, 'ComboSkill').announce('SignsFull'); // combo trigger
  };
  const startHovering = (ability) => {
    ability.operator.flags.attempts = 5; ability.operator.flags.hoverUntil = ability.now + HOVER_DURATION;
    ability.applyEffect('Hovering', ability.potential >= 1 ? [atk(0.18)] : [], HOVER_DURATION); // P1
  };
  const giveArrows = (ability, count) => ability.addStacks(ability.operator, ARROW, count, { modifiers: [], duration: FOREVER, maxStacks: 4 });
  operators.Typhoeus = {
    stars: 6, ultimateEnergyCost: 200, name: 'Typhoeus', class: 'Striker', element: 'Nature', weaponType: 'Arts Unit', mainAttribute: 'AGL', secondaryAttribute: 'WIL', verified: false,
    baseStats: { HP: 5495, ATK: 312, STR: 97, AGL: 174, INT: 99, WIL: 119 },
    initialFlags: { attempts: 0, hoverUntil: 0, hailLeft: 0 },
    passives: [{ name: 'Talent: AGL +60', modifiers: [mod('AGL', 60)] }, P(2, mod('AGL', 20), intensity(16)), P(4, mod('UltimateEnergyCost', -0.15))],
    triggers: [
      { on: 'BattleStart', apply: ({ owner, now }) => owner.addStacks(SIGN, 4, { modifiers: [], duration: FOREVER, maxStacks: 8 }, now) }, // Prey Checklist: starts with 4 Signs
      { on: 'ArtsBurst', by: 'any', when: ({ event }) => event.element === 'Nature', apply: ({ owner, simulation, now }) => gainSigns(simulation, owner, 1, now) },
      // a combo trigger that was not used comes back with the next basic attack, dive attack or finisher of the controlled operator
      { on: 'DamageDealt', by: 'any', when: ({ event, owner, now }) => event.category === 'BasicAttack' && owner.stackCount(SIGN, now) >= 8 && owner.comboWindowUntil <= now,
        apply: ({ owner, simulation }) => simulation.contextFor(owner, 'ComboSkill').announce('SignsFull') },
    ],
    customActions: [{ key: 'ABATK', name: 'Aerial BATK', lock: 1, // lock time: to be measured
      condition: (ability) => {
        const operator = ability.operator;
        if (ability.simulation.controlled !== operator) return 'Typhoeus is not the controlled operator';
        if (!(operator.flags.hoverUntil > ability.now)) return 'Typhoeus is not hovering (cast the Battle Skill or Ultimate first)';
        return operator.flags.attempts > 0 ? true : 'no Aerial Basic Attacks left';
      },
      *run(ability) {
        const operator = ability.operator, p1 = ability.potential >= 1, p5 = ability.potential >= 5;
        const index = 6 - operator.flags.attempts, last = index === 5; // the 5th, as the controlled operator, is a Final Strike and a Power Shot
        operator.flags.attempts -= 1;
        const arrow = operator.stackCount(ARROW, ability.now) > 0, power = arrow || last;
        if (arrow && !last) ability.consumeStacks(operator, ARROW, 1); // the Final Strike Power Shot uses no arrow
        ability.setLabel(`Aerial BATK ${index}${last ? ' (Final Strike)' : ''}${power ? ' · Power Shot' : ''}`);
        hit(ability, 'Nature', 'BasicAttack', (last ? 1.0 : 0.65) * (p1 ? 1.2 : 1) * (power ? 1.6 : 1), { subtype: last ? 'FinalStrike' : undefined });
        const inflicted = ability.enemy.status.activeInfliction(ability.now), consumed = inflicted && inflicted.element === 'Nature' ? ability.consumeInfliction('Nature', 1) : 0;
        if (consumed) { gainSigns(ability.simulation, operator, 1, ability.now); ability.gainUltimateEnergy(12); }
        if (power) ability.applyArtsBurst('Nature', { scale: consumed ? 1.3 * (p5 ? 1.1 : 1) : 1 }); // assumption: the 1.3 applies only when it consumed an infliction
        if (operator.flags.hailLeft > 0) { // Call of Ice Mountain: Hail of Arrows with each of the next 5
          const number = 6 - operator.flags.hailLeft; operator.flags.hailLeft -= 1;
          hit(ability, 'Nature', 'Ultimate', (number === 5 ? 2.0 : 0.75) * (p5 ? 1.2 : 1), { label: number === 5 ? 'Empowered Hail of Arrows' : 'Hail of Arrows' });
        }
        if (last) {
          const strike = { source: ability, staggerBonus: 0 };
          ability.simulation.emit('FinalStrike', strike);
          ability.restoreSkillPoints(20);
          ability.dealStagger(20 * (1 + strike.staggerBonus));
        }
        if (operator.flags.attempts <= 0) { ability.removeEffect(operator, 'Hovering'); operator.flags.hoverUntil = 0; }
      } }],
    kit: {
      basicAttackElement: 'Nature',
      basicAttackSequence: batk([0.46, 0.56, 0.86, 0.95, 1.25], 17),
      battleSkill: { *run(ability) {
        ability.spendSkillPoints(100);
        hit(ability, 'Nature', 'BattleSkill', 0.5); // initial aerial shot
        startHovering(ability);
      } },
      comboSkill: {
        cooldown: 19, windowTriggers: [{ on: 'SignsFull' }],
        *run(ability) {
          const operator = ability.operator, signs = ability.consumeStacks(operator, SIGN), p3 = ability.potential >= 3;
          giveArrows(ability, Math.floor(signs / 2)); // every 2 Signs become 1 Hunting Arrow (always all of them)
          operator.flags.attempts = 5; // the Aerial Basic Attack attempts are reset (Hovering is not entered)
          hit(ability, 'Nature', 'ComboSkill', 2.0);
          ability.dealStagger(10);
          ability.gainUltimateEnergy(10);
          // Barrage Array (6s): Nature DMG over time, Slow, more Nature Burst DMG taken
          ability.applyEnemyEffect('Barrage Array', [mod('DamageTaken', 0.10 + (p3 ? 0.06 : 0), ['ArtsBurst', 'Nature'])], 6);
          ability.applySlow(6);
          ability.background((function* () {
            for (let second = 1; second <= 6; second++) { yield ability.wait(1); hit(ability, 'Nature', 'ComboSkill', 1.0, { subtype: 'DoT', label: 'Barrage Array' }); } // assumption: one tick per second
          })());
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(200);
        const p5 = ability.potential >= 5;
        hit(ability, 'Nature', 'Ultimate', 3.0 * (p5 ? 1.2 : 1), { label: 'Imbued Arrow' });
        ability.dealStagger(20);
        giveArrows(ability, 2 + (p5 ? 1 : 0));
        startHovering(ability);
        ability.operator.flags.hailLeft = 5;
      } },
    },
  };

  // =============================== Kay (6 star Vanguard) ===============================
  // Weapons held are stacks; thrown Weapons and Picnic Snacks lie on the field (flags) until the "Salvage Weapon" / "Pick up Snack" buttons of her column.
  const NAIVES = 'Hot Edgy Naives', WEAPON = 'Weapon', PICNIC_SNACKS = 3; // assumption: the ultimate leaves 3 Picnic Snacks
  const salvage = (simulation, owner, now) => {
    owner.addStacks(WEAPON, 1, { modifiers: [], duration: FOREVER, maxStacks: 99 }, now);
    owner.addStacks(NAIVES, 1, { modifiers: [], duration: FOREVER, maxStacks: 3 }, now);
    const bonus = 0.015 + (owner.potential >= 1 ? 0.02 : 0); // Arts DMG, and Nature DMG on top of it
    simulation.giveEffect(give('team', 'Bottomless Arsenal', [dmg(bonus, 'Arts'), dmg(bonus, 'Nature')], 15 + (owner.potential >= 1 ? 10 : 0), { maxStacks: 3 }), { owner, now, event: {} });
  };
  const waffle = ({ owner, now }) => { if (now >= owner.flags.waffleReadyAt) { owner.flags.waffleReadyAt = now + 20; owner.flags.snacks += 1; } }; // Have a Waffle!
  operators.Kay = {
    stars: 6, ultimateEnergyCost: 150, name: 'Kay', class: 'Vanguard', element: 'Nature', weaponType: 'Polearm', mainAttribute: 'STR', secondaryAttribute: 'AGL', verified: false,
    baseStats: { HP: 5495, ATK: 318, STR: 171, AGL: 121, INT: 89, WIL: 96 },
    initialFlags: { thrown: 0, snacks: 0, waffleReadyAt: 0 },
    passives: [{ name: 'Talent: STR +60', modifiers: [mod('STR', 60)] }, P(2, mod('STR', 20), dmg(0.10, 'Nature')), P(4, mod('UltimateEnergyCost', -0.15))],
    triggers: [
      { on: 'BattleStart', apply: ({ owner, now }) => { // Bottomless Arsenal: 3 Weapons; P1: 1 Hot Edgy Naives
        owner.addStacks(WEAPON, 3, { modifiers: [], duration: FOREVER, maxStacks: 99 }, now);
        if (owner.potential >= 1) owner.addStacks(NAIVES, 1, { modifiers: [], duration: FOREVER, maxStacks: 3 }, now);
      } },
      { on: 'EnemyStaggered', by: 'any', apply: waffle },
      { on: 'StaggerNode', by: 'any', apply: waffle },
    ],
    customActions: [
      { key: 'SalvageWeapon', name: 'Salvage Weapon', *run(ability) {
        const operator = ability.operator;
        if (!operator.flags.thrown) { ability.warn('no thrown Weapon to salvage'); return; }
        operator.flags.thrown -= 1;
        salvage(ability.simulation, operator, ability.now);
      } },
      { key: 'PickUpSnack', name: 'Pick up Snack', *run(ability) { // Picnic Snack or Waffle: the same effect
        const operator = ability.operator;
        if (!operator.flags.snacks) { ability.warn('no Picnic Snack to pick up'); return; }
        operator.flags.snacks -= 1;
        ability.restoreSkillPoints(10);
        ability.grantTreatment([ability.controlledOperator()]); // 405 + 0.95 x AGL
      } },
    ],
    kit: {
      basicAttackElement: 'Physical',
      basicAttackSequence: batk([0.48, 0.52, 0.60, 0.90, 1.32], 17),
      battleSkill: { *run(ability) {
        const operator = ability.operator, p3 = ability.potential >= 3;
        ability.spendSkillPoints(100);
        while (operator.flags.thrown > 0) { operator.flags.thrown -= 1; salvage(ability.simulation, operator, ability.now); } // she salvages all her Weapons first
        const stacks = Math.min(3, operator.stackCount(NAIVES, ability.now));
        hit(ability, 'Nature', 'BattleSkill', 3.0 + stacks * 1.0 * (p3 ? 1.2 : 1));
        ability.dealStagger(10);
        ability.applyInfliction('Nature', 1);
        ability.consumeStacks(operator, NAIVES);
        if (stacks >= 3) ability.applyReaction('Heat', 1, { duration: 5 }); // forced Combustion, level 1 assumed
      } },
      comboSkill: {
        cooldown: 6, // P5: 5
        windowTriggers: [
          { on: 'InflictionApplied', when: ({ event, owner, now }) => event.element === 'Nature' && owner.stackCount(WEAPON, now) >= 1 },
          { on: 'ArtsBurst', when: ({ owner, now }) => owner.stackCount(WEAPON, now) >= 1 },
        ],
        *run(ability) {
          const operator = ability.operator, p5 = ability.potential >= 5;
          hit(ability, 'Nature', 'ComboSkill', 0.7 * (p5 ? 1.2 : 1));
          ability.dealStagger(5);
          ability.restoreSkillPoints(12 * (p5 ? 1.3 : 1));
          ability.gainUltimateEnergy(5);
          ability.applyArtsBurst('Nature');
          if (ability.consumeStacks(operator, WEAPON, 1)) operator.flags.thrown += 1; // it lands somewhere on the field
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(150);
        const boost = ability.potential >= 3 ? 1.2 : 1;
        hit(ability, 'Nature', 'Ultimate', 1.6 * boost);
        hit(ability, 'Nature', 'Ultimate', 2.0 * boost);
        hit(ability, 'Nature', 'Ultimate', 2.4 * boost);
        ability.dealStagger(20);
        ability.applyInfliction('Nature', 1);
        ability.restoreSkillPoints(30);
        ability.operator.flags.snacks += PICNIC_SNACKS;
      } },
    },
  };
})();
