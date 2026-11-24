// Operators, batch 2 (F2P roster). Implemented so far: Estella. The rest of the batch is still to do.
// Assumptions are marked "assumption". Talents that only heal/shield are not modeled. Cooldowns are informational.
(function () {
  const E = globalThis.Endfield, { mod } = E, K = E.opkit, { batk, P } = K, { dmg, atk, intensity, give } = E.dsl;
  const operators = E.data.operators;
  const hit = (ability, element, category, multiplier, extra = {}) => ability.hit({ element, category, multiplier, ...extra });
  const resolveRandom2 = (ability, counterTable, outcomes) => {
	  for (let x of outcomes) {
		  x.p = counterTable[x.name] = x.p + ( counterTable[x.name] ?? 0 );
	  }
	  const result = ability.resolveRandom(outcomes)[0].outcome;
	  counterTable[result.name] -= 1;
	  return result;
  };
  
  // =============================== Estella (4 star Guard) ===============================
  operators.Estella = {
    stars: 4, ultimateEnergyCost: 70, name: 'Estella', class: 'Guard', element: 'Cryo', weaponType: 'Polearm', mainAttribute: 'WIL', secondaryAttribute: 'STR', verified: false,
    baseStats: { HP: 5495, ATK: 312, STR: 104, AGL: 97, INT: 110, WIL: 151 },
    passives: [{ name: 'Talent: WIL +60', modifiers: [mod('WIL', 60)] }, P(2, mod('UltimateEnergyCost', -0.1)), P(4, mod('WIL', 10), mod('STR', 10))],
    triggers: [
      { on: 'Shatter', apply: ({ owner }) => { owner.flags.commiseration = true; } }, // Commiseration: Shatter -> the next Battle Skill returns 15 SP (cannot stack)
      { on: 'ReactionApplied', cooldown: 1, when: ({ event, owner }) => owner.potential >= 5 && event.name === 'Solidification', // P5
        apply: ({ event }) => event.source.gainUltimateEnergy(5) },
    ],
    kit: {
      basicAttackElement: 'Physical',
      basicAttackSequence: batk([0.56, 0.68, 0.79, 0.90], 17),
      battleSkill: { *run(ability) {
        const operator = ability.operator;
        ability.spendSkillPoints(100);
        if (operator.flags.commiseration) { ability.returnSkillPoints(15); operator.flags.commiseration = false; }
        hit(ability, 'Cryo', 'BattleSkill', 3.5 * (ability.potential >= 3 ? 1.4 : 1)); // P3: +40% to the first enemy hit (one enemy: always)
        ability.applyInfliction('Cryo', 1);
        ability.dealStagger(10);
      } },
      comboSkill: {
        cooldown: 17, windowTriggers: [{ on: 'ReactionApplied', when: ({ event }) => event.name === 'Solidification' }],
        *run(ability) {
          const solidified = ability.enemy.status.reactionLevel('Solidification', ability.now) > 0;
          if (solidified) ability.applyEnemyEffect('Physical Susceptibility', [mod('Susceptibility', 0.15, ['Physical'])], 6 + (ability.potential >= 1 ? 3 : 0)); // assumption: applied before the hit, as measured for Arcane
          hit(ability, 'Physical', 'ComboSkill', solidified ? 6.3 : 3.6);
          ability.dealStagger(10);
          ability.applyPhysicalStatus('Lift', { forced: true }); // forced Lift: Shatter pops the Solidification
          ability.gainUltimateEnergy(10);
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(70);
        hit(ability, 'Physical', 'Ultimate', 11.0);
        ability.dealStagger(20);
        if (ability.enemy.status.hasSusceptibility('Physical', ability.now)) ability.applyPhysicalStatus('Lift', { forced: true });
      } },
    },
  };
  // =============================== Catcher (4 star Defender) ===============================
  operators.Catcher = {
    stars: 4, ultimateEnergyCost: 80, name: 'Catcher', class: 'Defender', element: 'Physical', weaponType: 'Great Sword', mainAttribute: 'STR', secondaryAttribute: 'WIL', verified: false,
    baseStats: { HP: 5495, ATK: 300, STR: 176, AGL: 96, INT: 86, WIL: 106 },
    passives: [{ name: 'Talent: STR +60', modifiers: [mod('STR', 60)] }, P(4, mod('UltimateEnergyCost', -0.1)), P(2, mod('DEF', 20), mod('WIL', 10))],
    triggers: [
		{ on: 'OperatorAttacked', apply: ({ owner }) => { owner.flags.hitWhileShield = true; } },
		// P5 Choice Without Regret: any damage dealt while the shield is active returns 10 SP (once per cast)
		{ on: 'DamageDealt', when: ({ owner }) => owner.flags.choiceWithoutRegret, apply: ({ owner, simulation }) => { owner.flags.choiceWithoutRegret = false; simulation.contextFor(owner, 'BattleSkill').returnSkillPoints(10); } },
	],
    derived: { DEF: (sheet) => sheet.attribute('WIL') * 0.12 },
	kit: {
      basicAttackElement: 'Physical',
      basicAttackSequence: batk([0.79, 0.87, 1.22, 1.60], 22),
      battleSkill: { *run(ability) {
        const operator = ability.operator;
        ability.spendSkillPoints(100);
		ability.applyProtection(ability.controlledOperator(), 0.9, 1.5);
		ability.applyProtection(ability.operator, 0.9, 1.5);
		ability.lockFor(1.5);
		operator.flags.hitWhileShield = false;
		operator.flags.choiceWithoutRegret = ability.potential >= 5; // stays up until the retaliation (if any) has landed
		ability.returnSkillPoints(30);
		ability.background(function* () {
			yield ability.wait(1.5);
			ability.applyProtection(ability.controlledOperator(), 0.9, 0.5);
			ability.applyProtection(ability.operator, 0.9, 0.5);
			if (operator.flags.hitWhileShield) {
				ability.lockFor(1);
				yield ability.wait(0.7);
				hit(ability, 'Physical', 'BattleSkill', 4);
				if (ability.potential>=1) ability.hit({ element: 'Physical', category: 'BattleSkill', flatDamage: 300 + 5 * ability.operator.sheet.defense() });
				ability.dealStagger(20);
				ability.applyVulnerable(1);
				yield ability.wait(0.3);
			}
			operator.flags.choiceWithoutRegret = false;
		}())
      } },
      comboSkill: {
        cooldown: 33, windowTriggers: [{ on: 'OperatorAttacked', when: ({ event }) => event.controlled && event.hpAfter <= 40 }, { on: 'EnemyChargeStart' }], // HP is a percentage (0-100)
        *run(ability) {
          ability.lockFor(1);
		  ability.dealStagger(10);
		  ability.gainUltimateEnergy(10);
		  ability.grantShield(ability.controlledOperator(), 810 + 5.06 * ability.operator.sheet.defense() , ability.potential >= 3 ? 15 : 10);
		  if (ability.controlledOperator() != ability.operator) ability.grantShield(ability.operator, 810 + 5.06 * ability.operator.sheet.defense() , ability.potential >= 3 ? 15 : 10);
		  ability.advance(1/3);
		  hit(ability, 'Physical', 'ComboSkill', 0.55);
		  ability.advance(1/3);
		  hit(ability, 'Physical', 'ComboSkill', 2.25);
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(80);
        ability.applyWeakness(8);//30%
        ability.lockFor(2);
		ability.advance(0.5);
		ability.dealStagger(5);
		hit(ability, 'Physical', 'Ultimate', 2);
		if (ability.potential>=1) ability.hit({ element: 'Physical', category: 'Ultimate', flatDamage: 300 + 5 * ability.operator.sheet.defense() });
		ability.advance(0.5);
		ability.dealStagger(5);
		hit(ability, 'Physical', 'Ultimate', 2.7);
		ability.advance(0.5);
		ability.dealStagger(10);
		ability.applyPhysicalStatus('KnockDown');
		hit(ability, 'Physical', 'Ultimate', 4);
		for (let i=0; i<3; i++) hit(ability, 'Physical', 'Ultimate', 0.45);
      } },
    },
  };
  
  // =============================== Antal (4 star Support) ===============================
  operators.Antal = {
    stars: 4, ultimateEnergyCost: 100, name: 'Antal', class: 'Supporter', element: 'Electric', weaponType: 'Arts Unit', mainAttribute: 'INT', secondaryAttribute: 'STR', verified: false,
    baseStats: { HP: 5495, ATK: 297, STR: 129, AGL: 86, INT: 165, WIL: 82 },
    passives: [{ name: 'Talent: INT +60', modifiers: [mod('INT', 60)] }, P(2, mod('UltimateEnergyCost', -0.1)), P(4, mod('INT', 10), mod('HPBonus', 0.1))],
    triggers: [
      { on: 'DamageDealt', by: 'any', cooldown: 30, cooldownKey: ({ event }) => event.source.operator.name, // Improviser (heal 108 + STR*0.9; healing is not modeled, the event is for triggers)
			when: ({ event, now }) => { const o = event.source.operator; o.sheet.currentTime = now; return ['BattleSkill', 'ComboSkill', 'Ultimate'].includes(event.category) && o.sheet.activeModifiers().some((m) => m.stat === 'Amp' && m.value > 0); },
			apply: ({ event, owner, simulation }) => simulation.contextFor(owner, 'BattleSkill').grantTreatment([event.source.operator]) },
	  { on: 'EnemyDefeated', by: 'any', when: ({ simulation, now, owner }) => owner.potential >= 3 && simulation.enemy.status.hasEffect('Focus', now), apply: ({ owner, simulation }) => simulation.contextFor(owner, 'BattleSkill').returnSkillPoints(15) }
    ],
    kit: {
      basicAttackElement: 'Electric',
      basicAttackSequence: batk([0.52, 0.63, 0.77, 1.15], 15),
      battleSkill: { *run(ability) {
        ability.spendSkillPoints(100);
		ability.lockFor(0.5);
		ability.applyEnemyEffect('Focus', [mod('Susceptibility', 0.1, ['Electric']), mod('Susceptibility', 0.1, ['Heat'])], 60);
		hit(ability, 'Electric', 'BattleSkill', 2);
		if (ability.potential >= 5) {
			ability.background(function* () {
			  yield ability.wait(20);
			  if (ability.enemy.status.hasEffect('Focus', ability.now)) ability.applyEnemyEffect('Focus', [mod('Susceptibility', 0.14, ['Electric']), mod('Susceptibility', 0.14, ['Heat'])], 40); // P5: +4% after 20s on the same target
			}());
		}
      } },
      comboSkill: {
        cooldown: 24, windowTriggers: [
			{ on: 'InflictionApplied', when: ({ simulation, now }) => simulation.enemy.status.hasEffect('Focus', now), capture: ({ event }) => ({ element: event.element, infliction: true }) },
			{ on: 'PhysicalStatusApplied', when: ({ simulation, now }) => simulation.enemy.status.hasEffect('Focus', now), capture: ({ event }) => ({ kind: event.kind, infliction: false }) }],
        *run(ability) {
		  ability.lockFor(0.5);
		  const captured = ability.operator.comboCapture;
		  if (captured) {
			  if (captured.infliction) ability.applyInfliction(captured.element);
			  else ability.applyPhysicalStatus(captured.kind);
		  }
		  hit(ability, 'Electric', 'ComboSkill', 3.4);
		  ability.dealStagger(10);
		  ability.gainUltimateEnergy(10);
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(100);
		const amp = 0.2 * ( ability.potential >= 1 ? 1.1 : 1);
        ability.simulation.giveEffect(give('team', "OverclockedMomentElectricAmp", [mod('Amp', amp, ['Electric'])], 12), { owner: ability.operator, now: ability.now, event: {} });
		ability.simulation.giveEffect(give('team', "OverclockedMomentHeatAmp", [mod('Amp', amp, ['Heat'])], 12), { owner: ability.operator, now: ability.now, event: {} });
      } },
    },
  };
  
  // =============================== Fluorite (4 star Caster) ===============================
  const detonateImprovisedExplosive = (ability, multiplier=1) => {
    ability.operator.flags.improvisedExplosive = false;
	if (ability.potential>=3) ability.applySlow(6);
	ability.dealStagger(10);
	ability.applyInfliction('Nature', 1);
	hit(ability, 'Nature', 'BattleSkill', 4.2*multiplier);
  };
  operators.Fluorite = {
    stars: 4, ultimateEnergyCost: 100, name: 'Fluorite', class: 'Caster', element: 'Nature', weaponType: 'Handcannon', mainAttribute: 'AGL', secondaryAttribute: 'INT', verified: false,
    baseStats: { HP: 5495, ATK: 303, STR: 90, AGL: 168, INT: 114, WIL: 91 },
    passives: [{ name: 'Talent: AGL +60', modifiers: [mod('AGL', 60)] }, P(4, mod('UltimateEnergyCost', -0.1)), P(1, mod('AGL', 10), mod('INT', 10)),  {name:'Talent: Love the Stab and Twist', modifiers:[mod('DamageBonus', 0.2, ["Slowed"])]}],
    triggers: [/*If cryo infliction or nature infliction is applied on the enemy combo skill cooldown is reduced by 1s, cooldown of 1s*/],
    kit: {
      basicAttackElement: 'Nature',
      basicAttackSequence: batk([0.56, 0.73, 0.57, 1.35], 15),
      battleSkill: { *run(ability) {
        ability.spendSkillPoints(100);
		ability.operator.flags.improvisedExplosive = true;
        ability.applySlow(3);
        ability.background(function* () {
		  yield ability.wait(3);
		  if (ability.operator.flags.improvisedExplosive) detonateImprovisedExplosive(ability);
		}())
      } },
      comboSkill: {
        cooldown: 38, windowTriggers: [{ on: 'InflictionApplied', when: ({ simulation, now }) => { const infliction = simulation.enemy.status.activeInfliction(now); return Boolean(infliction) && ['Nature', 'Cryo'].includes(infliction.element) && infliction.stacks >= 2; } }], // 2+ stacks ON the enemy
        *run(ability) {
          ability.dealStagger(10);
			  const infliction = ability.enemy.status.activeInfliction();
			  if (infliction) ability.applyInfliction(infliction.element, 1); // nothing to copy if the infliction expired after the window opened
		  hit(ability, 'Nature', 'ComboSkill', 3.8);
		  ability.gainUltimateEnergy(10);
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(100);
		if (ability.operator.flags.improvisedExplosive) detonateImprovisedExplosive(ability,1.3);
		ability.dealStagger(20);
		for (let i=0; i<4; i++) {
			if (i>0) ability.advance(0.2);
			hit(ability, 'Nature', 'Ultimate', 2.5);
		}
			const infliction = ability.enemy.status.activeInfliction();
			if (infliction && ['Nature', 'Cryo'].includes(infliction.element) && infliction.stacks >= 2) {
			ability.applyInfliction(infliction.element,1);
		}
      } },
    },
  };
  
  // =============================== Akekuri (4 star Vanguard) ===============================
  operators.Akekuri = {
    stars: 4, ultimateEnergyCost: 120, name: 'Akekuri', class: 'Vanguard', element: 'Heat', weaponType: 'Sword', mainAttribute: 'AGL', secondaryAttribute: 'INT', verified: false,
    baseStats: { HP: 5495, ATK: 319, STR: 110, AGL: 140, INT: 106, WIL: 108 },
    passives: [{ name: 'Talent: AGL +60', modifiers: [mod('AGL', 60)] }, P(4, mod('UltimateEnergyCost', -0.1)), P(2, mod('AGL', 10), mod('INT', 10))],
    triggers: [
      { on: 'SPRestored', when: ({ event, owner }) => owner.potential >= 1 && ['BattleSkill', 'ComboSkill', 'Ultimate'].includes(event.source.category), // only SP recovered BY SKILLS (not Final Strike / dodge / Finisher)
		  give: give('self', 'AkekuriP1', [atk(0.10)], 10, { maxStacks: 5 }) }
    ],
    kit: {
      basicAttackElement: 'Physical',
      basicAttackSequence: batk([0.45, 0.62, 0.73, 1.11], 17),
      battleSkill: { *run(ability) {
        ability.spendSkillPoints(100);
		ability.dealStagger(10);
		ability.applyInfliction("Heat",1);
		hit(ability, 'Heat', 'BattleSkill', 3.2);
      } },
      comboSkill: {
        cooldown: 9, windowTriggers: [{ on: 'EnemyStaggered'},{ on: 'StaggerNode'}],
        *run(ability) {
          for (let i = 0; i<2; i++) {
			  if (i>0) ability.advance(0.2);
			  ability.dealStagger(5);
			  hit(ability, 'Physical', 'ComboSkill', 1.8);
			  const SP = 7.5 * ( 1 + Math.min(0.75, ability.operator.sheet.attribute('INT')*0.0015) );
			  ability.restoreSkillPoints(SP);
		  }
		  ability.gainUltimateEnergy(10);
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(120);
		ability.grantLink(1, ability.potential >= 5 ? 7 : 2); // ultimate lasts 2s (measured); P5 keeps the Link 5s longer
		if (ability.potential >= 3) ability.simulation.giveEffect(give('team', "Commited Team Player", [atk(0.10)], 2), { owner: ability.operator, now: ability.now, event: {} });
		const SP = 80/3;
		for (let i=0; i<3; i++) {
			if (i>0) ability.advance(1);
			ability.restoreSkillPoints(SP);
		}
      } },
    },
  };
  
  // =============================== Chen Qianyu (5 star Guard) ===============================
  operators.Chen = {
    stars: 5, ultimateEnergyCost: 70, name: 'Chen Qianyu', class: 'Guard', element: 'Physical', weaponType: 'Sword', mainAttribute: 'AGL', secondaryAttribute: 'STR', verified: false,
    baseStats: { HP: 5495, ATK: 297, STR: 106, AGL: 171, INT: 85, WIL: 93 },
    passives: [{ name: 'Talent: AGL +60', modifiers: [mod('AGL', 60)] }, P(4, mod('UltimateEnergyCost', -0.15)), P(2, mod('AGL', 15), mod('DamageBonus', 0.08, ['Physical'])), P(1, mod('DamageBonus', 0.20, ['BelowHalfHP']))],
    triggers: [
	  { on: 'DamageDealt', when: ({ event }) => ['BattleSkill', 'ComboSkill', 'Ultimate'].includes(event.category), give: give('self', 'Slashing Edge', [atk(0.08)], 10, { maxStacks: 5 }) },
	  { on: 'EnemyChargeInterrupted', apply: ({ event }) => {event.source.dealStagger(10)}}
    ],
    kit: {
      basicAttackElement: 'Physical',
      basicAttackSequence: batk([0.45, 0.54, 0.60, 0.68, 0.9], 16),
      battleSkill: { *run(ability) {
		ability.lockFor(0.5);
        ability.spendSkillPoints(100);
		ability.dealStagger(10);
		ability.applyPhysicalStatus('Lift', { forced: false, liftDuration: 2.5 });
		hit(ability, 'Physical', 'BattleSkill', 3.8 * ( ability.potential >= 3 ? 1.1 : 1) );
      } },
      comboSkill: {
        cooldown: 15 /*12 when P5*/, windowTriggers: [{ on: 'VulnerableApplied'}],
        *run(ability) {
          ability.lockFor(0.5);
		  ability.applyPhysicalStatus('Lift', { forced: false});
		  hit(ability, 'Physical', 'ComboSkill', 2.7 * ( ability.potential >= 3 ? 1.1 : 1) );
		  ability.gainUltimateEnergy(10);
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(70);
		ability.lockFor(1);
		ability.dealStagger(15);
		for (let i=0; i<6; i++) hit(ability, 'Physical', 'Ultimate', 0.81 * ( ability.potential >= 3 ? 1.1 : 1) );
		ability.dealStagger(20);
        hit(ability, 'Physical', 'Ultimate', 10.23 * ( ability.potential >= 3 ? 1.1 : 1) );
      } },
    },
  };
  
  // =============================== Snowshine (5 star Defender) ===============================
  operators.Snowshine = {
    stars: 5, ultimateEnergyCost: 80, name: 'Snowshine', class: 'Defender', element: 'Cryo', weaponType: 'Great Sword', mainAttribute: 'STR', secondaryAttribute: 'WIL', verified: false,
    baseStats: { HP: 5495, ATK: 297, STR: 154, AGL: 104, INT: 93, WIL: 108 },
    passives: [{ name: 'Talent: STR +60', modifiers:[ mod('STR', 60) ] }, P(4, mod('DEF', 20), mod('WIL', 20))], //+25% Treatment Effect for targets at or below 55% HP
    triggers: [
		{ on: 'OperatorAttacked', apply: ({ owner }) => { owner.flags.hitWhileShield = true; } },
	],
	kit: {
      basicAttackElement: 'Physical',
      basicAttackSequence: batk([1.24, 1.32, 2.25], 23),
      battleSkill: { *run(ability) {
        const operator = ability.operator;
        ability.spendSkillPoints(100);
		ability.applyProtection(ability.controlledOperator(), 0.9, 1.5);//if P1 arts infliction cannot be applied on the operator
		ability.applyProtection(ability.operator, 0.9, 1.5);
		ability.lockFor(1.5);
		operator.flags.hitWhileShield = false;
		ability.returnSkillPoints(30);
		ability.background(function* () {
			yield ability.wait(1.5);
			ability.applyProtection(ability.controlledOperator(), 0.9, 0.5);
			ability.applyProtection(ability.operator, 0.9, 0.5);
			if (operator.flags.hitWhileShield) {
				ability.lockFor(1);
				yield ability.wait(0.7);
				hit(ability, 'Cryo', 'BattleSkill', 4.5);
				ability.dealStagger(20);
				ability.applyInfliction("Cryo",1);
				ability.gainUltimateEnergy(10);
				if (ability.potential >= 5) ability.returnSkillPoints(10);
				yield ability.wait(0.3);
			}
		}())
      } },
      comboSkill: {
        cooldown: 23, windowTriggers: [{ on: 'OperatorAttacked', when: ({ event }) => event.controlled && event.hpAfter <= 60 }], // HP is a percentage (0-100)
        *run(ability) {
          ability.lockFor(0.5);
		  ability.gainUltimateEnergy(10);
		  ability.grantTreatment(); // initial heal for every operator in range: 216 + 0.5*WIL
		  ability.background(function* () {
			for (let i=0; i<6; i++) {
				yield ability.wait(0.5);
				ability.grantTreatment(); // 54 + 0.13*WIL per tick
			}
		  }())
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(80);
		ability.lockFor(1.5);
			ability.dealStagger(20);
		hit(ability, 'Cryo', 'Ultimate', 4.5);
		ability.background(function* () {
		  for (let i=0; i<10; i++) {
			yield ability.wait(0.5);
			if (i==1) {//at 1 sec, test what it is actually
				ability.applyReaction("Cryo", 1, { duration: ( ability.potential >= 3 ? 7.75 : 5.75) });
			}
			hit(ability, 'Cryo', 'Ultimate', 0.65, { subtype: 'DoT' });
		  }
		}())
      } },
    },
  };
  
  // =============================== Purrchena (5 star Defender) ===============================
  const purrchenaBomb = (ability, source) => {
	ability.dealStagger(10);
	hit(ability, 'Physical', source, 3 * ( ability.potential >= 3? 1.2 : 1));
  };
  const purrchenaHandicraft = (ability, source) => {
    const duration = 3;
	const tickDuration = 0.5;//Guessed values
	ability.background(function* () {
	  for (let i=0; i<duration/tickDuration; i++) {
		yield ability.wait(tickDuration);
		hit(ability, 'Physical', source, 1.5/(duration/tickDuration), { subtype: 'DoT' });
	  }
	}())
  };
  const purrchenaYummyDessert = (ability, source) => {
    ability.grantTreatment([ability.controlledOperator()]); // 324 + 0.76*WIL, x1.2 at P3
  };
  const purrchenaAmbassadorsSpecial = (ability) => {
    ability.dealStagger(15);
	ability.applyEnemyEffect('Arts Susceptibility', [mod('Susceptibility', 0.025 * (ability.potential >= 5 ? 1.2 : 1), ['Arts'])], 5); // 2.5%
	hit(ability, 'Physical', 'Ultimate', 6 * ( ability.potential >= 5 ? 1.2 : 1));
  };
  operators.Purrchena = {
    stars: 5, ultimateEnergyCost: 100, name: 'Purrchena', class: 'Defender', element: 'Physical', weaponType: 'Sword', mainAttribute: 'STR', secondaryAttribute: 'WIL', verified: false,
    baseStats: { HP: 5495, ATK: 309, STR: 168, AGL: 93, INT: 89, WIL: 113 },
    passives: [{ name: 'Talent: STR +60', modifiers:[ mod('STR', 60) ] }, P(2, mod('DEF', 20), mod('WIL', 20)), P(4, mod('UltimateEnergyCost', -0.15))],
    triggers: [
		{ on: 'OperatorAttacked', apply: ({ owner }) => { owner.flags.hitWhileShield = true; } }, // the first attack on the shield holder is the block
		{ on: 'OperatorAttacked', by: 'any', when: ({ event, owner, now }) => owner.flags.shieldUp && event.target.hasEffect('Protected', now), apply: ({ owner }) => { owner.flags.protectionPercentage = Math.max(-0.1, owner.flags.protectionPercentage-0.1); /*Change protection percentage.*/ } },
	],
	kit: {
      basicAttackElement: 'Physical',
      basicAttackSequence: batk([1.08, 1.16, 2.3], 21),
      battleSkill: { *run(ability) {
        const operator = ability.operator;
		if (operator.flags.headbutt) {
			operator.flags.headbutt = false;
			ability.setLabel("Battle Skill: LEAVE MY FRIENDS ALONE!");
			ability.dealStagger(20);
			ability.applyInfliction("Nature",1);
			hit(ability, 'Nature', 'BattleSkill', 4);
		} else {
			ability.spendSkillPoints(100);
			ability.lockFor(0.5);
			operator.flags.headbutt = true;
			operator.flags.hitWhileShield = false;
			operator.flags.shieldUp = true;
			operator.flags.protectionPercentage = 0.9;
			ability.applyProtection(ability.controlledOperator(), operator.flags.protectionPercentage, 3);
			ability.applyProtection(ability.operator, operator.flags.protectionPercentage, 3);
			ability.returnSkillPoints(20);
			ability.background(function* () {
			  yield ability.wait(2.5);
			  if (operator.flags.hitWhileShield) {
				ability.returnSkillPoints(20);
				ability.gainUltimateEnergy(10);
				operator.flags.talentUltChanceUp = Math.min((operator.flags.talentUltChanceUp??0)+1,3);
				ability.applyProtection(ability.controlledOperator(), operator.flags.protectionPercentage, 3);
				ability.applyProtection(ability.operator, operator.flags.protectionPercentage, 3);
				yield ability.wait(3);
			  }
			  operator.flags.shieldUp = false;
			}())
		}
      } },
      comboSkill: {
        cooldown: 22, windowTriggers: [{ on: 'OperatorAttacked', when: ({ event }) => event.controlled }],
        *run(ability) {
          ability.lockFor(0.5);
		  ability.grantTreatment(); // every operator in range: 486 + 1.13*WIL
		  ability.gainUltimateEnergy(10);
		  const outcomes = [
		    {p: 1/3, kind: 'damage', multiplier: 3, name: 'bomb', priority: 3},
			{p: 1/3, kind: 'DoT', multiplier: 1.5, name: 'handicraft', priority: 2},
			{p: 1/3, kind: 'heal', name: 'dessert', priority: 1}
		  ]
		  if (ability.operator.flags.presentChances === undefined) ability.operator.flags.presentChances = {};
		  const result = resolveRandom2(ability, ability.operator.flags.presentChances, outcomes);
		  if (result.name=='bomb') purrchenaBomb(ability, 'ComboSkill');
		  if (result.name=='handicraft') purrchenaHandicraft(ability, 'ComboSkill');
		  if (result.name=='dessert') purrchenaYummyDessert(ability, 'ComboSkill');
        },
      },
      ultimate: { *run(ability) {
        const operator = ability.operator;
		ability.spendUltimateEnergy(100);
		ability.lockFor(0.5);
		const specialChance = (ability.potential >= 1 ? 0.3 : 0.2) + (operator.flags.talentUltChanceUp ?? 0)*0.1;
		operator.flags.talentUltChanceUp=0;
		if (ability.operator.flags.presentChances === undefined) ability.operator.flags.presentChances = {};
		for (let i=0; i<3; i++) {
			const outcomes = [
			  {p: (1-specialChance)/2, kind: 'damage', multiplier: 3, name: 'bomb', priority: 2},
			  {p: (1-specialChance)/2, kind: 'DoT', multiplier: 1.5, name: 'handicraft', priority: 1},
			  {p: specialChance, kind: 'effect', name: 'special', priority: 3}
			]
			const result = resolveRandom2(ability, ability.operator.flags.presentChances, outcomes);
			if (result.name=='bomb') purrchenaBomb(ability, 'Ultimate');
		    if (result.name=='handicraft') purrchenaHandicraft(ability, 'Ultimate');
		    if (result.name=='special') purrchenaAmbassadorsSpecial(ability);
			ability.lockFor(0.5);
		}
      } },
    },
  };
  
  // =============================== Xaihi (5 star Support) ===============================
  const consumeAuxiliaryCrystal = (ability, source) => {
	source.consumeStacks('Auxiliary Crystal', 1, ability.now);
	ability.grantTreatment([source]); // 324 + 0.76*WIL
	if (source.hpPercent >= 100) { // the Amp only comes when the operator was already at max HP
		ability.applyEffectTo(source, 'AuxiliaryCrystalAmp', [mod('Amp', (ability.potential >= 1 ? 0.2 : 0.15), ['Arts'])], 25);
	}
	if (source.stackCount('Auxiliary Crystal', ability.now) == 0) ability.announce('AuxiliaryCrystalUsedUp', { ability: ability, sourceOperator: source });
  };
  operators.Xaihi = {
    stars: 5, ultimateEnergyCost: 80, name: 'Xaihi', class: 'Supporter', element: 'Cryo', weaponType: 'Arts Unit', mainAttribute: 'WIL', secondaryAttribute: 'INT', verified: false,
    baseStats: { HP: 5495, ATK: 291, STR: 89, AGL: 91, INT: 127, WIL: 150 },
    passives: [{ name: 'Talent: WIL +60', modifiers: [mod('WIL', 60)] }, P(2, mod('UltimateEnergyCost', -0.1)), P(4, mod('INT', 15), mod('TreatmentBonus', 0.1))],
    triggers: [
	  { on: 'FinalStrike', by: 'any', when: ({ simulation, now }) => simulation.controlled.stackCount('Auxiliary Crystal', now) > 0, apply: ({ owner, simulation }) => consumeAuxiliaryCrystal(simulation.contextFor(owner, 'BattleSkill'), simulation.controlled) }
    ],
    kit: {
      basicAttackElement: 'Cryo',
      basicAttackSequence: batk([0.34, 0.36, 0.47, 0.74, 1.24], 15),
      battleSkill: { *run(ability) {
        ability.spendSkillPoints(100);
		ability.lockFor(0.5);
		ability.addStacks(ability.controlledOperator(), 'Auxiliary Crystal', 2, { modifiers: [], duration: 20, maxStacks: 2 });
      } },
      comboSkill: {
        cooldown: 7, windowTriggers: [{ on: 'AuxiliaryCrystalUsedUp'}],
        *run(ability) {
		  ability.lockFor(0.5);
		  ability.dealStagger(10);
		  ability.gainUltimateEnergy(10);
		  const status = ability.enemy.status, cryoTarget = (status.activeInfliction() || {}).element === 'Cryo' || status.reactionLevel('Solidification', ability.now) > 0; // Execute Process condition, read before the new infliction lands
		  ability.applyInfliction('Cryo', 1);
		  if (cryoTarget) ability.applyEnemyEffect('Execute Process', [mod('DamageTaken', 0.1, ['Cryo'])], 5); // Execute Process: Cryo DMG Taken +10% for 5s (cannot stack); applies to the hit itself
		  hit(ability, 'Cryo', 'ComboSkill', 4.5);
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(100);
		const amp = ( 0.24 + Math.min(0.36, 0.0003 * ability.operator.sheet.attribute('INT')) ) * ( ability.potential >= 5 ? 1.1 : 1);
        ability.simulation.giveEffect(give('team', "StackOverflowCryoAmp", [mod('Amp', amp, ['Cryo'])], 12), { owner: ability.operator, now: ability.now, event: {} });
		ability.simulation.giveEffect(give('team', "StackOverflowNatureAmp", [mod('Amp', amp, ['Nature'])], 12), { owner: ability.operator, now: ability.now, event: {} });
      } },
    },
  };
  
  // =============================== Wulfgard ===============================
  operators.Wulfgard = {
    stars: 5, ultimateEnergyCost: 90, name: 'Wulfgard', class: 'Caster', element: 'Heat', weaponType: 'Handcannon', mainAttribute: 'STR', secondaryAttribute: 'AGL', verified: false,
    baseStats: { HP: 5495, ATK: 294, STR: 161, AGL: 95, INT: 92, WIL: 111 },
    passives: [{ name: 'Talent: STR +60', modifiers: [mod('STR', 60)] }, P(4, mod('UltimateEnergyCost', -0.15)), P(1, mod('STR', 15), mod('AGL', 15))],
    triggers: [
	  { on: 'ReactionApplied', when: ({ event }) => event.name === 'Combustion', give: give('self', 'Scorching Fangs', [dmg(0.3, 'Heat')], 10) }
	],
    kit: {
      basicAttackElement: 'Heat',
      basicAttackSequence: batk([0.68, 0.79, 1.25, 1.52], 18),
      battleSkill: { *run(ability) {
        ability.spendSkillPoints(100);
		ability.lockFor(0.5);
		ability.dealStagger(5);
		hit(ability, 'Heat', 'BattleSkill', 2.3);
		if (ability.consumeReaction('Combustion') > 0 || ability.consumeReaction('Electrification') > 0) {
		  ability.dealStagger(5);
		  ability.returnSkillPoints(ability.potential >= 2 ? 20 : 10); // Code of Restraint (P2: +10)
			  if (ability.potential >= 3 && ability.hasEffect(ability.operator, 'Scorching Fangs')) { // P3: refresh own Fangs, the others get 50%
				ability.simulation.giveEffect(give('self', 'Scorching Fangs', [dmg(0.3, 'Heat')], 10), { owner: ability.operator, now: ability.now, event: {} });
				ability.simulation.giveEffect(give('others', 'Scorching Fangs', [dmg(0.15, 'Heat')], 10), { owner: ability.operator, now: ability.now, event: {} });
			  }
			  hit(ability, 'Heat', 'BattleSkill', 8.5);
		} else {
		  ability.applyInfliction('Heat', 1);
		}
      } },
      comboSkill: {
        cooldown: 19, windowTriggers: [{ on: 'InflictionApplied' }],
        *run(ability) {
          ability.lockFor(0.5);
		  ability.dealStagger(10);
          ability.gainUltimateEnergy(10);
		  ability.applyInfliction('Heat', 1);
		  hit(ability, 'Heat', 'ComboSkill', 1.35);
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(90);
		ability.dealStagger(15);
		ability.applyReaction("Heat", 1, {});
		//resets cooldown of combo skill
		for (let i=0; i<5; i++) {
			yield ability.wait(0.1);
			hit(ability, 'Heat', 'Ultimate', 0.72);
		}
      } },
    },
  };
  
  // =============================== Da Pan (5 star Striker) ===============================
  operators.DaPan = {
    stars: 5, ultimateEnergyCost: 90, name: 'Da Pan', class: 'Striker', element: 'Physical', weaponType: 'Great Sword', mainAttribute: 'STR', secondaryAttribute: 'WIL', verified: false,
    baseStats: { HP: 5495, ATK: 303, STR: 175, AGL: 96, INT: 94, WIL: 102 },
    passives: [{ name: 'Talent: STR +60', modifiers: [mod('STR', 60)] }, P(4, mod('UltimateEnergyCost', -0.15)), P(3, mod('STR', 15), mod('DamageBonus', 0.08, ['Physical']))],
    triggers: [
      { on: 'VulnerableConsumed', give: give('self', 'Reduce and Thicken', ({ event }) => [mod('DamageBonus', 0.06, ['Physical'])], 10, { maxStacks: 4 }) },//Check in-game behavior as description doe snot state how it works exactly
	  //I ignored prep ingredients as it only shortens combo skill coldown which I do not simulate
	  { on: 'EnemyDefeated', when: ({ event, owner }) => event.source.category == 'Ultimate' && owner.potential >= 1, give: give('self', 'Fine Cooking', ({ event }) => [mod('DamageBonus', 0.3, ['Physical'])], 15, { maxStacks: 1 }) }
    ],
    kit: {
      basicAttackElement: 'Physical',
      basicAttackSequence: batk([0.63, 0.75, 1.13, 1.36], 20),
      battleSkill: { *run(ability) {
        ability.spendSkillPoints(100);
		ability.lockFor(0.5);
		ability.dealStagger(10);
		ability.applyPhysicalStatus('Lift', { forced: false, liftDuration: 1.8 });
		if (ability.potential >= 5 && ability.now >= (ability.operator.flags.vulnerableReadyAt ?? 0)) { // P5 (single target): +1 Vulnerable, once every 45s
				ability.operator.flags.vulnerableReadyAt = ability.now + 45;
				ability.applyVulnerable(1);
			}
		hit(ability, 'Physical', 'BattleSkill', 3 );
      } },
      comboSkill: {
        cooldown: 19, windowTriggers: [{ on: 'VulnerableApplied', when: (context) => K.vulnerableStacksAfter(context) >= 4 }],
        *run(ability) {
          ability.lockFor(0.5);
		  ability.applyPhysicalStatus('Crush', { forced: false, crushBonus: 0.2 });
		  ability.dealStagger(15);
		  hit(ability, 'Physical', 'ComboSkill', 6.5);
		  ability.gainUltimateEnergy(10);
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(90);
        ability.applyPhysicalStatus('Lift', { forced: true });
		yield ability.wait(0.2);
		for (let i=0; i<6; i++) {
			hit(ability, 'Physical', 'Ultimate', 0.5);
			yield ability.wait(0.1);
		}
		ability.applyPhysicalStatus('KnockDown', { forced: true });
		hit(ability, 'Physical', 'Ultimate', 4.0);
		yield ability.wait(0.2);	
      } },
    },
  };
  
  // =============================== Avywenna (5 star Striker) ===============================
  const consumeTeamEffects = (team, effectName) => { // consumes every live stack and closes its timeline record
	  const simulation = team.simulation, count = team.countStacks(effectName, simulation.now);
	  for (const stack of team.stacks[effectName] || []) simulation.endEffect(stack.record);
	  delete team.stacks[effectName];
	  return count;
  };
  operators.Avywenna = {
    stars: 5, ultimateEnergyCost: 100, name: 'Avywenna', class: 'Striker', element: 'Electric', weaponType: 'Polearm', mainAttribute: 'WIL', secondaryAttribute: 'AGL', verified: false,
    baseStats: { HP: 5495, ATK: 312, STR: 107, AGL: 106, INT: 110, WIL: 148 },
    passives: [{ name: 'Talent: WIL +60', modifiers: [mod('WIL', 60)] }, P(4, mod('UltimateEnergyCost', -0.15)), P(3, mod('WIL', 15), mod('DamageBonus', 0.08, ['Electric']))],
    triggers: [
    ],
    kit: {
      basicAttackElement: 'Physical',
      basicAttackSequence: batk([0.37, 0.48, 0.46, 0.68, 1.13], 17),
      battleSkill: { *run(ability) {
        ability.spendSkillPoints(100);
		ability.lockFor(0.5);
		//console.log(ability.team)
		const thunderlance = consumeTeamEffects(ability.team,'Thunderlance');
		const thunderlanceEX = consumeTeamEffects(ability.team,'Thunderlance EX');
		ability.dealStagger(5);
		hit(ability, 'Electric', 'BattleSkill', 1.5);
		const enemySusceptible = ability.enemy.status.hasSusceptibility('Electric');
		for (let i=0; i<thunderlance; i++) {
		  ability.dealStagger(5);
		  hit(ability, 'Electric', 'BattleSkill', 1.68 * (ability.potential >= 5 && enemySusceptible ? 1.15 : 1) );
		  ability.gainUltimateEnergy( ability.potential >= 1 ? 6 : 4 );
		}
		for (let i=0; i<thunderlanceEX; i++) {
		  ability.dealStagger(10);
		  ability.applyInfliction('Electric', 1);
		  hit(ability, 'Electric', 'BattleSkill', 4.32 * (ability.potential >= 5 && enemySusceptible ? 1.15 : 1) );
		  ability.gainUltimateEnergy( ability.potential >= 1 ? 6 : 4 );
		}
      } },
      comboSkill: {
        cooldown: 12, windowTriggers: [{ on: 'FinalStrike', when: ({ simulation }) => K.enemyInflictionElement(simulation) === 'Electric' || simulation.enemy.status.reactionLevel('Electrification', simulation.now) > 0 }],
        *run(ability) {
          ability.lockFor(0.5);
		  ability.dealStagger(10);
		  hit(ability, 'Electric', 'ComboSkill', 3.8 );
		  ability.gainUltimateEnergy(0);//Thats on the wiki
		  ability.team.addStacks('Thunderlance', 3, ( ability.potential >= 2 ? 50 : 30 ) , 999, ability.now); //Should Expedited Delivery trigger here?
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(100);
        ability.dealStagger(20);
		ability.applyEnemyEffect('Electric Susceptibility', [mod('Susceptibility', 0.1, ['Electric'])], 10); // Tactful Approach
		ability.team.addStacks('Thunderlance EX', 1, ( ability.potential >= 2 ? 50 : 30 ) , 999, ability.now);
		hit(ability, 'Electric', 'Ultimate', 9.5);
		yield ability.wait(0.5);
      } },
    },
  };
  
  // =============================== Arclight (5 star Vanguard) ===============================
  operators.Arclight = {
    stars: 5, ultimateEnergyCost: 90, name: 'Arclight', class: 'Vanguard', element: 'Electric', weaponType: 'Sword', mainAttribute: 'AGL', secondaryAttribute: 'INT', verified: false,
    baseStats: { HP: 5495, ATK: 306, STR: 107, AGL: 145, INT: 123, WIL: 100 },
    passives: [{ name: 'Talent: AGL +60', modifiers: [mod('AGL', 60)] }, P(4, mod('UltimateEnergyCost', -0.15)), P(3, mod('AGL', 15), mod('INT', 15))],
    triggers: [
    ],
    kit: {
      basicAttackElement: 'Physical',
      basicAttackSequence: batk([0.23, 0.28, 0.59, 0.81, 1.07], 16),
      battleSkill: { *run(ability) {
        ability.spendSkillPoints(100);
		ability.lockFor(0.5);
		yield ability.wait(0.1);
		for (let i=0; i<2; i++) {
			hit(ability, 'Physical', 'BattleSkill', 1.01);
			yield ability.wait(0.2);
		}
		ability.dealStagger(5);
		const electrificationConsumed = ability.consumeReaction('Electrification');
		if (electrificationConsumed>0) {
			ability.dealStagger(5);
			hit(ability, 'Electric', 'BattleSkill', 4.05);
			ability.restoreSkillPoints(ability.potential >= 1 ? 50 : 40);
			if (ability.operator.flags.wildlandTrekker === undefined) ability.operator.flags.wildlandTrekker=0;
			ability.operator.flags.wildlandTrekker+=1;
			if (ability.operator.flags.wildlandTrekker == (ability.potential >= 5 ? 2 : 3)) {
				ability.operator.flags.wildlandTrekker = 0;
				const damageIncrease = ability.operator.sheet.attribute('INT') * 0.0008 * (ability.potential >= 3 ? 1.3 : 1);
				ability.simulation.giveEffect(give('team', "Wildland Trekker", [mod('DamageBonus', damageIncrease, ['Electric'])], 15), { owner: ability.operator, now: ability.now, event: {} });
			}
		}
      } },
      comboSkill: {
        cooldown: 3, windowTriggers: [{ on: 'ReactionApplied', when: ({ event }) => event.name === 'Electrification' }, { on: 'ReactionConsumed', when: ({ event }) => event.name === 'Electrification' }],
        *run(ability) {
          ability.lockFor(0.5);
		  ability.dealStagger(5);
		  ability.gainUltimateEnergy(5);
		  ability.restoreSkillPoints(10);
		  hit(ability, 'Physical', 'ComboSkill', 3.5);
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(90);
		ability.lockFor(2);
		ability.dealStagger(10);
		ability.applyInfliction('Electric', 1);
		hit(ability, 'Electric', 'Ultimate', 3.5);
		yield ability.wait(1);
		ability.dealStagger(10);
		const electricInflictionConsumed = ability.consumeInfliction('Electric');
		if (electricInflictionConsumed > 0) {
			ability.applyReaction("Electric", 1);
		}
		hit(ability, 'Electric', 'Ultimate', 5.5);
      } },
    },
  };
  
  // =============================== Alesh (5 star Vanguard) ===============================
  const flashFrozenReady = (owner, simulation) => (simulation.now + simulation.virtualOffset) - (owner.flags.flashFrozenAt ?? -Infinity) >= 3; // Flash-frozen: once every 3s, shared by both triggers
  operators.Alesh = {
    stars: 5, ultimateEnergyCost: 100, name: 'Alesh', class: 'Vanguard', element: 'Cryo', weaponType: 'Sword', mainAttribute: 'STR', secondaryAttribute: 'INT', verified: false,
    baseStats: { HP: 5495, ATK: 309, STR: 158, AGL: 95, INT: 125, WIL: 89 },
    passives: [{ name: 'Talent: STR +60', modifiers: [mod('STR', 60)] }, P(4, mod('UltimateEnergyCost', -0.15)), P(2, mod('STR', 15), mod('INT', 15))],
    triggers: [
	  { on: 'EnemyDefeated', when: ({ event }) => event.source.category == 'Ultimate', apply: ({ owner, simulation }) => simulation.contextFor(owner, 'Ultimate').restoreSkillPoints(15) }, // max +75 on top of the base 25
	  // Flash-frozen for Freshness: Solidification / Originium Crystals applied to the enemy -> +4 UE; +8 more if Alesh applied the Solidification
	  { on: 'ReactionApplied', by: 'any', when: ({ event, owner, simulation }) => event.name === 'Solidification' && flashFrozenReady(owner, simulation),
		apply: ({ event, owner, simulation, now }) => { owner.flags.flashFrozenAt = simulation.now + simulation.virtualOffset; owner.receiveUltimateEnergy(4 + (event.source.operator === owner ? 8 : 0), now); } },
	  { on: 'OriginiumCrystalsApplied', by: 'any', when: ({ owner, simulation }) => flashFrozenReady(owner, simulation),
		apply: ({ owner, simulation, now }) => { owner.flags.flashFrozenAt = simulation.now + simulation.virtualOffset; owner.receiveUltimateEnergy(4, now); } }
    ],
    kit: {
      basicAttackElement: 'Physical',
      basicAttackSequence: batk([0.39, 0.23, 0.62, 0.62, 1.24], 17),
      battleSkill: { *run(ability) {
        ability.spendSkillPoints(100);
		ability.lockFor(0.5);
		ability.dealStagger(10);
		const cryoInflictionConsumed = ability.consumeInfliction('Cryo');
		if (cryoInflictionConsumed > 0) {
			ability.applyReaction("Cryo", 1);
			ability.restoreSkillPoints([15, 25, 35, 45][Math.min(cryoInflictionConsumed, 4) - 1] + ( ability.potential >= 1 ? 10 : 0));
		}
		hit(ability, 'Physical', 'BattleSkill', 4.5);
      } },
      comboSkill: {
        cooldown: 8, windowTriggers: [{ on: 'ReactionConsumed'},{ on: 'OriginiumCrystalsConsumed'}],
        *run(ability) {
          ability.lockFor(0.5);
		  ability.dealStagger(10);
		  ability.gainUltimateEnergy(10);
		  const rareFinChance = 0.1 + Math.min(0.3, ability.operator.sheet.attribute('INT') * 0.0005);
		  const outcomes = [
		    {p: rareFinChance, kind: 'effect', multiplier: 4.8, name: 'rareFin', priority: 2},
			{p: 1-rareFinChance, kind: 'damage', multiplier: 3, name: 'normalFin', priority: 1}
		  ]
		  if (ability.operator.flags.finChances === undefined) ability.operator.flags.finChances = {};
		  const result = resolveRandom2(ability, ability.operator.flags.finChances, outcomes);
		  if (result.name=='rareFin') {
			  ability.restoreSkillPoints(15);
			  hit(ability, 'Physical', 'ComboSkill', 4.8);
			  ability.simulation.contextFor(ability.operator, 'BasicAttack').restoreSkillPoints(10); // the additional SP is not skill-sourced (category 'BasicAttack' = ignored by skill-SP triggers)
			  ability.simulation.giveEffect(give('team', "May the Willing Bite", [atk(0.15)], 10), { owner: ability.operator, now: ability.now, event: {} });
		  }
		  if (result.name=='normalFin') {
			  ability.restoreSkillPoints(15);
			  hit(ability, 'Physical', 'ComboSkill', 3.0);
		  }
        },
      },
      ultimate: { *run(ability) {
        ability.spendUltimateEnergy(100);
		ability.lockFor(2);
		ability.dealStagger(20);
		ability.applyInfliction('Cryo', 1);
		ability.hit({ element: 'Cryo', category: 'Ultimate', multiplier: 9.8 * ( ability.potential >= 5 && ability.enemy.hpFraction() < 0.5 ? 1.5 : 1 ) });
		ability.restoreSkillPoints(25);
      } },
    },
  };
  
})();
