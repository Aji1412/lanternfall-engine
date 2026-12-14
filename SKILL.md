---
name: lanternfall-engine
description: Build 100% procedural dark-fantasy & cinematic 3D Three.js web scenes from any user prompt + reference image using the reusable LFEngine (Parametric Geo, 12-type PBR/dFdx bump shader, HDR+SSAO+Volumetric Fog+4-mip Bloom+Blender AgX pipeline, Moon/Blinking-Eye SkyDome, Wet-Puddle/Lava Terrain, Articulated Bird Flock, and Dark Moorland HUD). Use whenever the user asks to turn a prompt or image into a 3D Three.js scene using the Lanternfall engine.
---
# Lanternfall Engine (`LFEngine`) — Prompt/Image-to-3D Scene Workflow

## 1. Engine Location & Bundled Files
- Workspace engine: `/home/antigravity/lanternfall-engine/` (`lf-engine.js`, `template.html`, `build.py`, `three.min.js`)
- Bundled skill copies (always available via `get_skill_resources`): `lf-engine.js`, `template.html`, `build.py`

## 2. Fast Build Workflow (Prompt + Image -> Interactive 3D HTML Artifact)
1. **Inspect the user's reference image** (via `view_file`) to extract:
   - Primary focal landmark (tower, ruins, shrine, gate, floating island, creature)
   - Sky & lighting mood (`mode: 'moon'` cold moonlight vs `mode: 'eye'` blinking crimson/colored celestial eye)
   - Ground style (`mode: 'wet_moor'` specular puddles vs `mode: 'lava_volcanic'` glowing magma cracks)
   - Ambient motion & actors (crow/bird flock, embers, swaying lantern, boss breathing/roar, interactive trigger button)
2. **Write a compact `scene.js` (< 150 lines)** using `window.LFEngine`:
   - `const { Geo, MAT, makeSurfMat, Pipeline, World, Actors, CameraRig, util } = LFEngine;`
   - Initialize `const pipe = new Pipeline(document.getElementById('gl'), { fogColor, fogDensity, exposure, bloom, splitTone });`
   - Call `World.buildIBL(pipe.renderer, scene, { ... })`, `World.addSkyDome(scene, { mode: 'moon' | 'eye' })`, `World.addTerrain(scene, heightFn, { mode: 'wet_moor' | 'lava_volcanic' })`, `World.addParticles(scene, { ... })`.
   - Sculpt landmarks/creatures/heroes with `new Geo()` (`loft`, `surf`, `tube`, `lathe`, `sphere`, `box`) and assign materials via `g.mat(hex, roughness, metalness, MAT.STONE | MAT.PLATE | MAT.SCALE | MAT.CLOTH | MAT.GLOW, grimeOrGlow)`.
   - Add animated actors via `Actors.addFlock(scene, mat, { count, center, radius })`, `Actors.addDeadwoodTree(...)`, `Actors.addRock(...)`.
   - Wire `new CameraRig(cam, canvas, presets)` and update `pipe.setVolLight(0..3, pos, r, g, b)` + `pipe.render(scene, cam, time)` inside `requestAnimationFrame`.
3. **Create the UserFacing HTML artifact** via `write_to_file` (with `ArtifactMetadata: { UserFacing: true, RequestFeedback: false }`), then run:
   ```bash
   python3 /home/antigravity/lanternfall-engine/build.py <scene.js> <artifact_html_path> --title "..." --stage "..."
   ```
   `build.py` automatically runs `node --check` on both `lf-engine.js` and `scene.js` and bundles `three.min.js` + `lf-engine.js` + `scene.js` into one self-contained offline `.html` file (no CDN needed).

## 3. Core `LFEngine` API Cheat Sheet
- **`MAT`**: `SKIN(0)`, `CLOTH(1)`, `QUILT(2)`, `MAIL(3)`, `LEATHER(4)`, `PLATE(5)`, `FUR(6)`, `WOOD(7)`, `STONE(8)`, `PEAT(9)`, `GLOW(10)`, `SCALE(11)`.
- **`Geo`**: `.mat(hex, rough, metal, type, grimeOrGlow)`, `.tr(x,y,z,rx,ry,rz,sx,sy,sz)` / `.pop()`, `.loft(rings, opt)`, `.surf(nu,nv,fn,opt)`, `.tube(pts, radFn, opt)`, `.lathe(prof, seg)`, `.box(w,h,d)`, `.sphere(r,sy,sz)`, `.toGeometry()`.
- **`makeSurfMat({ glow, mud })`**: Returns `THREE.MeshStandardMaterial` with 12-type procedural PBR + `dFdx/dFdy` bump + bottom-up mud splatter.
- **`Pipeline`**: `pipe.params` (`fogColor`, `fogDensity`, `ao`, `exposure`, `bloom`, `flash`, `contrast`, `splitTone`), `pipe.setVolLight(0..3, vec3, r, g, b)`, `pipe.resize()`, `pipe.render(scene, cam, time)`.
- **`World`**: `buildIBL`, `addSkyDome({ mode: 'moon'|'eye', dir, tint })`, `addTerrain(scene, heightFn, { mode: 'wet_moor'|'lava_volcanic', wet })`, `addParticles(scene, { count, color, spread })`.
- **`Actors`**: `addFlock(scene, mat, { count, center, radius })` (returns `{ scatter(), update(dt, time) }`), `addDeadwoodTree(geo, x, y, z, scale, seed)`, `addRock(geo, x, y, z, sx, sy, sz, seed)`.
- **`CameraRig`**: `new CameraRig(cam, canvas, { presetName: { yaw, pitch, dist, tx, ty, tz } })` with `.setPreset(name)`, `.shake(power)`, `.update(dt, time)`.
