'use strict';
/* LFEngine v1.0 Smoke-Test Demo Scene (< 60 lines!) */
(function () {
  const { Geo, MAT, makeSurfMat, Pipeline, World, Actors, CameraRig } = LFEngine;
  const canvas = document.getElementById('gl');
  const pipe = new Pipeline(canvas, { fogColor: [0.014, 0.020, 0.028], fogDensity: 0.017, exposure: 0.78, bloom: 0.62 });
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.4, 600);

  World.buildIBL(pipe.renderer, scene);
  const sky = World.addSkyDome(scene, { mode: 'moon' });
  const hFn = (x, z) => Math.sin(x * 0.14 + z * 0.11) * 0.6 + 2.2 * Math.exp(-((x * x + (z + 14) * (z + 14)) / 65));
  World.addTerrain(scene, hFn, { mode: 'wet_moor', wet: 0.8 });
  const embers = World.addParticles(scene, { count: 260, color: [3.2, 1.4, 0.35], spread: 24 });

  scene.add(new THREE.HemisphereLight(0x2c4a7a, 0x0b0a08, 0.45));
  const moon = new THREE.DirectionalLight(0x8fb2f2, 2.2); moon.position.set(25, 28, -45); moon.castShadow = true; scene.add(moon);
  const lan = new THREE.PointLight(0xffb466, 45, 26, 1.35); lan.position.set(0, 3.2, -10.5); scene.add(lan);

  const mat = makeSurfMat();
  const g = new Geo();
  g.tr(0, hFn(0, -14) - 0.5, -14);
  g.mat(0x4a4d50, 0.92, 0.05, MAT.STONE, 0.6).loft([{ y: 0, rx: 3.2 }, { y: 12, rx: 2.3 }, { y: 15, rx: 1.8 }], { seg: 20, cap1: true });
  g.mat(0xffaa44, 0.3, 0, MAT.GLOW, 6.0).tr(0, 3.2, 3.3).sphere(0.28, 0.38, 0.28).pop();
  g.pop();
  Actors.addDeadwoodTree(g, -5.5, hFn(-5.5, -4), -4, 1.2, 11);
  Actors.addDeadwoodTree(g, 5.8, hFn(5.8, -5), -5, 1.15, 29);
  Actors.addRock(g, -3.5, hFn(-3.5, -2), -2, 1.3, 0.8, 1.1, 7);
  const worldMesh = new THREE.Mesh(g.toGeometry(), mat); worldMesh.castShadow = true; worldMesh.receiveShadow = true; scene.add(worldMesh);

  const flock = Actors.addFlock(scene, mat, { count: 16, center: [0, 10, -14], radius: 12 });
  const rig = new CameraRig(cam, canvas, {
    main: { yaw: 0.06, pitch: 0.15, dist: 12.5, tx: 0, ty: 4.5, tz: -6 },
    close: { yaw: -0.25, pitch: 0.08, dist: 7.0, tx: 0, ty: 3.2, tz: -11 }
  });
  window.addEventListener('resize', () => { pipe.resize(); cam.aspect = window.innerWidth / window.innerHeight; cam.updateProjectionMatrix(); });

  let last = performance.now(), t = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now; t += dt;
    sky.uniforms.uTime.value = t;
    embers.update(dt, t); flock.update(dt, t); rig.update(dt, t);
    sky.mesh.position.copy(cam.position);
    pipe.setVolLight(0, lan.position, 1.5, 0.85, 0.35);
    pipe.render(scene, cam, t);
  }
  requestAnimationFrame(loop);
})();
