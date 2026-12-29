// Edit these values to change what the game shows and how the levels are laid out.
export const CONFIG = {
  name: 'Arrowout',
  version: '1.1.0',
  studio: 'Foxter Games',
  author: 'Pramodya Bandara',
  year: 2026,

  maxLevel: 90,                          // last level of the game
  stageSize: 30,                         // difficulty steps up every this many levels
  stages: ['Easy', 'Medium', 'Hard'],    // one name per stage (maxLevel / stageSize of them)

  hintsFromLevel: 11,                    // levels below this have unlimited hints
  hintsPerLevel: 3                       // hints per level from hintsFromLevel on
};

/** 0-based stage a level belongs to: levels 1-30 -> 0, 31-60 -> 1, 61-90 -> 2. */
export function stageOf(level) {
  return Math.min(CONFIG.stages.length - 1, Math.floor((Math.max(1, level) - 1) / CONFIG.stageSize));
}