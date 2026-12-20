// The drills the app knows about. A drill is a function (ctx, opts) -> { id, title, el, start(),
// onInput(ev), stop() } that calls opts.onDone(summary) when it finishes. See drills/README.md.

import { createReactDrill } from './react.js';

export const DRILLS = {
  react: createReactDrill,
};

/** Add a drill (used by the optional drills so that a missing one does not break the build). */
export function registerDrill(kind, create) {
  DRILLS[kind] = create;
}
