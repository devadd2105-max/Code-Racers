# Code Racers

Race a track by hand, then write a bot to beat yourself. No server, no accounts, no build step.

## Play
Play online: https://devadd2105-max.github.io/Code-Racers/ (once GitHub Pages is on).

Or open `index.html` in a browser.

1. **Drive** one lap to set a ghost.
2. **Bot**: program the car with blocks or Python-like rules.
3. **Race**: send your share code to friends and paste theirs.

A new track appears every day at midnight Singapore time. Everyone gets the same one.

## Running a club competition
- Pick a track date and tell everyone to use it.
- Collect codes in a chat, paste the whole lot into **Race**, press **Race everyone**, then **Copy results**.
- For a bot league, race the same bot codes on several dates, including one that was not announced.
- Times are not stored in codes. Each device re-runs the entry, so a time cannot be typed in.
- Limit: a determined person could generate the inputs of a "driven" lap with their own program. For prizes, watch the human laps live.

## Develop
`node --test` runs the engine tests. `node build.js` makes `dist/code-racers.html`, a single-file copy.

The simulation uses only basic arithmetic and square roots so results match across devices.
Bot code is parsed by a small interpreter and is never passed to `eval`.
