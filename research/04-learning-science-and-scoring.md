# 04 — Learning science and scoring: how the trainer should measure skill and schedule practice

Read on 2026-12-20. Facts and sources as found that day; nothing here was re-checked afterwards.

Sources were cloned or fetched with curl; nothing downloaded was run.
Commits read: `qmk/qmk_firmware` @ `8c04f471f6ddb0aefb06230c090d297ef00cfdda` (`docs/tap_hold.md`), `aradzie/keybr.com` @ `05a37bc5265f65ff538c59c613db29442f345d51` (AGPL-3.0), `open-spaced-repetition/ts-fsrs` @ `33b516d0e683cf9322985f2f9462d3fcac719319` (MIT).

## Bottom line

Measure every item on two scales: accuracy, and the time to a correct press. Time keypresses by transitions (bigrams), not by single keys, and compare each to what that type of transition normally costs. Keep two schedulers. Recall items ("where is `{`?") are binary right-or-wrong cards, and a card scheduler such as FSRS suits them. Motor items need many reps in one sitting, so within a session pick them by weakness, the way keybr does. Introduce a new item in a short block, then mix it in with the others quickly. Contextual interference helps in the lab but much less in applied studies, so the mixing is a modest win, not a large one. The "85% rule" is a result for binary classification learned by gradient descent. It supports keeping recall drills near 85% success. It is not evidence for an 85% accuracy target in typing, where skilled typists leave 1–3% errors. Home-row-mod misfires can be read from the browser's event stream only indirectly: the firmware holds a dual-role key's events back until it decides tap or hold, so the page sees the result and not the physical press. A trainer can still classify misfires by comparing what was expected with what arrived, and link each class to one QMK setting.

## Findings

### 1. Typing at scale (Dhakal et al., CHI 2018)

All VERIFIED unless marked, from the PDF at https://www.pokristensson.com/pubs/DhakalEtAlCHI2018.pdf (abstract and Table 3).
- 168,000 volunteers, about 810 keypresses each. Mean 51.6 WPM (SD 20.2). Mean inter-key interval (IKI) 238.7 ms. The fast group (above about 78 WPM) averaged 121.7 ms and the slow group 481 ms. IKI correlates with WPM at r = −0.84.
- Mean uncorrected error rate 1.17% (fast 0.71%, slow 1.78%). Error correction (backspacing) averaged 6.31% of keystrokes. Keystrokes per character 1.17. Faster typists make fewer errors (r = −0.21 uncorrected, −0.36 corrections). Speed and accuracy go up together across people, which supports accuracy-first practice.
- Error types, from a 783-person subsample: substitutions 1.65%, omissions 0.80%, insertions 0.67%. Substitutions correlate most with speed (r = −0.45).
- Rollover, meaning the next key goes down before the previous key comes up: 25% of keystrokes on average, 49.9% for fast typists, 7.6% for slow ones, r = +0.73 with WPM. **This matters for home-row mods: fast typing is roll-heavy, and rolls are exactly what produce accidental holds.**
- Keypress duration averaged 116 ms (fast 104, slow 129). That is well under a 250 ms tapping term, but the press time grows when a key is held through a roll.
- The abstract says letter pairs typed by different hands or fingers predict speed better than letter repetitions do. The paper describes per-bigram IKIs normalised by each typist's mean as the features that cluster typists into 8 groups.
- Older literature, cited by the paper and not read by me: alternating hands is 30–60 ms faster than staying on one hand, and about 80 ms faster than reusing the same finger. Skilled typists' error rates run 1.0–3.2%. IKIs have a lower bound of about 60 ms. Status: VERIFIED as the paper's citations; the primary sources are UNVERIFIED.
- Their pre-processing dropped IKIs over 5000 ms and participants with error rates over 25% (VERIFIED). A trainer should also drop long pauses from the timing data.

### 2. Learning curves

