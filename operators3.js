// Operators, batch 3: Endministrator, Lifeng, Ember, Ardelia, Last Rite, Pogranichnik.
// Assumptions are marked "assumption". Timings inside skills are NOT measured yet: unless a comment says otherwise every hit of a cast lands at its start.
// Talents that only heal/shield are not modeled (heals only raise TreatmentGranted; shields only ShieldApplied). Cooldowns are informational.
(function () {
  const E = globalThis.Endfield, { mod } = E, K = E.opkit, { batk, P } = K, { dmg, atk, intensity, give } = E.dsl;
  const operators = E.data.operators;
  const hit = (ability, element, category, multiplier, extra = {}) => ability.hit({ element, category, multiplier, ...extra });
  const maxHP = (operator) => (operator.definition.baseStats.HP + operator.sheet.sum('HP') + 5 * operator.sheet.attribute('STR')) * (1 + operator.sheet.sum('HPBonus')); // same formula as the builder
  const lowestHP = (operators) => operators.reduce((lowest, operator) => (!lowest || operator.hpPercent < lowest.hpPercent ? operator : lowest), null);

  // =============================== Endministrator (6 star Guard) ===============================
  operators.Endministrator = {
    defaultPotential: 4, stars: 6, ultimateEnergyCost: 80, name: 'Endministrator', class: 'Guard', element: 'Physical', weaponType: 'Sword', mainAttribute: 'AGL', secondaryAttribute: 'STR', verified: false,
    baseStats: { HP: 5495, ATK: 319, STR: 123, AGL: 140, INT: 96, WIL: 107 },
    passives: [{ name: 'Talent: AGL +60', modifiers: [mod('AGL', 60)] }, P(4, intensity(16))], // P5 is not known yet
    triggers: [
      // Essence Disintegration: crystals consumed (by anyone) -> ATK +30% for 15s, no stacking; P2: the others get half
      { on: 'OriginiumCrystalsConsumed', by: 'any', when: ({ owner }) => owner.potential < 2, give: give('self', 'Essence Disintegration', [atk(0.3)], 15) },
      { on: 'OriginiumCrystalsConsumed', by: 'any', when: ({ owner }) => owner.potential >= 2, give: give('selfAndOthers', 'Essence Disintegration', [atk(0.3)], 15, { othersScale: 0.5 }) },
    ],
    kit: {
      basicAttackElement: 'Physical',
      basicAttackSequence: batk([0.51, 0.61, 0.68, 0.78, 0.90], 18),
      battleSkill: { *run(ability) {
        ability.spendSkillPoints(100);
        const sealed = ability.enemy.status.hasCrystals(ability.now);
        hit(ability, 'Physical', 'BattleSkill', 3.5); // lands with Realspace Stasis still up (assumption: the status comes after the hit)
        ability.dealStagger(10);
        ability.applyPhysicalStatus('Crush'); // Crush (or its Vulnerable stack) shatters the crystals
        if (sealed && ability.potential >= 1 && !ability.enemy.status.hasCrystals(ability.now)) ability.returnSkillPoints(50); // P1
      } },
      comboSkill: {
        cooldown: 15, windowTriggers: [{ on: 'DamageDealt', when: ({ event, owner }) => event.category === 'ComboSkill' && event.source.operator !== owner }], // another operator's combo skill damage
        *run(ability) {
          hit(ability, 'Physical', 'ComboSkill', 1.0);
          ability.dealStagger(10);
          ability.applyCrystals(5, { shatter: { multiplier: 4, stagger: 0 }, effectName: 'Realspace Stasis' }); // shatter damage is credited to her
          ability.applyEnemyEffect('Realspace Stasis', [mod('DamageTaken', 0.2, ['Physical'])], 5); // Realspace Stasis: tied to the crystals (ends with them)
          ability.gainUltimateEnergy(10);
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(80);
        const boost = ability.potential >= 4 ? 1.2 : 1; // P4
        hit(ability, 'Physical', 'Ultimate', 8.0 * boost);
        ability.dealStagger(25);
        if (ability.enemy.status.hasCrystals(ability.now)) {
          ability.consumeCrystals(); // no Sealing Sequence shatter damage: the skill has its own bonus hit
          hit(ability, 'Physical', 'Ultimate', 6.0 * boost); // assumption: after the crystals are gone (Essence Disintegration is already active for it)
          if (ability.potential >= 3) ability.operator.addUltimateEnergyDirect(15, ability.now); // P3: flat, no Ultimate Efficiency
        }
      } },
    },
  };

  // =============================== Lifeng (6 star Guard) ===============================
  operators.Lifeng = {
    stars: 6, ultimateEnergyCost: 90, name: 'Lifeng', class: 'Guard', element: 'Physical', weaponType: 'Polearm', mainAttribute: 'AGL', secondaryAttribute: 'STR', verified: false,
    baseStats: { HP: 5495, ATK: 312, STR: 123, AGL: 132, INT: 115, WIL: 117 },
    initialFlags: { subduerReadyAt: 0 },
    passives: [{ name: 'Talent: AGL +60', modifiers: [mod('AGL', 60)] }, P(2, mod('STR', 15), mod('AGL', 15), mod('INT', 15), mod('WIL', 15)), P(4, mod('UltimateEnergyCost', -0.15))],
    // Illumination: every point of INT and WIL gives ATK +0.15% (P3: +0.05% more)
    derived: { ATKBonus: (sheet) => (sheet.attribute('INT') + sheet.attribute('WIL')) * (0.0015 + (sheet.potential >= 3 ? 0.0005 : 0)) },
    triggers: [
      // Subduer of Evil: Knock Down also deals 100% ATK Physical DMG; P5: every 15s the next one adds 250% ATK and 5 Stagger
      { on: 'PhysicalStatusApplied', when: ({ event }) => event.kind === 'KnockDown', apply: ({ event, owner, now }) => {
        event.source.hit({ element: 'Physical', category: 'Status', subtype: 'ExtraHit', multiplier: 1.0, label: 'Subduer of Evil' });
        if (owner.potential >= 5 && now >= owner.flags.subduerReadyAt) {
          owner.flags.subduerReadyAt = now + 15;
          event.source.hit({ element: 'Physical', category: 'Status', subtype: 'ExtraHit', multiplier: 2.5, label: 'Subduer of Evil (P5)' });
          event.source.dealStagger(5);
        }
      } },
    ],
    kit: {
      basicAttackElement: 'Physical',
      basicAttackSequence: batk([0.55, 0.65, 0.79, 1.52], 19),
      battleSkill: { *run(ability) {
        ability.spendSkillPoints(100);
        hit(ability, 'Physical', 'BattleSkill', 0.86);
        hit(ability, 'Physical', 'BattleSkill', 0.86);
        const stacks = ability.enemy.status.vulnerableStacks(ability.now); // read when the last hit lands, before Knock Down adds its own stack
        hit(ability, 'Physical', 'BattleSkill', 2.68);
        ability.dealStagger(10);
        ability.applyPhysicalStatus('KnockDown');
        if (stacks <= (ability.potential >= 1 ? 2 : 0)) ability.applyEnemyEffect('Physical Susceptibility', [mod('Susceptibility', 0.12 + (ability.potential >= 1 ? 0.05 : 0), ['Physical'])], 12); // assumption: applied after the hit
      } },
      comboSkill: {
        cooldown: 15, windowTriggers: [{ on: 'FinalStrike', when: ({ simulation, now }) => simulation.enemy.status.hasSusceptibility('Physical', now) || simulation.enemy.status.hasBreach(now) }],
        *run(ability) {
          hit(ability, 'Physical', 'ComboSkill', 1.05);
          hit(ability, 'Physical', 'ComboSkill', 3.75);
          ability.dealStagger(10);
          ability.grantLink(1, 20);
          ability.gainUltimateEnergy(10);
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(90);
        hit(ability, 'Physical', 'Ultimate', 4.0); ability.dealStagger(5);
        ability.applyPhysicalStatus('KnockDown'); // on a clean enemy the first Knock Down only adds Vulnerable; the second one is the real one
        // (the second slam lands "after a while": timing to be measured)
        hit(ability, 'Physical', 'Ultimate', 4.0); ability.dealStagger(5);
        ability.applyPhysicalStatus('KnockDown');
        if (ability.consumedLink) { hit(ability, 'Physical', 'Ultimate', 6.0); ability.dealStagger(5); }
      } },
    },
  };

  // =============================== Ember (6 star Defender) ===============================
  const emberProtection = (ability) => ability.applyProtection(ability.operator, 0.5 + (ability.potential >= 1 ? 0.2 : 0), 1 + (ability.potential >= 1 ? 1.5 : 0)); // assumption: lasts the cast (1s); P1: +1.5s for hitting an enemy
  operators.Ember = {
    stars: 6, ultimateEnergyCost: 100, name: 'Ember', class: 'Defender', element: 'Heat', weaponType: 'Great Sword', mainAttribute: 'STR', secondaryAttribute: 'WIL', verified: false,
    baseStats: { HP: 5495, ATK: 323, STR: 176, AGL: 96, INT: 86, WIL: 120 },
    initialFlags: { marching: false, hitWhileMarching: false },
    passives: [{ name: 'Talent: STR +60', modifiers: [mod('STR', 60)] }, P(2, mod('STR', 20), mod('WIL', 20)), P(4, mod('UltimateEnergyCost', -0.15))],
    triggers: [
      // Pay the Ferric Price: Ember takes enemy DMG -> ATK +9% for 7s, 3 stacks
      { on: 'OperatorAttacked', give: give('self', 'Pay the Ferric Price', [atk(0.09)], 7, { maxStacks: 3 }) },
      { on: 'OperatorAttacked', when: ({ owner }) => owner.flags.marching, apply: ({ owner }) => { owner.flags.hitWhileMarching = true; } }, // Forward March: hit during the cast -> more Stagger
    ],
    kit: {
      basicAttackElement: 'Physical',
      basicAttackSequence: batk([0.86, 1.20, 1.49, 1.84], 25),
      battleSkill: { *run(ability) {
        const operator = ability.operator;
        ability.spendSkillPoints(100);
        emberProtection(ability);
        operator.flags.marching = true; operator.flags.hitWhileMarching = false;
        yield ability.wait(0.6); // assumption: the leap takes this long; a Hit row inside this window adds the Stagger
        operator.flags.marching = false;
        hit(ability, 'Heat', 'BattleSkill', 3.9);
        ability.dealStagger(10 + (operator.flags.hitWhileMarching ? 10 : 0));
        ability.applyPhysicalStatus('KnockDown');
      } },
      comboSkill: {
        cooldown: 18, windowTriggers: [{ on: 'OperatorAttacked', when: ({ event }) => event.controlled }],
        *run(ability) {
          emberProtection(ability);
          hit(ability, 'Physical', 'ComboSkill', 2.3);
          ability.dealStagger(10);
          ability.applyPhysicalStatus('KnockDown');
          const controlled = ability.controlledOperator();
          ability.grantTreatment([controlled]); // 675 + 1.58 x WIL
          if (ability.potential >= 3) { const other = lowestHP(ability.simulation.operators.filter((operator) => operator !== controlled)); if (other) ability.grantTreatment([other]); } // P3: 50% of the base effect
          ability.gainUltimateEnergy(10);
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(100);
        hit(ability, 'Heat', 'Ultimate', 6.5);
        ability.dealStagger(25);
        const p5 = ability.potential >= 5, shield = maxHP(ability.operator) * 0.25 * (p5 ? 1.2 : 1);
        for (const operator of ability.simulation.operators) {
          ability.grantShield(operator, shield, 10);
          if (p5) ability.applyEffectTo(operator, 'Re-Ignited Oath', [atk(0.10)], 10, {}); // P5: while the shield is up (shields are never broken here, so the full 10s)
        }
      } },
    },
  };

  // =============================== Ardelia (6 star Guard) ===============================
  const SHADOW = 'Shadow of Mr. Dolly';
  operators.Ardelia = {
    stars: 6, ultimateEnergyCost: 90, name: 'Ardelia', class: 'Guard', element: 'Nature', weaponType: 'Arts Unit', mainAttribute: 'INT', secondaryAttribute: 'WIL', verified: false,
    baseStats: { HP: 5495, ATK: 323, STR: 112, AGL: 93, INT: 145, WIL: 118 },
    initialFlags: { shadowProgress: 0 },
    passives: [{ name: 'Talent: INT +60', modifiers: [mod('INT', 60)] }, P(4, mod('UltimateEnergyCost', -0.15))],
    // Friendly Presence: the Shadows are team stacks (max 10, 10s). The pickup is the "Touch Shadow" button of her column.
    customActions: [{ key: 'TouchShadow', name: 'Touch Shadow',
      *run(ability) {
        if (!ability.consumeTeamEffects(SHADOW, 1)) { ability.warn('no Shadow of Mr. Dolly to touch'); return; }
        const controlled = ability.controlledOperator(), others = ability.simulation.operators.filter((operator) => operator !== controlled);
        const primary = controlled.hpPercent < 100 ? controlled : lowestHP(others) || controlled; // full HP: the lowest teammate is healed instead
        const targets = [primary];
        if (ability.potential >= 2) { const second = lowestHP(ability.simulation.operators.filter((operator) => operator !== primary)); if (second) targets.push(second); } // P2: half the effect, not modeled
        ability.grantTreatment(targets); // 90 + 0.75 x WIL
      } }],
    kit: {
      basicAttackElement: 'Nature',
      basicAttackSequence: batk([0.68, 0.90, 1.18, 1.24], 18),
      battleSkill: { *run(ability) {
        ability.spendSkillPoints(100);
        hit(ability, 'Nature', 'BattleSkill', 3.2);
        ability.dealStagger(10);
        if (ability.consumeReaction('Corrosion') > 0) {
          const value = 0.2 + (ability.potential >= 1 ? 0.08 : 0);
          ability.applyEnemyEffect('Physical Susceptibility', [mod('Susceptibility', value, ['Physical'])], 30);
          ability.applyEnemyEffect('Arts Susceptibility', [mod('Susceptibility', value, ['Arts'])], 30);
          // Mountainpeak Surfer (cast again at a nearby Corroded enemy) only affects enemies the first cast did not hit: not applicable to one enemy
        }
        ability.team.addStacks(SHADOW, 3, 10, 10, ability.now);
      } },
      comboSkill: {
        cooldown: 17, windowTriggers: [{ on: 'FinalStrike', when: ({ simulation, now }) => simulation.enemy.status.vulnerableStacks(now) === 0 && !simulation.enemy.status.activeInfliction(now) }],
        *run(ability) {
          const boost = ability.potential >= 5 ? 1.2 : 1;
          hit(ability, 'Nature', 'ComboSkill', 1.0 * boost);
          ability.dealStagger(10);
          ability.advance(0.5); // assumption: the cloud explodes after a short delay
          hit(ability, 'Nature', 'ComboSkill', 2.5 * boost);
          ability.applyReaction('Nature', 1, { duration: 7 + (ability.potential >= 5 ? 4 : 0) }); // forced Corrosion, level 1
          ability.gainUltimateEnergy(10);
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(90);
        const operator = ability.operator, duration = 3 + (ability.potential >= 3 ? 1 : 0);
        const copies = Math.round((11 * duration) / 3); // assumption: 11 Dollies per 3s, so P3's extra second throws more of them
        const shadowChance = 0.1 * (ability.potential >= 3 ? 1.2 : 1);
        ability.lockFor(duration);
        for (let i = 0; i < copies; i++) {
          yield ability.wait(duration / copies);
          ability.dealStagger(3);
          hit(ability, 'Nature', 'Ultimate', 1.65);
          operator.flags.shadowProgress += shadowChance; // expected value: one Shadow per 1 / chance copies
          if (operator.flags.shadowProgress >= 1 - 1e-9) { operator.flags.shadowProgress -= 1; ability.team.addStacks(SHADOW, 1, 10, 10, ability.now); }
        }
      } },
    },
  };

  // =============================== Last Rite (6 star Striker) ===============================
  operators.LastRite = {
    stars: 6, ultimateEnergyCost: 240, name: 'Last Rite', class: 'Striker', element: 'Cryo', weaponType: 'Great Sword', mainAttribute: 'STR', secondaryAttribute: 'WIL', verified: false,
    baseStats: { HP: 5495, ATK: 332, STR: 155, AGL: 104, INT: 93, WIL: 109 },
    passives: [{ name: 'Talent: STR +60', modifiers: [mod('STR', 60)] }, P(2, mod('STR', 20), dmg(0.10, 'Cryo')), P(4, mod('UltimateEnergyCost', -0.15))],
    triggers: [
      // Hypothermia: consuming any Arts Infliction -> Cryo Susceptibility = stacks x 4% for 15s (same name: no stacking)
      { on: 'InflictionConsumed', when: ({ event }) => event.stacks > 0, apply: ({ event }) => event.source.applyEnemyEffect('Cryo Susceptibility', [mod('Susceptibility', 0.04 * event.stacks, ['Cryo'])], 15) },
      // Hypothermic Perfusion (Battle Skill): the next Final Strike of the controlled operator who holds it -> Mirage attack
      { on: 'FinalStrike', by: 'any',
        when: ({ event, owner, now }) => { const holder = event.source.operator; return holder.hasEffect('Hypothermic Perfusion', now) && holder.effects['Hypothermic Perfusion'].state.caster === owner; },
        apply: ({ event, owner, simulation }) => {
          const mirage = simulation.contextFor(owner, 'BattleSkill');
          mirage.removeEffect(event.source.operator, 'Hypothermic Perfusion');
          hit(mirage, 'Cryo', 'BattleSkill', 3.2 * (owner.potential >= 5 ? 1.2 : 1));
          mirage.applyInfliction('Cryo', 1);
          if (owner.potential >= 1) { hit(mirage, 'Cryo', 'BattleSkill', 0.2); mirage.dealStagger(5); } // P1 (assumption: a Mirage hit with her ATK)
        } },
    ],
    kit: {
      basicAttackElement: 'Cryo',
      basicAttackSequence: batk([0.68, 1.24, 1.53, 2.03], 25),
      battleSkill: { *run(ability) {
        ability.spendSkillPoints(100); // assumption: the cost is not listed, 100 like every Battle Skill
        ability.returnSkillPoints(30 + (ability.potential >= 5 ? 5 : 0));
        ability.applyEffectTo(ability.controlledOperator(), 'Hypothermic Perfusion', [], 15, { caster: ability.operator });
        ability.gainUltimateEnergy(16, { ignoreBlock: true });
      } },
      comboSkill: {
        cooldown: 8, windowTriggers: [{ on: 'InflictionApplied', when: ({ simulation, now }) => { const infliction = simulation.enemy.status.activeInfliction(now); return Boolean(infliction) && infliction.element === 'Cryo' && infliction.stacks >= 3; } }],
        *run(ability) {
          const stacks = ability.consumeInfliction('Cryo'), boost = ability.potential >= 3 ? 1.15 : 1; // Hypothermia reacts to this consumption before the damage
          hit(ability, 'Cryo', 'ComboSkill', 1.6 * boost);
          hit(ability, 'Cryo', 'ComboSkill', (1.6 + 2.4 * stacks) * boost);
          ability.dealStagger(15);
          ability.gainUltimateEnergy(40 + 15 * stacks, { ignoreBlock: true });
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(240);
        const boost = ability.potential >= 3 ? 1.15 : 1, embrittled = { Cryo: 1.5 }; // Cryogenic Embrittlement: her Cryo Susceptibility counts 1.5x for these hits
        const duration = 3; // assumption: one second per slash; she gains Ultimate Energy only from her own Battle / Combo skills meanwhile
        ability.lockFor(duration);
        ability.operator.flags.blockUltimateEnergyUntil = ability.now + duration;
        yield ability.wait(1); hit(ability, 'Cryo', 'Ultimate', 4.0 * boost, { susceptibilityScale: embrittled }); ability.dealStagger(5);
        yield ability.wait(1); hit(ability, 'Cryo', 'Ultimate', 4.0 * boost, { susceptibilityScale: embrittled }); ability.dealStagger(5);
        yield ability.wait(1); hit(ability, 'Cryo', 'Ultimate', 8.0 * boost, { susceptibilityScale: embrittled }); ability.dealStagger(10);
      } },
    },
  };

  // =============================== Pogranichnik (6 star Vanguard) ===============================
  const FERVENT_MORALE = [atk(0.08), intensity(8)];
  const moraleStacks = (operator) => (operator.potential >= 3 ? 5 : 3); // P3: +2 on himself
  // Steel Oath (ultimate): one point per Physical Status (any operator) or per combo skill; a Shieldguard harasses, the last point triggers the Decisive Assault.
  const steelOathStep = (simulation, owner, trigger) => {
    const now = simulation.now;
    if (!owner.stackCount('Steel Oath', now)) return;
    const ability = simulation.contextFor(owner, 'Ultimate');
    owner.consumeStacks('Steel Oath', 1, now);
    hit(ability, 'Physical', 'Ultimate', 1.0);
    ability.restoreSkillPoints(10);
    simulation.giveEffect(give('self', 'Fervent Morale', FERVENT_MORALE, 10, { maxStacks: trigger === owner ? moraleStacks(owner) : 3 }), { owner: trigger, now, event: {} }); // Tactical Instruction: whoever triggered it
    if (!owner.stackCount('Steel Oath', now)) { hit(ability, 'Physical', 'Ultimate', 4.5); ability.dealStagger(15); ability.restoreSkillPoints(40); }
  };
  operators.Pogranichnik = {
    stars: 6, ultimateEnergyCost: 90, name: 'Pogranichnik', class: 'Vanguard', element: 'Physical', weaponType: 'Sword', mainAttribute: 'WIL', secondaryAttribute: 'AGL', verified: false,
    baseStats: { HP: 5495, ATK: 321, STR: 101, AGL: 110, INT: 97, WIL: 173 },
    initialFlags: { moraleSP: 0 },
    passives: [{ name: 'Talent: WIL +60', modifiers: [mod('WIL', 60)] }, P(2, mod('WIL', 20), dmg(0.10, 'Physical')), P(4, mod('UltimateEnergyCost', -0.15))],
    triggers: [
      // The Living Banner: every 80 SP (60 at P3) recovered by his own skills -> Fervent Morale 20s (assumption: the SP counts cumulatively, the remainder carries over)
      { on: 'SPRestored', when: ({ event }) => !['BasicAttack', 'PerfectDodge'].includes(event.source.category), apply: ({ event, owner, simulation, now }) => {
        owner.flags.moraleSP += event.amount;
        const need = owner.potential >= 3 ? 60 : 80;
        while (owner.flags.moraleSP >= need - 1e-9) { owner.flags.moraleSP -= need; simulation.giveEffect(give('self', 'Fervent Morale', FERVENT_MORALE, 20, { maxStacks: moraleStacks(owner) }), { owner, now, event }); }
      } },
      { on: 'PhysicalStatusApplied', by: 'any', apply: ({ event, owner, simulation }) => steelOathStep(simulation, owner, event.source.operator) },
    ],
    kit: {
      basicAttackElement: 'Physical',
      basicAttackSequence: batk([0.52, 0.63, 0.74, 0.86, 0.97], 18),
      battleSkill: { *run(ability) {
        ability.spendSkillPoints(100);
        hit(ability, 'Physical', 'BattleSkill', 1.92); ability.dealStagger(5);
        hit(ability, 'Physical', 'BattleSkill', 2.38); ability.dealStagger(5);
        const breach = ability.applyPhysicalStatus('Breach');
        if (breach.effective) ability.restoreSkillPoints({ 1: 5, 2: 15, 3: 25, 4: 35 }[Math.min(4, breach.stacksConsumed)]); // once per cast, whatever the number of targets
        // P1 (15 SP when two or more enemies are hit) does not apply to a single enemy
      } },
      comboSkill: {
        cooldown: 17, windowTriggers: [{ on: 'VulnerableConsumed', capture: ({ event }) => event.stacks }], // Crush / Breach consumed the stacks
        *run(ability) {
          const stacks = Math.min(4, Math.max(1, ability.operator.comboCapture || 1)), slashes = Math.min(3, stacks), boost = ability.potential >= 5 ? 1.2 : 1; // P5: SP x1.2
          const sequence = [{ m: 0.95, stagger: 3, sp: 5 }, { m: 1.22, stagger: 3, sp: 7 }, { m: 1.49, stagger: 4, sp: 13 }], enhanced = { m: 2.97, stagger: 9, sp: 23 };
          for (let i = 0; i < slashes; i++) {
            const slash = i === 2 && stacks >= 4 ? enhanced : sequence[i];
            hit(ability, 'Physical', 'ComboSkill', slash.m);
            ability.dealStagger(slash.stagger);
            ability.restoreSkillPoints(slash.sp * boost);
          }
          ability.gainUltimateEnergy(10);
          steelOathStep(ability.simulation, ability.operator, ability.operator); // the enemy took combo skill damage
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(90);
        hit(ability, 'Physical', 'Ultimate', 3.0);
        ability.dealStagger(10);
        ability.addStacks(ability.operator, 'Steel Oath', 5, { modifiers: [], duration: 30, maxStacks: 5 });
      } },
    },
  };
})();
