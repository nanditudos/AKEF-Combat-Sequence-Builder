// Simulation core: action list -> timed events -> damage log. Time unit: seconds of combat time.
// Not built yet: Combo/Ultimate/Finisher/Dive, time freeze, inflictions/reactions, triggers, crit counters.
(function () {
  const E = globalThis.Endfield;
  const MAX_SP = 300, SP_REGEN_PER_SECOND = 8, SWITCH_BACK_LOCK = 1, BASIC_ATTACK_RESET_GAP = 1, UE_PER_100_SP = 6.5, COMBO_WINDOW = 10, DEFAULT_ACTION_DURATION = 1, DEFAULT_DODGE_DURATION = 0.5, ENEMY_CHARGE_TIME = 1, CHARGE_INTERRUPT_STAGGER = 20; // charge time and interrupt stagger are placeholders (not in the game data)
  const INSTANT_ACTIONS = ['Tactical', 'TakeDamage', 'EnemyCharge']; // no time, no lock
  const OPERATOR_ACTION_PREFIX = 'Operator:'; // entry.action of an operator's own manual input (definition.customActions)

  class Team {
    constructor(startingSP) { this.sp = startingSP; this.spSyncedAt = 0; this.spRegenPausedUntil = 0; this.stacks = {}; }
    syncSP(time) {
      const regenFrom = Math.max(this.spSyncedAt, this.spRegenPausedUntil);
      if (time > regenFrom) this.sp = Math.min(MAX_SP, this.sp + SP_REGEN_PER_SECOND * (time - regenFrom));
      this.spSyncedAt = Math.max(this.spSyncedAt, time);
    }
    addSP(amount, time) { this.syncSP(time); this.sp = amount > 0 ? Math.min(MAX_SP, this.sp + amount) : this.sp + amount; }
    // Stacks expire individually; at the cap the oldest is replaced.
    addStacks(name, count, duration, cap, now) {
      const list = (this.stacks[name] = (this.stacks[name] || []).filter((stack) => stack.expires > now));
      for (let i = 0; i < count; i++) {
        list.push({ expires: now + duration, record: this.simulation && this.simulation.logEffect('Team', name, { end: now + duration, stack: true }) });
        if (list.length > cap) { const removed = list.shift(); if (this.simulation) this.simulation.endEffect(removed.record); }
      }
    }
    countStacks(name, now) { return (this.stacks[name] || []).filter((stack) => stack.expires > now).length; }
    consumeStacks(name, count = Infinity, now) { // oldest first; closes the timeline records; returns how many were consumed
      const list = (this.stacks[name] || []).filter((stack) => stack.expires > now), taken = list.splice(0, Math.min(count, list.length));
      for (const stack of taken) if (this.simulation) this.simulation.endEffect(stack.record);
      this.stacks[name] = list;
      return taken.length;
    }
    // Link: team stacks (max 4) with their own timers. A Battle Skill / Ultimate sees the stacks present when it starts and consumes exactly those when it ends.
    addLink(count, duration, now) {
      const list = (this.links = (this.links || []).filter((link) => link.expires > now));
      for (let i = 0; i < count; i++) {
        list.push({ expires: now + duration, record: this.simulation && this.simulation.logEffect('Team', 'Link', { end: now + duration, stack: true, icon: 'Link' }) });
        if (list.length > 4) { const removed = list.shift(); if (this.simulation) this.simulation.endEffect(removed.record); }
      }
    }
    activeLinks(now) { return (this.links || []).filter((link) => link.expires > now); }
    removeLinks(entries, now) { this.links = (this.links || []).filter((link) => !entries.includes(link)); for (const link of entries) if (this.simulation) this.simulation.endEffect(link.record); }
  }

  class EnemyState {
    constructor(data) { this.data = data; this.stagger = 0; this.staggeredUntil = -Infinity; this.finisherUsed = false; this.damageTaken = 0; this.chargeUntil = -Infinity; this.defeated = false; }
    hpFraction() { return Math.max(0, 1 - this.damageTaken / this.data.hp); } // from the damage dealt so far
    finisherPending(time) { return this.isStaggered(time) && !this.finisherUsed; } // one Finisher per Staggered window
    isStaggered(time) { return time < this.staggeredUntil; }
    addStagger(amount, time) {
      if (this.isStaggered(time)) return;
      const before = this.stagger;
      this.stagger += amount;
      for (const node of this.data.staggerNodes || []) if (before < node && this.stagger >= node && this.simulation) this.simulation.emit('StaggerNode', {});
      if (this.stagger >= this.data.staggerCapacity) { this.stagger = 0; this.staggeredUntil = time + this.data.staggeredRecovery; this.finisherUsed = false; if (this.simulation) this.simulation.logEffect('Enemy', 'Staggered', { end: this.staggeredUntil, icon: 'Staggered' }); if (this.simulation) this.simulation.emit('EnemyStaggered', {}); }
    }
    forDamage(time) {
      return { tier: this.data.tier, defense: this.data.defense, resistance: this.data.resistance, staggered: this.isStaggered(time), resistanceShred: this.status.resistanceShred(time), modifiers: this.status.modifiers(time), tags: this.status.tags(time) };
    }
  }

  const cloneData = (value) => (Array.isArray(value) ? value.map(cloneData) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cloneData(item)])) : value);

  class OperatorState {
    constructor(member, setBonuses) {
      this.definition = member.operator; this.name = member.operator.name; this.potential = member.potential || 0;
      this.sheet = E.buildStatSheet({ ...member, setBonuses });
      this.ultimateEnergy = member.startUltimateEnergy || 0;
      this.lockEnd = 0; this.basicAttackIndex = 0; this.lastAttackEnd = -Infinity; this.switchedAwayAt = -Infinity;
      this.effects = {}; this.flags = cloneData(member.operator.initialFlags || {}); // initialFlags: { name: value } on the operator definition, copied fresh for every simulation
      this.stacks = {}; this.stackCounter = 0; this.critCounters = { overall: 0, skill: 0 };
      const piecesPerSet = {};
      for (const piece of member.gearPieces || []) if (piece.set) piecesPerSet[piece.set] = (piecesPerSet[piece.set] || 0) + 1;
      const setTriggers = Object.entries(piecesPerSet).filter(([name, count]) => count >= 3 && setBonuses[name]).flatMap(([name]) => setBonuses[name].triggers || []);
      this.triggers = [...(this.definition.triggers || []), ...((member.weapon && member.weapon.triggers) || []), ...setTriggers].map((trigger) => ({ ...trigger, lastFired: -Infinity }));
      this.form = null; this.formUntil = -Infinity; this.sequenceKey = 'base'; this.comboWindowUntil = -Infinity;
      this.consumable = member.consumable || null; // food: activates once when the battle starts
      this.tactical = member.tactical || null; this.tacticalUses = this.tactical ? this.tactical.maxUses : 0;
      this.hpPercent = 100; this.shield = null; // HP only changes through Take Damage actions
      const combo = this.definition.kit && this.definition.kit.comboSkill; // combo skill trigger conditions open a 10s window
      for (const windowTrigger of (combo && combo.windowTriggers) || []) this.triggers.push({ on: windowTrigger.on, by: 'any', when: windowTrigger.when, apply: (context) => { this.comboWindowUntil = context.now + COMBO_WINDOW; if (windowTrigger.capture) this.comboCapture = windowTrigger.capture(context); }, lastFired: -Infinity });
    }
    inForm(name, now) { return this.form === name && this.formUntil > now; }
    currentForm(now) { return this.form && this.formUntil > now ? ((this.definition.kit.forms || {})[this.form] || {}) : null; }
    activeSequence(now) { const form = this.currentForm(now); return form && form.basicAttackSequence ? { key: this.form, sequence: typeof form.basicAttackSequence === 'function' ? form.basicAttackSequence(this.potential) : form.basicAttackSequence } : { key: 'base', sequence: this.definition.kit.basicAttackSequence }; }
    ultimateEnergyMax(now) { this.sheet.currentTime = now; return this.sheet.ultimateEnergyCost(this.definition.ultimateEnergyCost || 0); } // the pool equals the (modified) ultimate cost
    addUltimateEnergyDirect(amount, now, ignoreBlock = false) { // no efficiency; overflow is lost
      if (amount > 0 && !ignoreBlock && (this.flags.blockUltimateEnergyUntil || 0) > now) return;
      const max = this.ultimateEnergyMax(now);
      this.ultimateEnergy = max > 0 && amount > 0 ? Math.max(this.ultimateEnergy, Math.min(max, this.ultimateEnergy + amount)) : this.ultimateEnergy + amount;
    }
    receiveUltimateEnergy(amount, now, ignoreBlock = false) { // blocked while e.g. a form forbids gaining UE (unless ignoreBlock); efficiency scales gains
      this.sheet.currentTime = now;
      this.addUltimateEnergyDirect(amount * (1 + this.sheet.sum('UltimateEfficiency')), now, ignoreBlock);
      if (this.simulation) this.simulation.checkTacticals();
    }
    // Stackable effect: every stack has its own timer; at the cap the oldest stack is replaced.
    addStacks(name, count, { modifiers, duration, maxStacks }, now) {
      const stacks = (this.stacks[name] = (this.stacks[name] || []).filter((stack) => {
        if (stack.expires > now) return true;
        this.sheet.removeModifiersFrom(stack.source); return false;
      }));
      for (let i = 0; i < count; i++) {
        if (stacks.length >= maxStacks) { const removed = stacks.shift(); this.sheet.removeModifiersFrom(removed.source); if (this.simulation) this.simulation.endEffect(removed.record); }
        const source = `stack:${name}:${this.stackCounter++}`;
        const record = this.simulation && !this.simulation.suppressOperatorLog ? this.simulation.logEffect(this.name, name, { end: now + duration, stack: true, icon: E.iconForModifiers(modifiers) }) : null;
        stacks.push({ expires: now + duration, source, record });
        this.sheet.addModifiers(modifiers.map((m) => ({ ...m, expires: now + duration })), source);
      }
    }
    stackCount(name, now) { return (this.stacks[name] || []).filter((stack) => stack.expires > now).length; }
    // Same-named effect: replaced and refreshed. `state` carries values such as stack amounts.
    setEffect(name, modifiers, duration, now, state, icon) {
      if (this.simulation && !this.simulation.suppressOperatorLog) this.simulation.logEffect(this.name, name, { end: now + duration, icon: icon || E.iconForModifiers(modifiers) });
      this.sheet.removeModifiersFrom('effect:' + name);
      this.sheet.addModifiers(modifiers.map((m) => ({ ...m, expires: now + duration })), 'effect:' + name);
      this.effects[name] = { state, expires: now + duration };
    }
  }

  class AbilityContext { // what ability scripts see
    constructor(simulation, operator) { Object.assign(this, { simulation, operator, team: simulation.team, enemy: simulation.enemy, potential: operator.potential }); }
    get now() { return this.simulation.now; }
    wait(seconds) { return { seconds }; }
    warn(text) { this.simulation.warn(`${this.operator.name}: ${text}`); } // shows in the warning list (and counts for the optimizer)
    lockFor(seconds) { this.operator.lockEnd = this.now + seconds; }
    spendSkillPoints(cost) {
      this.team.addSP(-cost, this.now);
      this.shareUltimateEnergyFromSkillPoints(cost);
      if (this.team.sp < 0) this.simulation.warn(`SP negative (${this.team.sp.toFixed(1)}) after ${this.operator.name} cast`);
    }
    restoreSkillPoints(amount) { this.team.addSP(amount, this.now); this.simulation.emit('SPRestored', { source: this, amount }); } // fires 'restored' triggers; returns do not
    returnSkillPoints(amount) { this.team.addSP(amount, this.now); this.shareUltimateEnergyFromSkillPoints(-amount); this.simulation.emit('SkillSPReturned', { source: this, amount }); }
    shareUltimateEnergyFromSkillPoints(netSkillPoints) { // every operator, unless its definition opts out
      for (const op of this.simulation.operators) {
        if (!op.definition.cannotGainUltimateEnergyFromSkillPoints) op.receiveUltimateEnergy((UE_PER_100_SP * netSkillPoints) / 100, this.now);
      }
    }
    snapshotAttacker() { this.operator.sheet.currentTime = this.now; return this.operator.sheet.snapshot(); }
    applyInfliction(element, stacks = 1) { for (let i = 0; i < stacks; i++) this.enemy.status.applyInfliction(this, element); this.simulation.emit('InflictionBatch', { source: this, element, stacks }); }
    applyReaction(element, level, options) { this.enemy.status.applyReaction(this, element, level, options); }
    applyArtsBurst(element, options) { this.enemy.status.applyArtsBurst(this, element, options); } // options.scale multiplies the Burst's damage
    applyVulnerable(stacks = 1) { this.enemy.status.applyVulnerable(this, stacks); }
    applyPhysicalStatus(kind, options) { return this.enemy.status.applyPhysicalStatus(this, kind, options); } // -> { effective, stacksConsumed }
    consumeReaction(name) { return this.enemy.status.consumeReaction(name, this); }
    consumeInfliction(element, maxStacks) { return this.enemy.status.consumeInfliction(element, this, 'InflictionConsumed', maxStacks); } // maxStacks: take only that many (default all) // fires InflictionConsumed
    absorbInfliction(element) { return this.enemy.status.consumeInfliction(element, this, 'InflictionAbsorbed'); } // same, but fires InflictionAbsorbed instead of InflictionConsumed
    gainUltimateEnergy(amount, { ignoreBlock = false } = {}) { this.operator.receiveUltimateEnergy(amount, this.now, ignoreBlock); } // ignoreBlock: gain even while blockUltimateEnergyUntil is active (an operator's own skills during her ultimate)
    dealStagger(amount) { this.enemy.addStagger(amount * (1 + this.operator.sheet.sum('StaggerEfficiency')), this.now); }
    // ---- Susceptibility / Amp announcements: every call below that applies such a modifier fires the matching events by itself ----
    // AmpGained { source, operator, element } once per recipient and Amp element; AmpGranted { source } once when somebody OTHER than the caster receives it; SusceptibilityApplied { source, element } per element.
    announceAmp(recipients, modifiers) {
      const elements = [...new Set(modifiers.filter((m) => m.stat === 'Amp').map((m) => (m.tags || [])[0]))];
      if (!elements.length) return;
      for (const operator of recipients) for (const element of elements) this.simulation.emit('AmpGained', { source: this, operator, element });
      if (recipients.some((operator) => operator !== this.operator)) this.simulation.emit('AmpGranted', { source: this });
    }
    announceSusceptibility(modifiers) {
      for (const element of new Set(modifiers.filter((m) => m.stat === 'Susceptibility').map((m) => (m.tags || [])[0]))) this.simulation.emit('SusceptibilityApplied', { source: this, element });
    }
    applyEffect(name, modifiers, duration, state) { // effect on the caster; fires AmpGained for Amp modifiers
      this.operator.setEffect(name, modifiers, duration, this.now, state);
      this.announceAmp([this.operator], modifiers);
    }
    controlledOperator() { return this.simulation.controlled; }
    applyEffectTo(target, name, modifiers, duration, state, icon) { // an effect on ANY operator (e.g. the controlled one); fires AmpGained (and AmpGranted for others) for Amp modifiers
      target.setEffect(name, modifiers, duration, this.now, state, icon);
      this.announceAmp([target], modifiers);
    }
    removeEffect(target, name) { target.sheet.removeModifiersFrom('effect:' + name); delete target.effects[name]; this.simulation.endEffectsNamed(target.name, name); }
    applyProtection(target, value, duration) { // 'Protected' on an operator; fires ProtectionApplied (Eternal Xiranite)
      this.applyEffectTo(target, 'Protected', [E.mod('Protection', value)], duration, { value }, 'Protection');
      this.simulation.emit('ProtectionApplied', { source: this, target });
    }
    grantShield(target, amount, duration) { // shields are not absorbed (no HP model); the effect and the ShieldApplied event exist for triggers
      this.applyEffectTo(target, 'Shield', [], duration, { amount }, 'Generic_Defense');
      this.simulation.emit('ShieldApplied', { source: this, target, amount });
    }
    applyEnemyEffect(name, modifiers, duration) { // any enemy debuff; Susceptibility modifiers fire SusceptibilityApplied by themselves (one event per element)
      this.enemy.status.setEffect(name, modifiers, duration, this.now);
      this.announceSusceptibility(modifiers);
    }
    applyDynamicEnemyEffect(name, duration, compute) { // compute(time) -> modifiers, re-evaluated at every hit; the elements are read from compute(now)
      this.enemy.status.setDynamicEffect(name, duration, compute);
      this.announceSusceptibility(compute(this.now));
    }
    /** @deprecated use applyEnemyEffect(element + ' Susceptibility', [mod('Susceptibility', value, [element])], duration) - same behaviour (same-element Susceptibility is replaced), one instruction for every effect. */
    applySusceptibility(element, value, duration) { this.applyEnemyEffect(element + ' Susceptibility', [{ stat: 'Susceptibility', value, tags: [element] }], duration); }
    // Event-only statuses (no mechanics yet): OriginiumCrystalsApplied, ImmobilizationApplied, WeaknessApplied, LinkGranted
    /** @deprecated use applyDynamicEnemyEffect(element + ' Susceptibility', duration, (time) => [mod('Susceptibility', valueAt(time), [element])]). */
    applyDynamicSusceptibility(element, duration, valueAt) { this.applyDynamicEnemyEffect(element + ' Susceptibility', duration, (time) => [{ stat: 'Susceptibility', value: valueAt(time), tags: [element] }]); }
    announce(type, details = {}) { this.simulation.emit(type, { source: this, ...details }); }
    grantTreatment(targets) { this.simulation.emit('TreatmentGranted', { source: this, targets: targets || this.simulation.operators }); }
    spendUltimateEnergy(baseCost) { // cost includes Ultimate Energy Cost modifiers; shortfall only warns
      this.operator.sheet.currentTime = this.now;
      const cost = this.operator.sheet.ultimateEnergyCost(baseCost);
      if (this.operator.ultimateEnergy < cost - 1e-9) this.simulation.warn(`${this.operator.name}: ultimate cast with ${this.operator.ultimateEnergy.toFixed(1)}/${cost.toFixed(1)} UE`);
      this.operator.ultimateEnergy -= cost; // tacticals are checked after the cast has resolved (see castSkill)
    }
    enterForm(name, duration) { const record = this.simulation.logEffect(this.operator.name, 'Form: ' + name, { end: this.now + duration }); Object.assign(this.operator, { form: name, formUntil: this.now + duration, formRecord: record, basicAttackIndex: 0 }); }
    extendForm(seconds) { const operator = this.operator; if (!operator.form || operator.formUntil <= this.now) return false; operator.formUntil += seconds; if (operator.formRecord) operator.formRecord.end = operator.formUntil; return true; } // lengthens the running form (Laevatain P5)
    takeControl() { const simulation = this.simulation, operator = this.operator; if (simulation.controlled !== operator) { simulation.controlled.switchedAwayAt = this.now; simulation.controlled.basicAttackIndex = 0; operator.basicAttackIndex = 0; simulation.controlled = operator; } } // like Switch: "becomes the controlled operator" (Laevatain's ultimate)
    // Hits of one cast can be spread over time WITHOUT delaying anything else: the whole script resolves at cast start, advance() only moves the timestamp of what follows.
    advance(seconds) { this.timeOffset = (this.timeOffset || 0) + seconds; this.simulation.virtualOffset = this.timeOffset; }
    // Random outcomes [{ p, kind: 'effect'|'damage'|'heal', priority?, ...payload }].
    //  - Same kind + averageable: mean mode averages everything (weights = chances); median mode takes the most likely outcome(s), equal chances still averaged.
    //  - Different kinds (or averageable = false): ALWAYS a single outcome (median): the most likely; ties go to the highest `priority` (then Effect > Damage > Heal).
    resolveRandom(outcomes, averageable = true) {
      const total = outcomes.reduce((sum, o) => sum + o.p, 0), best = Math.max(...outcomes.map((o) => o.p));
      const mixedKinds = new Set(outcomes.map((o) => o.kind)).size > 1, top = outcomes.filter((o) => o.p >= best - 1e-9);
      if (!mixedKinds && averageable) {
        if (this.simulation.criticalMode !== 'median') return outcomes.map((outcome) => ({ outcome, weight: outcome.p / total }));
        return top.map((outcome) => ({ outcome, weight: 1 / top.length }));
      }
      const order = { effect: 0, damage: 1, heal: 2 }, priority = (o) => (o.priority === undefined ? -Infinity : o.priority);
      return [{ outcome: [...top].sort((x, y) => priority(y) - priority(x) || (order[x.kind] ?? 3) - (order[y.kind] ?? 3))[0], weight: 1 }];
    }
    // Same as resolveRandom, for expected-value style randomness: counterTable (usually an object in operator.flags) accumulates every outcome's chance per name and a pick costs 1,
    // so over many rolls each outcome happens about as often as its chance says. Always returns ONE outcome (the highest accumulated chance; ties go to priority, then Effect > Damage > Heal).
    resolveRandom2(counterTable, outcomes) {
      for (const outcome of outcomes) outcome.p = counterTable[outcome.name] = outcome.p + (counterTable[outcome.name] ?? 0);
      const result = this.resolveRandom(outcomes, false)[0].outcome;
      counterTable[result.name] -= 1;
      return result;
    }
    // Effects on any operator (target = an operator object: ability.operator, ability.controlledOperator(), simulation.operators[i] ...)
    addStacks(target, name, count, spec) { target.addStacks(name, count, spec, this.now); this.announceAmp([target], spec.modifiers || []); } // spec: { modifiers, duration, maxStacks }
    stackCount(target, name) { return target.stackCount(name, this.now); }
    // Team stacks (ability.team.addStacks(...)): consume them (oldest first, count optional = all) and read them
    consumeTeamEffects(name, count = Infinity) { return this.team.consumeStacks(name, count, this.now); } // returns how many were consumed
    countTeamEffects(name) { return this.team.countStacks(name, this.now); }
    get consumedLink() { return Boolean(this.linkStacks); } // true for a Battle Skill / Ultimate that started with Link stacks (they are consumed when it ends)
    consumeStacks(target, name, count = Infinity) { return target.consumeStacks(name, count, this.now); } // returns how many were consumed
    hasEffect(target, name) { return target.hasEffect(name, this.now); }
    effectState(target, name) { return target.hasEffect(name, this.now) ? target.effects[name].state : null; }
    openComboWindow(target = this.operator) { target.comboWindowUntil = this.now + COMBO_WINDOW; } // trigger a combo skill from inside a script
    grantLink(count, duration) { this.team.addLink(count, duration, this.now); this.simulation.emit('LinkGranted', { source: this }); }
    applySlow(duration) { this.enemy.status.applySlow(this, duration); }
    applyWeakness(duration) { this.enemy.status.applyWeakness(this, duration); }
    applyCrystals(duration, options) { this.enemy.status.applyCrystals(this, duration, options); }
    consumeCrystals(options) { return this.enemy.status.consumeCrystals(this, options); }
    setLabel(text) { if (this.record) this.record.label = text; } // action name shown in the sequence
    trackState(name, duration) { return this.simulation.logEffect(this.operator.name, name, { end: this.now + duration, stack: true }); } // UI-only state (stances, arrays)
    endState(record) { this.simulation.endEffect(record); }
    background(generator) { this.simulation.runAbility(generator, this, true); } // keeps running after the ability's lock ends
    applyImprisonment(duration, onNaturalEnd) { this.enemy.status.applyImprisonment(this, duration, onNaturalEnd); }
    endImprisonment() { this.enemy.status.endImprisonment(); }
    extendLift(until) { this.enemy.status.extendLift(until); }
    hit(instance) { this.simulation.dealDamage(this.operator, this.snapshotAttacker(), this.linkStacks && instance.linkStacks === undefined ? { ...instance, linkStacks: this.linkStacks } : instance, this); }
  }

  class Simulation {
    // team: [{ operator, potential, weapon, gearPieces, startUltimateEnergy }]; first member starts controlled.
    constructor({ team, enemy, setBonuses = {}, criticalMode = 'mean', startingSP = 200, initialStagger = 0, startStaggeredFor = 0 }) {
      this.operators = team.map((member) => new OperatorState(member, setBonuses));
      this.team = new Team(startingSP); this.enemy = new EnemyState(E.completeEnemy(enemy)); this.criticalMode = criticalMode;
      this.controlled = this.operators[0]; this.now = 0; this.events = []; this.sequenceNumber = 0;
      this.damageLog = []; this.warnings = []; this.timeline = []; this.listeners = []; this.eventLog = [];
      this.enemy.status = new E.StatusEngine(this); this.triggerDepth = 0; this.flags = {}; this.effectTimeline = []; this.orderCounter = 0; this.currentEntryIndex = undefined; this.suppressOperatorLog = false; this.virtualOffset = 0;
      for (const operator of this.operators) operator.simulation = this;
      this.team.simulation = this; this.enemy.simulation = this;
      this.enemy.stagger = initialStagger; // e.g. a boss phase that starts Staggered:
      if (startStaggeredFor > 0) this.enemy.staggeredUntil = startStaggeredFor;
    }
    emit(type, details) { this.eventLog.push({ time: this.now, type, ...details, source: details.source && details.source.operator.name }); for (const listener of this.listeners) listener(type, details); if (type === 'SkillCast') this.activateArmedEffects(details);
      this.dispatchTriggers(type, details); }
    // trigger: { on, by: 'self' | 'any', cooldown, when({event, owner, simulation, now}), apply({event, owner, simulation, now}) }
    dispatchTriggers(type, event) {
      if (this.triggerDepth > 8) return;
      this.triggerDepth++;
      for (const owner of this.operators) {
        for (const trigger of owner.triggers) {
          if (trigger.on !== type) continue;
          if ((trigger.by || 'self') === 'self' && (!event.source || event.source.operator !== owner)) continue;
          const time = this.now + this.virtualOffset; // hits spread over a cast keep their own time for cooldowns
          const context = { event, owner, simulation: this, now: this.now };
          const key = trigger.cooldownKey ? trigger.cooldownKey(context) : ''; // optional: a separate cooldown per key (e.g. per operator)
          trigger.firedAt = trigger.firedAt || {};
          if (time - (trigger.firedAt[key] === undefined ? -Infinity : trigger.firedAt[key]) < (trigger.cooldown || 0)) continue;
          if (trigger.when && !trigger.when(context)) continue;
          trigger.firedAt[key] = time;
          if (trigger.give) this.giveEffect(trigger.give, context);
          if (trigger.apply) trigger.apply(context);
        }
      }
      this.triggerDepth--;
    }
    applyToTeam(name, modifiers, duration) { this.giveEffect({ to: 'team', name, mods: modifiers, duration }, { owner: this.operators[0], now: this.now, event: {} }); }
    dealDamage(operator, snapshot, instance, source = { operator }) {
      const result = E.computeDamage(instance, snapshot, this.enemy.forDamage(this.now), { criticalMode: this.criticalMode });
      this.damageLog.push({ time: this.now + this.virtualOffset, entry: this.currentEntryIndex !== undefined ? this.currentEntryIndex : source.entryIndex, operator: operator.name, element: instance.element, category: instance.category, subtype: instance.subtype, label: instance.label, multiplier: instance.multiplier, damage: result.damage, factors: result.factors });
      if (instance.subtype !== 'DoT') { // expected-value crit counters: +crit rate per hit, event at 1
        const counters = operator.critCounters, rate = Math.min(1, snapshot.criticalRate + (instance.extraCriticalRate || 0));
        const advance = (key, scope) => { counters[key] += rate; if (counters[key] >= 1 - 1e-9) { counters[key] -= 1; this.emit('CriticalHit', { source, scope }); } };
        advance('overall', 'overall');
        if (instance.category === 'BattleSkill' || instance.category === 'ComboSkill') advance('skill', 'skill');
      }
      this.enemy.damageTaken += result.damage;
      if (!this.enemy.defeated && this.enemy.damageTaken >= this.enemy.data.hp) { this.enemy.defeated = true; this.emit('EnemyDefeated', { source }); } // the enemy would die now
      if (['BattleSkill', 'ComboSkill', 'Ultimate'].includes(instance.category) && this.enemy.chargeUntil > this.now + this.virtualOffset) { // a skill hit interrupts the enemy's charge
        this.enemy.chargeUntil = -Infinity; this.endEffect(this.enemy.chargeRecord);
        if (source.dealStagger) source.dealStagger(CHARGE_INTERRUPT_STAGGER); else this.enemy.addStagger(CHARGE_INTERRUPT_STAGGER, this.now);
        this.emit('EnemyChargeInterrupted', { source });
      }
      this.emit('DamageDealt', { source, category: instance.category, subtype: instance.subtype, element: instance.element });
      return result.damage;
    }
    // Effect timeline for the UI. target: operator name | 'Team' | 'Enemy'. Same-named non-stack effects refresh instead of duplicating.
    logEffect(target, name, { detail = '', end = Infinity, stack = false, icon, level } = {}) {
      if (!stack) {
        const open = this.effectTimeline.find((r) => r.target === target && r.name === name && !r.stack && r.end > this.now);
        if (open) { open.end = end; open.detail = detail || open.detail; if (level) open.level = level; return open; }
      }
      const record = { target, name, detail, stack, icon, level, start: this.now, end, entry: this.currentEntryIndex, order: ++this.orderCounter, endOrder: Infinity, endEntry: undefined };
      this.effectTimeline.push(record);
      return record;
    }
    logInstant(target, name, detail = '', icon, level) { const record = this.logEffect(target, name, { detail, stack: true, icon, level }); this.endEffect(record); return record; }
    endEffect(record, time = this.now) { if (record && record.end > time) { record.end = time; record.endOrder = ++this.orderCounter; record.endEntry = this.currentEntryIndex; } }
    endEffectsNamed(target, name) { for (const record of this.effectTimeline) if (record.target === target && record.name === name && record.end > this.now) this.endEffect(record); }
    // Tacticals trigger automatically at ANY moment their condition holds (UE below the threshold) while uses remain, or manually via the Tactical action.
    // The gain is a fraction of the recipient's max UE, is not scaled by Ultimate Efficiency, and IS blocked while a form forbids UE gain (a blocked tactical does not fire).
    useTactical(operator, manual = false) {
      const tactical = operator.tactical;
      if (!tactical || operator.tacticalUses <= 0) return false;
      operator.tacticalUses--;
      if (manual && (operator.flags.blockUltimateEnergyUntil || 0) > this.now) this.warn(`${operator.name}: tactical used while Ultimate Energy gain is blocked`);
      for (const target of tactical.targets === 'team' ? this.operators : [operator]) target.addUltimateEnergyDirect(tactical.gainFraction * target.ultimateEnergyMax(this.now), this.now);
      this.logInstant(operator.name, 'Tactical: ' + tactical.name, manual ? 'manual' : 'auto');
      return true;
    }
    checkTacticals() {
      if (this.checkingTacticals) return;
      this.checkingTacticals = true;
      try {
        let triggered = true;
        while (triggered) {
          triggered = false;
          for (const operator of this.operators) {
            if (!operator.tactical || operator.tacticalUses <= 0) continue;
            const max = operator.ultimateEnergyMax(this.now);
            if (!(max > 0 && operator.ultimateEnergy < operator.tactical.threshold * max - 1e-9)) continue;
            const blockedUntil = operator.flags.blockUltimateEnergyUntil || 0;
            if (blockedUntil > this.now) { // cannot gain UE right now: look again when the block ends
              this.tacticalRechecks = this.tacticalRechecks || new Set();
              if (!this.tacticalRechecks.has(blockedUntil)) { this.tacticalRechecks.add(blockedUntil); this.schedule(blockedUntil, () => this.checkTacticals()); }
              continue;
            }
            this.useTactical(operator); triggered = true;
          }
        }
      } finally { this.checkingTacticals = false; }
    }
    contextFor(operator, category) { const ability = new AbilityContext(this, operator); ability.category = category; return ability; }
    warn(text) { this.warnings.push({ time: this.now, text }); }
    // Operator-defined manual inputs: definition.customActions = [{ key?, name, run: function* (ability) {}, condition?(ability), lock?, category? }]
    customAction(operator, entry) {
      if (!entry.action.startsWith(OPERATOR_ACTION_PREFIX)) return null;
      const key = entry.action.slice(OPERATOR_ACTION_PREFIX.length);
      return (operator.definition.customActions || []).find((spec) => (spec.key || spec.name) === key) || null;
    }
    isInstant(entry, operator) { // custom actions take no time and ignore locks unless they declare a `lock`
      if (INSTANT_ACTIONS.includes(entry.action)) return true;
      const custom = this.customAction(operator, entry);
      return Boolean(custom) && !(custom.lock > 0);
    }
    schedule(time, callback) {
      const entryIndex = this.currentEntryIndex; // scheduled work stays attributed to the action that started it
      const wrapped = () => { const previous = this.currentEntryIndex; this.currentEntryIndex = entryIndex; try { callback(); } finally { this.currentEntryIndex = previous; } };
      this.events.push({ time, order: this.sequenceNumber++, callback: wrapped }); this.events.sort((a, b) => a.time - b.time || a.order - b.order); }
    runUntil(time) {
      while (this.events.length && this.events[0].time <= time) { const event = this.events.shift(); this.now = event.time; event.callback(); }
      this.now = time;
    }
    runAbility(generator, ability, background = false) {
      const step = () => {
        const previousOffset = this.virtualOffset;
        this.virtualOffset = ability ? ability.timeOffset || 0 : 0;
        let next;
        try { next = generator.next(); } finally { this.virtualOffset = previousOffset; }
        if (!next.done) this.schedule(this.now + next.value.seconds, step);
        else if (!background) { this.emit('SkillEnd', { source: ability }); this.releaseArmedEffects(ability); }
      };
      step();
    }

    // actionList: [{ operator: index, action: 'BasicAttack'|'BattleSkill'|'ComboSkill'|'Ultimate'|'Finisher'|'DiveAttack'|'Switch'|'Custom', extraDelay? }]
    run(actionList) {
      let previousStart = 0;
      for (const operator of this.operators) if (operator.consumable) for (const part of E.splitConsumable(operator.consumable)) operator.setEffect(part.name, part.modifiers, operator.consumable.duration, 0, {});
      for (const operator of this.operators) this.emit('BattleStart', { source: { operator } });
      this.checkTacticals();
      actionList.forEach((entry, index) => {
        const operator = this.operators[entry.operator];
        let start = this.isInstant(entry, operator) ? previousStart + (entry.extraDelay || 0) : Math.max(operator.lockEnd, previousStart) + (entry.extraDelay || 0); // tacticals take no time and ignore locks
        if (entry.action === 'Switch') start = Math.max(start, operator.switchedAwayAt + SWITCH_BACK_LOCK);
        this.runUntil(start);
        const record = { index, operator: operator.name, action: entry.action, start };
        this.timeline.push(record);
        const problem = this.invalidReason(entry, operator, start);
        if (problem) { record.invalid = problem; record.end = start; record.controlled = this.controlled.name; record.afterOrder = this.orderCounter; this.warn(`Entry ${index} (${operator.name} ${entry.action}) skipped: ${problem}`); return; }
        previousStart = start;
        this.currentEntryIndex = index;
        this.perform(entry, operator, start, index);
        this.currentEntryIndex = undefined;
        record.end = this.isInstant(entry, operator) ? start : Math.max(start, operator.lockEnd); record.controlled = this.controlled.name; record.afterOrder = this.orderCounter;
      });
      this.horizon = Math.max(0, ...this.operators.map((operator) => operator.lockEnd));
      this.runUntil(this.horizon);
      this.team.syncSP(this.horizon);
      return this.summary();
    }

    // Structural rules (not resource shortfalls): invalid entries are skipped and reported.
    invalidReason(entry, operator, start) {
      const kit = operator.definition.kit || {}, controlled = this.controlled === operator;
      const finisherBlocked = Boolean((operator.currentForm(start) || {}).disablesFinisher);
      switch (entry.action) {
        case 'Finisher':
          if (!controlled) return 'only the controlled operator can perform a Finisher';
          if (finisherBlocked) return 'Finisher is disabled in this form';
          return this.enemy.finisherPending(start) ? null : 'no Finisher available';
        case 'DiveAttack': return controlled ? null : 'only the controlled operator can perform a Dive Attack';
        case 'BasicAttack': return controlled && !finisherBlocked && this.enemy.finisherPending(start) ? 'a Finisher is pending (use Finisher)' : null;
        case 'BattleSkill': return kit.battleSkill ? null : 'operator has no battle skill';
        case 'ComboSkill': return kit.comboSkill ? null : 'operator has no combo skill';
        case 'Ultimate': return kit.ultimate ? null : 'operator has no ultimate';
        case 'PerfectDodge': return controlled ? null : 'only the controlled operator can dodge';
        case 'Tactical': return !operator.tactical ? 'no tactical equipped' : operator.tacticalUses > 0 ? null : 'no tactical uses left';
        default: {
          if (!entry.action.startsWith(OPERATOR_ACTION_PREFIX)) return null;
          const custom = this.customAction(operator, entry);
          if (!custom) return 'unknown operator action';
          if (typeof custom.condition !== 'function') return null;
          const verdict = custom.condition(new AbilityContext(this, operator)); // a string is the reason; false is a generic refusal
          return typeof verdict === 'string' ? verdict : verdict === false ? `${custom.name}: condition not met` : null;
        }
      }
    }

    perform(entry, operator, start, index) {
      const ability = new AbilityContext(this, operator), kit = operator.definition.kit || {};
      ability.category = entry.category || entry.action; ability.entryIndex = index; ability.record = this.timeline[this.timeline.length - 1];
      const castSkill = (category, run) => { // default 1s lock; the skill script may override with lockFor()
        ability.category = category;
        ability.lockFor(DEFAULT_ACTION_DURATION);
        const links = category === 'BattleSkill' || category === 'Ultimate' ? this.team.activeLinks(this.now) : [];
        ability.linkStacks = links.length;
        this.emit('SkillCast', { source: ability, category });
        this.runAbility(run(ability), ability);
        if (links.length) this.team.removeLinks(links, this.now);
        this.checkTacticals();
      };
      if (entry.action === 'Switch') {
        ability.setLabel(this.controlled === operator ? 'Switch (already controlled)' : 'Switch → ' + operator.name);
        if (this.controlled !== operator) { this.controlled.switchedAwayAt = start; this.controlled.basicAttackIndex = 0; operator.basicAttackIndex = 0; this.controlled = operator; }
      } else if (entry.action === 'BattleSkill') {
        castSkill('BattleSkill', kit.battleSkill.run);
      } else if (entry.action === 'ComboSkill') {
        if (operator.comboWindowUntil <= start) this.warn(`${operator.name}: combo skill cast without an open trigger window`);
        operator.comboWindowUntil = -Infinity;
        castSkill('ComboSkill', kit.comboSkill.run);
      } else if (entry.action === 'Ultimate') {
        castSkill('Ultimate', kit.ultimate.run);
      } else if (entry.action === 'Finisher' || entry.action === 'DiveAttack') {
        const isFinisher = entry.action === 'Finisher', spec = (isFinisher ? kit.finisher : kit.dive) || {};
        const duration = spec.duration || (isFinisher ? 2 : 1);
        ability.lockFor(duration); operator.basicAttackIndex = 0; ability.setLabel(isFinisher ? 'Finisher' : 'Dive Attack');
        if (isFinisher) this.enemy.finisherUsed = true;
        this.runAbility((function* () {
          yield ability.wait(spec.wait !== undefined ? spec.wait : duration); // kit.finisher / kit.dive may set `wait`
          ability.hit({ element: kit.basicAttackElement, category: 'BasicAttack', subtype: isFinisher ? 'Finisher' : 'Dive', multiplier: spec.multiplier || (isFinisher ? 9 : 1.8) });
          if (isFinisher) ability.restoreSkillPoints(ability.enemy.data.finisherSP || 0);
          ability.simulation.emit(isFinisher ? 'Finisher' : 'DiveAttack', { source: ability });
        })(), ability);
      } else if (entry.action === 'BasicAttack') {
        const { key, sequence } = operator.activeSequence(start);
        if (operator.sequenceKey !== key) { operator.sequenceKey = key; operator.basicAttackIndex = 0; }
        if (start - operator.lastAttackEnd > BASIC_ATTACK_RESET_GAP || operator.basicAttackIndex >= sequence.length) operator.basicAttackIndex = 0;
        const attack = sequence[operator.basicAttackIndex];
        ability.setLabel((key === 'base' ? '' : ((kit.forms[key] || {}).label || key) + ' ') + `BATK ${operator.basicAttackIndex + 1}` + (attack.finalStrike ? ' (Final Strike)' : ''));
        const isControlled = this.controlled === operator; // non-controlled Final Strikes deal damage only
        operator.basicAttackIndex = attack.finalStrike ? 0 : operator.basicAttackIndex + 1;
        operator.lastAttackEnd = start + attack.duration;
        ability.lockFor(attack.duration);
        this.runAbility((function* () {
          yield ability.wait(attack.wait !== undefined ? attack.wait : attack.duration); // wait, THEN damage + effects (sequence entries may set `wait`)
          ability.hit({ element: kit.basicAttackElement, category: 'BasicAttack', subtype: attack.finalStrike ? 'FinalStrike' : undefined, multiplier: attack.multiplier });
          if (attack.after) attack.after(ability); // optional per-entry effect after the hit (Laevatain's enhanced BATK 3 applies Heat Infliction)
          if (attack.finalStrike && isControlled) {
            const finalStrike = { source: ability, staggerBonus: 0 }; // triggers may add stagger bonus
            ability.simulation.emit('FinalStrike', finalStrike);
            ability.restoreSkillPoints(attack.skillPointsRestored);
            ability.dealStagger(attack.stagger * (1 + finalStrike.staggerBonus));
          }
        })(), ability);
      } else if (entry.action === 'TakeDamage') { // scripted: the operator is hit by an enemy; hp = HP% afterwards (omitted: unchanged)
        const before = operator.hpPercent;
        if (entry.hp !== undefined && entry.hp !== null) operator.hpPercent = entry.hp;
        ability.setLabel(`${operator.name} takes damage` + (entry.hp !== undefined && entry.hp !== null ? ` (HP ${operator.hpPercent}%)` : ''));
        this.emit('OperatorAttacked', { source: ability, target: operator, hpBefore: before, hpAfter: operator.hpPercent, controlled: this.controlled === operator });
      } else if (entry.action === 'EnemyCharge') { // scripted: the enemy starts charging up a skill
        ability.setLabel('Enemy starts charging a skill'); this.enemy.chargeUntil = this.now + ENEMY_CHARGE_TIME;
        this.enemy.chargeRecord = this.logEffect('Enemy', 'Charging', { end: this.enemy.chargeUntil });
        this.emit('EnemyChargeStart', { source: ability });
      } else if (entry.action === 'PerfectDodge') { // +7.5 SP, the team's SP regeneration pauses for 0.5s; the dodge time is operator-dependent (kit.dodge.duration)
        ability.lockFor((kit.dodge && kit.dodge.duration) || DEFAULT_DODGE_DURATION); ability.setLabel('Perfect Dodge');
        ability.restoreSkillPoints(7.5);
        this.team.spRegenPausedUntil = Math.max(this.team.spRegenPausedUntil, this.now + 0.5);
        this.emit('PerfectDodge', { source: ability });
      } else if (entry.action === 'Tactical') {
        this.useTactical(operator, true); ability.setLabel('Tactical: ' + operator.tactical.name);
      } else if (entry.action.startsWith(OPERATOR_ACTION_PREFIX)) { // the operator's own manual input; the script decides what happens (and may ability.warn)
        const custom = this.customAction(operator, entry);
        ability.category = custom.category || 'OperatorAction';
        ability.setLabel(custom.label || custom.name);
        if (custom.lock > 0) ability.lockFor(custom.lock);
        this.emit('OperatorAction', { source: ability, key: custom.key || custom.name });
        this.runAbility(custom.run(ability), ability);
        this.checkTacticals();
      } else if (entry.action === 'Custom') { // scenario/test scripts: { script: function* (ability) {...}, lock?: seconds, category? }
        ability.lockFor(entry.lock || 0);
        if (['BattleSkill', 'ComboSkill', 'Ultimate'].includes(ability.category)) this.emit('SkillCast', { source: ability, category: ability.category });
        this.runAbility(entry.script(ability), ability);
      } else {
        this.warn(`Unsupported action: ${entry.action}`);
      }
    }

    summary() {
      const totalDamage = this.damageLog.reduce((sum, hit) => sum + hit.damage, 0);
      const damageByOperator = {};
      let cumulative = 0, enemyDeathTime = null;
      for (const hit of this.damageLog) {
        damageByOperator[hit.operator] = (damageByOperator[hit.operator] || 0) + hit.damage;
        cumulative += hit.damage;
        if (enemyDeathTime === null && cumulative >= this.enemy.data.hp) enemyDeathTime = hit.time;
      }
      const wastedDamage = Math.max(0, totalDamage - this.enemy.data.hp);
      return { totalDamage, damageByOperator, horizon: this.horizon, dps: totalDamage / (this.horizon || 1), enemyDeathTime, wastedDamage,
        wastedPercent: totalDamage ? (100 * wastedDamage) / totalDamage : 0, finalSP: this.team.sp, warnings: this.warnings,
        timeline: this.timeline, damageLog: this.damageLog };
    }
  }

  E.Simulation = Simulation; E.OperatorState = OperatorState; E.AbilityContext = AbilityContext;
})();
