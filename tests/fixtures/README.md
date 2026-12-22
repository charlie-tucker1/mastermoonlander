`oryx-default-moonlander.json` is ZSA's default Moonlander layout (layout `xbJpL`, revision `x9m4dK`) exactly as Oryx's public API returned it on 2026-12-20: a POST to `https://oryx.zsa.io/graphql` with the query in `tools/oryx.mjs` and the variables `hashId: "default"`, `geometry: "moonlander"`, `revisionId: "latest"`.

`oryx-default-voyager.json` is ZSA's default Voyager layout (layout `E5AmY`, revision `B495Jd`), fetched the same way on the same day with `geometry: "voyager"`; it is kept because two of its keys (Ctrl+Shift+Tab and Ctrl+Tab) are the only chords seen in a real answer.

These two files are ZSA Technology Labs' own default layouts, exactly as ZSA's public API returned
them. They are not this project's work and are not covered by this repository's MIT licence. They
are included unmodified, only as test data for reading Oryx's format, and will be removed on request.

`caret-moves.json` is this project's own measurement (MIT like the rest): where Ctrl+Left and
Ctrl+Right take the cursor from every position of the editing drill's passages, pressed with real
key events in the drill's own text field in Firefox 162.0.2 and in Chromium 158, both on Linux,
on 2026-12-22. `tests/edit.test.js` requires the drill's model of each browser to reproduce every
entry. A passage added or changed later has no entry until it is measured again.
