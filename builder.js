// Sequence-builder logic (no DOM): UI state -> simulation -> view model. Used by ui.js and unit tests.
(function () {
  const E = globalThis.Endfield, D = E.data;
  const SLOT_KEYS = ['armor', 'gloves', 'kit1', 'kit2'];
  const ACTIONS = [['BasicAttack', 'BATK'], ['BattleSkill', 'Battle'], ['ComboSkill', 'Combo'], ['Ultimate', 'Ult'], ['Finisher', 'Finish'], ['DiveAttack', 'Dive'], ['Switch', 'Switch'], ['PerfectDodge', 'Dodge'], ['TakeDamage', 'Hit']]
  const ENEMY_ACTIONS = [['EnemyCharge', 'Charge']];
  const COLUMNS = 6; // 4 operators, Team (+ battlefield), Enemy

  const newSlot = (op = '', weapon = '', gear = []) => ({
    op, potential: 0, weapon, consumable: '', tactical: '', ue: 'empty', rule: '',
    gear: { armor: gear[0] || '', gloves: gear[1] || '', kit1: gear[2] || '', kit2: gear[3] || '' },
    locks: { armor: false, gloves: false, kit1: false, kit2: false, weapon: false, consumable: false, set: false },
  });
  // ---------- per-operator loadouts ----------
  // Equipment, potential, UE, rule, consumable and tactical belong to the OPERATOR: choosing an operator for a slot loads what that operator wore last
  // (state.loadouts), or the operator's defaults the first time. Operator definition fields (all optional):
  //   defaultEquipment: { weapon, armor, gloves, kit1, kit2 }   missing / unknown entries stay empty ("-"); consumable and tactical are never defaulted
  //   defaultPotential: 0..5   otherwise 5 for 4 and 5 star operators, 0 for 6 star operators
  const defaultPotential = (operator) => operator.defaultPotential !== undefined ? Math.max(0, Math.min(5, Math.round(operator.defaultPotential))) : (operator.stars || 6) <= 5 ? 5 : 0;
  function defaultSlot(opKey) {
    const operator = D.operators[opKey], slot = newSlot(opKey);
    if (!operator) return slot;
    const equipment = operator.defaultEquipment || {};
    slot.potential = defaultPotential(operator);
    if (equipment.weapon && D.weapons[equipment.weapon] && D.weapons[equipment.weapon].type === operator.weaponType) slot.weapon = equipment.weapon;
    for (const key of SLOT_KEYS) if (equipment[key] && D.gear.byName(equipment[key])) slot.gear[key] = equipment[key];
    return slot;
  }
  const cloneSlot = (slot) => JSON.parse(JSON.stringify(slot));
  // Puts opKey ('' = empty) into slot `index`; the previous operator's setup is remembered for when it comes back.
  function selectOperator(state, index, opKey) {
    state.loadouts = state.loadouts || {};
    const current = state.team[index];
    if (current && current.op) state.loadouts[current.op] = cloneSlot(current);
    if (!opKey) { state.team[index] = newSlot(); return; }
    const saved = state.loadouts[opKey], fresh = defaultSlot(opKey);
    state.team[index] = saved ? { ...fresh, ...cloneSlot(saved), op: opKey, gear: { ...fresh.gear, ...saved.gear }, locks: { ...fresh.locks, ...saved.locks } } : fresh;
  }

  const defaultState = () => ({
    team: [defaultSlot('ZhuangFangyi'), newSlot(), newSlot(), newSlot()],
    loadouts: {}, enemy: (E.enemyList()[0] || [''])[0], enemyLevel: null, crit: 'mean', startSP: 200, initialStagger: 0, startStaggeredFor: 0,
    actions: ['BattleSkill', 'BasicAttack', 'BasicAttack', 'BasicAttack', 'BasicAttack', 'BasicAttack'].map((action) => ({ slot: 0, action, extraDelay: 0 })),
  });

  function slotStats(slot) {
    const operator = D.operators[slot.op];
    if (!operator) return null;
    const gearPieces = SLOT_KEYS.map((key) => slot.gear[key]).filter(Boolean).map((name) => D.gear.byName(name)).filter(Boolean);
    const weapon = D.weapons[slot.weapon];
    const sheet = E.buildStatSheet({ operator, potential: slot.potential, weapon, gearPieces, setBonuses: D.gear.setBonuses });
    const consumable = D.consumables && D.consumables[slot.consumable], tactical = D.tacticals && D.tacticals[slot.tactical];
    if (consumable) sheet.addModifiers(consumable.modifiers, 'effect:' + consumable.name); // shown stats include the active consumable
    const strength = sheet.attribute('STR');
    const perSet = {};
    for (const piece of gearPieces) if (piece.set) perSet[piece.set] = (perSet[piece.set] || 0) + 1;
    const activeSets = Object.keys(perSet).filter((name) => perSet[name] >= 3);
    return { operator, weapon, gearPieces, sheet, activeSets, consumable, tactical, ATK: sheet.attack(), STR: strength, AGL: sheet.attribute('AGL'), INT: sheet.attribute('INT'), WIL: sheet.attribute('WIL'),
      HP: (operator.baseStats.HP + sheet.sum('HP') + 5 * strength) * (1 + sheet.sum('HPBonus')) };
  }

  // Shared set-up for simulate() and the optimizer's quickRun(): stats, simulation options and the action list.
  function prepare(state) {
    const stats = state.team.map(slotStats);
    const filled = state.team.map((slot, index) => index).filter((index) => stats[index]);
    const enemy = E.resolveEnemy(state.enemy, state.enemyLevel);
    if (!filled.length || !enemy) return { stats, filled, empty: true };
    const toSim = new Map(filled.map((slotIndex, simIndex) => [slotIndex, simIndex]));
    const members = filled.map((slotIndex) => {
      const slot = state.team[slotIndex], st = stats[slotIndex];
      return { operator: st.operator, potential: slot.potential, weapon: st.weapon, gearPieces: st.gearPieces, consumable: st.consumable, tactical: st.tactical,
        startUltimateEnergy: slot.ue === 'full' ? st.sheet.ultimateEnergyCost(st.operator.ultimateEnergyCost || 0) : 0 };
    });
    const options = { team: members, enemy, setBonuses: D.gear.setBonuses, criticalMode: state.crit, startingSP: state.startSP,
      initialStagger: state.initialStagger, startStaggeredFor: state.startStaggeredFor };
    const simEntries = [], uiToSim = [], simToUi = [];
    state.actions.forEach((action, uiIndex) => {
      const operatorSlot = action.slot === 5 ? filled[0] : action.slot; // scenario events of the Enemy column run on the first operator's lane
      if (!toSim.has(operatorSlot)) return;
      uiToSim[uiIndex] = simEntries.length; simToUi[simEntries.length] = uiIndex;
      simEntries.push({ operator: toSim.get(operatorSlot), action: action.action, extraDelay: action.extraDelay || 0, hp: action.hp });
    });
    return { stats, filled, enemy, options, simEntries, uiToSim, simToUi };
  }

  // Fast path for the optimizer: total damage and warning count only.
  function quickRun(state) {
    const prepared = prepare(state);
    if (prepared.empty) return { damage: 0, warnings: 0 };
    const result = new E.Simulation(prepared.options).run(prepared.simEntries);
    return { damage: result.totalDamage, warnings: result.warnings.length };
  }

  function simulate(state) {
    const prepared = prepare(state), { stats, filled } = prepared;
    const view = { stats, rows: [], filled, error: null };
    if (prepared.empty) return Object.assign(view, { empty: true });
    try {
      const { enemy, uiToSim, simToUi, simEntries } = prepared;
      const sim = new E.Simulation(prepared.options);
      const result = sim.run(simEntries);
      const nameToColumn = new Map(filled.map((slotIndex) => [stats[slotIndex].operator.name, slotIndex]));
      const rows = state.actions.map((entry, index) => {
        const record = uiToSim[index] === undefined ? null : sim.timeline[uiToSim[index]];
        return { index, entry, record, label: record && record.label ? record.label : null, damage: 0, hits: [], effects: Array.from({ length: COLUMNS }, () => []),
          controlled: record ? nameToColumn.get(record.controlled) : undefined };
      });
      const rowForTime = (time) => {
        let found = null;
        for (const row of rows) if (row.record && !row.record.invalid && row.record.start <= time + 1e-9) found = row;
        return found || rows.find((row) => row.record && !row.record.invalid) || null;
      };
      for (const hit of sim.damageLog) {
        const row = hit.entry !== undefined && simToUi[hit.entry] !== undefined ? rows[simToUi[hit.entry]] : rowForTime(hit.time);
        if (row) { row.damage += hit.damage; row.hits.push(hit); }
      }
      // Effects persist: a row lists every effect that is active when it executes, plus effects created or ended by the row itself.
      for (const row of rows) {
        if (!row.record) continue;
        const simIndex = uiToSim[row.index], start = row.record.start, after = row.record.afterOrder;
        for (const effect of sim.effectTimeline) {
          const column = effect.target === 'Team' ? 4 : effect.target === 'Enemy' ? 5 : nameToColumn.get(effect.target);
          if (column === undefined) continue;
          if (effect.start > start + 1e-9) continue; // not applied yet at this row's time (e.g. an effect applied 3s after the cast)
          if (effect.entry !== simIndex && effect.order > after) continue;
          const alive = effect.end > start + 1e-9 || (Math.abs(effect.end - start) <= 1e-9 && effect.endOrder > after);
          if (!alive && effect.endEntry !== simIndex) continue;
          const list = row.effects[column];
          let item = list.find((candidate) => candidate.name === effect.name);
          if (!item) { item = { name: effect.name, count: 0, ended: true, detail: effect.detail, icon: effect.icon, level: 0, alive: 0, endedCount: 0 }; list.push(item); }
          if (effect.level) item.level = Math.max(item.level, effect.level);
          if (!item.icon) item.icon = effect.icon;
          if (alive) { item.alive++; item.ended = false; } else item.endedCount++; // a badge counts live stacks only (stacks replaced at the cap are not shown)
          item.count = item.alive || item.endedCount;
          if (effect.detail) item.detail = effect.detail;
        }
      }
      Object.assign(view, { sim, result, rows, initialControlled: filled[0], finalUE: filled.map((slotIndex, simIndex) => { const op = sim.operators[simIndex]; return [slotIndex, op.ultimateEnergy, op.ultimateEnergyMax(result.horizon), op.tactical ? op.tacticalUses : null]; }),
        finalStagger: { value: sim.enemy.stagger, capacity: enemy.staggerCapacity, staggered: sim.enemy.isStaggered(result.horizon) } });
    } catch (error) { view.error = error; }
    return view;
  }

  // Buttons of one operator column: the standard inputs plus the operator's own (definition.customActions).
  const OPERATOR_ACTION_PREFIX = 'Operator:';
  const actionsFor = (operator) => [...ACTIONS, ...((operator && operator.customActions) || []).map((spec) => [OPERATOR_ACTION_PREFIX + (spec.key || spec.name), spec.name, spec])];
  const actionLabel = (operator, action) => (actionsFor(operator).find(([key]) => key === action) || [])[1] || null;

  // ---------- saving and loading a sequence (.akefseq: plain JSON) ----------
  // Saved: operators with their settings and equipment, and the action list. Not saved: optimizer settings (locks, rules), enemy, start SP and
  // other environment settings. Forward compatible: unknown fields are ignored, missing ones default; unknown names are dropped with a notice.
  const SEQUENCE_FORMAT = 'akefseq', SEQUENCE_VERSION = 1, SEQUENCE_FILE_NAME = 'sequence.akefseq';
  function exportSequence(state) {
    return {
      format: SEQUENCE_FORMAT, version: SEQUENCE_VERSION,
      team: state.team.map((slot) => ({ operator: slot.op || '', potential: slot.potential || 0, weapon: slot.weapon || '', gear: { ...slot.gear }, consumable: slot.consumable || '', tactical: slot.tactical || '', startUltimate: slot.ue === 'full' ? 'full' : 'empty' })),
      actions: state.actions.map((entry) => { const item = { slot: entry.slot, action: entry.action }; if (entry.extraDelay) item.extraDelay = entry.extraDelay; if (entry.hp !== undefined && entry.hp !== null) item.hp = entry.hp; return item; }),
    };
  }
  // Human readable: one slot / one action per line.
  function sequenceToText(state) {
    const data = exportSequence(state), line = (value) => JSON.stringify(value);
    return `{\n  "format": ${line(data.format)},\n  "version": ${data.version},\n  "team": [\n${data.team.map((slot) => '    ' + line(slot)).join(',\n')}\n  ],\n  "actions": [\n${data.actions.map((entry) => '    ' + line(entry)).join(',\n')}\n  ]\n}\n`;
  }
  // Returns { team: [4 slots], actions, notices } or { error }. Does not touch any state.
  function parseSequence(text) {
    let data;
    try { data = JSON.parse(text); } catch (error) { return { error: 'The file is not valid JSON.' }; }
    if (!data || data.format !== SEQUENCE_FORMAT) return { error: 'This is not an Endfield sequence file.' };
    if (!Array.isArray(data.team) || !Array.isArray(data.actions)) return { error: 'The file has no team or actions.' };
    const notices = [], known = (map, key) => Boolean(key) && Object.prototype.hasOwnProperty.call(map || {}, key);
    const team = [0, 1, 2, 3].map((index) => {
      const saved = data.team[index] || {}, slot = newSlot();
      if (saved.operator) {
        if (known(D.operators, saved.operator)) slot.op = saved.operator; else notices.push(`Slot ${index + 1}: unknown operator "${saved.operator}" (left empty).`);
      }
      if (!slot.op) return slot;
      slot.potential = Math.max(0, Math.min(5, Math.round(Number(saved.potential) || 0)));
      if (saved.weapon) { if (known(D.weapons, saved.weapon) && D.weapons[saved.weapon].type === D.operators[slot.op].weaponType) slot.weapon = saved.weapon; else notices.push(`Slot ${index + 1}: weapon "${saved.weapon}" not available (left empty).`); }
      for (const key of SLOT_KEYS) {
        const name = saved.gear && saved.gear[key];
        if (name) { if (D.gear.byName(name)) slot.gear[key] = name; else notices.push(`Slot ${index + 1}: unknown ${key} "${name}" (left empty).`); }
      }
      if (saved.consumable) { if (known(D.consumables, saved.consumable)) slot.consumable = saved.consumable; else notices.push(`Slot ${index + 1}: unknown consumable "${saved.consumable}".`); }
      if (saved.tactical) { if (known(D.tacticals, saved.tactical)) slot.tactical = saved.tactical; else notices.push(`Slot ${index + 1}: unknown tactical "${saved.tactical}".`); }
      slot.ue = saved.startUltimate === 'full' ? 'full' : 'empty';
      return slot;
    });
    const seen = new Set();
    for (const slot of team) if (slot.op) { if (seen.has(slot.op)) { notices.push(`${slot.op} appears twice; the second copy was removed.`); Object.assign(slot, newSlot()); } seen.add(slot.op); }
    const actions = [];
    data.actions.forEach((saved, index) => {
      const slot = Number(saved && saved.slot);
      if (!saved || typeof saved.action !== 'string' || !(slot === 5 || (Number.isInteger(slot) && slot >= 0 && slot < 4))) { notices.push(`Action ${index + 1} is malformed and was skipped.`); return; }
      const entry = { slot, action: saved.action, extraDelay: Math.max(0, Number(saved.extraDelay) || 0) };
      if (saved.hp !== undefined && saved.hp !== null && Number.isFinite(Number(saved.hp))) entry.hp = Math.max(0, Math.min(100, Number(saved.hp)));
      actions.push(entry);
    });
    return { team, actions, notices };
  }
  // Replaces operators, equipment and actions; enemy, crit mode, start SP and the like stay as they are.
  function applySequence(state, parsed) {
    state.loadouts = state.loadouts || {};
    for (const slot of state.team) if (slot.op) state.loadouts[slot.op] = cloneSlot(slot); // what was there is remembered per operator
    state.team = parsed.team; state.actions = parsed.actions; return state; }

  E.builder = { SLOT_KEYS, ACTIONS, ENEMY_ACTIONS, COLUMNS, OPERATOR_ACTION_PREFIX, SEQUENCE_FILE_NAME, newSlot, defaultSlot, defaultPotential, selectOperator, defaultState, slotStats, prepare, quickRun, simulate, actionsFor, actionLabel, exportSequence, sequenceToText, parseSequence, applySequence };
})();
