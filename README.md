# LANTERNFALL ENGINE (`LFEngine v1.0`)

A 100% procedural Three.js dark-fantasy & cinematic 3D web engine distilled from the reverse-engineering of `loktar00/lanternfall`. Zero external `.glb` models or `.png` textures required — everything is sculpted, shaded, and post-processed in pure JavaScript + GLSL.

## Features

- **`LFEngine.Geo` & `LFEngine.MAT`** — Parametric mesh sculpting (`loft` with Catmull-Rom + superellipse + organic wrinkles, `surf`, `tube`, `lathe`, `box`, `sphere`) with 12 procedural material types (`SKIN`, `CLOTH`, `QUILT`, `MAIL`, `LEATHER`, `PLATE`, `FUR`, `WOOD`, `STONE`, `PEAT`, `GLOW`, `SCALE`).
- **`LFEngine.makeSurfMat()`** — 12-type procedural PBR + rest-space (`aRest`) noise + tangent-less derivative bump mapping (`dFdx`/`dFdy`) + automatic bottom-up mud splatter.
- **`LFEngine.Pipeline`** — HDR `HalfFloat` render target → Depth SSAO + exponential height-falloff fog + closed-form 4-light volumetric point-light in-scatter → 4-mip pyramid Bloom → **Blender AgX** tone mapping + warm/cool split-tone + film grain.
- **`LFEngine.World`** — Procedural PMREM night IBL, dual-mode SkyDome (`'moon'` or blinking `'eye'`), dual-mode Terrain (`'wet_moor'` with specular puddles or `'lava_volcanic'` with glowing magma cracks), and additive ember particles.
- **`LFEngine.Actors` & `LFEngine.CameraRig`** — Articulated 3D crow/bird flock (`addFlock`), gnarled deadwood trees, mossy rocks, and spring-damped orbit/zoom/preset/shake camera controller.

## Quick Start

```bash
python3 build.py demo_scene.js demo.html --title "My Scene" --stage "ZONE · STAGE 1"
```

`build.py` validates syntax with `node --check` and bundles `three.min.js`, `lf-engine.js`, and your `scene.js` into a single self-contained offline `.html` file.
