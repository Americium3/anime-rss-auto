# Textures

These tiles are our own work, made for this station. Each one began with one or more public-domain scans from
[Poly Haven](https://polyhaven.com), all of them released under CC0. The scans themselves are not in this repository.

Every surface comes as two files. `NAME.jpg` is the colour, moved to one common brightness so that the shader can tint it.
`NAME-n.jpg` holds the slope of the surface in red and green and its height in blue.

| Tile | Based on | What was done to it |
| --- | --- | --- |
| `shingle` | ganges_river_pebbles (Amal Kumar) | Four layings of the stones dropped over each other, the higher stone on top, the gaps filled with our own sand, colours cooled to those of a sea beach |
| `stone` | rock_boulder_dry (Dimitrios Savva, Rico Cilliers) | Three positions of the face blended, hammer hollows modelled over it, colour rebuilt |
| `cast` | concrete_layers_02 (Rob Tuytel) | Three positions blended, damp and lime painted in, colour rebuilt |
| `granite` | granite_tile_03 (Charlotte Baglioni) | Tile joints removed, feldspar, quartz and mica coloured anew, flamed relief added |
| `boards` | weathered_brown_planks (Dimitrios Savva, Rico Cilliers) | Old paint removed, single boards cut out, turned and laid edge to edge again |
| `drift` | rough_wood (Rob Tuytel) | Three positions blended along the grain, slow stains taken out |
| `rust` | rusty_metal_04 (Amal Kumar) | Paint covered with rust from other places, colour rebuilt, powder and first bloom painted in |

`kit.js` lays further cracks, joints, tide marks and wear over them while the page loads.
