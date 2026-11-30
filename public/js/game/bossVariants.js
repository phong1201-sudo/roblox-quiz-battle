// public/js/game/bossVariants.js
// Bosses that reuse another boss's 3D model and attacks, recoloured, with an
// arena of their own. The stage id (e.g. 'mutant') is what the server, the
// question bank and the arena see; visualElement() gives the element whose
// models, attack effects and sounds are reused.

export const BOSS_VARIANTS = {
  // Băng nhân đột biến — the special boss for advanced biology (HSG Sinh 8).
  // The frost titan, mutated: toxic green ice with violet veins.
  mutant: {
    base: 'frost',
    name: 'Băng nhân đột biến',
    emoji: '🧬',
    tint: 0x55ff99,        // body colour is pulled towards this
    tintAmount: 0.6,
    emissive: 0x1f7a3c,    // faint bioluminescent glow
    light: 0x66ff99,
  },
};

/** Element whose models/effects a stage uses ('mutant' → 'frost'). */
export function visualElement(el) {
  const v = BOSS_VARIANTS[String(el || '').toLowerCase()];
  return v ? v.base : el;
}

export function getVariant(el) {
  return BOSS_VARIANTS[String(el || '').toLowerCase()] || null;
}
