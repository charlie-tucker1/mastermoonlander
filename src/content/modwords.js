// Text for the home-row-mods lab (src/drills/mods.js). Written for this trainer.
//
// MOD_WORDS and MOD_PHRASES are lower case with no punctuation, chosen so that most letters sit
// on the eight home-row mod keys (a s d f j k l) and many pairs cross from one hand to the
// other (s-k, a-l, d-j, f-l): the rolls where a letter is most likely to turn into a modifier.
// The lab's unit test checks the counts and the home-row share.
//
// MOD_SEQUENCES are short pieces of real work that alternate typing and shortcuts. In each
// string, {sig} is a shortcut from the 'hrm' deck (src/items.js) and everything else is typed.
// Typed parts use only lower-case letters and spaces.

export const MOD_WORDS = [
  'a', 'as', 'ad', 'add', 'adds', 'all', 'ask', 'asks', 'dad', 'dads', 'lad', 'lads', 'sad',
  'salad', 'salads', 'flask', 'flasks', 'fall', 'falls', 'fad', 'fads', 'lass', 'glass', 'class',
  'alas', 'alfalfa', 'falafel', 'salsa', 'kale', 'lake', 'lakes', 'flak', 'jab', 'jabs', 'jade',
  'jaded', 'kids', 'kid', 'skid', 'skids', 'slid', 'skill', 'skills', 'skull', 'still', 'stall',
  'stalls', 'shall', 'small', 'smalls', 'shaft', 'shafts', 'staff', 'staffs', 'stuff', 'fluff',
  'flags', 'flag', 'slag', 'slags', 'lag', 'lags', 'sag', 'sags', 'gas', 'gash', 'lash', 'flash',
  'flashes', 'slash', 'slashed', 'dash', 'dashed', 'dashes', 'sash', 'ash', 'ashes', 'hall',
  'halls', 'half', 'hash', 'hashed', 'shad', 'shade', 'shades', 'shaded', 'lead', 'leads', 'deal',
  'deals', 'dealt', 'sled', 'sleds', 'fled', 'fake', 'fakes', 'faked', 'flake', 'flakes', 'flaked',
  'ladle', 'ladles', 'saddle', 'saddles', 'fiddle', 'fiddles', 'skald', 'scald', 'scalds', 'sulk',
  'sulks', 'silk', 'silks', 'milk', 'milks', 'folk', 'folks', 'fold', 'folds', 'sold', 'old',
  'olds', 'bold', 'cold', 'colds', 'gold', 'hold', 'holds', 'told', 'scold', 'scolds', 'mold',
  'molds', 'field', 'fields', 'shield', 'shields', 'solid', 'solids', 'valid', 'squad', 'squads',
  'squall', 'squalls', 'disk', 'disks', 'desk', 'desks', 'dusk', 'husk', 'husks', 'task', 'tasks',
  'mask', 'masks', 'cask', 'casks', 'asked', 'asker', 'askers', 'lasso', 'lassos', 'kayak',
  'kayaks', 'jackal', 'jackals', 'jaffa', 'fjord', 'fjords', 'ajar', 'adjust', 'adjusts',
  'saddled', 'falsely', 'false', 'falsified', 'flail', 'flails', 'flailed', 'jail', 'jails',
  'jailed', 'sail', 'sails', 'sailed', 'fail', 'fails', 'failed', 'dial', 'dials', 'dialed',
  'ladder', 'ladders', 'fodder', 'odds', 'skied', 'skies', 'skis', 'ski', 'sky', 'slay', 'slays',
  'flay', 'flays', 'lady', 'ladies', 'daily', 'dally', 'sally', 'salt', 'salts', 'salted', 'asset',
  'assets', 'classed', 'lasts', 'last', 'lasted', 'slack', 'slacks', 'flack', 'stack', 'stacks',
  'stalk', 'stalks', 'talk', 'talks', 'talked', 'walk', 'walks', 'walked', 'chalk', 'chalks',
  'balk', 'balks', 'kelp', 'self', 'shelf', 'elf', 'golf', 'gulf', 'wolf', 'sulfa', 'dahl',
  'jewels', 'jest', 'jests', 'just', 'adjoin', 'adjacent', 'jolly', 'joked', 'jokes', 'flank',
  'flanks', 'slant', 'slants', 'plank', 'blank', 'blanks', 'skate', 'skated', 'skater', 'skates',
  'scalpel', 'spade', 'spades', 'sedan', 'kodak', 'alaska', 'dallas', 'sql', 'dsl', 'sklearn',
  'pandas', 'dask', 'jsdoc', 'jsx', 'kafka', 'django', 'falsy', 'ldflags', 'lldb', 'dlls', 'dll',
  'ls', 'shell', 'shells', 'skillful', 'skullcap', 'deadfall', 'landfall', 'landfalls', 'flagfall',
  'hallmark', 'salsas', 'alfalfas', 'falafels', 'sadly', 'gladly', 'glad', 'kiddo', 'saga',
  'sagas', 'gala', 'galas', 'stash', 'stashed', 'splash', 'splashed', 'flushed', 'slashes',
  'deeds', 'seeds', 'feeds', 'sides', 'slides', 'slide', 'aside', 'asides', 'decade', 'decades',
  'facade', 'facades',
];

