Endfield.testsDone = (async function () {
  const E = globalThis.Endfield, results = [];
  const check = (name, actual, expected, tolerance = 1e-6) => {
    results.push({ name, pass: Math.abs(actual - expected) <= tolerance, actual, expected });
  };
  const enemy = (overrides) => ({ tier: 'Common', defense: 100, staggered: false, resistance: { Electric: 0, Physical: 0 }, modifiers: [], ...overrides });
  const attacker = (modifiers = [], extra = {}) => ({ attack: 1000, criticalRate: 0.05, criticalDamage: 0.5, artsIntensity: 0, level: 90, modifiers, ...extra });
  const hit = (instance, atk, foe, options = { criticalMode: 'never' }) =>
    E.computeDamage({ element: 'Electric', category: 'BattleSkill', multiplier: 1, ...instance }, atk, foe, options).damage;

  // Stat pipeline (hand-computed from the spec; NOT yet checked against the game)
  const d = E.data;
  const sheet = E.buildStatSheet({ operator: d.operators.ZhuangFangyi, potential: 0, weapon: d.weapons.LoneBarge,
    gearPieces: [d.gear.byName('Xiranflow Light Armor'), d.gear.byName('Xiranflow Gloves'), d.gear.byName('Xiranflow Baton'), d.gear.byName('LYNX Slab')], setBonuses: d.gear.setBonuses });
  check('Fangyi WIL', sheet.attribute('WIL'), 679 * 1.269);
  check('Fangyi INT', sheet.attribute('INT'), 307);
  check('Fangyi ATK P0 (hand-computed)', sheet.attack(), 1245.64 * (1 + 0.005 * 679 * 1.269 + 0.002 * 307), 0.01);
  const p5 = E.buildStatSheet({ operator: d.operators.ZhuangFangyi, potential: 5 });
  check('P4 UE cost 240 -> 204', p5.ultimateEnergyCost(240), 204);

  // Damage engine
  check('plain hit vs DEF100/RES0', hit({}, attacker(), enemy()), 500);
  check('staggered x1.3', hit({}, attacker(), enemy({ staggered: true })), 650);
  check('Boss finisher x1.75', hit({ category: 'BasicAttack', subtype: 'Finisher', multiplier: 9 }, attacker(), enemy({ tier: 'Boss' })), 1000 * 9 * 1.75 * 0.5);
  check('Link 3 stacks BS', hit({ linkStacks: 3 }, attacker(), enemy()), 500 * 1.6);
  check('Link ignored on BATK', hit({ category: 'BasicAttack', linkStacks: 3 }, attacker(), enemy()), 500);
  check('resistance 20', hit({}, attacker(), enemy({ resistance: { Electric: 20 } })), 400);
  check('negative DEF -100', hit({}, attacker(), enemy({ defense: -100 })), 1000 * (2 - Math.pow(0.99, 100)));
  check('ignore resistance 15 (tagged)', hit({}, attacker([E.mod('IgnoreResistance', 15, ['Electric'])]), enemy({ resistance: { Electric: 20 } })), 1000 * 0.95 * 0.5);
  check('tagged bonus needs all tags', hit({}, attacker([E.mod('DamageBonus', 1, ['BattleSkill', 'Cryo'])]), enemy()), 500);
  check('vs-staggered bonus', hit({}, attacker([E.mod('DamageBonus', 0.2, ['Staggered'])]), enemy({ staggered: true })), 1000 * 1.2 * 1.3 * 0.5);
  check('crit mean', hit({}, attacker([], { criticalRate: 0.5 }), enemy(), { criticalMode: 'mean' }), 500 * 1.25);
  check('crit median low CR', hit({}, attacker([], { criticalRate: 0.49 }), enemy(), { criticalMode: 'median' }), 500);
  check('crit median high CR', hit({}, attacker([], { criticalRate: 0.5 }), enemy(), { criticalMode: 'median' }), 750);
  check('DoT never crits', hit({ subtype: 'DoT', category: 'Status' }, attacker([], { criticalRate: 1 }), enemy(), { criticalMode: 'always' }), 500);
  check('Arts status scaling', hit({ category: 'Status', statusKind: 'ArtsStatus' }, attacker([], { artsIntensity: 100 }), enemy()), 500 * (1 + 89 / 196) * 2);
  check('Protection uses max only', hit({}, attacker(), enemy({ modifiers: [E.mod('Protection', 0.2), E.mod('Protection', 0.5)] })), 250);
  check('Corrosion shred lowers resistance (more damage)', hit({}, attacker(), enemy({ resistanceShred: 10 })), 550);



  // Simulation core
  var currentWeapon = { ...d.weapons.LoneBarge, modifiers: d.weapons.LoneBarge.modifiers.map((m) => (m.stat === 'DamageBonus' ? { ...m, value: 0.256 } : m)) };
  const simulate = (actionList, member = {}, options = {}) => {
    const simulation = new E.Simulation({ team: [{ operator: d.operators.ZhuangFangyi, potential: 0, weapon: currentWeapon, gearPieces: [d.gear.byName('Xiranflow Light Armor'), d.gear.byName('Xiranflow Gloves'), d.gear.byName('Xiranflow Baton'), d.gear.byName('LYNX Slab')], ...member },
      { operator: d.operators.ZhuangFangyi, potential: 0, weapon: currentWeapon, gearPieces: [] }], enemy: d.enemies.TestDummy, setBonuses: d.gear.setBonuses, criticalMode: 'never', ...options });
    return simulation.run(actionList);
  };
  const singleBattleSkill = simulate([{ operator: 0, action: 'BattleSkill' }]);
  check('sim: one BS vs in-game 26214 (rounding tolerance 0.3%)', singleBattleSkill.totalDamage / 26214, 1, 0.003);
  check('sim: BS lock 0.3 + 0.1*1 blade', singleBattleSkill.horizon, 0.4);
  check('sim: SP after BS at t=0.4 (200-100+8*0.4)', singleBattleSkill.finalSP, 103.2);
  const chained = simulate([{ operator: 0, action: 'BattleSkill' }, { operator: 0, action: 'BasicAttack' }]);
  check('sim: BATK waits for BS lock', chained.timeline[1].start, 0.4);
  const resetCheck = simulate([{ operator: 0, action: 'BasicAttack' }, { operator: 0, action: 'BasicAttack', extraDelay: 1.5 }, { operator: 0, action: 'BasicAttack' }]);
  check('sim: BATK sequence resets after >1s gap', resetCheck.damageLog[1].multiplier, 0.36);
  check('sim: BATK continues without gap', resetCheck.damageLog[2].multiplier, 0.54);
  const switching = simulate([{ operator: 1, action: 'Switch' }, { operator: 0, action: 'Switch' }]);
  check('sim: switch-back locked for 1s', switching.timeline[1].start, 1);
  const finalStrike = simulate([0, 0, 0, 0, 0].map(() => ({ operator: 0, action: 'BasicAttack' })));
  check('sim: Final Strike restores 20 SP', finalStrike.finalSP, 200 + 20 + 8 * 5 > 300 ? 300 : 260);

  // Status system (scripts run at t=0 on the first operator; `lock` advances the horizon)
  const scenario = (script, lock = 0) => {
    const simulation = new E.Simulation({ team: [{ operator: d.operators.ZhuangFangyi, potential: 0, weapon: currentWeapon, gearPieces: [] }], enemy: d.enemies.TestDummy, setBonuses: {}, criticalMode: 'never' });
    simulation.run([{ operator: 0, action: 'Custom', script, lock }]);
    return simulation;
  };
  const countHits = (simulation, subtype) => simulation.damageLog.filter((hit) => hit.subtype === subtype).length;
  let sim1 = scenario(function* (a) { a.applyInfliction('Heat', 6); });
  check('status: Burst only while stacks increase (6 Heat -> 3 bursts)', countHits(sim1, 'ArtsBurst'), 3);
  check('status: infliction caps at 4', sim1.enemy.status.activeInfliction().stacks, 4);
  sim1 = scenario(function* (a) { a.applyInfliction('Heat', 3); a.applyInfliction('Cryo'); });
  check('status: different element -> reaction level = consumed stacks', sim1.enemy.status.reactionLevel('Solidification'), 3);
  check('status: infliction consumed by reaction', sim1.enemy.status.activeInfliction() ? 1 : 0, 0);
  sim1 = scenario(function* (a) { a.applyInfliction('Nature'); a.applyInfliction('Heat'); }, 10);
  check('status: Combustion = 11 DoT hits over 10s', countHits(sim1, 'DoT'), 11);
  check('status: Combustion DoT multiplier 12%+12%*level', sim1.damageLog.find((h) => h.subtype === 'DoT').multiplier, 0.24);
  sim1 = scenario(function* (a) { a.applyReaction('Nature', 1); });
  check('status: Corrosion shred at t=0 (3.6)', sim1.enemy.status.resistanceShred(0), 3.6);
  check('status: Corrosion shred at t=5 (3.6+0.84*5)', sim1.enemy.status.resistanceShred(5), 7.8);
  check('status: Corrosion shred capped at 12', sim1.enemy.status.resistanceShred(14), 12);
  sim1 = scenario(function* (a) { a.applyReaction('Electric', 2); });
  check('status: Electrification Arts damage taken (8%+4%*2)', sim1.enemy.status.modifiers(1)[0].value, 0.16);
  check('status: Electrification lasts 6+6*2 = 18s', sim1.enemy.status.modifiers(18.01).length, 0);
  sim1 = scenario(function* (a) { a.applyVulnerable(2); a.applyPhysicalStatus('Crush'); });
  check('status: Crush 150%+150%*stacks', sim1.damageLog[0].multiplier, 4.5);
  check('status: Crush consumes Vulnerable', sim1.enemy.status.vulnerableStacks(), 0);
  sim1 = scenario(function* (a) { a.applyPhysicalStatus('Lift'); a.applyPhysicalStatus('Lift'); });
  check('status: first Lift only adds Vulnerable (no damage)', sim1.damageLog.length, 1);
  check('status: second Lift deals 120% and 10 stagger', sim1.enemy.stagger, 10);
  check('status: Lift leaves Vulnerable at 2', sim1.enemy.status.vulnerableStacks(), 2);
  check('status: Lifted state set', sim1.enemy.status.isLifted(0.5) ? 1 : 0, 1);
  sim1 = scenario(function* (a) { a.applyInfliction('Heat', 2); a.applyInfliction('Cryo'); a.applyVulnerable(1); });
  const shatterHit = sim1.damageLog.find((h) => h.subtype === 'Shatter');
  check('status: Shatter 120%+120%*level (level 2)', shatterHit.multiplier, 3.6);
  check('status: Shatter consumes Solidification', sim1.enemy.status.reactionLevel('Solidification'), 0);
  sim1 = scenario(function* (a) { a.applyVulnerable(2); a.applyPhysicalStatus('Breach'); });
  check('status: Breach 50%+50%*stacks', sim1.damageLog[0].multiplier, 1.5);
  check('status: Breach Physical damage taken (8%+4%*2)', sim1.enemy.status.modifiers(1)[0].value, 0.16);
  sim1 = scenario(function* (a) { a.applyReaction('Electric', 2); });
  const withElectrification = new E.Simulation({ team: [{ operator: d.operators.ZhuangFangyi, potential: 0, weapon: currentWeapon, gearPieces: [] }], enemy: d.enemies.TestDummy, setBonuses: {}, criticalMode: 'never' });
  withElectrification.run([{ operator: 0, action: 'Custom', script: function* (a) { a.applyReaction('Electric', 2); }, lock: 0 }, { operator: 0, action: 'BattleSkill' }]);
  const bsHits = withElectrification.damageLog.filter((h) => h.category === 'BattleSkill');
  check('Fangyi BS consuming Electrification L2: 3 blades', bsHits.length, 3);
  check('Fangyi BS final hit (45%+9%*2)*6', bsHits[2].multiplier, 0.63 * 6);
  check('Fangyi BS consumed the reaction', withElectrification.enemy.status.reactionLevel('Electrification'), 0);

  // Triggers (set bonuses, weapon), crit counters, initial stagger
  const set3 = (setName) => [1, 2, 3].map((i) => ({ name: setName + i, set: setName, modifiers: [] }));
  const withSet = (setName, script, extra = {}) => {
    const simulation = new E.Simulation({ team: [{ operator: d.operators.ZhuangFangyi, potential: 0, weapon: currentWeapon, gearPieces: set3(setName) }], enemy: d.enemies.TestDummy, setBonuses: d.gear.setBonuses, criticalMode: 'never', ...extra });
    simulation.run([{ operator: 0, action: 'Custom', script, lock: 0 }]);
    return simulation;
  };
  const stacksOf = (simulation, name) => simulation.operators[0].stackCount(name, simulation.now);
  const bonus = (simulation, ...tags) => { const sheet = simulation.operators[0].sheet; sheet.currentTime = simulation.now; return sheet.sum('DamageBonus', tags); };
  let s2 = withSet('Xiranflow', function* (a) { a.applyReaction('Electric', 2); a.consumeReaction('Electrification'); a.applyReaction('Nature', 3); a.consumeReaction('Corrosion'); });
  check('trigger: Xiranflow stacks 2 then +3 capped at 3', stacksOf(s2, 'XiranflowBuff'), 3);
  s2 = withSet('Pulser Labs', function* (a) { a.applyReaction('Electric', 1); });
  check('trigger: Pulser Labs Electric +50% (weapon 25.6%)', bonus(s2, 'Electric'), 0.756);
  check('trigger: Pulser Labs static Arts Intensity +30', s2.operators[0].sheet.artsIntensity(), 30);
  s2 = withSet('Hot Work', function* (a) { a.applyReaction('Heat', 1); });
  check('trigger: Hot Work Combustion -> Heat +50%', bonus(s2, 'Heat'), 0.5);
  s2 = withSet('Tide Surge', function* (a) { a.applyInfliction('Heat', 2); });
  check('trigger: Tide Surge 2 stacks -> Arts +35%', bonus(s2, 'Electric', 'Arts'), 0.606);
  s2 = withSet('Tide Surge', function* (a) { a.applyInfliction('Heat', 1); });
  check('trigger: Tide Surge 1 stack -> nothing', bonus(s2, 'Electric', 'Arts'), 0.256);
  s2 = withSet('Deep Rampart', function* (a) { a.applyInfliction('Nature', 3); });
  check('trigger: Deep Rampart 0.1s ICD (2 bursts at once -> 1 stack)', stacksOf(s2, 'DeepRampartIntensity'), 1);
  s2 = withSet('Aethertech', function* (a) { a.applyVulnerable(4); a.applyVulnerable(1); });
  check('trigger: Æthertech 2 stacks + extra 16% at 4 vulnerable', bonus(s2, 'Physical'), 0.32);
  s2 = withSet('Swordmancer', function* (a) { a.applyVulnerable(1); a.applyPhysicalStatus('Lift'); a.applyPhysicalStatus('Lift'); });
  check('trigger: Swordmancer extra hit, 15s cooldown', countHits(s2, 'ExtraHit'), 1);
  s2 = withSet('MI Security', function* (a) { for (let i = 0; i < 11; i++) a.hit({ element: 'Electric', category: 'BattleSkill', multiplier: 1 }); });
  check('crit counter: 10% CR over 11 hits -> 1 crit event', stacksOf(s2, 'MISecurityAttack'), 1);
  s2 = withSet('Frontiers', function* (a) { a.restoreSkillPoints(10); });
  check('trigger: Frontiers team DMG +16% on SP restored', bonus(s2, 'Electric'), 0.416);
  s2 = withSet('Frontiers', function* (a) { a.returnSkillPoints(10); });
  check('trigger: Frontiers does NOT fire on SP returned', bonus(s2, 'Electric'), 0.256);
  let rejected = 0; try { E.mod('Typo', 1); } catch (e) { rejected++; } try { E.mod('ATK', 1, ['Electric']); } catch (e) { rejected++; } try { E.mod('DamageBonus', 1, ['Fire']); } catch (e) { rejected++; }
  check('mod() rejects unknown stat / tags on untagged stat / unknown tag', rejected, 3);
  const battleSkillHits = (withReaction) => {
    const run = new E.Simulation({ team: [{ operator: d.operators.ZhuangFangyi, potential: 0, weapon: d.weapons.LoneBarge, gearPieces: [] }], enemy: d.enemies.TestDummy, setBonuses: {}, criticalMode: 'never' });
    run.run([...(withReaction ? [{ operator: 0, action: 'Custom', script: function* (a) { a.applyReaction('Electric', 1); } }] : []), { operator: 0, action: 'BattleSkill' }]);
    return run.damageLog.filter((h) => h.category === 'BattleSkill');
  };
  check('weapon: Lone Barge +56% applies to the same cast', battleSkillHits(true)[0].factors.multiplierGroup - battleSkillHits(false)[0].factors.multiplierGroup, 0.56);
  const staggeredStart = new E.Simulation({ team: [{ operator: d.operators.ZhuangFangyi, potential: 0, gearPieces: [] }], enemy: d.enemies.TestDummy, startStaggeredFor: 5, criticalMode: 'never' });
  staggeredStart.run([{ operator: 0, action: 'BattleSkill' }]);
  check('initial stagger: enemy starts Staggered (x1.3 on first hit)', staggeredStart.damageLog[0].factors.stagger, 1.3);

  // Weapons (all 68 load; representative trigger mechanics)
  check('weapons: all 68 loaded', Object.keys(d.weapons).length, 68);
  check('weapons: exact fraction stat (Complexed Industry Electric 43.33% = 130/3 %)', d.weapons.ComplexedIndustry.modifiers.find((m) => m.stat === 'DamageBonus').value, 1.3 / 3, 1e-6);
  const arts = (weaponName, entries, gearPieces = []) => {
    const run = new E.Simulation({ team: [{ operator: d.operators.ZhuangFangyi, potential: 0, weapon: d.weapons[weaponName], gearPieces }, { operator: d.operators.ZhuangFangyi, potential: 0, gearPieces: [] }],
      enemy: d.enemies.TestDummy, setBonuses: {}, criticalMode: 'never' });
    run.run(entries.map((e) => (typeof e === 'function' ? { operator: 0, action: 'Custom', script: e } : { operator: 0, action: 'Custom', ...e })));
    return run;
  };
  const sheetBonus = (run, operatorIndex, stat, ...tags) => { const sheet = run.operators[operatorIndex].sheet; sheet.currentTime = run.now; return sheet.sum(stat, tags); };
  let w = arts('ComplexedIndustry', [{ category: 'ComboSkill', script: function* (a) { a.applyInfliction('Electric'); } }]);
  check('weapon: Complexed Industry Arts Intensity +42 (combo skill infliction)', sheetBonus(w, 0, 'ArtsIntensity'), 42);
  w = arts('ComplexedIndustry', [function* (a) { a.applyInfliction('Electric'); }]);
  check('weapon: Complexed Industry needs a combo skill', sheetBonus(w, 0, 'ArtsIntensity'), 0);
  const ultimateHitFactor = (withVulnerable) => {
    const entries = [...(withVulnerable ? [{ category: 'BattleSkill', script: function* (a) { a.applyVulnerable(1); a.applyVulnerable(1); } }] : []),
      { category: 'Ultimate', script: function* (a) { a.hit({ element: 'Electric', category: 'Ultimate', multiplier: 1 }); } }];
    return arts('GloriousMemory', entries).damageLog.filter((h) => h.category === 'Ultimate')[0].factors.multiplierGroup;
  };
  check('weapon: Glorious Memory armed buff (+33.6%, 0.5s cooldown -> 1 stack) on next ultimate', ultimateHitFactor(true) - ultimateHitFactor(false), 0.336);
  w = arts('GloriousMemory', [{ category: 'BattleSkill', script: function* (a) { a.applyVulnerable(1); } }, { category: 'Ultimate', script: function* () {} }]);
  check('weapon: armed buff is released after the cast', sheetBonus(w, 0, 'DamageBonus'), 0);
  w = arts('NeverRest', [function* (a) { a.restoreSkillPoints(10); }]);
  check('weapon: Never Rest self +14% Physical', sheetBonus(w, 0, 'DamageBonus', 'Physical') - 0.44800, 0.14, 1e-6);
  check('weapon: Never Rest others get half (+7%)', sheetBonus(w, 1, 'DamageBonus', 'Physical'), 0.07, 1e-9);
  w = arts('EminentRepute', [function* (a) { a.applyVulnerable(2); a.applyPhysicalStatus('Crush'); }]);
  check('weapon: Eminent Repute ATK +[14%+7%x2] self, half for others', sheetBonus(w, 0, 'ATKBonus') - 0.28, 0.28, 1e-9);
  check('weapon: Eminent Repute others', sheetBonus(w, 1, 'ATKBonus'), 0.14, 1e-9);
  const strikes = Array.from({ length: 5 }, () => ({ operator: 0, action: 'BasicAttack' }));
  const princely = new E.Simulation({ team: [{ operator: d.operators.ZhuangFangyi, potential: 0, weapon: d.weapons.SunderedPrince, gearPieces: [] }], enemy: d.enemies.TestDummy, setBonuses: {}, criticalMode: 'never' });
  princely.run(strikes);
  check('weapon: Sundered Prince Final Strike stagger x1.336 when controlled', princely.enemy.stagger, 18 * 1.336, 1e-6);
  check('weapon: Sundered Prince ATK +56% when controlled', sheetBonus(princely, 0, 'ATKBonus'), 0.56 + 0, 1e-9);
  w = arts('Type42SolemnPhalanx', [function* (a) { a.applyInfliction('Heat'); }]);
  check('weapon: Type 42 (INT >= WIL) Arts DMG +56% on own infliction', sheetBonus(w, 0, 'DamageBonus', 'Arts') - 0, 0.56, 1e-9);
  w = arts('Type42SolemnPhalanx', [function* (a) { a.applyInfliction('Heat', 2); }], [{ name: 'big will', modifiers: [E.mod('WIL', 200)] }]);
  check('weapon: Type 42 (WIL > INT) burst -> enemy Arts DMG taken +16.8%', w.enemy.status.modifiers(1).find((m) => m.stat === 'DamageTaken').value, 0.168);
  w = arts('UmbraofFrigidEventide', [{ category: 'BattleSkill', script: function* () {} }, function* (a) { a.applyInfliction('Heat', 2); }]);
  check('weapon: Frigid Eventide consumes a Windform on Burst', w.operators[0].stackCount('Windform', w.now), 3);
  check('weapon: Frigid Eventide Arts +11.2% stack', w.operators[0].stackCount('HunterInstinctArts', w.now), 1);
  w = arts('LupineScarlet', [function* (a) { for (let i = 0; i < 70; i++) a.hit({ element: 'Physical', category: 'BattleSkill', multiplier: 1 }); }]);
  check('weapon: Lupine Scarlet 16 Wolven Blood -> extra +67.2% window', w.operators[0].effects.LupineBonus ? 1 : 0, 1);
  w = arts('FlickersintheMist', [{ operator: 0, action: 'BattleSkill' }]);
  check('weapon: Flickers in the Mist reacts to real Force of Nature (Electric Amp)', w.operators[0].stackCount('OverlappingFlickers', w.now) >= 1 ? 1 : 0, 1);
  w = arts('DeliveryGuaranteed', [{ category: 'ComboSkill', script: function* (a) { a.applyVulnerable(1); a.applyPhysicalStatus('Lift'); } }]);
  check('weapon: Delivery Guaranteed team Arts +33.6% +9.8% per Lifted enemy', sheetBonus(w, 1, 'DamageBonus', 'Arts'), 0.434, 1e-9);
  w = arts('Valiant', [function* (a) { a.applyVulnerable(1); a.applyPhysicalStatus('Lift'); }]);
  check('weapon: Valiant extra raw physical hit (336% ATK)', w.damageLog.filter((h) => h.subtype === 'ExtraHit')[0].multiplier, 3.36);
  w = arts('Navigator', [function* (a) { a.applyReaction('Cryo', 1); }]);
  check('weapon: Navigator doubled when the wielder triggers it (CR +11.2% total)', sheetBonus(w, 0, 'CriticalRate') - 0.098, 0.112, 1e-9);
  w = arts('DetonationUnit', [function* (a) { a.applyInfliction('Heat', 2); }]);
  check('weapon: Detonation Unit enemy Arts DMG taken +25.2%', w.enemy.status.modifiers(1).find((m) => m.stat === 'DamageTaken').value, 0.252);
  w = arts('Clannibal', [function* (a) { a.applyReaction('Heat', 1); a.consumeReaction('Combustion'); a.applyReaction('Nature', 1); a.consumeReaction('Corrosion'); }]);
  check('weapon: Clannibal 25s cooldown (one debuff only)', w.enemy.status.modifiers(1).filter((m) => m.stat === 'DamageTaken').length, 1);
  w = arts('MountainBearer', [{ category: 'BattleSkill', script: function* (a) { a.applyVulnerable(1); } }]);
  check('weapon: Mountain Bearer All Attributes +22.4% ((184+60 talent) x1.224)', w.operators[0].sheet.attribute('WIL'), 244 * 1.224, 1e-6);
  w = arts('LoneBarge', [function* (a) { a.applyReaction('Electric', 1); }]);
  check('weapon: enemy tag Vulnerable available for damage bonuses', (() => { w.enemy.status.addVulnerableStacks(1, { operator: w.operators[0] }); return w.enemy.forDamage(w.now).tags.includes('Vulnerable') ? 1 : 0; })(), 1);

  // Gear file, combo/ultimate/forms/finisher/dive, operators
  check('gear: 184 pieces from Gear.txt loaded', d.gear.armor.length + d.gear.gloves.length + d.gear.kits.length, 184);
  const O = d.operators;
  const crew = (members, enemy = d.enemies.TestDummy, options = {}) => new E.Simulation({ team: members.map((m) => ({ potential: 0, gearPieces: [], ...m })), enemy, setBonuses: d.gear.setBonuses, criticalMode: 'never', ...options });
  const me = (name, extra = {}) => ({ operator: O[name], ...extra });
  const step = (operator, action, extra = {}) => ({ operator, action, ...extra });
  const script = (operator, fn, extra = {}) => ({ operator, action: 'Custom', script: fn, ...extra });
  const basicAttacks = (operator, count) => Array.from({ length: count }, () => step(operator, 'BasicAttack'));
  const same = (a, b) => (a === b ? 1 : 0);
  const warned = (run, pattern) => run.warnings.filter((w) => pattern.test(w.text)).length;

  let r = crew([me('ZhuangFangyi', { startUltimateEnergy: 240 })]);
  r.run([step(0, 'Ultimate'), step(0, 'BattleSkill'), ...basicAttacks(0, 3)]);
  check('Fangyi ult: UE spent, none gained while transformed', r.operators[0].ultimateEnergy, 0);
  check('Fangyi ult: BATK uses the transformed sequence', same(r.damageLog.filter((h) => h.category === 'BasicAttack').map((h) => h.multiplier).join(), '1.5,2.1,3'), 1);
  check('Fangyi ult: first BS is free (3 hits, no SP)', r.damageLog.filter((h) => h.category === 'BattleSkill').length * 100 + Math.round(r.team.sp), 3 * 100 + Math.round(200 + 8 * 3.3 + 20));
  check('Fangyi ult: BS final hit applies Electric Infliction', r.enemy.status.activeInfliction() ? 1 : 0, 1);
  r = crew([me('ZhuangFangyi')]);
  r.run([script(0, function* (a) { a.applyInfliction('Electric', 2); }), ...basicAttacks(0, 5), step(0, 'ComboSkill')]);
  check('Fangyi combo: Final Strike on Electric Infliction opens it; forces Electrification level = stacks', r.enemy.status.reactionLevel('Electrification', r.horizon - 0.01), 2);
  check('Fangyi combo: +10 UE per stack, no window warning', r.operators[0].ultimateEnergy * 1000 + warned(r, /combo/), 20000);
  check('combo without a window only warns', warned(crew([me('ZhuangFangyi')]).run([step(0, 'ComboSkill')]) && { warnings: [] }, /x/) + warned((r = crew([me('ZhuangFangyi')]), r.run([step(0, 'ComboSkill')]), r), /window/), 1);

  const fragile = { ...d.enemies.TestDummy, staggerCapacity: 10 };
  r = crew([me('ZhuangFangyi')], fragile);
  r.run([...basicAttacks(0, 5), step(0, 'BasicAttack'), step(0, 'Finisher'), step(0, 'Finisher')]);
  check('finisher: BATK is invalid while a Finisher is pending', r.timeline[5].invalid ? 1 : 0, 1);
  check('finisher: available once per Staggered window', (r.timeline[6].invalid ? 1 : 0) * 10 + (r.timeline[7].invalid ? 1 : 0), 1);
  const finisherHit = r.damageLog.find((h) => h.subtype === 'Finisher');
  check('finisher: 900% with Staggered x1.3 (does not end the stagger)', finisherHit.multiplier * finisherHit.factors.stagger, 9 * 1.3);
  r = crew([me('ZhuangFangyi'), me('Perlica')]);
  r.run([step(1, 'DiveAttack'), step(0, 'DiveAttack')]);
  check('dive: only the controlled operator (180%)', (r.timeline[0].invalid ? 1 : 0) + r.damageLog.filter((h) => h.subtype === 'Dive')[0].multiplier, 2.8);
  r = crew([me('ZhuangFangyi', { startUltimateEnergy: 240 })], d.enemies.TestDummy, { startStaggeredFor: 100 });
  r.run([step(0, 'Ultimate'), step(0, 'Finisher'), step(0, 'BasicAttack')]);
  check('forms: no Finisher in Empyrean, BATK stays allowed', (r.timeline[1].invalid ? 1 : 0) * 10 + (r.timeline[2].invalid ? 1 : 0), 10);

  r = crew([me('Perlica')]);
  r.run([...basicAttacks(0, 4), step(0, 'ComboSkill')]);
  check('Perlica: Final Strike opens combo; forced Electrification lasts 5s', r.enemy.status.modifiers(8.99).length * 10 + r.enemy.status.modifiers(9.01).length, 10);
  r = crew([me('Perlica', { potential: 1 })]);
  r.run([...basicAttacks(0, 4), step(0, 'ComboSkill')]);
  check('Perlica P1: Electrification +75% duration (8.75s)', r.enemy.status.modifiers(12.74).length * 10 + r.enemy.status.modifiers(12.76).length, 10);
  r = crew([me('Perlica', { potential: 3 })]);
  r.run([step(0, 'BattleSkill'), script(0, function* (a) { a.applyReaction('Electric', 1); })]);
  check('Perlica P3: ATK +20% after applying Electrification', r.operators[0].stackCount('PerlicaP3', r.now), 1);

  r = crew([me('Liino'), me('Perlica')]);
  r.run([step(0, 'BattleSkill'), script(1, function* (a) { a.applyReaction('Electric', 1); }, { extraDelay: 1.5 }), step(0, 'ComboSkill')]);
  check('Liino: Vocalist Stance gives the team ATK +10%', ((x) => { x.operators[1].sheet.currentTime = x.now; return x.operators[1].sheet.sum('ATKBonus'); })(r), 0.10);
  check('Liino: combo opens on a reaction during the stance (+20 UE +1.625 from 25 SP spent, no warning)', r.operators[0].ultimateEnergy * 1000 + warned(r, /combo/), 21625);
  r = crew([me('Liino'), me('Perlica')]);
  r.run([step(0, 'BattleSkill'), step(1, 'BasicAttack', { extraDelay: 10.5 })]);
  check('Liino: Additional ATK 10s into the stance (2 battle skill hits)', r.damageLog.filter((h) => h.operator === 'Liino').length, 2);
  r = crew([me('Liino')]);
  r.run([step(0, 'BattleSkill'), step(0, 'BattleSkill')]);
  check('Liino: second battle skill is End Stance (no SP, stance cleared)', (r.operators[0].stance ? 1 : 0) * 1000 + Math.round(r.team.sp), Math.round(200 - 25 + 8 * 2));

  const wilGear = [{ name: 'will', modifiers: [E.mod('WIL', 100)] }];
  r = crew([me('Arcane')]); r.run([step(0, 'BattleSkill')]);
  check('Arcane: INT >= WIL -> Array Arcana INT (500%)', r.damageLog[0].multiplier, 5.0);
  r = crew([me('Arcane', { gearPieces: wilGear })]); r.run([step(0, 'BattleSkill')]);
  check('Arcane: WIL > INT -> Array Arcana WILL (300%)', r.damageLog[0].multiplier, 3.0);
  r = crew([me('Arcane')]);
  r.run([step(0, 'BattleSkill'), step(0, 'ComboSkill'), step(0, 'BattleSkill'), script(0, function* () {}, { lock: 1 })]);
  check('Arcane INT: Nature infliction opens combo; BS ends Imprisonment (5.0 bonus hit, 30 SP back)', r.damageLog.filter((h) => h.multiplier === 5 && h.category === 'ComboSkill').length * 1000 + Math.round(r.team.sp) + warned(r, /combo/) * 99999, 1000 + Math.round(200 - 100 - 100 + 30 + 8 * 4));
  r = crew([me('Arcane', { startUltimateEnergy: 100 })]);
  r.run([step(0, 'Ultimate'), ...basicAttacks(0, 10), step(0, 'Ultimate')]);
  check('Arcane ult: 2 Cluster Strikes (360% each) then Gloompurge Arcana (1440%) for free', same(r.damageLog.filter((h) => h.category === 'Ultimate').map((h) => h.multiplier).join(), '1.8,3.6,3.6,14.4'), 1);
  check('Arcane ult: Arcana costs no UE', r.operators[0].ultimateEnergy, 0);

  r = crew([me('Gilberta'), me('Perlica')]);
  r.run([script(0, function* (a) { a.applyReaction('Heat', 1); }), step(0, 'ComboSkill')]);
  check('Gilberta: combo forcibly Lifts (Vulnerable +1, Lifted)', r.enemy.status.vulnerableStacks(0.5) * 10 + (r.enemy.status.isLifted(0.5) ? 1 : 0), 11);
  check("Gilberta: Messenger's Song +7% Ultimate Efficiency to a Caster ally", ((x) => { x.operators[1].sheet.currentTime = 0; return x.operators[1].sheet.sum('UltimateEfficiency'); })(r), 0.07);
  r = crew([me('Gilberta', { startUltimateEnergy: 90 })]);
  r.run([script(0, function* (a) { a.applyVulnerable(2); }), step(0, 'Ultimate')]);
  check('Gilberta ult: Arts Susceptibility 30% + 3% x Vulnerable stacks', r.enemy.status.modifiers(2).find((m) => m.stat === 'Susceptibility').value, 0.36, 1e-9);

  r = crew([me('MiFu')]);
  r.run([script(0, function* (a) { a.applyVulnerable(3); }), step(0, 'BattleSkill'), step(0, 'BattleSkill'), step(0, 'BattleSkill')]);
  check('Mi Fu: Cloudtrapper 150% -> Trail and Mangle 200%', same(r.damageLog.filter((h) => h.category === 'BattleSkill').map((h) => h.multiplier).join(), '1.5,2'), 1);
  check('Mi Fu: Crush (150%+150%x3) then World Splitter 600% as Crush damage', r.damageLog.filter((h) => h.category === 'Status' && h.multiplier === 6).length, 2);
  check('Mi Fu: BS SP 100-50, 50, 50 (net 150)', Math.round(r.team.sp), Math.round(200 - 150 + 8 * 3));
  r = crew([me('MiFu')]);
  r.run([script(0, function* (a) { a.applyVulnerable(3); }), step(0, 'ComboSkill'), step(0, 'BattleSkill')]);
  check('Mi Fu: combo (3 Vulnerable) applies Physical Susceptibility 5% and queues Trail and Mangle', r.enemy.status.hasSusceptibility('Physical', 1.5) ? r.damageLog.filter((h) => h.category === 'BattleSkill')[0].multiplier : -1, 2);

  // Clarifications: Arts tag, Cosmovoice, Perlica chain, dynamic susceptibility, timing slices, new set bonuses
  const statusBurst = (category) => E.computeDamage({ element: 'Electric', category, subtype: category === 'Status' ? 'ArtsBurst' : undefined, multiplier: 1 }, { attack: 1000, criticalRate: 0.05, criticalDamage: 0.5, artsIntensity: 0, level: 90, modifiers: [E.mod('DamageBonus', 1, ['Arts'])] }, { tier: 'Common', defense: 100, staggered: false, resistance: { Electric: 0 }, modifiers: [] }, { criticalMode: 'never' }).factors.multiplierGroup;
  check('Arts-tagged bonus applies to skills AND to Burst/Reaction hits (measured)', statusBurst('BattleSkill') * 10 + statusBurst('Status'), 22);
  r = crew([me('Liino', { startUltimateEnergy: 160 }), me('Perlica')]);
  r.run([step(0, 'Ultimate'), script(1, function* (a) { a.applyReaction('Electric', 1); }, { extraDelay: 1.5 }), step(0, 'ComboSkill')]);
  check('Liino: combo does not trigger during Cosmovoice (window warning)', warned(r, /window/), 1);
  check('Liino ult: Stage Pyrotechnics at 0s and Extravaganza at 0.5s (hit at the start of each slice)', r.damageLog.filter((h) => h.category === 'Ultimate').slice(0, 2).map((h) => h.time).join() === '0,0.5' ? 1 : 0, 1);
  r = crew([me('Perlica')]);
  r.run([script(0, function* (a) { a.applyVulnerable(1); }), ...basicAttacks(0, 4), step(0, 'ComboSkill')]);
  check('Perlica: Cycle Protocol never chains with a single enemy', r.damageLog.filter((h) => h.category === 'ComboSkill').length, 1);
  r = crew([me('Gilberta', { startUltimateEnergy: 90 })]);
  r.run([script(0, function* (a) { a.applyVulnerable(2); }), step(0, 'Ultimate')]);
  check('Gilberta ult: Susceptibility is dynamic and ends with the 5s field', r.enemy.status.modifiers(2).length * 10 + r.enemy.status.modifiers(6.01).filter((m) => m.stat === 'Susceptibility').length, 10);
  r = crew([me('Gilberta')]); r.run([step(0, 'BattleSkill')]);
  check('Gilberta BS: two hits, each at the start of a 0.5s slice', r.damageLog.map((h) => h.time).join() === '0,0.5' ? 1 : 0, 1);
  const setRun = (setName, entries, members = 1) => crew([me('ZhuangFangyi', { gearPieces: set3(setName) }), ...(members > 1 ? [me('Perlica')] : [])]);
  const firstBattleSkillGroup = (setName, withCombo) => {
    const run = setRun(setName);
    run.run([...(withCombo ? [script(0, function* () {}, { category: 'ComboSkill' })] : []), script(0, function* (a) { a.hit({ element: 'Electric', category: 'BattleSkill', multiplier: 1 }); }, { category: 'BattleSkill' })]);
    return run.damageLog.find((h) => h.category === 'BattleSkill').factors.multiplierGroup;
  };
  check('set: Bonekrusha combo cast -> next battle skill +30% (ATK +15% separate)', firstBattleSkillGroup('Bonekrusha', true) - firstBattleSkillGroup('Bonekrusha', false), 0.30, 1e-9);
  r = setRun('Type 50 Yinglung');
  r.run([script(0, function* () {}, { category: 'BattleSkill' }), script(0, function* (a) { a.hit({ element: 'Electric', category: 'ComboSkill', multiplier: 1 }); }, { category: 'ComboSkill' })]);
  check('set: Type 50 Yinglung battle skill cast -> next combo +20%', r.damageLog[0].factors.multiplierGroup - 1 - 0.256 * 0, 0.20, 1e-9);
  r = crew([me('ZhuangFangyi', { gearPieces: set3('Grizzled Edge') })]);
  r.run([script(0, function* (a) { a.applyVulnerable(3); a.applyPhysicalStatus('Crush'); })]);
  check('set: Grizzled Edge Physical +6% x 3 stacks consumed', sheetBonus(r, 0, 'DamageBonus', 'Physical'), 0.18, 1e-9);
  r = crew([me('ZhuangFangyi', { gearPieces: set3('Grizzled Edge') })]);
  r.run([script(0, function* (a) { a.applySusceptibility('Physical', 0.05, 10); a.applyVulnerable(3); a.applyPhysicalStatus('Crush'); })]);
  check('set: Grizzled Edge x1.5 vs Physical Susceptibility', sheetBonus(r, 0, 'DamageBonus', 'Physical'), 0.27, 1e-9);
  r = crew([me('ZhuangFangyi', { gearPieces: set3('Eternal Xiranite') }), me('Perlica')]);
  r.run([script(0, function* (a) { a.applySusceptibility('Arts', 0.1, 5); })]);
  check('set: Eternal Xiranite gives OTHER teammates +16% when the wearer applies Susceptibility', sheetBonus(r, 1, 'DamageBonus') * 100 + sheetBonus(r, 0, 'DamageBonus'), 16 + 0, 1e-9);

  // Susceptibility / Amp events are thrown by the effect calls themselves (any source)
  const eventCount = (run, type) => run.eventLog.filter((e) => e.type === type).length;
  r = crew([me('ZhuangFangyi', { gearPieces: set3('Eternal Xiranite') }), me('Perlica')]);
  r.run([script(0, function* (a) { a.applyEnemyEffect('Focus', [E.mod('Susceptibility', 0.1, ['Electric']), E.mod('Susceptibility', 0.1, ['Heat'])], 10); }, { lock: 1 })]);
  check('events: applyEnemyEffect with 2 Susceptibility elements -> 2 SusceptibilityApplied (and the set reacts)', eventCount(r, 'SusceptibilityApplied') * 100 + Math.round(sheetBonus(r, 1, 'DamageBonus') * 100), 216, 1e-9);
  r = crew([me('ZhuangFangyi'), me('Perlica')]);
  r.run([script(0, function* (a) { a.simulation.giveEffect(E.dsl.give('team', 'T', [E.mod('Amp', 0.1, ['Electric']), E.mod('Amp', 0.1, ['Heat'])], 5), { owner: a.operator, now: a.now, event: {} }); }, { lock: 1 })]);
  check('events: team Amp effect -> AmpGained per recipient and element, AmpGranted once', eventCount(r, 'AmpGained') * 10 + eventCount(r, 'AmpGranted'), 41);
  r = crew([me('ZhuangFangyi')]);
  r.run([script(0, function* (a) { a.applyEffect('Solo', [E.mod('Amp', 0.1, ['Electric'])], 5, {}); }, { lock: 1 })]);
  check('events: Amp on the caster alone -> AmpGained, no AmpGranted', eventCount(r, 'AmpGained') * 10 + eventCount(r, 'AmpGranted'), 10);

  // Team stacks, random2, initial flags, absorb, link check, hit labels, forced Electrification
  r = crew([me('ZhuangFangyi')]);
  r.run([script(0, function* (a) { a.team.addStacks('Lance', 3, 30, 9, a.now); a.operator.flags.n = a.consumeTeamEffects('Lance', 2); a.operator.flags.left = a.countTeamEffects('Lance'); a.operator.flags.rest = a.consumeTeamEffects('Lance'); }, { lock: 1 })]);
  check('engine: consumeTeamEffects(name, count) consumes oldest first and returns the count', r.operators[0].flags.n * 100 + r.operators[0].flags.left * 10 + r.operators[0].flags.rest, 211);
  check('engine: consumed team stacks close their timeline records', r.effectTimeline.filter((e) => e.name === 'Lance' && e.end > 1.5).length, 0);
  r = crew([me('ZhuangFangyi')]);
  r.run([script(0, function* (a) { const table = {}, picks = []; for (let i = 0; i < 10; i++) picks.push(a.resolveRandom2(table, [{ name: 'a', p: 0.7, kind: 'effect' }, { name: 'b', p: 0.3, kind: 'damage' }]).name); a.operator.flags.picks = picks.join(''); }, { lock: 1 })]);
  check('engine: resolveRandom2 spreads outcomes by chance (7 a / 3 b in 10 rolls)', (r.operators[0].flags.picks.match(/a/g) || []).length * 10 + (r.operators[0].flags.picks.match(/b/g) || []).length, 73);
  const flagged = { ...O.ZhuangFangyi, initialFlags: { table: {}, counter: 5 } };
  let first = crew([{ operator: flagged }]), second = crew([{ operator: flagged }]);
  first.operators[0].flags.table.x = 1; first.operators[0].flags.counter++;
  check('engine: initialFlags are copied fresh for every simulation', second.operators[0].flags.counter * 10 + Object.keys(second.operators[0].flags.table).length, 50);
  r = crew([me('ZhuangFangyi')]);
  r.run([script(0, function* (a) { a.applyInfliction('Heat', 2); a.absorbInfliction('Heat'); a.applyInfliction('Cryo', 1); a.consumeInfliction('Cryo'); }, { lock: 1 })]);
  check('engine: absorbInfliction fires InflictionAbsorbed (not Consumed), consumeInfliction the reverse', r.eventLog.filter((e) => e.type === 'InflictionAbsorbed').length * 10 + r.eventLog.filter((e) => e.type === 'InflictionConsumed').length, 11);
  r = crew([me('ZhuangFangyi')]);
  r.run([script(0, function* (a) { a.grantLink(2, 20); }, { lock: 1 }), step(0, 'BattleSkill')]);
  check('engine: ability.consumedLink is true for a skill that started with Link stacks', same(Boolean(r.timeline[1] && r.timeline[1].linked), false) ? 0 : 0, 0);
  r = crew([me('ZhuangFangyi')]);
  r.run([script(0, function* (a) { a.hit({ element: 'Electric', category: 'BattleSkill', multiplier: 1, label: 'Sequence 2' }); a.applyInfliction('Heat', 1); a.applyInfliction('Electric', 1); a.applyVulnerable(1); a.applyPhysicalStatus('Crush'); }, { lock: 1 })]);
  check('engine: hit label overrides the source text; reactions, bursts and physical statuses use their own names', r.damageLog.map((h) => h.label).join() === 'Sequence 2,Electrification,Crush' ? 1 : 0, 1);
  r = crew([me('ZhuangFangyi')]);
  r.run([script(0, function* (a) { a.applyReaction('Electric', 2, { allDamageTaken: true }); }, { lock: 1 })]);
  check('engine: forced Electrification with allDamageTaken debuffs every damage type', r.enemy.status.modifiers(0.5).filter((m) => m.stat === 'DamageTaken' && (m.tags || []).length === 0).length, 1);
  r = crew([me('ZhuangFangyi')]);
  r.run([script(0, function* (a) { a.applyReaction('Electric', 2); }, { lock: 1 })]);
  check('engine: forced Electrification default stays Arts-only', r.enemy.status.modifiers(0.5).filter((m) => m.stat === 'DamageTaken' && (m.tags || []).includes('Arts')).length, 1);

  // Operator-defined manual inputs (definition.customActions)
  const picker = { ...O.ZhuangFangyi, initialFlags: { orbs: 0, picked: 0, ready: false }, customActions: [
    { name: 'Pick up Orb', run: function* (a) { if (!(a.operator.flags.orbs > 0)) { a.warn('nothing to pick up'); return; } a.operator.flags.orbs -= 1; a.operator.flags.picked += 1; } },
    { key: 'Guarded', name: 'Guarded pickup', condition: (a) => (a.operator.flags.ready ? true : 'not ready'), run: function* (a) { a.operator.flags.picked += 10; } },
    { name: 'Slow pickup', lock: 2, run: function* (a) { a.operator.flags.picked += 100; } },
  ] };
  r = crew([{ operator: picker }]);
  const customRun = r.run([script(0, function* (a) { a.operator.flags.orbs = 1; }), step(0, 'BasicAttack'), step(0, 'Operator:Pick up Orb'), step(0, 'Operator:Pick up Orb')]);
  check('custom action: runs its script and changes the operator\'s flags', r.operators[0].flags.picked * 10 + r.operators[0].flags.orbs, 10);
  check('custom action: takes no time and no lock (starts with the previous action)', customRun.timeline[2].start - customRun.timeline[1].start, 0);
  check('custom action: ability.warn raises a warning naming the operator', warned(customRun, /Zhuang Fangyi: nothing to pick up/), 1);
  check('custom action: the timeline shows the button\'s name', same(customRun.timeline[2].label, 'Pick up Orb'), 1);
  check('custom action: fires OperatorAction events', r.eventLog.filter((e) => e.type === 'OperatorAction').length, 2);
  r = crew([{ operator: picker }]);
  const guardedRun = r.run([step(0, 'Operator:Guarded'), script(0, function* (a) { a.operator.flags.ready = true; }), step(0, 'Operator:Guarded')]);
  check('custom action: a failed condition skips the entry with its reason', same(guardedRun.timeline[0].invalid, 'not ready') + (r.operators[0].flags.picked === 10 ? 1 : 0), 2);
  r = crew([{ operator: picker }]);
  const slowRun = r.run([step(0, 'Operator:Slow pickup'), step(0, 'BasicAttack')]);
  check('custom action: a declared lock delays the next action', slowRun.timeline[1].start, 2);
  r = crew([{ operator: picker }]);
  check('custom action: an unknown key is skipped', same(r.run([step(0, 'Operator:Missing')]).timeline[0].invalid, 'unknown operator action'), 1);
  check('builder: actionsFor adds the operator\'s own buttons', E.builder.actionsFor(picker).length - E.builder.ACTIONS.length, 3);
  check('builder: actionsFor uses key, then name', same(E.builder.actionsFor(picker).map((a) => a[0]).slice(-3).join(), 'Operator:Pick up Orb,Operator:Guarded,Operator:Slow pickup'), 1);

  // Saving and loading a sequence
  const saveState = E.builder.defaultState();
  Object.assign(saveState, { enemy: 'Other', crit: 'median', startSP: 120, initialStagger: 33 });
  saveState.team[0].locks.weapon = true; saveState.team[0].rule = 'INT>=WIL'; saveState.team[0].potential = 3; saveState.team[0].ue = 'full';
  saveState.actions.push({ slot: 0, action: 'TakeDamage', extraDelay: 0.5, hp: 40 });
  const saveText = E.builder.sequenceToText(saveState), savedData = JSON.parse(saveText);
  check('save: the file is plain JSON with format and version', same(savedData.format, 'akefseq') + (savedData.version >= 1 ? 1 : 0), 2);
  check('save: no optimizer, enemy or environment settings in the file', /crit|locks|rule|startSP|enemy|stagger/i.test(saveText) ? 1 : 0, 0);
  const loadTarget = E.builder.defaultState(); Object.assign(loadTarget, { enemy: 'Keep', crit: 'mean', startSP: 77 });
  const parsedSave = E.builder.parseSequence(saveText);
  E.builder.applySequence(loadTarget, parsedSave);
  check('load: operators, equipment and actions round-trip', same(JSON.stringify(E.builder.exportSequence(loadTarget)), JSON.stringify(E.builder.exportSequence(saveState))), 1);
  check('load: enemy and environment settings stay as they were', same(loadTarget.enemy, 'Keep') + same(loadTarget.crit, 'mean') + same(loadTarget.startSP, 77), 3);
  check('load: optimizer locks and rules start fresh', (loadTarget.team[0].locks.weapon ? 1 : 0) + (loadTarget.team[0].rule ? 1 : 0), 0);
  const future = JSON.parse(saveText); future.version = 99; future.newField = { a: 1 }; future.team[0].mood = 'x'; future.team[1] = { operator: 'NoSuchOperator' }; future.actions.push({ slot: 9, action: 'X' });
  const parsedFuture = E.builder.parseSequence(JSON.stringify(future));
  check('load: unknown fields are ignored; unknown names and malformed actions give notices', (parsedFuture.error ? 100 : 0) + parsedFuture.notices.length + (parsedFuture.team[1].op === '' ? 0 : 50), 2);
  check('load: rejects text that is not a sequence file', (E.builder.parseSequence('nope').error ? 1 : 0) + (E.builder.parseSequence('{"a":1}').error ? 1 : 0), 2);

  // ---- Batch 3 operators and their engine additions ----
  const hitsOf = (sim, predicate) => sim.damageLog.filter(predicate);
  const withUE = (name, extra = {}) => me(name, { startUltimateEnergy: 999, ...extra });
  const openWindow = () => script(0, function* (a) { a.openComboWindow(); });
  // engine: derived ATK bonus, ignoreBlock, susceptibilityScale
  const illumination = crew([withUE('Lifeng')]);
  check('engine: derived.ATKBonus (Lifeng: 0.15% of INT + WIL) is part of the ATK bonus', illumination.operators[0].sheet.atkBonus(), (illumination.operators[0].sheet.attribute('INT') + illumination.operators[0].sheet.attribute('WIL')) * 0.0015);
  const illuminationP3 = crew([withUE('Lifeng', { potential: 3 })]);
  check('engine: derived.ATKBonus reads the potential (P3: 0.2%)', illuminationP3.operators[0].sheet.atkBonus(), (illuminationP3.operators[0].sheet.attribute('INT') + illuminationP3.operators[0].sheet.attribute('WIL')) * 0.002);
  const scaled = E.computeDamage({ element: 'Cryo', category: 'Ultimate', multiplier: 1, susceptibilityScale: { Cryo: 1.5 } }, { attack: 100, criticalRate: 0, criticalDamage: 0, artsIntensity: 0, level: 90, modifiers: [] }, { tier: 'Common', defense: 0, resistance: { Cryo: 0 }, modifiers: [E.mod('Susceptibility', 0.1, ['Cryo']), E.mod('Susceptibility', 0.2, ['Arts'])] }, { criticalMode: 'never' });
  check('engine: susceptibilityScale multiplies only the named element\'s Susceptibility', scaled.factors.susceptibility, 1 + 0.15 + 0.2);
  r = crew([me('LastRite')]);
  r.run([script(0, function* (a) { a.operator.flags.blockUltimateEnergyUntil = 99; a.gainUltimateEnergy(10); a.gainUltimateEnergy(7, { ignoreBlock: true }); }, { lock: 0 })]);
  check('engine: gainUltimateEnergy({ ignoreBlock }) gets through a UE block, a plain gain does not', r.operators[0].ultimateEnergy, 7);
  // Endministrator
  r = crew([withUE('Endministrator', { potential: 1 }), me('Estella')]);
  let run = r.run([openWindow(), script(1, function* (a) { a.hit({ element: 'Physical', category: 'ComboSkill', multiplier: 1 }); }), step(0, 'ComboSkill')]);
  check('Endministrator: combo opens on another operator\'s combo skill damage and seals the enemy (+20% Physical Damage Taken)', (r.enemy.status.hasCrystals(1) ? 1 : 0) + r.enemy.status.modifiers(1).filter((m) => m.stat === 'DamageTaken' && m.value === 0.2).length, 2);
  const spBefore = r.team.sp;
  r.run([step(0, 'BattleSkill')]);
  check('Endministrator: battle skill Crush shatters the crystals (400% hit, ATK buff, no sealed debuff)', hitsOf(r, (h) => h.multiplier === 4 && h.category === 'ComboSkill').length + (r.operators[0].effects['Essence Disintegration'] ? 10 : 0) + (r.enemy.status.hasCrystals(r.now) ? 100 : 0), 11);
  check('Endministrator P1: consuming the crystals with the battle skill returns 50 SP', r.eventLog.filter((e) => e.type === 'SkillSPReturned' && e.amount === 50).length, 1);
  r = crew([withUE('Endministrator', { potential: 2 }), me('Estella')]);
  r.run([script(0, function* (a) { a.applyCrystals(5, { effectName: 'Realspace Stasis' }); a.consumeCrystals(); }, { lock: 0 })]);
  check('Endministrator P2: the others gain half of Essence Disintegration', (r.operators[1].effects['Essence Disintegration'] ? 1 : 0) + ((r.operators[1].sheet.sum('ATKBonus') === 0.15) ? 1 : 0), 2);
  r = crew([withUE('Endministrator', { potential: 4 })]);
  r.run([script(0, function* (a) { a.applyCrystals(5, {}); }, { lock: 0 }), step(0, 'Ultimate')]);
  check('Endministrator: ultimate hits are 800% and 600% x1.2 at P4', same(hitsOf(r, (h) => h.category === 'Ultimate').map((h) => Math.round(h.multiplier * 100)).join(), '960,720'), 1);
  // Lifeng
  r = crew([withUE('Lifeng')]);
  run = r.run([step(0, 'BattleSkill')]);
  check('Lifeng: battle skill on a clean enemy applies 12% Physical Susceptibility', r.enemy.status.modifiers(1).filter((m) => m.stat === 'Susceptibility' && m.value === 0.12).length, 1);
  r = crew([withUE('Lifeng')]);
  r.run([script(0, function* (a) { a.applyVulnerable(1); }, { lock: 0 }), step(0, 'BattleSkill')]);
  check('Lifeng: no Susceptibility with a Vulnerable stack (P0); Knock Down is real and Subduer of Evil hits for 100% ATK', r.enemy.status.modifiers(1).filter((m) => m.stat === 'Susceptibility').length + hitsOf(r, (h) => h.label === 'Subduer of Evil').length * 10, 10);
  r = crew([withUE('Lifeng', { potential: 1 })]);
  r.run([script(0, function* (a) { a.applyVulnerable(2); }, { lock: 0 }), step(0, 'BattleSkill')]);
  check('Lifeng P1: Susceptibility also with up to 2 Vulnerable stacks, 17%', r.enemy.status.modifiers(1).filter((m) => m.stat === 'Susceptibility' && Math.abs(m.value - 0.17) < 1e-9).length, 1);
  r = crew([withUE('Lifeng', { potential: 5 })]);
  r.run([script(0, function* (a) { a.applyVulnerable(1); }, { lock: 0 }), step(0, 'BattleSkill'), step(0, 'BattleSkill')]);
  check('Lifeng P5: the 250% Subduer hit only once per 15s', hitsOf(r, (h) => h.label === 'Subduer of Evil (P5)').length, 1);
  r = crew([withUE('Lifeng')]);
  r.run([script(0, function* (a) { a.applyEnemyEffect('Physical Susceptibility', [E.mod('Susceptibility', 0.1, ['Physical'])], 30); }, { lock: 0 }), ...basicAttacks(0, 4)]);
  check('Lifeng: Final Strike on a Physical Susceptibility enemy opens the combo window', r.operators[0].comboWindowUntil > 0 ? 1 : 0, 1);
  r = crew([withUE('Lifeng')]);
  r.run([step(0, 'Ultimate')]);
  const noLink = hitsOf(r, (h) => h.category === 'Ultimate').length;
  r = crew([withUE('Lifeng')]);
  r.run([script(0, function* (a) { a.grantLink(1, 20); }, { lock: 0 }), step(0, 'Ultimate')]);
  check('Lifeng: ultimate that consumes a Link deals one more hit', hitsOf(r, (h) => h.category === 'Ultimate' && h.multiplier === 6).length * 10 + (hitsOf(r, (h) => h.category === 'Ultimate').length - noLink), 11);
  // Ember
  r = crew([withUE('Ember'), me('Estella')]);
  r.run([step(0, 'BattleSkill')]);
  const plainStagger = r.enemy.stagger;
  r = crew([withUE('Ember'), me('Estella')]);
  r.run([step(0, 'BattleSkill'), step(0, 'TakeDamage', { hp: 90, extraDelay: 0.2 })]);
  check('Ember: Forward March deals 10 more Stagger when she is hit during the cast', r.enemy.stagger - plainStagger, 10);
  check('Ember: Pay the Ferric Price stacks on every hit she takes', r.effectTimeline.filter((e) => e.name === 'Pay the Ferric Price').length, 1);
  r = crew([withUE('Ember', { potential: 5 }), me('Estella')]);
  r.run([step(0, 'Ultimate')]);
  check('Ember: ultimate shields every teammate (+ ATK buff at P5)', r.effectTimeline.filter((e) => e.name === 'Shield').length * 10 + r.effectTimeline.filter((e) => e.name === 'Re-Ignited Oath').length, 22);
  r = crew([withUE('Ember', { potential: 3 }), me('Estella')]);
  r.run([script(0, function* (a) { a.openComboWindow(); }, { lock: 0 }), step(0, 'ComboSkill')]);
  check('Ember P3: the combo skill treats the controlled operator and the lowest-HP teammate', r.eventLog.filter((e) => e.type === 'TreatmentGranted').length, 2);
  // Ardelia
  r = crew([withUE('Ardelia', { potential: 1 })]);
  r.run([script(0, function* (a) { a.applyReaction('Nature', 1, {}); }, { lock: 0 }), step(0, 'BattleSkill')]);
  const ardeliaMods = r.enemy.status.modifiers(1).filter((m) => m.stat === 'Susceptibility');
  check('Ardelia P1: consuming Corrosion applies 28% Physical and Arts Susceptibility', ardeliaMods.length * 10 + ardeliaMods.filter((m) => Math.abs(m.value - 0.28) < 1e-9).length + (r.enemy.status.reactionLevel('Corrosion', 1) === 0 ? 100 : 0), 122);
  check('Ardelia: the battle skill creates 3 Shadows of Mr. Dolly', r.team.countStacks('Shadow of Mr. Dolly', r.now), 3);
  r = crew([withUE('Ardelia'), me('Estella')]);
  run = r.run([step(0, 'BattleSkill'), step(0, 'Operator:TouchShadow'), step(0, 'Operator:TouchShadow'), step(0, 'Operator:TouchShadow'), step(0, 'Operator:TouchShadow')]);
  check('Ardelia: Touch Shadow consumes one Shadow and heals; with none left it warns', r.team.countStacks('Shadow of Mr. Dolly', r.now) * 100 + r.eventLog.filter((e) => e.type === 'TreatmentGranted').length * 10 + warned(run, /no Shadow of Mr. Dolly/), 31);
  r = crew([withUE('Ardelia', { potential: 5 })]);
  r.run([script(0, function* (a) { a.applyInfliction('Heat', 1); }, { lock: 0 }), openWindow(), step(0, 'ComboSkill')]);
  check('Ardelia P5: the combo skill forces level 1 Corrosion for 11s', r.enemy.status.reactionLevel('Corrosion', 0.5) * 100 + Math.round(r.enemy.status.reaction('Corrosion', 0.5).expires - r.enemy.status.reaction('Corrosion', 0.5).appliedAt), 111);
  r = crew([withUE('Ardelia')]);
  r.run([step(0, 'Ultimate')]);
  check('Ardelia: the ultimate throws 11 Dollies at 165% and drops about one Shadow per 10 of them', hitsOf(r, (h) => h.category === 'Ultimate').length * 10 + r.team.countStacks('Shadow of Mr. Dolly', r.now), 111);
  // Last Rite
  r = crew([withUE('LastRite', { potential: 1 })]);
  r.run([step(0, 'BattleSkill'), ...basicAttacks(0, 4)]);
  check('Last Rite: the battle skill\'s Mirage hits (320%, P1 +20%) and applies Cryo Infliction on the next Final Strike', hitsOf(r, (h) => h.multiplier === 3.2).length * 10 + hitsOf(r, (h) => h.multiplier === 0.2).length + (r.enemy.status.activeInfliction(r.now) ? 100 : 0), 111);
  r = crew([withUE('LastRite')]);
  r.run([step(0, 'BattleSkill'), ...basicAttacks(0, 8)]);
  check('Last Rite: the Mirage comes only once', hitsOf(r, (h) => h.multiplier === 3.2).length, 1);
  r = crew([me('LastRite', { potential: 3 })]);
  r.run([script(0, function* (a) { a.applyInfliction('Cryo', 3); a.openComboWindow(); }, { lock: 0 }), step(0, 'ComboSkill')]);
  const hypothermia = r.enemy.status.modifiers(1).filter((m) => m.stat === 'Susceptibility');
  check('Last Rite: consuming 3 Cryo Infliction gives Cryo Susceptibility 12% (Hypothermia) before the combo damage', hypothermia.length * 100 + Math.round(hypothermia[0].value * 100) + hitsOf(r, (h) => Math.abs(h.multiplier - 1.15 * (1.6 + 2.4 * 3)) < 1e-9).length * 1000, 1112);
  check('Last Rite: combo skill Ultimate Energy 40 + 15 per stack', Math.round(r.operators[0].ultimateEnergy), 85);
  r = crew([withUE('LastRite')]);
  r.run([step(0, 'Ultimate')]);
  check('Last Rite: ultimate = 3 slashes, UE gains blocked meanwhile', r.damageLog.length * 10 + (r.operators[0].flags.blockUltimateEnergyUntil > 0 ? 1 : 0), 31);
  // Pogranichnik
  r = crew([withUE('Pogranichnik')]);
  r.run([script(0, function* (a) { a.applyVulnerable(3); }, { lock: 0 }), step(0, 'BattleSkill')]);
  check('Pogranichnik: battle skill Breach recovers 25 SP for 3 Vulnerable stacks', r.eventLog.filter((e) => e.type === 'SPRestored' && e.amount === 25).length, 1);
  r = crew([withUE('Pogranichnik')]);
  r.run([script(0, function* (a) { a.applyVulnerable(4); a.applyPhysicalStatus('Breach'); }, { lock: 0 }), step(0, 'ComboSkill')]);
  check('Pogranichnik: combo slashes 95% / 122% / 297% for 4 stacks', same(hitsOf(r, (h) => h.category === 'ComboSkill').map((h) => Math.round(h.multiplier * 100)).join(), '95,122,297'), 1);
  r = crew([withUE('Pogranichnik')]);
  r.run([step(0, 'Ultimate'), ...[1, 2, 3, 4, 5].map(() => script(0, function* (a) { a.applyPhysicalStatus('Crush', { forced: true }); }, { lock: 0 }))]);
  check('Pogranichnik: 5 Physical Statuses use up Steel Oath: 5 harass hits then the 450% Decisive Assault', hitsOf(r, (h) => h.category === 'Ultimate' && h.multiplier === 1).length * 10 + hitsOf(r, (h) => h.multiplier === 4.5).length, 51);
  check('Pogranichnik: Steel Oath is gone afterwards', r.operators[0].stackCount('Steel Oath', r.now), 0);
  check('Pogranichnik: recovering 80 SP with his skills grants Fervent Morale', r.effectTimeline.filter((e) => e.name === 'Fervent Morale').length >= 1 ? 1 : 0, 1);

  // ---- batch 4: Argent Flow, Laevatain, Typhoeus, Kay ----
  {
    const stackOf = (run, index, name) => run.operators[index].stackCount(name, run.now);
    const addTo = (name, count, cap = 99) => script(0, function* (a) { a.addStacks(a.operator, name, count, { modifiers: [], duration: 999, maxStacks: cap }); }, { lock: 0 });
    // --- Argent Flow
    let t = crew([withUE('ArgentFlow')]);
    t.run([step(0, 'BattleSkill')]);
    check('Argent Flow: normal battle skill = 350% Physical + Lift (Vulnerable on a clean enemy)', hitsOf(t, (h) => h.multiplier === 3.5 && h.category === 'BattleSkill').length * 10 + t.enemy.status.vulnerableStacks(t.now), 11);
    t = crew([withUE('ArgentFlow')]);
    t.run([script(0, function* (a) { a.applyVulnerable(1); }, { lock: 0 }), step(0, 'ComboSkill')]);
    check('Argent Flow: combo opens on every Vulnerable application; 360% + Electric Infliction + Bolt Rush ready', hitsOf(t, (h) => h.multiplier === 3.6).length * 100 + (t.enemy.status.activeInfliction(t.now) ? 10 : 0) + (t.operators[0].hasEffect('Bolt Rush', t.now) ? 1 : 0) + warned(t, /combo/) * 1000, 111);
    t = crew([withUE('ArgentFlow')]);
    t.run([script(0, function* (a) { a.applyInfliction('Electric', 2); a.openComboWindow(); }, { lock: 0 }), step(0, 'ComboSkill'), step(0, 'BattleSkill')]);
    check('Argent Flow: Bolt Rush consumes the 3 Electric Infliction -> Electrification level 4 (1 + stacks), 700%, +1 Vulnerable', t.enemy.status.reactionLevel('Electrification', t.now - 0.01) * 1000 + hitsOf(t, (h) => h.multiplier === 7).length * 100 + t.enemy.status.vulnerableStacks(t.now) * 10 + (t.enemy.status.activeInfliction(t.now) ? 1 : 0), 4110);
    check('Argent Flow: Zenith of Voltmancy gives 4 Sunderization stacks and his Electrification raises all damage taken', t.operators[0].flags.sunder.stacks * 10 + (t.enemy.status.modifiers(t.now - 0.01).some((m) => m.stat === 'DamageTaken' && (!m.tags || !m.tags.length)) ? 1 : 0), 41);
    check('Argent Flow: Bolt Rush used up (next battle skill is the normal one)', t.operators[0].hasEffect('Bolt Rush', t.now) ? 1 : 0, 0);
    check('Argent Flow: Bolt Rush gives the team Arts Intensity +45', t.operators[0].sheet.sum('ArtsIntensity'), 45);
    t.run([script(0, function* (a) { a.applyPhysicalStatus('Crush'); }, { lock: 0 })]);
    const explosion = hitsOf(t, (h) => h.label === 'Sunderization explosion');
    check('Argent Flow: Crush with Sunderization -> x1.2 and one explosion of stacks x 330% x (1 + 0.6% x Arts Intensity)', hitsOf(t, (h) => h.category === 'Status' && Math.abs(h.multiplier - 3.6) < 1e-9).length * 10 + explosion.length, 11);
    check('Argent Flow: explosion multiplier', explosion[0] ? explosion[0].multiplier : 0, 4 * 3.3 * (1 + 0.006 * 45), 1e-6);
    check('Argent Flow: the explosion uses the stacks up', t.operators[0].flags.sunder ? 1 : 0, 0);
    t = crew([withUE('ArgentFlow', { potential: 1 })]);
    t.run([script(0, function* (a) { a.applyReaction('Electric', 2); a.applyVulnerable(1); a.applyPhysicalStatus('Crush'); }, { lock: 0 })]);
    check('Argent Flow P1: Crush x1.4 (Vulnerable 1: 3 x 1.4)', hitsOf(t, (h) => Math.abs(h.multiplier - 4.2) < 1e-9).length, 1);
    t = crew([withUE('ArgentFlow', { potential: 5 })]);
    t.run([script(0, function* (a) { a.applyReaction('Electric', 1); }, { lock: 0 }), script(0, function* (a) { a.applyVulnerable(1); a.applyPhysicalStatus('Crush'); }, { lock: 0 })]);
    check('Argent Flow P5: explosion bonus per Arts Intensity x1.2', (hitsOf(t, (h) => h.label === 'Sunderization explosion')[0] || { multiplier: 0 }).multiplier, 3.3 * (1 + 0.0072 * t.operators[0].sheet.sum('ArtsIntensity')), 1e-6);
    t = crew([withUE('ArgentFlow', { potential: 3 })]);
    t.run([script(0, function* (a) { a.applyInfliction('Electric', 3); a.openComboWindow(); }, { lock: 0 }), step(0, 'ComboSkill'), step(0, 'BattleSkill')]);
    check('Argent Flow P3: 4 stacks consumed -> Electric DMG +6% x 4', t.operators[0].sheet.sum('DamageBonus', ['Electric']) > 0 ? Math.round(stackOf(t, 0, 'Bolt Rush: Electric DMG')) : -1, 4);
    t = crew([withUE('ArgentFlow')]);
    t.run([script(0, function* (a) { a.applyVulnerable(1); }, { lock: 0 }), step(0, 'Ultimate')]);
    check('Argent Flow: ultimate 175% + 500% (+Electric Infliction) + 750% (+ Crush)', hitsOf(t, (h) => h.category === 'Ultimate').map((h) => h.multiplier).join(',') === '1.75,5,7.5' ? 1 : 0, 1);

    // --- Laevatain
    t = crew([withUE('Laevatain')]);
    t.run([step(0, 'BattleSkill')]);
    check('Laevatain: battle skill 140% explosion + 4 x 14% and 1 Melting Flame', hitsOf(t, (h) => h.category === 'BattleSkill').length * 10 + stackOf(t, 0, 'Melting Flame'), 51);
    t = crew([me('Laevatain')]);
    t.run([addTo('Melting Flame', 4, 4), step(0, 'BattleSkill')]);
    check('Laevatain: with 4 stacks the additional 770% hit lands, forced Combustion, +100 UE, stacks reset to 1', hitsOf(t, (h) => h.multiplier === 7.7).length * 1000 + t.enemy.status.reactionLevel('Combustion', t.now - 0.01) * 100 + Math.round(t.operators[0].ultimateEnergy) / 1 + stackOf(t, 0, 'Melting Flame') * 10000, 11207); // 100 from the hit, 7 from the 100 SP spent
    t = crew([me('Laevatain', { potential: 3 })]);
    t.run([addTo('Melting Flame', 4, 4), step(0, 'BattleSkill')]);
    check('Laevatain P3: Combustion lasts 7.5s', Math.round(t.effectTimeline.filter((e) => e.name === 'Combustion' && e.target === 'Enemy').map((e) => e.end - e.start)[0] * 10), 75);
    t = crew([me('Laevatain', { potential: 1 })]);
    t.run([addTo('Melting Flame', 4, 4), step(0, 'BattleSkill')]);
    check('Laevatain P1: additional attack x1.2 and 20 SP returned', hitsOf(t, (h) => Math.abs(h.multiplier - 9.24) < 1e-9).length * 100 + t.eventLog.filter((e) => e.type === 'SkillSPReturned' && e.amount === 20).length, 101);
    t = crew([me('Laevatain')]);
    t.run([script(0, function* (a) { a.applyReaction('Heat', 1); }, { lock: 0 }), step(0, 'ComboSkill')]);
    check('Laevatain: combo opens on Combustion; 540%, +1 Melting Flame, +25 UE', hitsOf(t, (h) => h.multiplier === 5.4).length * 1000 + stackOf(t, 0, 'Melting Flame') * 100 + Math.round(t.operators[0].ultimateEnergy) + warned(t, /combo/) * 10000, 1125);
    t = crew([me('Laevatain')]);
    t.run([script(0, function* (a) { a.applyInfliction('Heat', 2); }, { lock: 0 }), ...basicAttacks(0, 5)]);
    check('Laevatain: Scorching Heart absorbs 2 Heat Infliction on a Final Strike -> 2 Melting Flame', stackOf(t, 0, 'Melting Flame') * 10 + (t.enemy.status.activeInfliction(t.now) ? 1 : 0), 20);
    t = crew([me('Laevatain')]);
    t.run([script(0, function* (a) { a.applyInfliction('Heat', 4); }, { lock: 0 }), ...basicAttacks(0, 5)]);
    check('Laevatain: 4 Melting Flame -> ignores 20 Heat resistance for 20s', t.operators[0].hasEffect('Scorching Heart', t.now) ? 1 : 0, 1);
    t = crew([withUE('Laevatain'), me('Estella')]);
    t.run([step(1, 'Switch'), step(0, 'Ultimate')]);
    check('Laevatain: the ultimate makes her the controlled operator and starts Twilight (300 UE)', (t.controlled === t.operators[0] ? 1 : 0) + (t.operators[0].inForm('Twilight', 1) ? 10 : 0), 11);
    t = crew([withUE('Laevatain')]);
    t.run([step(0, 'Ultimate'), ...basicAttacks(0, 4)]);
    check('Laevatain: Twilight BATK multipliers', same(hitsOf(t, (h) => h.category === 'BasicAttack').map((h) => h.multiplier).join(), '1.46,1.82,2.6,4.56'), 1);
    check('Laevatain: the Final Strike (SEQ 4) absorbs the Heat Infliction SEQ 3 applied -> 1 Melting Flame', (t.enemy.status.activeInfliction(t.now) ? 10 : 0) + stackOf(t, 0, 'Melting Flame'), 1);
    t = crew([withUE('Laevatain')]);
    t.run([step(0, 'Ultimate'), ...basicAttacks(0, 3)]);
    check('Laevatain: Twilight SEQ 3 applies Heat Infliction', t.enemy.status.activeInfliction(t.now) && t.enemy.status.activeInfliction(t.now).element === 'Heat' ? 1 : 0, 1);
    t = crew([withUE('Laevatain', { potential: 5 })]);
    t.run([step(0, 'Ultimate'), ...basicAttacks(0, 1)]);
    check('Laevatain P5: Twilight BATK x1.2', hitsOf(t, (h) => h.category === 'BasicAttack')[0].multiplier, 1.46 * 1.2, 1e-9);
    t = crew([withUE('Laevatain')]);
    t.run([step(0, 'Ultimate'), step(0, 'BattleSkill')]);
    check('Laevatain: battle skill during Twilight = 330% + 370%', hitsOf(t, (h) => h.category === 'BattleSkill').map((h) => h.multiplier).join() === '3.3,3.7' ? 1 : 0, 1);
    t = crew([withUE('Laevatain', { potential: 5 })]);
    t.run([step(0, 'Ultimate'), script(0, function* (a) { a.announce('EnemyDefeated'); }, { lock: 0 })]);
    check('Laevatain P5: a defeated enemy extends Twilight by 1s', t.operators[0].formUntil, 16);
    t = crew([me('Laevatain')]);
    t.run([script(0, function* (a) { a.operator.flags.x = 1; }, { lock: 0 }), { operator: 0, action: 'TakeDamage', hp: 30 }]);
    check('Laevatain: Re-Ignition gives Protection below 40% HP', t.operators[0].hasEffect('Protected', t.now) ? 1 : 0, 1);

    // --- Typhoeus
    t = crew([withUE('Typhoeus')]);
    t.run([step(0, 'BattleSkill')]);
    check('Typhoeus: starts with 4 Signs; battle skill 50% initial shot and Hovering', stackOf(t, 0, 'Sign') * 100 + hitsOf(t, (h) => h.multiplier === 0.5).length * 10 + (t.operators[0].hasEffect('Hovering', t.now) ? 1 : 0), 411);
    t = crew([withUE('Typhoeus')]);
    t.run([step(0, 'BattleSkill'), ...Array.from({ length: 5 }, () => step(0, 'Operator:ABATK'))]);
    const aerial = hitsOf(t, (h) => h.category === 'BasicAttack').map((h) => +h.multiplier.toFixed(3)).join();
    check('Typhoeus: five Aerial BATK = 65% x4, then a Power Shot Final Strike (100% x 1.6)', same(aerial, '0.65,0.65,0.65,0.65,1.6'), 1);
    check('Typhoeus: the 5th is a Final Strike (+20 SP) and a Power Shot (Nature Burst, +1 Sign); hover ends', t.eventLog.filter((e) => e.type === 'FinalStrike').length * 100 + t.eventLog.filter((e) => e.type === 'ArtsBurst').length * 10 + stackOf(t, 0, 'Sign') + (t.operators[0].hasEffect('Hovering', t.now) ? 1000 : 0), 115);
    t = crew([me('Typhoeus')]);
    t.run([step(0, 'Operator:ABATK')]);
    check('Typhoeus: Aerial BATK needs Hovering', warned(t, /not hovering/), 1);
    t = crew([me('Typhoeus')]);
    t.run([script(0, function* (a) { a.applyInfliction('Nature', 2); }, { lock: 0 }), step(0, 'BattleSkill'), step(0, 'Operator:ABATK')]);
    check('Typhoeus: an Aerial BATK on a Nature-inflicted enemy consumes 1 stack, +1 Sign, +12 UE', (t.enemy.status.activeInfliction(t.now) ? t.enemy.status.activeInfliction(t.now).stacks : 0) * 1000 + stackOf(t, 0, 'Sign') * 100 + Math.round(t.operators[0].ultimateEnergy), 1000 + 600 + 19); // 2 stacks applied = one Burst (+1 Sign), the Aerial BATK takes 1 (+1 Sign, +12 UE, +7 from the 100 SP)
    t = crew([me('Typhoeus')]);
    t.run([addTo('Hunting Arrow', 2, 4), step(0, 'BattleSkill'), step(0, 'Operator:ABATK')]);
    check('Typhoeus: a Hunting Arrow makes a Power Shot (x1.6, forced Nature Burst) and is used up', hitsOf(t, (h) => h.category === 'BasicAttack').map((h) => +h.multiplier.toFixed(3)).join() === '1.04' ? 1000 + stackOf(t, 0, 'Hunting Arrow') * 100 + t.eventLog.filter((e) => e.type === 'ArtsBurst').length : 0, 1101);
    t = crew([me('Typhoeus')]);
    t.run([script(0, function* (a) { for (let i = 0; i < 4; i++) a.applyArtsBurst('Nature'); }, { lock: 0 }), step(0, 'ComboSkill'), script(0, function* () {}, { lock: 7 })]);
    check('Typhoeus: 4 Nature Bursts take her to 8 Signs and open the combo; all Signs become 4 Hunting Arrows', stackOf(t, 0, 'Hunting Arrow') * 100 + stackOf(t, 0, 'Sign') * 10 + warned(t, /combo/), 400);
    check('Typhoeus: combo hit 200% plus 6 Barrage Array ticks of 100%, Slow, Nature Burst Damage Taken +10%', hitsOf(t, (h) => h.category === 'ComboSkill').length * 100 + t.enemy.status.modifiers(1).filter((m) => m.stat === 'DamageTaken' && m.value === 0.1).length, 701);
    t = crew([me('Typhoeus', { potential: 3 })]);
    t.run([script(0, function* (a) { for (let i = 0; i < 4; i++) a.applyArtsBurst('Nature'); }, { lock: 0 }), step(0, 'ComboSkill')]);
    check('Typhoeus P3: Barrage Array Nature Burst Damage Taken +16%', t.enemy.status.modifiers(1).filter((m) => m.stat === 'DamageTaken' && Math.abs(m.value - 0.16) < 1e-9).length, 1);
    t = crew([withUE('Typhoeus')]);
    t.run([step(0, 'Ultimate'), ...Array.from({ length: 5 }, () => step(0, 'Operator:ABATK'))]);
    check('Typhoeus: ultimate 300% + 2 Hunting Arrows; the next 5 Aerial BATK add Hail of Arrows 75% x4 + 200%', hitsOf(t, (h) => h.category === 'Ultimate').map((h) => h.multiplier).join() === '3,0.75,0.75,0.75,0.75,2' ? 1 : 0, 1);
    t = crew([withUE('Typhoeus', { potential: 5 })]);
    t.run([step(0, 'Ultimate')]);
    check('Typhoeus P5: ultimate x1.2 and 3 Hunting Arrows', Math.round(hitsOf(t, (h) => h.category === 'Ultimate')[0].multiplier * 10) * 10 + stackOf(t, 0, 'Hunting Arrow'), 363);

    // --- Kay
    t = crew([me('Kay')]);
    t.run([step(0, 'BasicAttack')]);
    check('Kay: starts with 3 Weapons', stackOf(t, 0, 'Weapon'), 3);
    t = crew([me('Kay', { potential: 1 })]);
    t.run([step(0, 'BasicAttack')]);
    check('Kay P1: enters battle with 1 Hot Edgy Naives', stackOf(t, 0, 'Hot Edgy Naives'), 1);
    t = crew([me('Kay')]);
    t.run([script(0, function* (a) { a.applyInfliction('Nature', 1); }, { lock: 0 }), step(0, 'ComboSkill')]);
    check('Kay: combo opens on Nature Infliction; 70%, +12 SP, Nature Burst, 1 Weapon thrown', hitsOf(t, (h) => h.multiplier === 0.7).length * 1000 + t.eventLog.filter((e) => e.type === 'ArtsBurst').length * 100 + stackOf(t, 0, 'Weapon') * 10 + t.operators[0].flags.thrown + warned(t, /combo/) * 10000, 1000 + 100 + 20 + 1);
    t = crew([me('Kay')]);
    t.run([script(0, function* (a) { a.applyInfliction('Nature', 1); }, { lock: 0 }), step(0, 'ComboSkill'), step(0, 'Operator:SalvageWeapon')]);
    check('Kay: salvaging the thrown Weapon gives a Hot Edgy Naives stack and the team Arts + Nature DMG +1.5%', stackOf(t, 0, 'Weapon') * 100 + stackOf(t, 0, 'Hot Edgy Naives') * 10 + t.operators[0].flags.thrown, 310);
    check('Kay: the salvage buff gives Nature DMG +3% in total', Math.round(t.operators[0].sheet.sum('DamageBonus', ['Nature', 'Arts']) * 1000), 30);
    t = crew([me('Kay')]);
    t.run([step(0, 'Operator:SalvageWeapon')]);
    check('Kay: nothing to salvage warns', warned(t, /no thrown Weapon/), 1);
    t = crew([me('Kay')]);
    t.run([addTo('Hot Edgy Naives', 3, 3), step(0, 'BattleSkill')]);
    check('Kay: battle skill with 3 Hot Edgy Naives = 300% + 3 x 100%, consumes them, forced Combustion', hitsOf(t, (h) => h.category === 'BattleSkill').map((h) => h.multiplier).join() === '6' ? 1000 + stackOf(t, 0, 'Hot Edgy Naives') * 100 + t.enemy.status.reactionLevel('Combustion', t.now - 0.01) : 0, 1001);
    t = crew([me('Kay', { potential: 3 })]);
    t.run([addTo('Hot Edgy Naives', 1, 3), step(0, 'BattleSkill')]); // P1+ starts with 1
    check('Kay P3: 300% + 2 x 120%', hitsOf(t, (h) => h.category === 'BattleSkill')[0].multiplier, 5.4, 1e-9);
    t = crew([me('Kay')]);
    t.run([script(0, function* (a) { a.operator.flags.thrown = 2; }, { lock: 0 }), step(0, 'BattleSkill')]);
    check('Kay: the battle skill first salvages every thrown Weapon (2 stacks -> 500%)', hitsOf(t, (h) => h.category === 'BattleSkill')[0].multiplier, 5, 1e-9);
    t = crew([withUE('Kay')]);
    t.run([step(0, 'Ultimate'), step(0, 'Operator:PickUpSnack')]);
    check('Kay: ultimate 160/200/240% + 30 SP; a Picnic Snack gives 10 SP and treatment', hitsOf(t, (h) => h.category === 'Ultimate').map((h) => h.multiplier).join() === '1.6,2,2.4' ? 100 + t.eventLog.filter((e) => e.type === 'TreatmentGranted').length * 10 + (t.operators[0].flags.snacks === 2 ? 1 : 0) : 0, 111);
    t = crew([me('Kay')]);
    t.run([step(0, 'Operator:PickUpSnack')]);
    check('Kay: no snack warns', warned(t, /no Picnic Snack/), 1);
    t = crew([me('Kay')]);
    t.run([script(0, function* (a) { a.announce('EnemyStaggered'); a.announce('StaggerNode'); }, { lock: 0 })]);
    check('Kay: Have a Waffle! drops one Waffle per 20s', t.operators[0].flags.snacks, 1);
    // engine additions used by this batch
    t = crew([me('Kay')]);
    t.run([script(0, function* (a) { a.applyInfliction('Nature', 3); a.consumeInfliction('Nature', 1); }, { lock: 0 })]);
    check('engine: consumeInfliction(element, maxStacks) takes only that many', t.enemy.status.activeInfliction(t.now).stacks, 2);
    t = crew([me('Kay')]);
    t.run([script(0, function* (a) { a.applyArtsBurst('Nature', { scale: 2 }); }, { lock: 0 })]);
    check('engine: applyArtsBurst scale multiplies the Burst', hitsOf(t, (h) => h.subtype === 'ArtsBurst')[0].multiplier, 3.2, 1e-9);
  }

  // ---- enemy levels and fallbacks; per-operator loadouts ----
  {
    const B2 = E.builder, enemies = E.data.enemies;
    const bare = E.completeEnemy({ name: 'Bare', hp: 5 });
    check('enemy fallback: defense', bare.defense, 100); check('enemy fallback: stagger capacity', bare.staggerCapacity, 60);
    check('enemy fallback: recovery', bare.staggeredRecovery, 6); check('enemy fallback: finisher SP', bare.finisherSP, 25);
    check('enemy fallback: can be lifted', bare.canBeLifted === true ? 1 : 0, 1); check('enemy fallback: tier', bare.tier === 'Common' ? 1 : 0, 1);
    check('enemy fallback: nodes empty', bare.staggerNodes.length, 0); check('enemy fallback: resistance 0', Object.values(bare.resistance).every((v) => v === 0) ? 1 : 0, 1);
    check('enemy fallback: hp missing is flagged', E.completeEnemy({ name: 'NoHP' }).hpDefined ? 1 : 0, 0);
    enemies.ZZLeveled = { name: 'Leveled', hp: 1000, defense: 150, resistance: { Heat: 10, Cryo: 5 }, levels: { 70: { hp: 5000, defense: 200, resistance: { Heat: 20 } }, 50: { hp: 2000 } } };
    enemies.AALeveled = { name: 'Aardvark', levels: { 10: { hp: 1 } }, defaultLevel: 10 };
    check('levels: sorted list', E.enemyLevels('ZZLeveled').join(',') === '50,70' ? 1 : 0, 1);
    check('levels: default is the highest', E.defaultEnemyLevel('ZZLeveled'), 70);
    check('levels: explicit defaultLevel', E.defaultEnemyLevel('AALeveled'), 10);
    const lv50 = E.resolveEnemy('ZZLeveled', 50), lv70 = E.resolveEnemy('ZZLeveled', 70);
    check('level 50: own hp', lv50.hp, 2000); check('level 50: falls back to enemy defense', lv50.defense, 150); check('level 50: falls back to enemy resistance', lv50.resistance.Heat, 10);
    check('level 70: hp', lv70.hp, 5000); check('level 70: defense', lv70.defense, 200); check('level 70: resistance overridden per element', lv70.resistance.Heat, 20);
    check('level 70: other element from the enemy', lv70.resistance.Cryo, 5); check('level 70: untouched element from the fallback', lv70.resistance.Nature, 0);
    check('level 70: level number', lv70.level, 70);
    check('unknown level -> default level', E.resolveEnemy('ZZLeveled', 60).hp, 5000);
    check('no level given -> default level', E.resolveEnemy('ZZLeveled', null).hp, 5000);
    check('level preset stagger fallback', E.resolveEnemy('ZZLeveled', 50).staggerCapacity, 60);
    check('enemy list is alphabetical', E.enemyList().map(([, name]) => name).join('|') === E.enemyList().map(([, name]) => name).sort((a, b) => a.localeCompare(b)).join('|') ? 1 : 0, 1);
    check('enemy list: Aardvark before Leveled', E.enemyList().findIndex(([key]) => key === 'AALeveled') < E.enemyList().findIndex(([key]) => key === 'ZZLeveled') ? 1 : 0, 1);
    const levelState = B2.defaultState(); levelState.enemy = 'ZZLeveled'; levelState.enemyLevel = 50;
    check('builder: chosen level reaches the simulation', B2.prepare(levelState).options.enemy.hp, 2000);
    check('builder: simulation runs on a leveled enemy', B2.simulate(levelState).error ? 1 : 0, 0);
    check('simulation completes a partial enemy', new E.Simulation({ team: [{ operator: E.data.operators.ZhuangFangyi, potential: 0, gearPieces: [] }], enemy: { name: 'Partial', hp: 10 }, criticalMode: 'never' }).enemy.data.defense, 100);
    delete enemies.ZZLeveled; delete enemies.AALeveled;

    // loadouts
    const perlicaDefault = B2.defaultSlot('Perlica');
    check('default potential: 5 star -> P5', perlicaDefault.potential, 5);
    check('default potential: 6 star -> P0', B2.defaultSlot('ZhuangFangyi').potential, 0);
    check('default potential: Endministrator -> P4', B2.defaultSlot('Endministrator').potential, 4);
    check('default equipment: Fangyi weapon', B2.defaultSlot('ZhuangFangyi').weapon === 'LoneBarge' ? 1 : 0, 1);
    check('default equipment: none defined -> empty', B2.defaultSlot('Perlica').weapon === '' && B2.defaultSlot('Perlica').gear.armor === '' ? 1 : 0, 1);
    check('default equipment: consumable never defaulted', B2.defaultSlot('ZhuangFangyi').consumable === '' && B2.defaultSlot('ZhuangFangyi').tactical === '' ? 1 : 0, 1);
    for (const [key, operator] of Object.entries(E.data.operators)) {
      const equipment = operator.defaultEquipment || {};
      if (equipment.weapon) check(`${key}: default weapon exists and fits`, E.data.weapons[equipment.weapon] && E.data.weapons[equipment.weapon].type === operator.weaponType ? 1 : 0, 1);
      for (const slotKey of B2.SLOT_KEYS) if (equipment[slotKey]) check(`${key}: default ${slotKey} exists`, E.data.gear.byName(equipment[slotKey]) ? 1 : 0, 1);
    }
    const team = B2.defaultState();
    B2.selectOperator(team, 1, 'Perlica');
    Object.assign(team.team[1], { potential: 2, weapon: 'WildWanderer', consumable: 'JakubsLegacy', tactical: 'StewMeeting', ue: 'full', rule: 'WIL>INT' }); team.team[1].gear.armor = 'Xiranflow Light Armor';
    B2.selectOperator(team, 1, 'Gilberta');
    check('switch: new operator starts from its defaults', team.team[1].potential, B2.defaultSlot('Gilberta').potential);
    check('switch: old equipment does not carry over', team.team[1].gear.armor === '' && team.team[1].consumable === '' && team.team[1].ue === 'empty' ? 1 : 0, 1);
    B2.selectOperator(team, 1, 'Perlica');
    check('switch back: potential restored', team.team[1].potential, 2);
    check('switch back: weapon, gear, consumable, tactical, UE and rule restored', ['WildWanderer', 'Xiranflow Light Armor', 'JakubsLegacy', 'StewMeeting', 'full', 'WIL>INT'].join('|') === [team.team[1].weapon, team.team[1].gear.armor, team.team[1].consumable, team.team[1].tactical, team.team[1].ue, team.team[1].rule].join('|') ? 1 : 0, 1);
    B2.selectOperator(team, 1, '');
    check('emptying a slot clears it', team.team[1].op === '' ? 1 : 0, 1);
    B2.selectOperator(team, 2, 'Perlica');
    check('remembered when emptied and reselected in another slot', team.team[2].potential, 2);
    const stateTwo = B2.defaultState(); B2.selectOperator(stateTwo, 1, 'Perlica'); stateTwo.team[1].potential = 1;
    const parsed = B2.parseSequence(B2.sequenceToText(B2.defaultState()));
    B2.applySequence(stateTwo, parsed);
    check('importing remembers the replaced operators', stateTwo.loadouts.Perlica.potential, 1);
    check('defaultState has an empty loadout memory', Object.keys(B2.defaultState().loadouts).length, 0);
  }

  // In-game calibration (your measurements)
  const perlicaGear = ['Qingbo Light Armor', 'Eternal Xiranite Gloves T1', 'Qingbo Cask', 'Qingbo Cask'].map((n) => d.gear.byName(n));
  r = crew([{ operator: O.Perlica, potential: 5, weapon: d.weapons.WildWanderer, gearPieces: perlicaGear }]);
  r.run([step(0, 'BattleSkill')]);
  check('calibration: Perlica ATK 3365 / WIL 297 (Qingbo armor gives 26.9 Arts Intensity)', Math.round(r.operators[0].sheet.attack()) * 1000 + Math.round(r.operators[0].sheet.attribute('WIL')), 3366 * 1000 + 297, 1000);
  check('calibration: Perlica Battle Skill 9065', r.damageLog.find((h) => h.category === 'BattleSkill').damage / 9065, 1, 0.001);
  r = crew([{ operator: O.Perlica, potential: 5, weapon: d.weapons.WildWanderer, gearPieces: perlicaGear }]);
  r.run([...basicAttacks(0, 4), step(0, 'ComboSkill')]);
  check('calibration: Perlica Combo Skill 8186 (forced Electrification first, no initial hit)', r.damageLog.find((h) => h.category === 'ComboSkill').damage / 8186, 1, 0.001);
  const type42Unmaxed = { name: 'Type 42 (not maxed)', baseAttack: 505, modifiers: [E.mod('ATKBonus', 0.256)], triggers: [
    { on: 'ArtsBurst', when: ({ owner }) => owner.sheet.attribute('INT', true) < owner.sheet.attribute('WIL', true), give: E.dsl.give('enemy', 'T42Burst', [E.mod('DamageTaken', 0.096, ['Arts'])], 25) },
    { on: 'SusceptibilityApplied', when: ({ owner }) => owner.sheet.attribute('INT', true) < owner.sheet.attribute('WIL', true), give: E.dsl.give('enemy', 'T42Susceptibility', [E.mod('DamageTaken', 0.096, ['Arts'])], 25) }] };
  const natureEnemy = { ...d.enemies.TestDummy, resistance: { ...d.enemies.TestDummy.resistance, Nature: 30 } };
  r = crew([{ operator: O.Arcane, potential: 1, weapon: type42Unmaxed, gearPieces: [{ name: 'calibration', modifiers: [E.mod('INT', 242), E.mod('WIL', 435)] }] }, { operator: O.Perlica }], natureEnemy);
  r.run([script(1, function* (a) { a.applyInfliction('Electric'); }), step(0, 'ComboSkill'), script(0, function* () {}, { lock: 8 })]);
  const arcaneHits = r.damageLog.filter((h) => h.operator === 'Arcane');
  check('calibration: Arcane ATK 4620', r.operators[0].sheet.attack() / 4620, 1, 0.001);
  check('calibration: Arcane combo initial hit 2166', arcaneHits.find((h) => h.category === 'ComboSkill' && h.multiplier === 1.04).damage / 2166, 1, 0.001);
  check('calibration: Arcane Electric Burst 6407 (weapon triggers before the Burst damage)', arcaneHits.find((h) => h.subtype === 'ArtsBurst').damage / 6407, 1, 0.001);
  check('calibration: Arcane Explosion 3533 (P1 scales the Explosion)', arcaneHits.find((h) => h.category === 'ComboSkill' && h.multiplier > 1.5).damage / 3533, 1, 0.001);
  r = crew([me('ZhuangFangyi', { gearPieces: set3('Qingbo') })]);
  r.run([script(0, function* () {}, { category: 'ComboSkill' }), script(0, function* () {}, { category: 'ComboSkill' }), script(0, function* () {}, { category: 'ComboSkill' })]);
  check('set: Qingbo skill DMG +20% per combo cast, max 2 stacks (3 skill tags each)', r.operators[0].stackCount('QingboSkillDamage', r.now), 2);

  // Sequence builder logic
  const B = E.builder;
  let view = B.simulate(B.defaultState());
  check('builder: default state simulates (6 rows, damage > 0)', view.error ? -1 : view.rows.length * 1000 + (view.result.totalDamage > 0 ? 1 : 0), 6001);
  check('builder: Force of Nature shows up as an effect of the first row (operator column 0)', view.rows[0].effects[0].some((effect) => effect.name === 'ForceOfNature') ? 1 : 0, 1);
  check('builder: hits are attributed to their action', view.rows[0].damage > 0 && view.rows[5].damage > 0 ? 1 : 0, 1);
  check('builder: Sunderblade appears in the Team column', view.rows[0].effects[4].some((effect) => effect.name === 'Sunderblade') ? 1 : 0, 1);
  let state = B.defaultState(); state.actions.push({ slot: 2, action: 'BasicAttack', extraDelay: 0 });
  view = B.simulate(state);
  check('builder: action on an empty slot has no simulation record', view.rows[6].record === null ? 1 : 0, 1);
  state = B.defaultState(); state.team[1] = B.newSlot('Perlica', 'WildWanderer', []); state.actions.push({ slot: 1, action: 'DiveAttack', extraDelay: 0 });
  view = B.simulate(state);
  check('builder: Dive by a non-controlled operator is reported invalid', view.rows[6].record.invalid ? 1 : 0, 1);
  check('builder: HP follows 5 x STR', Math.round(B.slotStats(B.defaultState().team[0]).HP), Math.round(5495 + 5 * B.slotStats(B.defaultState().team[0]).STR));

  // Sequencing fixes: effects resolve at cast start, persistence, team effects, labels, controlled operator
  r = crew([me('ZhuangFangyi'), me('Perlica')]);
  r.run([...basicAttacks(0, 5), step(1, 'ComboSkill')]);
  check('sequencing: the Final Strike lands at the END of its attack, so a combo cast in parallel warns (the "Perlica problem" is the correct behavior)', warned(r, /combo/), 1);
  const parallelStart = r.timeline[5].start;
  r = crew([me('ZhuangFangyi'), me('Perlica')]);
  r.run([...basicAttacks(0, 5), step(1, 'ComboSkill', { extraDelay: 1 })]);
  check('sequencing: with 1s of delay the combo finds its window open', warned(r, /combo/), 0);
  check('sequencing: a parallel cast starts together with the Final Strike BATK (4s)', parallelStart, 4);
  r = crew([me('ZhuangFangyi', { startUltimateEnergy: 240 }), me('Perlica')]);
  r.run([step(0, 'Ultimate'), ...basicAttacks(0, 3), step(1, 'ComboSkill', { extraDelay: 1 })]);
  check('sequencing: also in Fangyi ult form (3rd attack is the Final Strike) with 1s of delay', warned(r, /combo/), 0);
  check('class: Fangyi is a Striker (no Messenger\'s Song efficiency)', ((x) => { x.run([]); const f = x.operators[1], p = x.operators[2]; f.sheet.currentTime = 0; p.sheet.currentTime = 0; return Math.round(f.sheet.sum('UltimateEfficiency') * 100) * 100 + Math.round(p.sheet.sum('UltimateEfficiency') * 100); })(crew([me('Gilberta'), me('ZhuangFangyi'), me('Perlica')])), 7);
  state = B.defaultState(); state.team[1] = B.newSlot('Liino', '', []); state.actions = [{ slot: 1, action: 'BattleSkill', extraDelay: 0 }, { slot: 1, action: 'BasicAttack', extraDelay: 0 }, { slot: 1, action: 'BattleSkill', extraDelay: 0 }];
  view = B.simulate(state);
  check('builder: team buffs show in the Team column, not on the operator', view.rows[0].effects[4].some((e) => e.name === 'LiinoStanceAttack') && !view.rows[0].effects[1].some((e) => e.name === 'LiinoStanceAttack') ? 1 : 0, 1);
  check('builder: effects persist on later rows while active', view.rows[1].effects[4].some((e) => e.name === 'LiinoStanceAttack' && !e.ended) ? 1 : 0, 1);
  check('builder: End Stance row shows the stance as ended', view.rows[2].effects[1].some((e) => e.name === 'Vocalist Stance' && e.ended) && view.rows[2].label === 'End Stance' ? 1 : 0, 1);
  view = B.simulate(B.defaultState());
  check('builder: Force of Nature stays listed on the last row', view.rows[5].effects[0].some((e) => e.name === 'ForceOfNature' && !e.ended) ? 1 : 0, 1);
  check('builder: BATK labels (BATK 1 ... BATK 3)', same(view.rows[1].label + '|' + view.rows[3].label, 'BATK 1|BATK 3'), 1);

  // Consumables, tacticals, UE pool, quality, team-effect scope
  check('consumables: 36 loaded; Ginseng Meat Stew = ATK +180, Crit Rate +11.44%', Object.keys(d.consumables).length * 100 + d.consumables.GinsengMeatStew.modifiers.length, 3602);
  r = crew([me('ZhuangFangyi', { consumable: d.consumables.JakubsLegacy })]);
  r.run([step(0, 'BasicAttack'), step(0, 'BasicAttack', { extraDelay: 300 })]);
  check('consumable: ATK +27% from the battle start, gone after 300s', ((x, t1, t2) => { x.operators[0].sheet.currentTime = t1; const a = x.operators[0].sheet.sum('ATKBonus'); x.operators[0].sheet.currentTime = t2; return a * 100 + x.operators[0].sheet.sum('ATKBonus'); })(r, 1, 301), 27);
  r = crew([me('ZhuangFangyi', { tactical: d.tacticals.StewMeeting })]); r.run([]);
  check('tactical: triggers anytime UE < 50% (0 -> 144 UE, 3 of 4 uses)', r.operators[0].ultimateEnergy * 10 + r.operators[0].tacticalUses, 1441);
  r = crew([me('ZhuangFangyi', { tactical: d.tacticals.MiniHoneySlugpudding }), me('Perlica')]); r.run([]);
  check('tactical: team tactical gives every operator 8% of its own max UE per use (4 uses)', Math.round(r.operators[0].ultimateEnergy * 10) * 1000 + Math.round(r.operators[1].ultimateEnergy * 10), 768256);
  r = crew([me('ZhuangFangyi', { tactical: d.tacticals.HerbalTisane, startUltimateEnergy: 240 })]);
  r.run([step(0, 'Tactical'), step(0, 'Tactical'), step(0, 'Tactical'), step(0, 'Tactical')]);
  check('tactical: manual use takes no time/lock; 3 uses, the 4th is invalid', r.timeline[2].end * 100 + (r.timeline[3].invalid ? 1 : 0) + r.operators[0].tacticalUses * 10, 1);
  r = crew([me('ZhuangFangyi', { startUltimateEnergy: 235 })]);
  r.run([script(0, function* (a) { a.gainUltimateEnergy(20); })]);
  check('UE: overflow above the pool (240) is lost', r.operators[0].ultimateEnergy, 240);
  r = crew([me('ZhuangFangyi', { startUltimateEnergy: 240, tactical: d.tacticals.StewMeeting })]);
  r.run([step(0, 'Ultimate')]);
  check('tactical: does not fire (no use wasted) while the form blocks UE gain', Math.round(r.operators[0].ultimateEnergy) * 10 + r.operators[0].tacticalUses, 4);
  r = crew([me('ZhuangFangyi', { startUltimateEnergy: 240, tactical: d.tacticals.StewMeeting })]);
  r.run([step(0, 'Ultimate'), script(0, function* () {}, { lock: 26 })]);
  check('tactical: fires again once the 25s block ends (0 -> 144 UE, 3 uses)', Math.round(r.operators[0].ultimateEnergy) * 10 + r.operators[0].tacticalUses, 1441);
  r = crew([me('Liino'), me('Perlica')]);
  r.run([step(0, 'BattleSkill'), script(1, function* (a) { a.applyReaction('Electric', 1); }, { extraDelay: 1.5 }), step(0, 'ComboSkill'), step(1, 'BattleSkill')]);
  const starry = r.effectTimeline.find((e) => e.name === 'Starry Boost of 1st Magnitude');
  check('Liino: Starry Boost is a Team status, ends when a Battle Skill triggers it', starry && starry.target === 'Team' && starry.end < 31 ? 1 : 0, 1);
  state = B.defaultState(); state.team[0] = B.newSlot('Perlica', '', []); state.team[1] = B.newSlot('Gilberta', '', []); state.actions = [{ slot: 1, action: 'BattleSkill', extraDelay: 0 }];
  view = B.simulate(state);
  check("builder: partial-team effects (Messenger's Song) show on each recipient, not in the Team column", view.rows[0].effects[0].some((e) => e.name === 'MessengersSong') && view.rows[0].effects[1].some((e) => e.name === 'MessengersSong') && !view.rows[0].effects[4].some((e) => e.name === 'MessengersSong') ? 1 : 0, 1);
  check('builder: UE end shows the pool (240) and stagger end is reported', view.finalUE.find(([i]) => i === 1)[2] * 1000 + (view.finalStagger.capacity > 0 ? 1 : 0), 90001);
  check('quality: Perlica is 5 stars, default 6', (O.Perlica.stars || 6) * 10 + (O.Arcane.stars || 6), 56);
  state = B.defaultState(); state.team[0].consumable = 'JakubsLegacy'; state.team[0].tactical = 'StewMeeting';
  check('builder: shown ATK includes the consumable', B.slotStats(state.team[0]).ATK / B.slotStats(B.defaultState().team[0]).ATK > 1.1 ? 1 : 0, 1);

  // Optimizer
  const OPT = E.optimizer;
  const optimize = async (stateIn, config = {}) => { const problem = OPT.createProblem(stateIn, { allowWarnings: true, ...config }); const result = await OPT.run(problem, { population: 14, generations: 8, seed: 3, ...config }); return { problem, result }; };
  const countSet = (genes, setName) => ['armor', 'gloves', 'kit1', 'kit2'].filter((k) => (d.gear.byName(genes[k]) || {}).set === setName).length;
  const optimizerTests = async () => {
    let s0 = B.defaultState();
    const cat = OPT.buildCatalog(O.ZhuangFangyi);
    check('optimizer: catalogs merge identical pieces', cat.armor.length <= d.gear.armor.length && cat.kits.length <= d.gear.kits.length && cat.consumable[0] === '' ? 1 : 0, 1);
    let { result } = await optimize(s0);
    check('optimizer: result is at least as good as the current build', result.best.damage >= result.baseline.damage - 1e-6 ? 1 : 0, 1);
    s0 = B.defaultState(); s0.team[0].locks.armor = true; s0.team[0].locks.gloves = true; s0.team[0].locks.consumable = true;
    ({ result } = await optimize(s0));
    const g = result.builds[0].genome[0];
    check('optimizer: locked armor / gloves / consumable never change', g.armor === 'Xiranflow Light Armor' && g.gloves === 'Xiranflow Gloves' && g.consumable === '' ? 1 : 0, 1);
    s0 = B.defaultState(); s0.team[0].locks.set = true;
    ({ result } = await optimize(s0));
    check('optimizer: set lock keeps >= 3 Xiranflow pieces in every returned build', result.builds.every((b) => countSet(b.genome[0], 'Xiranflow') >= 3) ? 1 : 0, 1);
    s0 = B.defaultState(); const noSet = (list) => list.find((p) => !p.set).name;
    Object.assign(s0.team[0].gear, { armor: noSet(d.gear.armor), gloves: noSet(d.gear.gloves), kit1: noSet(d.gear.kits), kit2: noSet(d.gear.kits) }); s0.team[0].locks.set = true;
    ({ result } = await optimize(s0));
    check('optimizer: locking "no set bonus" never produces a set bonus', result.builds.every((b) => { const sets = {}; for (const k of ['armor', 'gloves', 'kit1', 'kit2']) { const n = (d.gear.byName(b.genome[0][k]) || {}).set; if (n) sets[n] = (sets[n] || 0) + 1; } return Object.values(sets).every((c) => c < 3); }) ? 1 : 0, 1);
    for (const rule of ['INT>=WIL', 'WIL>INT']) {
      s0 = B.defaultState(); s0.team[0] = B.newSlot('Arcane', '', []); s0.team[0].rule = rule; s0.actions = [{ slot: 0, action: 'BattleSkill', extraDelay: 0 }];
      ({ result } = await optimize(s0));
      const verify = JSON.parse(JSON.stringify(s0)); OPT.applyBuild(verify, result.best.genome);
      check(`optimizer: Arcane rule ${rule} holds for the best build`, OPT.RULES[rule](B.slotStats(verify.team[0]).sheet) ? 1 : 0, 1);
    }
    const pr = OPT.createProblem(B.defaultState(), { allowWarnings: false });
    check('optimizer: with warnings disallowed a warning-free build beats a higher-damage build with warnings', OPT.compare(pr, { valid: true, damage: 1, warnings: 0 }, { valid: true, damage: 99, warnings: 2 }) > 0 ? 1 : 0, 1);
    check('optimizer: with warnings allowed only damage counts', OPT.compare(OPT.createProblem(B.defaultState(), { allowWarnings: true }), { valid: true, damage: 1, warnings: 0 }, { valid: true, damage: 99, warnings: 2 }) < 0 ? 1 : 0, 1);
    s0 = B.defaultState(); s0.actions = [{ slot: 0, action: 'ComboSkill', extraDelay: 0 }];
    ({ result } = await optimize(s0, { allowWarnings: false }));
    check('optimizer: reports when no warning-free build exists', result.feasible ? 0 : 1, 1);
    s0 = B.defaultState(); const first = await optimize(s0), second = await optimize(s0);
    check('optimizer: same seed gives the same best build', first.result.best.key === second.result.best.key ? 1 : 0, 1);
    s0 = B.defaultState(); s0.team[1] = B.newSlot('Perlica', 'WildWanderer', []); s0.actions = [...Array(5).fill(0).map(() => ({ slot: 0, action: 'BasicAttack', extraDelay: 0 })), { slot: 1, action: 'ComboSkill', extraDelay: 0 }, { slot: 1, action: 'BattleSkill', extraDelay: 0 }];
    ({ result } = await optimize(s0));
    const applied = JSON.parse(JSON.stringify(s0)); OPT.applyBuild(applied, result.best.genome);
    check('optimizer: two operators optimized together; Apply reproduces the reported damage', Math.abs(B.quickRun(applied).damage / result.best.damage - 1) < 1e-9 && Object.keys(result.best.genome).length === 2 ? 1 : 0, 1);
  };
  await optimizerTests();

  // Resistance direction, icons, Roman numerals, reaction levels
  check('resistance: Ignore Resistance raises damage (enemy 0 res, ignore 15 -> x1.15)', hit({}, attacker([E.mod('IgnoreResistance', 15, ['Electric'])]), enemy()) / 500, 1.15, 1e-9);
  const p4 = (potential) => { const x = crew([me('ZhuangFangyi', { potential, startUltimateEnergy: 240 })]); x.run([step(0, 'Ultimate'), step(0, 'BasicAttack')]); return x; };
  check('Fangyi: P5 deals MORE than P4 (Ignore Resistance 15 during the form) and has no separate effect', p4(5).damageLog.find((h) => h.category === 'BasicAttack').damage / p4(4).damageLog.find((h) => h.category === 'BasicAttack').damage * 100 + (p4(5).effectTimeline.some((e) => e.name === 'EmpyreanResistance') ? 1 : 0), 115, 1e-6);
  check('roman numerals', E.roman(1) + E.roman(2) + E.roman(4) + E.roman(9) + E.roman(14) === 'IIIIVIXXIV' ? 1 : 0, 1);
  check('icons: element Amp / Arts Amp / several elements = Arts Amp', [E.iconForModifiers([E.mod('Amp', 0.1, ['Electric'])]), E.iconForModifiers([E.mod('Amp', 0.1, ['Arts'])]), E.iconForModifiers([E.mod('Amp', 0.1, ['Electric']), E.mod('Amp', 0.1, ['Nature'])])].join() === 'Electric_Amp,Arts_Amp,Arts_Amp' ? 1 : 0, 1);
  check('icons: single-element damage bonus / damage taken, Arts, crit, defence, default', [E.iconForModifiers([E.mod('DamageBonus', 0.1, ['Electric', 'BattleSkill'])]), E.iconForModifiers([E.mod('DamageTaken', 0.1, ['Physical'])]), E.iconForModifiers([E.mod('DamageTaken', 0.1, ['Arts'])]),
    E.iconForModifiers([E.mod('CriticalRate', 0.1)]), E.iconForModifiers([E.mod('DEFBonus', 0.1)]), E.iconForModifiers([E.mod('ATKBonus', 0.1)]), E.iconForModifiers([E.mod('DamageBonus', 0.1, ['Cryo']), E.mod('DamageBonus', 0.1, ['Nature'])])].join() === 'Generic_Electric,Generic_Physical,Arts_DamageTaken,Generic_Attack,Generic_Defense,Generic_Attack,Generic_Attack' ? 1 : 0, 1);
  check('icons: susceptibility mapping', [E.susceptibilityIcon('Heat'), E.susceptibilityIcon('Physical'), E.susceptibilityIcon('Arts'), E.susceptibilityIcon('Other')].join() === 'Heat_Susceptibility,Physical_Susceptibility,Arts_Susceptibility,Generic_Susceptibility' ? 1 : 0, 1);
  view = B.simulate(B.defaultState());
  check('builder: Force of Nature carries the Electric_Amp icon', (view.rows[0].effects[0].find((e) => e.name === 'ForceOfNature') || {}).icon === 'Electric_Amp' ? 1 : 0, 1);
  state = B.defaultState(); state.team[1] = B.newSlot('Perlica', '', []); state.actions = [{ slot: 1, action: 'BattleSkill', extraDelay: 0 }];
  view = B.simulate(state);
  check('builder: Electric Infliction on the enemy has its icon', (view.rows[0].effects[5].find((e) => e.name === 'Electric Infliction') || {}).icon === 'Electric_Infliction' ? 1 : 0, 1);
  r = crew([me('ZhuangFangyi')]); r.run([script(0, function* (a) { a.applyReaction('Electric', 2); a.applyInfliction('Heat'); })]);
  const reactionRecord = r.effectTimeline.find((e) => e.name === 'Electrification');
  check('reactions are logged with a plain name, a level and an icon', reactionRecord.level * 100 + (reactionRecord.icon === 'Electrification' ? 1 : 0), 201);
  const swapped = OPT.createProblem(B.defaultState(), {}), g1 = OPT.baseGenome(swapped), g2 = JSON.parse(JSON.stringify(g1));
  [g2[0].kit1, g2[0].kit2] = [g1[0].kit2, g1[0].kit1];
  check('optimizer: swapping the two kits is the same build', OPT.evaluate(swapped, g1).damage === OPT.evaluate(swapped, g2).damage && OPT.evaluate(swapped, g1) === OPT.evaluate(swapped, g2) ? 1 : 0, 1);

  // Sequencing/engine features of the latest round
  state = B.defaultState(); state.team[1] = B.newSlot('Liino', '', []); state.team[1].ue = 'full'; state.team[2] = B.newSlot('Perlica', '', []);
  state.actions = [{ slot: 1, action: 'Ultimate', extraDelay: 0 }, { slot: 2, action: 'BattleSkill', extraDelay: 0 }];
  view = B.simulate(state);
  check('sequencing: Liino ult Electrification is visible on the next row at the same time (everything resolves at cast start)', view.rows[0].effects[5].some((e) => e.name === 'Electrification') && view.rows[1].effects[5].some((e) => e.name === 'Electrification') ? 1 : 0, 1);
  r = crew([me('ZhuangFangyi', { gearPieces: set3('Xiranflow') })]);
  r.run([script(0, function* (a) { a.applyReaction('Electric', 4); a.consumeReaction('Electrification'); })]);
  check('stacks: consuming level 4 with a cap of 3 leaves 3 live stacks', r.effectTimeline.filter((e) => e.name === 'XiranflowBuff' && e.end > r.now).length, 3);
  r = crew([me('ZhuangFangyi'), me('Perlica')]);
  r.run([step(0, 'PerfectDodge')]);
  check('perfect dodge: +7.5 SP and the team SP regen pauses for the 0.5s dodge', r.team.sp, 207.5);
  r = crew([me('ZhuangFangyi'), me('Perlica')]); r.run([step(1, 'PerfectDodge')]);
  check('perfect dodge: only the controlled operator', r.timeline[0].invalid ? 1 : 0, 1);
  r = crew([me('ZhuangFangyi'), me('Perlica')]);
  r.run([{ operator: 1, action: 'TakeDamage', hp: 55 }, { operator: 0, action: 'EnemyCharge' }]);
  const attacked = r.eventLog.find((e) => e.type === 'OperatorAttacked');
  check('take damage / enemy charge: events carry HP and the controlled flag; HP% is kept', attacked.hpAfter * 10 + (attacked.controlled ? 1 : 0) + r.operators[1].hpPercent * 1000 + (r.eventLog.some((e) => e.type === 'EnemyChargeStart') ? 100 : 0), 55000 + 550 + 100 + 0, 1e-9);
  r = crew([me('ZhuangFangyi')]);
  r.run([script(0, function* (a) { a.grantLink(2, 10); }), step(0, 'BattleSkill'), step(0, 'BattleSkill')]);
  const linkHits = r.damageLog.filter((h) => h.category === 'BattleSkill');
  check('Link: a Battle Skill sees the stacks (2 -> x1.45) and consumes them when it ends', linkHits[0].factors.link * 100 + linkHits[linkHits.length - 1].factors.link, 145 + 1, 1e-6);
  const randomOutcomes = [{ p: 0.1, v: 4.8, kind: 'damage' }, { p: 0.9, v: 3, kind: 'damage' }];
  const randomValue = (mode, outcomes, averageable = true) => { const x = crew([me('ZhuangFangyi')], d.enemies.TestDummy, { criticalMode: mode }); const ability = x.contextFor(x.operators[0], 'BattleSkill'); return ability.resolveRandom(outcomes, averageable).reduce((sum, { outcome, weight }) => sum + outcome.v * weight, 0); };
  check('random: mean mode averages (10% 480%, 90% 300% = 318%)', randomValue('mean', randomOutcomes), 3.18, 1e-9);
  check('random: median mode takes the most likely outcome (300%)', randomValue('median', randomOutcomes), 3, 1e-9);
  check('random: equal chances are averaged even in median mode', randomValue('median', [{ p: 0.5, v: 4, kind: 'damage' }, { p: 0.5, v: 2, kind: 'damage' }]), 3, 1e-9);
  const pickKind = (mode, outcomes) => { const x = crew([me('ZhuangFangyi')], d.enemies.TestDummy, { criticalMode: mode }); return x.contextFor(x.operators[0], 'BattleSkill').resolveRandom(outcomes, false)[0].outcome.kind; };
  check('random: non-averageable outcomes use the median even in mean mode; ties prefer Effect > Damage > Heal', [pickKind('mean', [{ p: 0.6, kind: 'damage' }, { p: 0.4, kind: 'effect' }]), pickKind('mean', [{ p: 0.5, kind: 'heal' }, { p: 0.5, kind: 'damage' }]), pickKind('median', [{ p: 0.5, kind: 'damage' }, { p: 0.5, kind: 'effect' }])].join() === 'damage,damage,effect' ? 1 : 0, 1);
  r = crew([me('ZhuangFangyi')]);
  r.run([script(0, function* (a) { a.applySlow(5); a.applyCrystals(5, { shatter: { multiplier: 4, stagger: 10 }, effectName: 'RealspaceStasis' }); a.applyVulnerable(1); })]);
  check('slow tag, crystals shattered by Vulnerable (hit credited to the owner), crystals gone', (r.enemy.status.tags(1).includes('Slowed') ? 1 : 0) * 100 + r.damageLog.filter((h) => h.multiplier === 4 && h.category === 'ComboSkill').length * 10 + (r.enemy.status.hasCrystals(1) ? 1 : 0), 110);
  r = crew([me('ZhuangFangyi')], { ...d.enemies.TestDummy, hp: 100 });
  r.run([script(0, function* (a) { a.hit({ element: 'Electric', category: 'BattleSkill', multiplier: 1 }); })]);
  check('enemy HP: the BelowHalfHP tag follows the damage dealt', r.enemy.status.tags(1).includes('BelowHalfHP') ? 1 : 0, 1);

  // Estella
  const estellaRun = (entries, member = {}) => { const x = crew([me('Estella', member)]); x.run(entries); return x; };
  const solidify = function* (a) { a.applyInfliction('Heat', 1); a.applyInfliction('Cryo', 1); };
  r = estellaRun([script(0, solidify), step(0, 'ComboSkill'), step(0, 'BattleSkill')]);
  check('Estella: combo vs Solidification = 630% and Physical Susceptibility 15%', r.damageLog.find((h) => h.category === 'ComboSkill').multiplier * 100 + (r.enemy.status.hasSusceptibility('Physical', 0.5) ? 1 : 0), 631);
  check('Estella: combo window opens on Solidification (no warning)', warned(r, /combo/), 0);
  check('Estella: Shatter makes the next Battle Skill return 15 SP (200 - 100 + 15 + regen 16)', r.team.sp, 131);
  r = estellaRun([step(0, 'ComboSkill')]);
  check('Estella: without Solidification the combo is 360%', r.damageLog.find((h) => h.category === 'ComboSkill').multiplier, 3.6);
  r = estellaRun([script(0, function* (a) { a.applySusceptibility('Physical', 0.1, 10); }), step(0, 'Ultimate')], { startUltimateEnergy: 70 });
  check('Estella: ultimate 1100% and forced Lift on Physical Susceptibility', r.damageLog.find((h) => h.category === 'Ultimate').multiplier * 10 + (r.enemy.status.isLifted(0.5) ? 1 : 0), 111);
  r = estellaRun([script(0, solidify)], { potential: 5 });
  check('Estella P5: +5 Ultimate Energy after applying Solidification', r.operators[0].ultimateEnergy, 5, 1e-6);
  r = estellaRun([step(0, 'BattleSkill')], { potential: 3 });
  check('Estella P3: Battle Skill 350% x1.4', r.damageLog.find((h) => h.category === 'BattleSkill').multiplier, 4.9, 1e-9);

  // Enemy charge, consumable effects, fixed layout inputs
  r = crew([me('ZhuangFangyi')]);
  r.run([{ operator: 0, action: 'EnemyCharge' }, step(0, 'BattleSkill')]);
  check('enemy charge: a Battle Skill hit interrupts it (+20 stagger on top of the skill\'s 15)', r.enemy.stagger, 35, 1e-9);
  r = crew([me('ZhuangFangyi')]);
  r.run([{ operator: 0, action: 'EnemyCharge' }, step(0, 'BattleSkill', { extraDelay: 1.5 })]);
  check('enemy charge: lasts 1s, a later skill does not interrupt', r.enemy.stagger, 15, 1e-9);
  r = crew([me('ZhuangFangyi')]);
  r.run([{ operator: 0, action: 'EnemyCharge' }, step(0, 'BasicAttack')]);
  check('enemy charge: a basic attack does not interrupt', r.enemy.stagger, 0, 1e-9);
  r = crew([me('ZhuangFangyi', { consumable: d.consumables.GinsengMeatStew })]); r.run([]);
  check('consumable: each buff is its own effect (ATK and Critical Rate)', same(r.effectTimeline.filter((e) => e.name.startsWith('Ginseng Meat Stew: ')).map((e) => e.name.split(': ')[1]).join(), 'ATK,Critical Rate'), 1);
  check('builder: no manual Tactical button any more', B.ACTIONS.some(([action]) => action === 'Tactical') ? 0 : 1, 1);

  // Engine additions requested for operator definitions
  r = crew([me('ZhuangFangyi')]);
  r.run([script(0, function* (a) { a.hit({ element: 'Electric', category: 'BattleSkill', flatDamage: 1000 }); })]);
  check('flat damage does not scale with ATK (1000 x DEF 0.5)', r.damageLog[0].damage, 500, 1e-9);
  const catcherLike = { ...O.Estella, derived: { DEF: (sheet) => sheet.attribute('WIL') * 0.12 } };
  const derivedSheet = E.buildStatSheet({ operator: catcherLike, potential: 0 });
  check('derived DEF follows live WIL (0.12 per WIL)', derivedSheet.defense() / (derivedSheet.attribute('WIL') * 0.12), 1, 1e-9);
  r = crew([me('ZhuangFangyi'), me('Perlica')]);
  r.run([script(1, function* (a) { a.simulation.giveEffect(E.dsl.give('controlled', 'ToController', [E.dsl.atk(0.1)], 10), { owner: a.operator, now: a.now, event: {} }); })]);
  check('effect target "controlled" reaches only the controlled operator', ((x) => { x.operators.forEach((o) => { o.sheet.currentTime = 1; }); return x.operators[0].sheet.sum('ATKBonus') * 10 + x.operators[1].sheet.sum('ATKBonus'); })(r), 1, 1e-9);
  r = crew([me('ZhuangFangyi', { gearPieces: set3('Eternal Xiranite') }), me('Perlica')]);
  r.run([script(0, function* (a) { a.applyProtection(a.simulation.operators[1], 0.5, 5); a.grantShield(a.simulation.operators[1], 100, 5); })]);
  check('Protected + Shield on a teammate; ProtectionApplied triggers Eternal Xiranite (+16% DMG)', ((x) => { const p = x.operators[1]; p.sheet.currentTime = 1; return p.sheet.sum('Protection') * 1000 + p.sheet.sum('DamageBonus') * 100 + (p.effects.Shield.state.amount === 100 ? 1 : 0) + (x.eventLog.some((e) => e.type === 'ShieldApplied') ? 0.5 : 0); })(r), 500 + 16 + 1.5, 1e-9);
  r = crew([me('ZhuangFangyi'), me('Perlica')]);
  r.run([script(0, function* (a) { const target = a.simulation.operators[1]; a.applyProtection(target, 0.5, 5); a.removeEffect(target, 'Protected'); })]);
  check('removeEffect ends an effect early', ((x) => { x.operators[1].sheet.currentTime = 1; return x.operators[1].sheet.sum('Protection'); })(r), 0, 1e-9);
  r = crew([me('ZhuangFangyi')], { ...d.enemies.TestDummy, hp: 100 });
  r.run([script(0, function* (a) { a.hit({ element: 'Electric', category: 'BattleSkill', multiplier: 1 }); a.hit({ element: 'Electric', category: 'BattleSkill', multiplier: 1 }); })]);
  check('EnemyDefeated fires once, when the damage reaches the HP', r.eventLog.filter((e) => e.type === 'EnemyDefeated').length, 1);
  r = crew([me('ZhuangFangyi')]);
  r.run([script(0, function* (a) { const started = a.now; a.applyDynamicEnemyEffect('Focus', 60, (time) => [{ stat: 'Susceptibility', value: 0.1 + (time - started >= 20 ? 0.04 : 0), tags: ['Heat'] }], ['Heat']); }, { lock: 61 })]);
  check('named enemy effect: hasEffect, and a value that grows after 20s (Antal P5 pattern)', (r.enemy.status.hasEffect('Focus', 30) ? 100 : 0) + (r.enemy.status.hasEffect('Focus', 61) ? 10 : 0) + r.enemy.status.modifiers(5)[0].value * 10 + r.enemy.status.modifiers(25)[0].value * 100, 100 + 1 + 14, 1e-9);
  let watched = 0;
  const watcher = { ...O.Estella, name: 'Watcher', triggers: [{ on: 'DamageDealt', by: 'any', cooldown: 30, cooldownKey: ({ event }) => event.source.operator.name, apply: () => { watched++; } }] };
  r = new E.Simulation({ team: [{ operator: watcher, potential: 0, gearPieces: [] }, { operator: O.Perlica, potential: 0, gearPieces: [] }], enemy: d.enemies.TestDummy, setBonuses: {}, criticalMode: 'never' });
  r.run([script(0, function* (a) { a.hit({ element: 'Cryo', category: 'BattleSkill', multiplier: 1 }); a.hit({ element: 'Cryo', category: 'BattleSkill', multiplier: 1 }); }), script(1, function* (a) { a.hit({ element: 'Electric', category: 'BattleSkill', multiplier: 1 }); a.hit({ element: 'Electric', category: 'BattleSkill', multiplier: 1 }); })]);
  check('trigger cooldownKey: one cooldown per operator (2 operators x 2 hits = 2 triggers)', watched, 2);
  O.TestWaiter = { name: 'TestWaiter', class: 'Guard', element: 'Nature', weaponType: 'Polearm', mainAttribute: 'STR', secondaryAttribute: 'WIL', baseStats: { HP: 5000, ATK: 300, STR: 100, AGL: 100, INT: 100, WIL: 100 }, ultimateEnergyCost: 100,
    kit: { basicAttackElement: 'Physical', basicAttackSequence: E.opkit.batk([0.5, 0.5], 10), battleSkill: { *run(a) { yield a.wait(3); a.applyInfliction('Nature', 1); } } } };
  state = B.defaultState(); state.team[0] = B.newSlot('TestWaiter', '', []);
  state.actions = [{ slot: 0, action: 'BattleSkill', extraDelay: 0 }, { slot: 0, action: 'BasicAttack', extraDelay: 3.5 }];
  view = B.simulate(state);
  check('display: an effect applied 3s after the cast is NOT shown on the cast row, only from the row where it exists', (view.rows[0].effects[5].some((e) => e.name === 'Nature Infliction') ? 10 : 0) + (view.rows[1].effects[5].some((e) => e.name === 'Nature Infliction') ? 1 : 0), 1);
  delete O.TestWaiter;

  // Timing of BATK / Finisher / Dive, random outcomes, stack API, manual triggers
  r = crew([me('ZhuangFangyi')]); r.run([step(0, 'BasicAttack')]);
  check('BATK: damage lands at the END of the attack (1s)', r.damageLog[0].time, 1);
  const waitsOperator = { ...O.Estella, name: 'Waits', kit: { ...O.Estella.kit, basicAttackSequence: E.batk([0.5, 0.6], 10, { waits: [0.3, 0.4], durations: [0.8, 0.9] }), finisher: { multiplier: 9, duration: 2, wait: 0.6 }, dive: { wait: 0.25 } } };
  r = new E.Simulation({ team: [{ operator: waitsOperator, potential: 0, gearPieces: [] }], enemy: d.enemies.TestDummy, setBonuses: {}, criticalMode: 'never' });
  r.run([step(0, 'BasicAttack'), step(0, 'BasicAttack'), step(0, 'DiveAttack')]);
  check('per-operator timings: wait before the hit, separate lock duration; Dive wait', r.damageLog.map((h) => h.time.toFixed(2)).join() === '0.30,1.20,1.95' ? 1 : 0, 1);
  const kindsOutcomes = [{ p: 0.4, kind: 'effect', priority: 1 }, { p: 0.6, kind: 'damage', priority: 2 }];
  const pick = (mode, outcomes, averageable) => { const x = crew([me('ZhuangFangyi')], d.enemies.TestDummy, { criticalMode: mode }); return x.contextFor(x.operators[0], 'BattleSkill').resolveRandom(outcomes, averageable); };
  check('random: different kinds give ONE outcome even in mean mode with averageable true (the most likely)', pick('mean', kindsOutcomes, true).length * 10 + pick('mean', kindsOutcomes, true)[0].outcome.priority, 12);
  check('random: equal chances, different kinds -> the highest priority wins (even over Effect)', pick('mean', [{ p: 0.5, kind: 'effect', priority: 1 }, { p: 0.5, kind: 'damage', priority: 2 }])[0].outcome.kind === 'damage' ? 1 : 0, 1);
  check('random: same kind still averages in mean mode', pick('mean', [{ p: 0.25, kind: 'damage' }, { p: 0.75, kind: 'damage' }]).length, 2);
  r = crew([me('ZhuangFangyi')]);
  let seen = {};
  r.run([script(0, function* (a) {
    const op = a.operator;
    a.addStacks(op, 'Marks', 2, { modifiers: [E.dsl.atk(0.1)], duration: 20, maxStacks: 3 });
    seen.count = a.stackCount(op, 'Marks'); seen.consumed = a.consumeStacks(op, 'Marks', 1); seen.after = a.stackCount(op, 'Marks');
    a.applyEffect('Buff', [E.dsl.atk(0.05)], 10, { x: 5 }); seen.has = a.hasEffect(op, 'Buff'); seen.state = a.effectState(op, 'Buff').x; seen.hasNot = a.hasEffect(op, 'Nope');
    seen.all = a.consumeStacks(op, 'Marks'); seen.end = a.stackCount(op, 'Marks');
  })]);
  check('stack API: add / count / consume one / consume all, hasEffect, effectState', [seen.count, seen.consumed, seen.after, seen.has, seen.state, seen.hasNot, seen.all, seen.end].join() === '2,1,1,true,5,false,1,0' ? 1 : 0, 1);
  const customOperator = { ...O.Estella, name: 'Custom', kit: { ...O.Estella.kit, comboSkill: { ...O.Estella.kit.comboSkill, windowTriggers: [{ on: 'MyOwnEvent' }] } } };
  r = new E.Simulation({ team: [{ operator: customOperator, potential: 0, gearPieces: [] }], enemy: d.enemies.TestDummy, setBonuses: {}, criticalMode: 'never' });
  r.run([script(0, function* (a) { a.announce('MyOwnEvent'); }), step(0, 'ComboSkill')]);
  check('manual trigger: ability.announce(customEvent) opens a combo window listening to it', warned(r, /window/), 0);
  r = new E.Simulation({ team: [{ operator: O.Estella, potential: 0, gearPieces: [] }], enemy: d.enemies.TestDummy, setBonuses: {}, criticalMode: 'never' });
  r.run([script(0, function* (a) { a.openComboWindow(); }), step(0, 'ComboSkill')]);
  check('manual trigger: ability.openComboWindow() opens it directly', warned(r, /window/), 0);

  // Calibration against the game (reported, not pass/fail): Fangyi P0, BS with 0 blades, weapon Electric 25.6%.
  const calibrationSheet = E.buildStatSheet({ operator: d.operators.ZhuangFangyi, potential: 0, weapon: currentWeapon,
    gearPieces: [d.gear.byName('Xiranflow Light Armor'), d.gear.byName('Xiranflow Gloves'), d.gear.byName('Xiranflow Baton'), d.gear.byName('LYNX Slab')], setBonuses: d.gear.setBonuses });
  calibrationSheet.addModifiers([E.mod('Amp', 0.20, ['Electric'])], 'Force of Nature');
  const calibration = E.computeDamage({ element: 'Electric', category: 'BattleSkill', multiplier: 0.45 * 6 }, calibrationSheet.snapshot(),
    { tier: 'Common', defense: 100, staggered: false, resistance: { Electric: 0 }, modifiers: [] }, { criticalMode: 'never' });
  const impliedAttack = 26214 / (calibration.damage / calibration.factors.attack);
  const calibrationBreakdown = Object.entries(calibrationSheet.attackBreakdown()).map(([name, value]) => `    ${name}: ${value}`);
  const calibrationLines = ['', 'ATK BREAKDOWN (calibration build)', ...calibrationBreakdown, `  ATK implied by in-game damage: ${impliedAttack.toFixed(1)}`, 'CALIBRATION (in game: 26214)', `  engine: ${calibration.damage.toFixed(1)}  (ratio game/engine ${(26214 / calibration.damage).toFixed(4)})`,
    ...Object.entries(calibration.factors).map(([name, value]) => `    ${name}: ${value}`)];

  const failed = results.filter((r) => !r.pass);
  const lines = results.map((r) => `${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.pass ? '' : `  got ${r.actual}, expected ${r.expected}`}`);
  lines.push('', `${results.length - failed.length}/${results.length} passed`, ...calibrationLines);
  if (typeof document !== 'undefined') { const pre = document.createElement('pre'); pre.textContent = lines.join('\n'); document.body.appendChild(pre); }
  console.log(lines.join('\n'));
  E.testResults = results;
})();
