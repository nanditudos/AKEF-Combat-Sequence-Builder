// Enemy data, filled in by hand. Resolution and fallbacks live in enemy.js:
//
//   Endfield.data.enemies.Key = {
//     name: 'Display name',
//     // optional, level independent (used when a level does not define the stat):
//     tier: 'Common' | 'Advanced' | 'Elite' | 'Alpha' | 'Boss',
//     hp, defense, resistance: { Physical, Heat, Electric, Cryo, Nature },   // resistance values are percentage points (negative allowed, no clamp)
//     staggerCapacity, staggerNodes: [], staggeredRecovery, finisherSP, canBeLifted,
//     // optional level presets: ONLY these levels can be selected (no interpolation). Any stat above can be overridden per level;
//     // resistance is merged element by element.
//     levels: { 70: { hp: 123456 }, 80: { hp: 234567, defense: 120 } },
//     defaultLevel: 80,   // optional; otherwise the highest listed level
//   };
//
// FALLBACKS when a stat is defined neither for the chosen level nor on the enemy (same values as in enemy.js):
//   defense 100, staggerCapacity 60, staggerNodes [], staggeredRecovery 6, finisherSP 25, canBeLifted true, tier 'Common', every resistance 0.
//   hp has no fallback (a placeholder of 1,000,000 is used and the UI marks it "not defined").
(function () {
  Endfield.data.enemies = Endfield.data.enemies || {};
  Endfield.data.enemies.TestDummy = { // placeholder for tests, not a real enemy
    name: 'Test Dummy', tier: 'Common', level: 90, hp: 100000, defense: 100, canBeLifted: true,
    resistance: { Physical: 0, Heat: 0, Electric: 0, Cryo: 0, Nature: 0 },
    staggerCapacity: 100, staggerNodes: [], staggeredRecovery: 5, finisherSP: 20,
  };
})();
