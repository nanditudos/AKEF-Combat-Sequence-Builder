// Generic effect delivery used by trigger `give` specs, plus "armed" effects (buffs for the NEXT cast of some skill).
//   give: { to: 'self'|'team'|'others'|'selfAndOthers'|'otherElements'|'targets'|'enemy', name, mods (array or fn(context)),
//           duration, maxStacks?, count? (number or fn), othersScale? (selfAndOthers), armedFor?: ['BattleSkill',...] }
//   Without maxStacks the effect refreshes ("effects of the same name cannot stack"); with maxStacks every stack has its own timer.
(function () {
  const E = globalThis.Endfield;
  const operatorMethods = E.OperatorState.prototype, simulationMethods = E.Simulation.prototype;

  // Armed stacks are held (inactive) until a matching skill is cast; active for that cast only.
  operatorMethods.addArmedStacks = function (name, count, { modifiers, duration, maxStacks, armedFor }, now) {
    this.armed = this.armed || {};
    const group = (this.armed[name] = this.armed[name] || { armedFor, modifiers, stacks: [] });
    group.modifiers = modifiers; group.stacks = group.stacks.filter((stack) => stack.expires > now);
    for (let i = 0; i < count; i++) {
      if (group.stacks.length >= maxStacks) { const removed = group.stacks.shift(); if (this.simulation) this.simulation.endEffect(removed.record); }
      const record = this.simulation && !this.simulation.suppressOperatorLog ? this.simulation.logEffect(this.name, name, { detail: 'armed', end: now + duration, stack: true, icon: E.iconForModifiers(modifiers) }) : null;
      group.stacks.push({ expires: now + duration, record });
    }
  };
  operatorMethods.consumeStacks = function (name, count, now) {
    const stacks = (this.stacks[name] || []).filter((stack) => stack.expires > now);
    const taken = Math.min(count, stacks.length);
    for (let i = 0; i < taken; i++) { const removed = stacks.shift(); this.sheet.removeModifiersFrom(removed.source); if (this.simulation) this.simulation.endEffect(removed.record); }
    this.stacks[name] = stacks;
    return taken;
  };
  simulationMethods.activateArmedEffects = function (event) {
    const caster = event.source.operator;
    for (const [name, group] of Object.entries(caster.armed || {})) {
      if (!group.armedFor.includes(event.category)) continue;
      const live = group.stacks.filter((stack) => stack.expires > this.now);
      group.stacks = [];
      for (const stack of live) this.endEffect(stack.record); // consumed by the cast
      live.forEach((stack, index) => {
        const source = `armed:${name}:${index}`;
        caster.sheet.addModifiers(group.modifiers, source);
        (event.source.armedSources = event.source.armedSources || []).push(source);
      });
    }
  };
  simulationMethods.releaseArmedEffects = function (ability) {
    for (const source of (ability && ability.armedSources) || []) ability.operator.sheet.removeModifiersFrom(source);
    if (ability) ability.armedSources = [];
  };

  simulationMethods.giveEffect = function (spec, context) {
    const { owner, now } = context;
    const modifiers = typeof spec.mods === 'function' ? spec.mods(context) : spec.mods;
    const count = typeof spec.count === 'function' ? spec.count(context) : spec.count || 1;
    const recipients = [];
    const applyTo = (operator, scale = 1) => {
      recipients.push(operator);
      const scaled = scale === 1 ? modifiers : modifiers.map((m) => ({ ...m, value: m.value * scale }));
      if (spec.armedFor) operator.addArmedStacks(spec.name, count, { modifiers: scaled, duration: spec.duration, maxStacks: spec.maxStacks || 1, armedFor: spec.armedFor }, now);
      else if (spec.maxStacks) operator.addStacks(spec.name, count, { modifiers: scaled, duration: spec.duration, maxStacks: spec.maxStacks }, now);
      else operator.setEffect(spec.name, scaled, spec.duration, now, {});
    };
    const others = this.operators.filter((operator) => operator !== owner);
    const teamScoped = spec.to === 'team'; // only effects on the whole team are shown as team effects; partial ones show on each recipient
    const previousSuppress = this.suppressOperatorLog;
    if (teamScoped) this.suppressOperatorLog = true;
    switch (spec.to) {
      case 'controlled': applyTo(this.controlled); break;
      case 'nonControlled': this.operators.filter((operator) => operator !== this.controlled).forEach((operator) => applyTo(operator)); break;
      case 'classes': this.operators.filter((operator) => spec.classes.includes(operator.definition.class)).forEach((operator) => applyTo(operator)); break;
      case 'enemy': this.enemy.status.setEffect(spec.name, modifiers, spec.duration, now); break; // announced below
      case 'team': this.operators.forEach((operator) => applyTo(operator)); break;
      case 'others': others.forEach((operator) => applyTo(operator)); break;
      case 'selfAndOthers': applyTo(owner); others.forEach((operator) => applyTo(operator, spec.othersScale)); break;
      case 'otherElements': this.operators.filter((operator) => operator.definition.element !== owner.definition.element).forEach((operator) => applyTo(operator)); break;
      case 'targets': (context.event.targets || []).forEach((operator) => applyTo(operator)); break;
      default: applyTo(owner);
    }
    this.suppressOperatorLog = previousSuppress;
    if (!spec.armedFor) { // Susceptibility / Amp modifiers announce themselves (armed effects only exist from the next cast on)
      const caster = this.contextFor(owner, context.event && context.event.source && context.event.source.category);
      if (spec.to === 'enemy') caster.announceSusceptibility(modifiers); else caster.announceAmp(recipients, modifiers);
    }
    if (teamScoped) {
      for (let i = 0; i < (spec.maxStacks ? count : 1); i++) this.logEffect('Team', spec.name, { icon: E.iconForModifiers(modifiers), detail: spec.to === 'team' ? '' : spec.to, end: now + spec.duration, stack: Boolean(spec.maxStacks) });
      if (spec.maxStacks) {
        const live = this.effectTimeline.filter((r) => r.target === 'Team' && r.name === spec.name && r.end > now);
        while (live.length > spec.maxStacks) this.endEffect(live.shift());
      }
    }
  };

  E.dsl = { // helpers for operator/weapon/set definitions
    dmg: (value, ...tags) => E.mod('DamageBonus', value, tags.length ? tags : undefined),
    atk: (value) => E.mod('ATKBonus', value),
    intensity: (value) => E.mod('ArtsIntensity', value),
    give: (to, name, mods, duration, extra = {}) => ({ to, name, mods, duration, ...extra }),
  };

  // A consumable shows each of its buffs as its own effect, like in game: "ATK", "Critical Rate", "All Attributes"...
  const LABELS = { ATKBonus: 'ATK', ATK: 'ATK', CriticalRate: 'Critical Rate', CriticalDamage: 'Critical Damage', DamageBonus: 'DMG Dealt', UltimateEfficiency: 'Ultimate Gain Efficiency', DEFBonus: 'DEF', DEF: 'DEF',
    FinalDamageReduction: 'DMG Reduction', TreatmentBonus: 'Treatment Bonus', TreatmentReceivedBonus: 'Treatment Received', ComboSkillCooldownReduction: 'Combo Skill Cooldown Reduction', HPBonus: 'HP' };
  E.splitConsumable = (consumable) => {
    const attributes = consumable.modifiers.filter((m) => ['STR', 'AGL', 'INT', 'WIL'].includes(m.stat)), groups = new Map();
    for (const m of consumable.modifiers) {
      let label = LABELS[m.stat] || m.stat;
      if (['STR', 'AGL', 'INT', 'WIL'].includes(m.stat) && attributes.length === 4) label = 'All Attributes';
      if (m.stat === 'DamageBonus' && m.tags) label = m.tags.join(' & ') + ' DMG Dealt';
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(m);
    }
    return [...groups].map(([label, modifiers]) => ({ name: `${consumable.name}: ${label}`, modifiers }));
  };

  operatorMethods.hasEffect = function (name, now) { const effect = this.effects[name]; return Boolean(effect && effect.expires > now); };
  // batk(multipliers, finalStrikeStagger, { waits, durations }): waits[i] = seconds before hit i lands (default: the whole duration), durations[i] = lock time (default 1)
  E.batk = (multipliers, stagger, { waits = [], durations = [] } = {}) => multipliers.map((multiplier, i) => ({ multiplier, duration: durations[i] !== undefined ? durations[i] : 1,
    ...(waits[i] !== undefined ? { wait: waits[i] } : {}), ...(i === multipliers.length - 1 ? { finalStrike: true, stagger, skillPointsRestored: 20 } : {}) }));
})();
