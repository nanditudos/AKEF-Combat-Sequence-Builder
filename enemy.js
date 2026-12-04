// Enemy stat resolution: level presets and fallback values. The data itself lives in enemies.js.
//
// FALLBACK VALUES (used when neither the chosen level nor the enemy itself defines a stat):
//   defense: 100, staggerCapacity: 60, staggerNodes: [], staggeredRecovery: 6, finisherSP: 25, canBeLifted: true, tier: 'Common',
//   resistance: 0 for every element (Physical, Heat, Electric, Cryo, Nature; resistance is merged element by element).
//   hp has NO fallback: an enemy without hp gets the placeholder below and the UI says so.
//
// LOOKUP ORDER for every stat:   levels[chosen level]  ->  the enemy's own (level independent) value  ->  the fallback above.
// No interpolation: only the levels listed in `levels` can be selected. The default level is `defaultLevel` if given, otherwise the highest listed level.
(function () {
  const E = globalThis.Endfield;
  const ELEMENTS = ['Physical', 'Heat', 'Electric', 'Cryo', 'Nature'];
  const ENEMY_DEFAULTS = Object.freeze({
    defense: 100, staggerCapacity: 60, staggerNodes: [], staggeredRecovery: 6, finisherSP: 25, canBeLifted: true, tier: 'Common',
    resistance: Object.freeze(Object.fromEntries(ELEMENTS.map((element) => [element, 0]))),
  });
  const HP_PLACEHOLDER = 1000000; // only so that the simulation can run; flagged with hpDefined: false
  const SPECIAL = ['levels', 'defaultLevel', 'resistances']; // not copied into the resolved enemy as they are

  const resistanceOf = (source) => (source && (source.resistance || source.resistances)) || {};

  // Fills every missing stat of a plain enemy object with the fallback values. Idempotent; returns a new object.
  function completeEnemy(enemy) {
    const result = { ...enemy };
    for (const key of SPECIAL) delete result[key];
    for (const [key, value] of Object.entries(ENEMY_DEFAULTS)) if (key !== 'resistance' && result[key] === undefined) result[key] = Array.isArray(value) ? [...value] : value;
    result.resistance = { ...ENEMY_DEFAULTS.resistance, ...resistanceOf(enemy) };
    result.hpDefined = typeof result.hp === 'number' && Number.isFinite(result.hp);
    if (!result.hpDefined) result.hp = HP_PLACEHOLDER;
    if (result.name === undefined) result.name = 'Enemy';
    return result;
  }

  const levelsOf = (key) => { const data = E.data.enemies[key]; return data && data.levels ? Object.keys(data.levels).map(Number).filter(Number.isFinite).sort((a, b) => a - b) : []; };
  function defaultEnemyLevel(key) {
    const data = E.data.enemies[key], levels = levelsOf(key);
    if (!levels.length) return data && data.level !== undefined ? data.level : null;
    return levels.includes(Number(data.defaultLevel)) ? Number(data.defaultLevel) : levels[levels.length - 1];
  }
  // key + chosen level (null/unknown -> default level) -> complete enemy with the level's stats merged in
  function resolveEnemy(key, level) {
    const data = E.data.enemies[key];
    if (!data) return null;
    const levels = levelsOf(key);
    const chosen = levels.includes(Number(level)) ? Number(level) : defaultEnemyLevel(key);
    const preset = (levels.length && data.levels[chosen]) || {};
    const merged = { ...data, ...preset, resistance: { ...resistanceOf(data), ...resistanceOf(preset) } };
    if (levels.length) merged.level = chosen;
    const resolved = completeEnemy(merged);
    resolved.key = key;
    return resolved;
  }
  // [[key, name]] sorted alphabetically by display name (the enemy dropdown)
  const enemyList = () => Object.entries(E.data.enemies).map(([key, item]) => [key, item.name || key]).sort((a, b) => a[1].localeCompare(b[1]));

  E.ENEMY_DEFAULTS = ENEMY_DEFAULTS;
  Object.assign(E, { completeEnemy, resolveEnemy, enemyLevels: levelsOf, defaultEnemyLevel, enemyList });
})();
