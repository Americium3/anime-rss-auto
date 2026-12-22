# HD rebuild, working notes (deleted before the merge)

Test page: `node .wip/stub.js` (PORT 8797). `/?ride=off&t=14&dpr=1`, `__draw(t)`. POST /__shot/<name> saves a picture in SHOTS or .wip/shots.
Browser: only the app's own Browser pane (house rule: no browser started from a shell). It has the real RTX 5090 and EXT_disjoint_timer_query_webgl2. Resize it to 3440x1440.
Files longer than about 25 KB cannot go through a shell heredoc here: use the Write tool.

## Modules

- kit.js: quality steps, GPU-baked surfaces, the one material patch (`surf`), geometry helpers (`rbox`, `plaque`, `lathe`, `pipe`), `Bag` (merges static parts by material, keeps local position/normal + tint per part)
- light.js: sun with two hand-made shadow cascades (own GLSL `sunlit(p,n)` used by every shader, three's own shadows are off), sky, environment map, AO uniform
- main.js: layout constants, camera, ground, exports
- quay.js: steps, platform, stairs, rails
- line.js: causeway, sleepers, rails, ballast
- town.js: shelter, poles, wires; train.js the train
- nature.js: trees, grass, petals; water.js water; frame.js passes and loop

## Rules of the picture

- Layers: 0 normal, 1 pinned to the lens (no reflection), 2 not in the mirror (small stuff), 3 casts a sun shadow, 4 also seen through the water.
- `tint` per part: rgb times the surface's albedo, a = how worn. The local position `lp` drives the texture, so nothing has UV seams.
- AO is measured from last frame's depth (the camera stands still) and darkens only the sky's light, towards violet.
- Look: high key, white enamel in the sun is white, shade is lavender-blue, never grey.
- Commits: author Mengchun Jiang with the GitHub noreply address, no attribution lines and no model names (house rule).
