import type { CardDefinition, CardSlotState } from '../types';

const DEFAULT_PRESETS = [
  'Drop Valkyrie in the middle',
  'Fireball the right bridge',
  'Deploy Knight at the left bridge',
  'Drop Archers behind king tower',
];

const DEFAULT_COMPOUND = 'Drop Valkyrie in the middle, then Fireball the right bridge.';

const TROOP_LOCATIONS = [
  'in the middle',
  'at the left bridge',
  'behind king tower',
  'at the right bridge',
];

/**
 * Generates legal quick-command presets and a two-step compound callout
 * tailored to the player's currently available 4-card hand.
 */
export function buildHandPresets(
  handCards: CardSlotState[] = [],
  cardsCatalog: CardDefinition[] = []
): { compoundCommand: string; quickCommands: string[] } {
  const available = handCards.filter((c) => c.available && c.name && c.name !== 'Unknown');
  if (available.length === 0) {
    return { compoundCommand: DEFAULT_COMPOUND, quickCommands: DEFAULT_PRESETS };
  }

  const catalogMap = new Map(cardsCatalog.map((c) => [c.name, c]));
  const isSpell = (name: string) => Boolean(catalogMap.get(name)?.anywhere_deploy);

  const hasValkyrie = available.some((c) => c.name === 'Valkyrie');
  const hasFireball = available.some((c) => c.name === 'Fireball');

  let compoundCommand = DEFAULT_COMPOUND;
  if (!(hasValkyrie && hasFireball)) {
    const first = available[0];
    const second = available[1] || available[0];
    const firstAction = isSpell(first.name)
      ? `${first.name} the left bridge`
      : `Drop ${first.name} in the middle`;
    const secondAction = isSpell(second.name)
      ? `${second.name} the right bridge`
      : `drop ${second.name} at the right bridge`;
    compoundCommand =
      available.length >= 2 ? `${firstAction}, then ${secondAction}.` : `${firstAction}.`;
  }

  let troopIdx = 0;
  const quickCommands = available.slice(0, 4).map((slot) => {
    if (isSpell(slot.name)) {
      return `${slot.name} the right bridge`;
    }
    const loc = TROOP_LOCATIONS[troopIdx % TROOP_LOCATIONS.length];
    troopIdx += 1;
    return `Drop ${slot.name} ${loc}`;
  });

  return { compoundCommand, quickCommands };
}