- Heathcote, Brown & Mewhort (2000), "The power law repealed": in unaveraged data, the exponential fit better than the power function in all 40 data sets (7,910 learning series). UNVERIFIED: search snippet only; I could not open the abstract. The practical consequence is that per-item curves are better fitted with an exponential, `T(n) = A + B·e^(−αn)`. A power curve only describes the average across items. Use the exponential to project "reps to target" for each item.
- I found no published count of the repetitions needed for a new layer or symbol layout. Community reports exist (UNVERIFIED). The trainer should measure this from its own data.

### 3. Optimal error rate (Wilson, Shenhav, Straccia & Cohen, Nat. Commun. 2019)

VERIFIED at https://www.nature.com/articles/s41467-019-12552-4. The result is derived "in the context of binary classification tasks" for stochastic-gradient-descent learners. With Gaussian noise the optimal training error rate is 15.87%, "a number that varies slightly depending on the noise". The authors say multi-category tasks would need a different analysis, and they flag their assumptions as possibly failing in more complex cases. The paper mentions motor control only as a field where gradient-descent models have been used. **It does not show that 85% accuracy is optimal for motor sequences or typing.** Use it only to set the difficulty of recall prompts. Production typing should still aim at under 5% errors, as in finding 1.

### 4. Blocked versus interleaved practice (contextual interference)

VERIFIED from Czyż et al. 2024, *Front. Psychol.* 10.3389/fpsyg.2024.1377122 (PDF opened):
- Blocked (low-interference) practice gives better performance during practice and worse retention and transfer. This was first tested in motor learning by Shea & Morgan (1979).
- Brady (2004), as summarised there: d = 0.57 in laboratory studies and d = 0.19 (negligible) in applied studies.
- Czyż 2024, on transfer: overall SMD 0.55 in favour of random practice. Laboratory studies 0.75; applied studies 0.34, not significant. Adults 0.54; young participants 0.12.
- So interleaving should help, but by a small amount in realistic settings. It also makes the session feel worse, because performance during practice drops. The UI should say so, so that a slower mixed session is not read as regression.
- Part-task versus whole-task practice (Wulf & Shea 2002 and others): not read. UNVERIFIED.

### 5. Spacing

- Donovan & Radosevich 1999, *J. Appl. Psychol.* 84(5), abstract VERIFIED (PDF via gwern.net): 63 studies, mean weighted effect 0.46 in favour of spaced over massed practice. The effect is moderated by the type of task and by the inter-trial interval, and less rigorous studies showed larger effects.
- Lee & Genovese 1988 (motor-skill meta-analysis, d ≈ 0.79 reported): UNVERIFIED, search snippet only.
- FSRS (ts-fsrs, VERIFIED): binary-outcome memory model with ratings Again, Hard, Good and Easy. Default `request_retention` is 0.9 (`packages/fsrs/src/legacy/constant.ts`). It models the probability of recall, not speed. Using FSRS for motor fluency would mean mapping latency onto a rating. That mapping is my design, not validated in the literature.
- Latency-based mastery criteria ("fluency" or precision-teaching rates): I did not read a primary source. UNVERIFIED.

### 6. Item models: keybr as the baseline (VERIFIED, code read)

- `keybr-textinput/lib/histogram.ts`: for each character it counts hits and misses. **A press with a typo adds to misses and is excluded from the time average**, so timing uses clean presses only.
- `keybr-result/lib/keystats.ts`: per-key time is smoothed with an exponential filter, `makeFilter(0.1)` (`keybr-math/lib/filter.ts`: `value = α·v + (1−α)·value`, α = 0.1). Both the current and the best smoothed times are kept.
- `keybr-lesson/lib/target.ts`: `confidence = targetTime / smoothedTime`. **Accuracy plays no part in confidence.**
- `keybr-lesson/lib/settings.ts`: default target speed 175 characters per minute (range 75–750). That is about 343 ms per character.
- `keybr-lesson/lib/guided.ts`: starts with 6 keys. A new key unlocks when every included key has best confidence ≥ 1, or current confidence ≥ 1 if "recover keys" is on. The single weakest included key below 1 becomes the focus, and generated words are biased toward it.
- Weaknesses to fix in our version: accuracy is ignored, items are keys rather than transitions, unlocking needs only a one-time best, and time does not decay.
- Bayesian knowledge tracing, Elo/IRT ratings and multi-armed bandits for choosing the next item: no source read. Everything I propose about them below is judgement.

