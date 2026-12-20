// Registers the optional drills and decks. A drill whose file still exports null is skipped,
// so the app runs with whatever is built.
import { registerDrill } from './index.js';
import { registerDeck } from '../items.js';
import { createTextDrill } from './text.js';
import { createEditDrill } from './edit.js';
import { createNumpadDrill } from './numpad.js';
import { createModsDrill } from './mods.js';
import { createMouseDrill } from './mouse.js';
import { APP_DECKS } from '../content/appdecks.js';

for (const [kind, create] of Object.entries({ text: createTextDrill, edit: createEditDrill, numpad: createNumpadDrill, mods: createModsDrill, mouse: createMouseDrill })) {
  if (typeof create === 'function') registerDrill(kind, create);
}
for (const deck of APP_DECKS ?? []) registerDeck(deck);