export const MOD_PHRASES = [
  'dad asks a lad', 'a sad lad falls', 'all kids ask', 'a small flask', 'a flask of salad',
  'dad adds salt', 'a glass of milk', 'skills fade fast', 'ask a lad', 'salad and falafel',
  'a lass asks dad', 'kale salad', 'a lake of glass', 'flags fall', 'dad sails a kayak',
  'a jackal skulks', 'all dads fall', 'falls flash', 'shall we ask', 'a desk lamp', 'a disk of data',
  'add a flag', 'skid and slide', 'a skill a day', 'dad sold a sled', 'ask a jackal',
  'lads add salsa', 'jade flasks', 'a sad salad', 'flask and dash', 'all lakes fall',
  'dash a salad', 'kids skid', 'small salads', 'fall leads', 'ask dad', 'a flash flood',
  'dad asks all', 'a lass falls', 'a fall of flak', 'skills and tasks', 'a kayak sails',
  'a jaded lad', 'falafel and kale', 'salt and salsa', 'odd lads', 'a solid desk', 'a valid flag',
  'dad scalds kale', 'a flask a day', 'a skald sings', 'all lads ask', 'fjords and lakes',
  'a dask flask', 'pandas and dask', 'sklearn skills', 'kafka asks', 'django adds a field',
  'flask and django', 'add a field', 'a sad squad', 'ask a squad', 'falls and lakes', 'half a salad',
  'a small hall', 'stalls and stacks', 'a slack task', 'walk and talk', 'salads and sauces',
];

export const MOD_SEQUENCES = [
  { seq: 'total{C-s}', what: 'type, then save' },
  { seq: '{C-a}{C-c}x', what: 'select all, copy, type' },
  { seq: '{C-z}{C-z}', what: 'undo twice' },
  { seq: 'df{C-f}', what: 'type, then find' },
  { seq: 'mean{S-Enter}', what: 'type, then run the cell' },
  { seq: 'loss{C-s}', what: 'type, then save' },
  { seq: '{C-f}alpha', what: 'find, then type the term' },
  { seq: '{C-S-p}format', what: 'command palette, then type' },
  { seq: '{C-p}model', what: 'quick open, then type the file' },
  { seq: '{C-l}{C-c}', what: 'select the line, copy it' },
  { seq: 'x{C-z}', what: 'type, then undo' },
  { seq: '{C-x}{C-v}', what: 'cut, then paste' },
  { seq: '{C-/}todo', what: 'comment the line, then type' },
  { seq: 'sum{C-Space}', what: 'type, then ask for suggestions' },
  { seq: '{C-S-f}sharpe', what: 'find in files, then type' },
  { seq: '{C-z}{C-S-z}', what: 'undo, then redo' },
  { seq: '{C-`}ls', what: 'open the terminal, then type' },
  { seq: '{C-r}git', what: 'search the shell history' },
  { seq: '{S-Tab}else', what: 'dedent, then type' },
  { seq: '{C-d}{C-d}', what: 'select the next two matches' },
  { seq: 'plot{C-Enter}', what: 'type, then run' },
  { seq: '{S-Space}{C-c}', what: 'select the row, copy it' },
  { seq: '{A-ArrowUp}{A-ArrowUp}', what: 'move the line up twice' },
  { seq: '{C-S-k}pass', what: 'delete the line, then type' },
  { seq: 'fit{C-s}', what: 'type, then save' },
  { seq: '{C-a}{C-x}', what: 'select all, cut' },
  { seq: 'data{C-s}', what: 'type, then save' },
  { seq: '{C-b}notes', what: 'toggle the sidebar, then type' },
  { seq: 'lr{S-Enter}', what: 'type, then run the cell' },
  { seq: '{C-t}news', what: 'new tab, then type' },
  { seq: '{C-w}{C-S-t}', what: 'close the tab, reopen it' },
  { seq: '{C-n}draft', what: 'new window, then type' },
  { seq: '{A-ArrowDown}{C-s}', what: 'move the line down, save' },
  { seq: 'skew{C-z}', what: 'type, then undo' },
  { seq: '{C-k}{C-s}', what: 'open the keyboard shortcuts (VS Code)' },
];