### 7. Home-row mods and tap-hold (QMK `docs/tap_hold.md`, VERIFIED unless marked)

**Rules:**
- **Default mode:** a key is a hold only if it is held past `TAPPING_TERM`.
- **Permissive Hold:** a hold is chosen as soon as another key is *pressed and released* inside the dual-role key. That is a nested press, ABBA. A roll, ABAB (dual-role key released first), stays a tap.
- **Hold On Other Key Press:** any other key press while the dual-role key is down makes it a hold, including rolls.
- **Buffering:** "Until the tap-or-hold decision completes … key events are delayed and not transmitted to the host."
- **Chordal Hold:** if another key is pressed before the tapping term and both keys are on the *same hand*, the dual-role key is settled as a tap at once. Opposite hands fall back to Permissive Hold. It does nothing after the tapping term. Several same-side mods can still be combined (for example J+K, then V, gives Ctrl+Shift+V). Combos are exempt.
- **ZSA Oryx exclusion** (VERIFIED, https://blog.zsa.io/chordal-hold/): "as of June 2025, thumb keys are excluded from Chordal Hold by default". That covers this layout's Space/NAV, Enter/SYM and Backspace/NUM thumbs.
- **Flow Tap** (`FLOW_TAP_TERM`, suggested 150 ms): a dual-role key pressed within the term after the previous key is a tap. By default this applies only when both keys are among A–Z , . ; / or Space. Flow Tap is suspended while another tap-hold key is undecided, so mods can still be chorded.
  - ZSA (https://blog.zsa.io/tap-flow/, VERIFIED) says 150 ms is its default and that its staff did best at 100 ms or less.
  - The blog's failure case: typing "Enter" by holding F, then pressing E quickly, gives "fenter".
  - Its principle: an extra letter is cheap, while an accidental Ctrl or Cmd shortcut can be destructive.
  - The blog says Flow Tap takes priority over Permissive Hold within its window.
- **Quick Tap Term:** defaults to `TAPPING_TERM`. A tap followed by a hold of the same key within that term *auto-repeats the tap* instead of activating the hold. If the term is set to 0, the second press is always the hold.
- precondition's guide (https://precondition.github.io/home-row-mods, VERIFIED text):
  - Start with a tapping term that is too high, so mistakes come out as accidental letters, then lower it.
  - Practise "quick swift taps".
  - For keys that misfire, set the per-key term relative to the global one (`TAPPING_TERM + 50`), not as an absolute number.
  - Its tuning test is typing prose all in lowercase and flagging any modifier that fires. Copy this test.
  - Firmware cannot see mouse clicks, so Ctrl+click on a mod-tap needs the mod to be settled first. QMK's newer **Speculative Hold** sends Shift and Ctrl on key-down to fix that lag.
- Getreuer (https://getreuer.info/posts/keyboards/achordion/, VERIFIED): Chordal Hold supersedes Achordion; it was in QMK on 2025-02-27 and is available in Oryx.

**Misfire classes and what a web page receives.** The status of each line in this table is inferred from the QMK rules above plus standard `KeyboardEvent` behaviour (`key`, `code`, `repeat`, `ctrlKey` and similar, `timeStamp`), and has not been tested on the Moonlander.

| Class | Physical cause | Browser sees | Likely fix |
|---|---|---|---|
| A. Letter became a mod (accidental hold), opposite hand | Home-row key still down while a letter on the other hand is pressed and released (nested), e.g. "f" then "o" | `Shift`/`Control`/`Alt`/`Meta` keydown, then a modified next character ("O", Ctrl+o); the home-row letter is missing | Crisper release; raise the term for that key; lower or raise `FLOW_TAP_TERM` (more taps while typing) |
| B. Letter became a mod by dwelling | Held past 250 ms with no other key | Modifier keydown/keyup with no character; or a lone Win press, which opens GNOME Activities or the Windows Start menu, so the page gets `blur` | Faster taps (precondition); raise the term only if this persists |
| C. Mod became a letter, same hand | One-handed Ctrl+C (D then C) inside the tapping term; Chordal Hold forces a tap | "dc" typed, no shortcut fired | Hold D past 250 ms first, or use the opposite-hand mod (K) |
| D. Mod became a letter after typing | Mod pressed within `FLOW_TAP_TERM` of the previous key | "fenter"-style extra letter | Pause before the mod; lower `FLOW_TAP_TERM` |
| E. Layer key rolled (thumb) | Space or Enter held through a nested letter; thumbs are excluded from Chordal Hold, so Permissive Hold makes it a layer press | `ArrowDown` in place of " j", or a symbol in place of Enter + letter | Release the thumb before the next letter; per-key term for the thumbs |
| F. Hold became an auto-repeat | Tap Space and re-press it to hold NAV within the quick-tap term | Repeated `" "` with `repeat=true`, no NAV output | Wait between the tap and the hold; set `QUICK_TAP_TERM` low (for example 120 ms or 0) |
| G. Opposite-hand roll that worked | Roll released in ABAB order | Correct letters, delayed together | None. Track the IKI, which the buffering inflates |

**Measurement caveats** (inference from the buffering rule):
- The browser's timestamps for dual-role keys are *decision* times, not press times. A tapped home-row letter's keydown and keyup arrive almost together, and the next letter's keydown may arrive bunched up with it.
- So press duration on HRM keys cannot be measured in a page. IKIs around HRM keys carry firmware lag and should be modelled as their own transition class.
- Raw physical events would need a device-side channel. Whether ZSA's tools offer one: UNVERIFIED.
- Ctrl+W, Ctrl+T and Ctrl+N are normally captured by the browser. MDN's Keyboard API page (VERIFIED, https://raw.githubusercontent.com/mdn/content/main/files/en-us/web/api/keyboard_api/index.md) says capturing such keys needs `navigator.keyboard.lock()`, which is experimental and meant for fullscreen. Browser support: UNVERIFIED; assume Chromium only.
- Shortcut drills should therefore prefer targets the page can intercept with `preventDefault`. They should run fullscreen with keyboard lock where it is available, and avoid live Ctrl+W/T/N and Alt+F4.

## Design implications

Label: **[E]** means grounded in a source above; **[J]** means my judgement.

1. **Item = transition.** Time each correct press as part of a `prev→current` transition, the way Dhakal analyses bigrams [E]. Keep a per-key roll-up for display.
   - Divide each IKI by an expected cost for its class [J]: hand alternation 1.0, same hand 1.15, same finger 1.4, any HRM or layer key 1.3. The ratios are anchored on the cited +30–60 and +80 ms [E-secondary]; the weights themselves are [J].
   - Drop presses that had a typo from the timing [E: keybr]. Drop IKIs over 2 s [J; Dhakal used 5 s].
2. **Smoothing.** Use an EWMA of log-latency with α = 0.1 [E: keybr]. Also keep a Beta(1, 1) accuracy posterior per item, discounted by 0.97 per attempt so that old evidence fades [J].
3. **Mastery** (all must hold) [J]:
   - EWMA latency ≤ target;
   - lower 80% bound of accuracy ≥ 0.95, which follows from skilled error rates of 1–3% [E];
   - at least 15 clean samples;
   - met in two sessions on different days, because spacing and retention, not practice performance, are the test [E: CI and spacing literature].
   
   Targets:
   - Letters: the learner's own keybr speed.
   - Symbols and numbers in text: ≤ 1.5× the learner's median letter IKI on first mastery, tightening to 1.25×.
   - Navigation and shortcuts (whole action): ≤ 600 ms, then ≤ 400 ms.
   - Recall prompts: correct within 2 s.
4. **Speed against accuracy.** Skill score = `confidence × accuracy^4` [J]. At 95% accuracy that costs 19%, at 85% it costs 48%. Accuracy must dominate because errors and speed go together across typists [E: Dhakal], and because an accidental shortcut costs far more than a slow letter [E: ZSA tap-flow post].
   - When session accuracy drops below 92%, slow the pacing prompts and say why [J].
5. **When to introduce.** Unlock the next item when every active item in its group has *current* (not best) skill ≥ 0.9 and no item is below 0.7 [J; keybr unlocks on best confidence ≥ 1, VERIFIED]. Introduce one item at a time [J].
6. **Mixing.**
   - The first 10–20 reps of a new item are blocked, inside words or snippets [J]. Then mix it in.
   - Session composition [J]: about 30% focus item; about 50% other items chosen by weakness, with Thompson sampling on Beta(accuracy) × latency gap; about 20% due reviews of mastered items from other layers.
   - Expect practice scores to drop while mixing and say so in the UI [E: CI].
7. **Two schedulers.**
   - Recall cards (which key, which layer) use FSRS with request retention 0.9 [E: default]. Rating mapping [J]: wrong = Again, slower than 2× target = Hard, slower than target = Good, faster = Easy. Pick prompt difficulty to keep about 85% success [E, but only as a binary-task analogy].
   - Motor items use the in-session weakness selection above, plus a day-level "due" flag once mastered (review at 1, 3, 7, 21 days) [J].
8. **Session length.** 10–15 minutes, which allows two or three short sessions a day rather than one long one [J, consistent with the spacing effect of 0.46, E]. Each session ends with a 1-minute mixed test whose score is the progress number [J].
9. **Home-row mods.**
   - Run the lowercase-prose test regularly [E: precondition], plus nested and rolled bigram drills across hands.
   - Classify every misfire with the table above and count classes per key.
   - Recommend one setting change only when a class repeats at least 3 times in 200 presses on the same key, and give the single setting with its direction [J].
   - Never suggest Hold On Other Key Press [E: precondition says it produces the most misfires].
10. **What to show.**
    - Per-key heat map of skill.
    - The weakest 5 transitions, each with its class (same finger, HRM and so on).
    - Misfire counts by class with the suggested fix.
    - An exponential fit per item giving "about N reps to target" [E-snippet: exponential per item].
    - Accuracy shown before speed.

## Not verified or not reachable

- Salthouse (1986) and Feit et al. (2016, self-taught typists): not read.
- Shea & Morgan (1979), Brady (2004), Lee & Genovese (1988): known only through a later review or search snippets.
- Heathcote et al. (2000): the Springer page I opened was a different paper; abstract claims come from a search snippet.
- Wulf & Shea (part versus whole practice), precision-teaching fluency criteria, Bayesian knowledge tracing, Elo/IRT and bandit literature: not read.
- Repetition counts for learning a new layer: no source found.
- Whether ZSA's tools can stream raw key events to a page; browser support for Keyboard Lock; how GNOME and Windows react to a lone Win/Alt tap inside Chrome: not tested.
- Every row of the misfire table is reasoned from the QMK rules, not observed on the device. Each row should be confirmed with a 5-minute logging page before a classifier is built on it.
- The target layout's actual Oryx values for the Quick Tap Term and Speculative Hold settings are unknown.
- The PMC and Europe PMC copies of Wilson et al. were blocked by a captcha or a 500 error; the Nature page was used instead.
