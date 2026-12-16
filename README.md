# Yellow Rooms

A first-person exploration and survival game in 17 procedural worlds. The browser runs the spatial engine locally using Three.js, WebGL 2 and module workers.

## Run locally

Use Node 24 and install the pinned dependencies.

```bash
npm ci
npm run dev
```

Open the local URL for Office. Pick a map, seed, floor size, floor count and starting expedition. **Enter the Rooms** starts survival. **Continue** restores that family's checkpoint. **Explore** leaves survival saves untouched. **Inspect** lets you compare routes, sections and mechanism states.

- `?world=sewer&seed=0&size=medium&levels=4&level=1` starts at the menu for a four-floor Sewer expedition. `levels` accepts 3–21. `level` selects the expedition.
- `?family=Tower&seed=C+07` selects Tower in the current engine. Existing family links preserve the requested family and seed. Spatial maps have their own layouts. Explicit `world` takes precedence.
- Experimental `size=extra-large` streams adjacent sectors. Approach a green chevron and press **E** or tap **Use** to cross.

Move with **WASD** or the arrows. Hold **Shift** to run and **C** or left **Ctrl** to crouch. **F** toggles the flashlight, **M** the minimap and **Esc** pause. Play in landscape on touch devices. The [world guide](docs/spatial/README.md) covers the individual maps, mechanisms and checkpoints.

## Creatures

Each of the 17 maps has its own [three creatures](docs/enemy-pipeline.md).
Their bodies and animations change with the map. Their behavior follows the same rules across all 17 maps.

- **Stationary hazard** stays planted. Within 3.5 m it drains sanity, even
  behind you. A solid barrier protects you. Touching the body kills you.
- **Persistent follower** always knows where you are. Walking outpaces it.
  If you leave it more than 50 m behind, it looks for a route back from
  19–36 m away. It cannot appear any closer, even when recovering from a stall.
- **Ambusher** appears 8–14 m away, gives a brief warning, then outruns a
  walk. Sprint beyond 21 m or break its line of sight for three uninterrupted
  seconds to end the chase. Turning the camera away does not break sight.

## Music

Each run plays two instrumental MIDI layers together. **The
Lights Stay On** runs under the theme for the active map. All 17 pairs loop
after 64 bars in 3/4 at 60 BPM. The **Audio → Music** slider controls both.
The PA fades under threat so footsteps and warnings stay audible.

See the [soundtrack catalogue](docs/soundtrack.md) for each arrangement,
its source edition and the licence. Rebuild the game files or export a folder
of combined MIDI scores for an external player with these commands.

```bash
npm run build:music
npm run build:music -- --mixes /tmp/yellow-rooms-mixes
```

## Inspect and profile

**I** opens the inspector. **F2** opens its Stats panel. The backtick key cycles the live performance monitor. Auto uses device classification, measured frame times and dynamic resolution. Manual presets retain the player's resolution choice. Cinematic has a fixed scale.

The [validation guide](docs/spatial/validation.md) covers the timing tools, capture format and test modes. The [lighting guide](docs/spatial/lighting.md) describes the five visual styles and rendering profiles. Classic remains available as a visual style.

## Verify and serve

```bash
npm run lint
npm test
npm run build
npm run verify:dist
npm run audit:spatial -- --size medium --hunter --alternatives
npm run play:spatial -- --size medium --seed 0 --clearance
npm run check:spatial -- --recovery
npm run check:browser -- --family office
npm run preview
```

Serve the contents of `dist/` at the origin root. Deploy the HTML, workers, scripts, models, music and textures together. The browser checks use a temporary Chrome profile. Set `YR_BROWSER`, `YR_DIST` or `YR_RESULTS` to override the executable, production directory or output directory.

## Assets and authoring

The [Blender library](docs/blender-library.md) and [creature pipeline](docs/enemy-pipeline.md) document the sources and exports. During development open `/scripts/model-gallery.html?family=office` to inspect a trio and switch animations and lighting. **Furniture + Office** shows the 26-model reference grid.

The game has a read-only spatial inspector. The [future editor requirements](docs/spatial/editor-v2.md) describe a separate native authoring tool. There is no editor entry in this build.
