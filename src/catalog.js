import { Swords, Orbit, Anvil, Leaf, Ghost, Zap, Waves, Flame, Flower, Wind, Sun, Snowflake } from 'lucide'

export const roster = [
  ['ronin', 'Rush Slash', '#ff4425', Swords, 'Close the gap with a fast, sweeping strike.', 'Crescent', 'Send a rising energy blade to intercept a jump.'],
  ['vanta', 'Void Orb', '#9856ef', Orbit, 'Keep your distance and cast an orb across the arena.', 'Gravity Well', 'Pull a nearby opponent into striking range.'],
  ['brass', 'Piston Smash', '#ffad21', Anvil, 'Punish an opening with a heavy piston blow.', 'Shock Ram', 'Rush forward with a shoulder tackle. A hit can interrupt it.'],
  ['jade', 'Double Kick', '#2cde91', Leaf, 'Chain two close kicks in quick succession.', 'Mantis Fan', 'Toss a high spinning disc. Opponents can duck it.'],
  ['specter', 'Phase Lunge', '#bfd4d9', Ghost, 'Slip forward to strike from just outside punching distance.', 'Phase Rift', 'Send a low rift under a standing guard.'],
  ['volt', 'Arc Bolt', '#ffdf30', Zap, 'Fire a fast bolt to interrupt your opponent.', 'Aftershock', 'Rush in with a knee strike.'],
  ['tide', 'Undertow', '#12d5ce', Waves, 'Send a low wave along the ground.', 'Riptide', 'Pull an opponent closer with a water harpoon.'],
  ['cinder', 'Eruption', '#ff7025', Flame, 'Unleash a slow, powerful blast from the ground.', 'Molten Shot', 'Lob a slow magma boulder to cover your advance.'],
  ['orchid', 'Thorn Volley', '#f45397', Flower, 'Fire a volley of three thorns.', 'Briar Trap', 'Raise a low row of spikes at close range.'],
  ['gale', 'Rising Gust', '#76d5ff', Wind, 'Catch an airborne opponent with a rising gust.', 'Cyclone', 'Launch a nearby opponent with an uppercut.'],
  ['regent', 'Sunburst', '#f0cf84', Sun, 'Blast a nearby opponent with a burst of solar energy.', 'Solar Disc', 'Throw a golden blade on a level path.'],
  ['zero', 'Ice Lance', '#2475ff', Snowflake, 'Hurl a spear of ice across the arena.', 'Frost Step', 'Slide into a low strike under a standing guard.'],
].map(([id, power, color, icon, tip, skill, secondary]) => ({ id, name: id[0].toUpperCase() + id.slice(1), power, color, icon, tip, skill, secondary }))

export const fighters = Object.fromEntries(roster.map(item => [item.id, item]))
export { stages } from './shared/stages.js'
export const difficulty = ['Easy', 'Normal', 'Hard']
export const modes = ['VS CPU', 'Local', 'Online']
export const portrait = id => '/fighters/' + id + '.webp'
export const thumbnail = id => '/fighters/' + id + '-sm.webp'
export const stageArt = index => '/stages/' + index + '.webp'
export const stageThumb = index => '/stages/' + index + '-sm.webp'
