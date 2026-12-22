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

## State after the first push (e501e55) and the new order of work

Built: kit.js, light.js, lens.js, water.js, quay.js, line.js; main.js and frame.js rewired. Old and still to rebuild: town.js (shelter, poles, wires, train), nature.js, signs.js.
The person saw a1-quay-3440.jpg: "not so much of an improvement ... It is only wooden colored, but it's not wooden textured ... The texture of every single background is just not right."

MATERIALS FIRST, in this order:
1. Wood: day-sign post at the right (about 80 px wide at 3440), utility pole (27 px, make it 320 mm thick), shelter (posts 200 mm).
   Long drying cracks with depth, knots, silver-grey weather side, brown in the cracks, end grain with rings, steel bands, bolts with rust streaks, number plate.
   Shelter: chamfered posts, wet feet on granite foot stones, pegged joints, separate wall boards with gaps and nail heads, rafters, corrugated or glazed roof with thickness and gutter, real glass without painted stripes, moulded seats with wear, a lamp.
2. Platform and steps: granite crystals and chipped edges, formwork marks, tie holes, stains, wet band, tactile paving, moss in joints.
3. Track: polished rail head, rust on the sides, tar-dark cracked sleepers, real stones near the camera.
4. Signs: enamelled steel with thickness, slight orange peel, folded edges, screws, small chips. Lettering, colours and layout stay.
5. Train (curved glass, dark seal, real reflections, cabin inside, wipers, lamp housings, seams, coupler, skirts, bogies, no painted stripes in any window), then bark, blossom, grass, then hills with recognisable forest and crisp clouds.

Rules for a surface: the main structure must be 2 to 6 px wide on screen (exaggerate its scale 2 to 3 times), 25 to 35 percent difference between light and dark. Judge at real size and in greyscale: would a stranger name the material?
Light: midday, but the sun high and well to the side so that it grazes the vertical faces; sun to sky 4:1 or more; less exposure, less bloom, no white veil. Concrete and granite albedo about 0.45 to 0.55. Pure white only for enamel in the sun.
Look: the backgrounds of a Makoto Shinkai film, every material clearly real, colour clean and saturated.
Also open: waterline as a wet band with thin algae and barnacles instead of a brown smudge; refraction tears at the wall's left end (clamp by depth); fender as a real D-section with bolts and plates or none; the bank at the right needs a shore of stones and wet sand; finer and less white caustics; submerged step more aqua; crossarm, insulators, transformer; tree limbs end with a black jagged edge.
Speed: 7.8 ms on the GPU (main 5.5, under 1.25, sun .72, ao .22, lens .10), target under 3; CPU 4.5 ms a frame, target 1.5. Ideas: depth pre-pass, fewer texture reads far away, cheaper mirror, merged signs.

To send, in order: .wip/shots/m1-wood-sheet.jpg (real photo stays in the scratchpad, never in the repository), a close-up of the shelter, a full 3440x1440 view. Report in a few sentences with GPU time. Push a picture with every clear step.
Rejoin after a pause: `window.__draw(t)` paints 13 times with ?t; the pane is hidden, so requestAnimationFrame stalls there: measure with __draw, not with the live loop.
