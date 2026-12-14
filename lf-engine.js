'use strict';
/* ============================================================================
 * LANTERNFALL ENGINE (LFEngine v1.0)
 * 100% Procedural Three.js Dark-Fantasy & Cinematic Engine
 * Distilled from REA of loktar00/lanternfall + Tower Proto + Crimson Eye + Freefall
 *
 * Modules:
 *   LFEngine.util       — math, PRNG mulberry, noise2/3, fbm3, sRGB->Linear C(), catmull
 *   LFEngine.MAT        — 12 procedural PBR material type IDs (T_SKIN..T_SCALE)
 *   LFEngine.Geo        — parametric sculpting builder (surf, loft, lathe, sphere, box, tube)
 *   LFEngine.makeSurfMat— 12-type procedural PBR + rest-space + dFdx/dFdy bump + mud shader
 *   LFEngine.Pipeline   — HDR HalfFloat -> Depth SSAO + Height Fog + 4-Light Volumetric Scatter -> 4-Mip Bloom -> Blender AgX + Grade
 *   LFEngine.World      — PMREM IBL, SkyDome ('moon'|'eye'), Terrain ('wet_moor'|'lava_volcanic'), WindGrass, Particles
 *   LFEngine.Actors     — Articulated Bird/Crow Flock, WindClothRibbon, DeadwoodTree, MossyRock
 *   LFEngine.CameraRig  — Spring Orbit/Zoom/Preset/Shake camera controller
 *   LFEngine.HUD        — Dark Moorland Chiaroscuro minimal HUD builder
 * ============================================================================ */
(function (global) {
  const PI = Math.PI, TAU = PI * 2;
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
  const sat = x => x < 0 ? 0 : x > 1 ? 1 : x;
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { x = sat((x - a) / (b - a)); return x * x * (3 - 2 * x); };

  function mulberry(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0; let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash2(x, y) { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); }
  function hash3(x, y, z) { const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return n - Math.floor(n); }
  function vnoise2(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    return lerp(lerp(hash2(ix, iy), hash2(ix + 1, iy), fx), lerp(hash2(ix, iy + 1), hash2(ix + 1, iy + 1), fx), fy);
  }
  function vnoise3(x, y, z) {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z); let fx = x - ix, fy = y - iy, fz = z - iz;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
    const a = lerp(lerp(hash3(ix, iy, iz), hash3(ix + 1, iy, iz), fx), lerp(hash3(ix, iy + 1, iz), hash3(ix + 1, iy + 1, iz), fx), fy);
    const b = lerp(lerp(hash3(ix, iy, iz + 1), hash3(ix + 1, iy, iz + 1), fx), lerp(hash3(ix, iy + 1, iz + 1), hash3(ix + 1, iy + 1, iz + 1), fx), fy);
    return lerp(a, b, fz);
  }
  function fbm3(x, y, z, o) {
    let s = 0, a = 0.5;
    for (let i = 0; i < (o || 3); i++) { s += a * vnoise3(x, y, z); x *= 2.03; y *= 2.03; z *= 2.03; a *= 0.5; }
    return s;
  }
  function C(hex) {
    const f = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return [f((hex >> 16) & 255), f((hex >> 8) & 255), f(hex & 255)];
  }
  const _spow = (v, e) => v < 0 ? -Math.pow(-v, e) : Math.pow(v, e);
  function catmull(a, b, c, d, t) {
    const t2 = t * t, t3 = t2 * t;
    return 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  }

  /* ==================== 1. MATERIAL CONSTANTS ==================== */
  const MAT = {
    SKIN: 0, CLOTH: 1, QUILT: 2, MAIL: 3, LEATHER: 4, PLATE: 5,
    FUR: 6, WOOD: 7, STONE: 8, PEAT: 9, GLOW: 10, SCALE: 11
  };

  /* ==================== 2. PARAMETRIC GEO BUILDER ==================== */
  class Geo {
    constructor() {
      this.P = []; this.N = []; this.Cc = []; this.UV = []; this.M = []; this.I = [];
      this.m = { c: [0.5, 0.5, 0.5], r: 0.8, me: 0, ty: MAT.STONE, g: 1 };
      this.xf = new THREE.Matrix4(); this.stack = []; this._v = new THREE.Vector3();
    }
    mat(c, r, me, ty, g) {
      this.m = { c: typeof c === 'number' ? C(c) : c, r: r === undefined ? 0.8 : r, me: me || 0, ty: ty === undefined ? MAT.STONE : ty, g: g === undefined ? 1 : g };
      return this;
    }
    push(m) { this.stack.push(this.xf.clone()); this.xf.multiply(m); return this; }
    tr(x, y, z, rx, ry, rz, sx, sy, sz) {
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(x || 0, y || 0, z || 0),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0, 'YXZ')),
        new THREE.Vector3(sx === undefined ? 1 : sx, sy === undefined ? (sx === undefined ? 1 : sx) : sy, sz === undefined ? (sx === undefined ? 1 : sx) : sz)
      );
      return this.push(m);
    }
    pop() { this.xf = this.stack.pop(); return this; }
    _emit(x, y, z, nx, ny, nz, u, v) {
      const i = this.P.length / 3, m = this.m;
      this.P.push(x, y, z); this.N.push(nx, ny, nz); this.Cc.push(m.c[0], m.c[1], m.c[2]);
      this.UV.push(u, v); this.M.push(m.r, m.me, m.ty, m.g);
      return i;
    }
    surf(nu, nv, fn, opt) {
      opt = opt || {};
      const cu = !!opt.closeU, W = nu + 1, H = nv + 1, G = new Float32Array(W * H * 3), v3 = this._v;
      let cx = 0, cy = 0, cz = 0;
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        const p = fn((cu && i === nu) ? 0 : i / nu, j / nv);
        v3.set(p[0], p[1], p[2]).applyMatrix4(this.xf);
        const k = (j * W + i) * 3; G[k] = v3.x; G[k + 1] = v3.y; G[k + 2] = v3.z;
        cx += v3.x; cy += v3.y; cz += v3.z;
      }
      cx /= W * H; cy /= W * H; cz /= W * H;
      const flip = (!!opt.flip) !== (this.xf.determinant() < 0);
      let uL = opt.uv ? opt.uv[0] : 0, vL = opt.uv ? opt.uv[1] : 0;
      if (!opt.uv) {
        const jm = H >> 1, im = W >> 1;
        for (let i = 0; i < nu; i++) { const a = (jm * W + i) * 3, b = a + 3; uL += Math.hypot(G[b] - G[a], G[b + 1] - G[a + 1], G[b + 2] - G[a + 2]); }
        for (let j = 0; j < nv; j++) { const a = (j * W + im) * 3, b = a + W * 3; vL += Math.hypot(G[b] - G[a], G[b + 1] - G[a + 1], G[b + 2] - G[a + 2]); }
      }
      const NN = new Float32Array(W * H * 3);
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        let i0 = i - 1, i1 = i + 1;
        if (cu) { if (i0 < 0) i0 = nu - 1; if (i1 > nu) i1 = 1; } else { if (i0 < 0) i0 = 0; if (i1 > nu) i1 = nu; }
        const j0 = Math.max(0, j - 1), j1 = Math.min(nv, j + 1);
        const a = (j * W + i0) * 3, b = (j * W + i1) * 3, c = (j0 * W + i) * 3, d = (j1 * W + i) * 3;
        const ux = G[b] - G[a], uy = G[b + 1] - G[a + 1], uz = G[b + 2] - G[a + 2];
        const vx = G[d] - G[c], vy = G[d + 1] - G[c + 1], vz = G[d + 2] - G[c + 2];
        let nx = vy * uz - vz * uy, ny = vz * ux - vx * uz, nz = vx * uy - vy * ux, l = Math.hypot(nx, ny, nz);
        const k = (j * W + i) * 3;
        if (l < 1e-9) { nx = G[k] - cx; ny = G[k + 1] - cy; nz = G[k + 2] - cz; l = Math.hypot(nx, ny, nz) || 1; if (flip) l = -l; }
        if (flip) l = -l;
        NN[k] = nx / l; NN[k + 1] = ny / l; NN[k + 2] = nz / l;
      }
      const th = opt.thick || 0;
      const emitGrid = (off, inv) => {
        const base = this.P.length / 3;
        for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
          const k = (j * W + i) * 3, s = inv ? -1 : 1;
          this._emit(G[k] - NN[k] * off, G[k + 1] - NN[k + 1] * off, G[k + 2] - NN[k + 2] * off, NN[k] * s, NN[k + 1] * s, NN[k + 2] * s, i / nu * uL, j / nv * vL);
        }
        const f = flip !== inv;
        for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
          const a = base + j * W + i, b = a + W, c = a + 1, d = b + 1;
          if (f) this.I.push(a, c, b, c, d, b); else this.I.push(a, b, c, c, b, d);
        }
      };
      emitGrid(0, false);
      if (th) emitGrid(th, true);
      if (cu && (opt.cap0 || opt.cap1)) {
        const cap = (j) => {
          let ax = 0, ay = 0, az = 0;
          for (let i = 0; i < nu; i++) { const k = (j * W + i) * 3; ax += G[k]; ay += G[k + 1]; az += G[k + 2]; }
          ax /= nu; ay /= nu; az /= nu;
          let nx = 0, ny = 0, nz = 0;
          for (let i = 0; i < nu; i++) {
            const k = (j * W + i) * 3, m = (j * W + (i + 1) % nu) * 3;
            nx += (G[k + 1] - G[m + 1]) * (G[k + 2] + G[m + 2]);
            ny += (G[k + 2] - G[m + 2]) * (G[k] + G[m]);
            nz += (G[k] - G[m]) * (G[k + 1] + G[m + 1]);
          }
          let l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
          const jn = j === 0 ? 1 : nv - 1, kk = (jn * W) * 3, k0 = (j * W) * 3;
          let s = 1;
          if (nx * (G[k0] - G[kk]) + ny * (G[k0 + 1] - G[kk + 1]) + nz * (G[k0 + 2] - G[kk + 2]) < 0) { nx = -nx; ny = -ny; nz = -nz; s = -1; }
          const c = this._emit(ax, ay, az, nx, ny, nz, 0, 0), b0 = this.P.length / 3;
          for (let i = 0; i < nu; i++) { const k = (j * W + i) * 3; this._emit(G[k], G[k + 1], G[k + 2], nx, ny, nz, G[k] - ax, G[k + 2] - az); }
          for (let i = 0; i < nu; i++) { const a = b0 + i, b = b0 + (i + 1) % nu; if (s > 0) this.I.push(c, a, b); else this.I.push(c, b, a); }
        };
        if (opt.cap0) cap(0); if (opt.cap1) cap(nv);
      }
      return this;
    }
    loft(rings, opt) {
      opt = opt || {}; const seg = opt.seg || 14, sub = opt.sub || 2, nr = rings.length;
      const R = rings.map(r => [r.y, r.rx, r.rz === undefined ? r.rx : r.rz, r.rb === undefined ? (r.rz === undefined ? r.rx : r.rz) : r.rb, r.x || 0, r.z || 0, r.sq || 2]);
      const nv = (nr - 1) * sub, arc = opt.arc, a0 = arc ? arc[0] : 0, a1 = arc ? arc[1] : TAU;
      const tmp = new Array(7), wr = opt.wr || 0, wra = opt.wra || 3, wry = opt.wry || 24, wo = (this.P.length % 977) * 0.37;
      return this.surf(seg, nv, (u, v) => {
        let f = v * (nr - 1), i = Math.min(nr - 2, Math.floor(f)); f -= i;
        const A = R[Math.max(0, i - 1)], B = R[i], Cq = R[i + 1], D = R[Math.min(nr - 1, i + 2)];
        for (let k = 0; k < 7; k++) tmp[k] = sub === 1 ? lerp(B[k], Cq[k], f) : catmull(A[k], B[k], Cq[k], D[k], f);
        const a = a0 + (a1 - a0) * u, c = Math.cos(a), s = Math.sin(a), e = 2 / Math.max(0.5, tmp[6]);
        let k = 1;
        if (wr) { const ww = arc ? a : (u > 0.5 ? TAU - a : a); k = 1 + wr * (vnoise2(ww * wra + wo, tmp[0] * wry + wo) + 0.5 * vnoise2(ww * wra * 2.3 + wo, tmp[0] * wry * 2.1) - 0.75) * 1.4; }
        return [tmp[4] + Math.max(0, tmp[1]) * k * _spow(c, e), tmp[0], tmp[5] + Math.max(0, s >= 0 ? tmp[2] : tmp[3]) * k * _spow(s, e)];
      }, Object.assign({}, opt, { closeU: !arc }));
    }
    lathe(prof, seg, opt) { return this.loft(prof.map(p => ({ y: p[1], rx: p[0] })), Object.assign({ seg: seg || 12, sub: 1 }, opt || {})); }
    box(w, h, d, sq) { return this.loft([{ y: 0, rx: w * 0.5, rz: d * 0.5, sq: sq || 16 }, { y: h, rx: w * 0.5, rz: d * 0.5, sq: sq || 16 }], { seg: 8, sub: 1, cap0: true, cap1: true }); }
    sphere(r, sy, sz, nu, nv) {
      sy = sy === undefined ? r : sy; sz = sz === undefined ? r : sz;
      return this.surf(nu || 12, nv || 8, (u, v) => { const a = u * TAU, b = (v - 0.5) * PI, cb = Math.cos(b); return [r * Math.cos(a) * cb, sy * Math.sin(b), sz * Math.sin(a) * cb]; }, { closeU: true });
    }
    tube(pts, rad, opt) {
      opt = opt || {}; const seg = opt.seg || 8, sub = opt.sub || 3, n = pts.length, nv = opt.sub === 1 ? n - 1 : (n - 1) * sub;
      const P = [], rf = typeof rad === 'function' ? rad : () => rad, flat = opt.flatten || 1;
      for (let j = 0; j <= nv; j++) {
        let f = j / nv * (n - 1), i = Math.min(n - 2, Math.floor(f)); f -= i;
        const A = pts[Math.max(0, i - 1)], B = pts[i], Cq = pts[i + 1], D = pts[Math.min(n - 1, i + 2)];
        P.push(new THREE.Vector3(catmull(A[0], B[0], Cq[0], D[0], f), catmull(A[1], B[1], Cq[1], D[1], f), catmull(A[2], B[2], Cq[2], D[2], f)));
      }
      const T = P.map((p, j) => new THREE.Vector3().subVectors(P[Math.min(nv, j + 1)], P[Math.max(0, j - 1)]).normalize());
      const U = [], V = []; let u0 = new THREE.Vector3(1, 0, 0); if (Math.abs(T[0].x) > 0.9) u0.set(0, 0, 1);
      u0.addScaledVector(T[0], -u0.dot(T[0])).normalize();
      for (let j = 0; j <= nv; j++) {
        if (j > 0) u0 = u0.clone().addScaledVector(T[j], -u0.dot(T[j])).normalize();
        U.push(u0.clone()); V.push(new THREE.Vector3().crossVectors(T[j], u0));
      }
      return this.surf(seg, nv, (u, v) => {
        const j = Math.round(v * nv), a = u * TAU, r = rf(j / nv), c = Math.cos(a) * r, s = Math.sin(a) * r * flat, p = P[j], uu = U[j], vv = V[j];
        return [p.x + uu.x * c + vv.x * s, p.y + uu.y * c + vv.y * s, p.z + uu.z * c + vv.z * s];
      }, { closeU: true, cap0: opt.cap !== false, cap1: opt.cap !== false, uv: opt.uv });
    }
    toGeometry() {
      const g = new THREE.BufferGeometry();
      const P = new Float32Array(this.P), N = new Float32Array(this.N), Cc = new Float32Array(this.Cc), UV = new Float32Array(this.UV), M = new Float32Array(this.M);
      g.setAttribute('position', new THREE.BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
      g.setAttribute('color', new THREE.BufferAttribute(Cc, 3));
      g.setAttribute('aUv', new THREE.BufferAttribute(UV, 2));
      g.setAttribute('aMat', new THREE.BufferAttribute(M, 4));
      g.setAttribute('aRest', new THREE.BufferAttribute(P.slice(), 3));
      const idx = P.length / 3 > 65535 ? new Uint32Array(this.I) : new Uint16Array(this.I);
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      g.computeBoundingSphere(); g.computeBoundingBox();
      return g;
    }
  }

  /* ==================== 3. 12-TYPE PROCEDURAL PBR + DERIVATIVE BUMP SHADER ==================== */
  const SURF_FNORMAL = `
{
  vec3 dp1 = dFdx(-vViewPosition), dp2 = dFdy(-vViewPosition); float dhx = dFdx(lfH), dhy = dFdy(lfH);
  vec3 r1 = cross(dp2, normal), r2 = cross(normal, dp1); float det = dot(dp1, r1);
  if (abs(det) > 1e-12) { vec3 gr = sign(det) * (dhx*r1 + dhy*r2); normal = normalize(abs(det)*normal - clamp(gr, -abs(det)*2.6, abs(det)*2.6)); }
}`;
  const SURF_VPARS = `attribute vec4 aMat; attribute vec3 aRest; attribute vec2 aUv; varying vec4 vMat; varying vec3 vRest; varying vec2 vUvS;`;
  const SURF_FPARS = `
uniform float uGlow; uniform float uMudEnable;
varying vec4 vMat; varying vec3 vRest; varying vec2 vUvS;
float lfRough, lfMetal, lfH; vec3 lfEmis;
float h12(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float h13(vec3 p3){ p3=fract(p3*.1031); p3+=dot(p3,p3.zyx+31.32); return fract((p3.x+p3.y)*p3.z); }
float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h12(i),h12(i+vec2(1.,0.)),f.x),mix(h12(i+vec2(0.,1.)),h12(i+vec2(1.,1.)),f.x),f.y); }
float n3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h13(i),h13(i+vec3(1.,0.,0.)),f.x),mix(h13(i+vec3(0.,1.,0.)),h13(i+vec3(1.,1.,0.)),f.x),f.y),
             mix(mix(h13(i+vec3(0.,0.,1.)),h13(i+vec3(1.,0.,1.)),f.x),mix(h13(i+vec3(0.,1.,1.)),h13(i+vec3(1.,1.,1.)),f.x),f.y),f.z); }
float fb3(vec3 p){ return .5*n3(p)+.25*n3(p*2.03+7.1)+.125*n3(p*4.1+3.3); }`;

  const SURF_FMAIN = `
{
  float ty = vMat.z; vec3 col = diffuseColor.rgb; float rough = vMat.x, metal = vMat.y, h = 0.; vec3 em = vec3(0.);
  vec2 uv = vUvS; vec3 rp = vRest;
  float px = max(fwidth(uv.x), fwidth(uv.y));
  float big = fb3(rp*1.8), fine = n3(rp*18.);
  float mudK = 1.;
  if (ty < .5) { col *= .82 + .36*big; h = fine*.0012; }
  else if (ty < 1.5) {
    float f = smoothstep(.003,.0008,px); float w = sin(uv.x*900.)*sin(uv.y*900.);
    float fold = n3(rp*vec3(14.,4.,14.));
    h = w*.0006*f + big*.003 + fold*.008; col *= (.72 + .42*big) * (1. + .14*w*f) * (.8+.4*fold);
  } else if (ty < 2.5) {
    float q = abs(sin(uv.x*75. + 1.5*n3(rp*vec3(3.,9.,3.)))); float pil = pow(q,.7);
    h = pil*.004 + fine*.0008; col *= (.78+.22*pil)*(.75+.4*big);
  } else if (ty < 3.5) {
    float f = smoothstep(.005,.0015,px); vec2 g = uv*260.; float row = floor(g.y/3.14159); g.x += mod(row,2.)*1.5708;
    float r = abs(sin(g.x))*abs(sin(g.y)); h = r*.0028*f; col *= mix(.72,.3+1.*r,f)*(.75+.5*big);
  } else if (ty < 4.5) {
    float cr = abs(n3(rp*vec3(24.,12.,24.))-.5)*2.; cr = smoothstep(.0,.22,cr);
    h = fine*.001 + cr*.0015; col *= (.74+.4*big)*(.9+.12*cr); rough -= .12*fine;
  } else if (ty < 5.5) {
    float sc = n3(rp*vec3(12.,80.,12.)), dent = n3(rp*9.);
    h = dent*.004 + sc*.0008;
    float rust = smoothstep(.48,.68, fb3(rp*2.5+3.) + (vMat.w-1.)*.2);
    col *= .74+.42*sc; rough += (sc-.5)*.28 + (dent-.5)*.18;
    col = mix(col, vec3(.095,.045,.022)*(.5+.9*fine), rust*.82); metal *= 1.-rust*.82; rough = mix(rough, .92, rust);
    mudK = .5;
  } else if (ty < 6.5) {
    float s2 = n3(rp*vec3(28.,6.,28.)+9.); h = s2*.008; col *= (.45 + .6*s2);
  } else if (ty < 7.5) {
    float gr = n2(vec2(uv.x*120., uv.y*5.)), g2 = n2(vec2(uv.x*32., uv.y*2.)+4.);
    h = gr*.0025; col *= .58+.36*gr+.26*g2;
  } else if (ty < 8.5) {
    float s = fb3(rp*.65), s2 = fb3(rp*2.8+5.), s3 = n3(rp*14.);
    vec2 blk = vec2(uv.x*1.2, uv.y*2.4); float rw = floor(blk.y); blk.x += mod(rw,2.)*.5;
    vec2 bf = abs(fract(blk)-.5)*2.; float mortar = smoothstep(.88,.98,max(bf.x,bf.y));
    h = s*.035 + s2*.014 + s3*.003 - mortar*.018;
    col *= (.45+.58*s2+.22*s) * (1.-mortar*.42);
    float lich = smoothstep(.52,.64, fb3(rp*.55+11.)); col = mix(col, vec3(.038,.055,.026), lich*.68);
    float l2 = smoothstep(.65,.72, fb3(rp*1.3+31.)); col = mix(col, vec3(.18,.18,.15), l2*.38);
    mudK = .35;
  } else if (ty < 9.5) {
    float rd = abs(n2(vec2(uv.x*22., uv.y*4.))-.5)*2., s2 = fb3(rp*2.2);
    h = rd*.012 + s2*.012; col *= .42+.52*rd+.4*s2;
  } else if (ty < 10.5) {
    em += col * vMat.w * uGlow; col *= .05; mudK = 0.;
  } else {
    vec2 sg = vec2(uv.x * 3.8, uv.y * 2.6); float row = floor(sg.y); sg.x += mod(row, 2.) * .5;
    vec2 sf = fract(sg) - vec2(.5, .45); float sd = length(sf * vec2(1.15, 1.35));
    float ridge = smoothstep(.58, .12, sd), edge = smoothstep(.42, .56, sd), sc = n3(rp * 3.5);
    h = ridge * .028 - edge * .014 + sc * .004;
    col *= (.55 + .58 * ridge) * (1. - edge * .48) * (.82 + .35 * sc);
    rough = mix(rough + .25, rough - .12, ridge); metal = mix(metal * .4, metal, ridge); mudK = .25;
  }
  if (uMudEnable > .5 && mudK > 0. && ty < 9.5) {
    float mud = vMat.w * mudK * (1.-smoothstep(.02,.65, rp.y + (big-.45)*.45));
    col = mix(col, vec3(.038,.03,.022)*(.7+.6*fine), mud*.8); rough = mix(rough,.95,mud); metal *= 1.-mud*.9;
  }
  diffuseColor.rgb = col; lfRough = clamp(rough,.05,1.); lfMetal = clamp(metal,0.,1.); lfH = h; lfEmis = em;
}`;

  function makeSurfMat(opt) {
    opt = opt || {};
    const m = new THREE.MeshStandardMaterial(Object.assign({ vertexColors: true, side: THREE.DoubleSide, roughness: 1, metalness: 0, envMapIntensity: 1.1 }, opt));
    m.userData.u = { uGlow: { value: opt.glow === undefined ? 1.0 : opt.glow }, uMudEnable: { value: opt.mud === false ? 0.0 : 1.0 } };
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, m.userData.u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + SURF_VPARS).replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat=aMat; vRest=aRest; vUvS=aUv;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + SURF_FPARS).replace('#include <color_fragment>', '#include <color_fragment>\n' + SURF_FMAIN)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = lfRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = lfMetal;')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + SURF_FNORMAL).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lfEmis;');
    };
    m.customProgramCacheKey = () => 'lfengine_surf_v1';
    return m;
  }

  /* ==================== 4. HDR + SSAO + VOLUMETRIC FOG + BLOOM + AgX PIPELINE ==================== */
  class Pipeline {
    constructor(canvas, opt) {
      opt = opt || {};
      this.canvas = canvas;
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
      this.renderer.setClearColor(0x000000, 1);

      this.qscene = new THREE.Scene();
      this.qcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
      this.quad.frustumCulled = false;
      this.qscene.add(this.quad);

      const FS_V = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
      this.NL = 4;
      this.volLights = [];
      for (let i = 0; i < this.NL; i++) this.volLights.push({ pos: new THREE.Vector3(), col: new THREE.Color(0, 0, 0) });

      this.params = Object.assign({
        fogColor: [0.015, 0.021, 0.029], fogDensity: 0.017, ao: 1.0,
        keyDir: new THREE.Vector3(0.42, 0.44, -0.79).normalize(), keyIntensity: 1.1,
        exposure: 0.76, bloom: 0.58, vignette: 1.0, flash: 0.0, contrast: 0.55, splitTone: 1.0
      }, opt);

      this.mFog = new THREE.ShaderMaterial({
        depthTest: false, depthWrite: false, vertexShader: FS_V,
        uniforms: {
          tC: { value: null }, tD: { value: null }, uInvProj: { value: new THREE.Matrix4() }, uCamW: { value: new THREE.Matrix4() },
          uNF: { value: new THREE.Vector2(0.4, 600) }, uRes: { value: new THREE.Vector2() },
          uFog: { value: new THREE.Color().setRGB(...this.params.fogColor) }, uDens: { value: this.params.fogDensity }, uAO: { value: this.params.ao },
          uKeyDir: { value: this.params.keyDir.clone() }, uKeyI: { value: this.params.keyIntensity },
          uLP: { value: this.volLights.map(() => new THREE.Vector3()) }, uLC: { value: this.volLights.map(() => new THREE.Vector3()) }
        },
        fragmentShader: `precision highp float; precision highp sampler2D; varying vec2 vUv;
uniform sampler2D tC, tD; uniform mat4 uInvProj, uCamW; uniform vec2 uNF, uRes; uniform vec3 uFog, uKeyDir;
uniform float uDens, uAO, uKeyI; uniform vec3 uLP[4]; uniform vec3 uLC[4];
float lin(float d){ return uNF.x*uNF.y / (uNF.y - d*(uNF.y-uNF.x)); }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(.06711056,.00583715)))); }
void main(){
  vec3 col = texture2D(tC, vUv).rgb; float d = texture2D(tD, vUv).x; float z = lin(d);
  vec4 vp = uInvProj * vec4(vUv*2.-1., 1., 1.); vec3 vdir = normalize(vp.xyz/vp.w);
  vec3 wdir = normalize((uCamW * vec4(vdir,0.)).xyz); vec3 ro = uCamW[3].xyz;
  float dist = z / max(-vdir.z, 1e-4); bool isSky = d >= .99998;
  float ao = 1.;
  if (!isSky && uAO > 0.) {
    float rad = clamp(.46 / z, .003, .055); float ang = ign(gl_FragCoord.xy) * 6.2832; float occ = 0.;
    for (int i = 0; i < 8; i++) {
      float a = ang + float(i)*2.39996; float r = rad * (.3 + .7*sqrt((float(i)+.5)/8.));
      vec2 o = vec2(cos(a), sin(a)) * r * vec2(uRes.y/uRes.x, 1.);
      float z1 = lin(texture2D(tD, vUv + o).x), z2 = lin(texture2D(tD, vUv - o).x);
      float d1 = z - z1, d2 = z - z2; float rng = .65;
      float d1c = clamp(d1, -rng, rng), d2c = clamp(d2, -rng, rng);
      float keep = 1. - smoothstep(rng*.8, rng*1.6, max(abs(d1), abs(d2)) - min(abs(d1), abs(d2)));
      occ += clamp((d1c + d2c) / .24, 0., 1.) * max(keep, step(max(abs(d1),abs(d2)), rng));
    }
    ao = 1. - uAO * clamp(occ / 8. * 1.45, 0., .82);
    float lum = dot(col, vec3(.3,.5,.2)); ao = mix(ao, 1., clamp(lum*.35, 0., .6));
  }
  col *= ao;
  if (!isSky) {
    float hb = .09; float dy = wdir.y; float k = abs(dy) < 1e-3 ? dist : (1.-exp(-hb*dy*dist))/(hb*dy);
    float od = uDens * exp(-hb*max(ro.y,0.)) * k * 1.55 + uDens * dist * .22;
    float fa = 1. - exp(-od);
    vec3 fogc = uFog * (1. + uKeyI * 1.2 * pow(max(dot(wdir, uKeyDir), 0.), 4.));
    col = mix(col, fogc, fa);
  }
  float Tm = isSky ? 95. : min(dist, 95.);
  for (int i = 0; i < 4; i++) {
    vec3 q = ro - uLP[i]; float b = dot(wdir, q), c = dot(q, q); float s = 1. / sqrt(max(c - b*b, 1e-3));
    float I = s * (atan((Tm + b)*s) - atan(b*s));
    col += uLC[i] * I * uDens;
  }
  gl_FragColor = vec4(max(col, vec3(0.)), z);
}`
      });

      this.mDown = new THREE.ShaderMaterial({
        depthTest: false, depthWrite: false, vertexShader: FS_V,
        uniforms: { tC: { value: null }, uTx: { value: new THREE.Vector2() }, uThr: { value: 0 } },
        fragmentShader: `precision highp float; varying vec2 vUv; uniform sampler2D tC; uniform vec2 uTx; uniform float uThr;
vec3 pre(vec3 c){ if(uThr<=0.) return c; float l=max(c.r,max(c.g,c.b)); float k=max(l-uThr,0.); return c*(k/max(l,1e-4)); }
void main(){ vec3 c=pre(texture2D(tC,vUv).rgb)*.25;
  c+=pre(texture2D(tC,vUv+uTx*vec2(1.,1.)).rgb)*.1875; c+=pre(texture2D(tC,vUv+uTx*vec2(-1.,1.)).rgb)*.1875;
  c+=pre(texture2D(tC,vUv+uTx*vec2(1.,-1.)).rgb)*.1875; c+=pre(texture2D(tC,vUv+uTx*vec2(-1.,-1.)).rgb)*.1875;
  gl_FragColor=vec4(min(c,vec3(26.)),1.); }`
      });

      this.mFinal = new THREE.ShaderMaterial({
        depthTest: false, depthWrite: false, vertexShader: FS_V,
        uniforms: {
          tC: { value: null }, tB1: { value: null }, tB2: { value: null }, tB3: { value: null }, tB4: { value: null },
          uTime: { value: 0 }, uExp: { value: this.params.exposure }, uBloom: { value: this.params.bloom },
          uVig: { value: this.params.vignette }, uFlash: { value: 0 }, uCon: { value: this.params.contrast }, uSplit: { value: this.params.splitTone }
        },
        fragmentShader: `precision highp float; varying vec2 vUv;
uniform sampler2D tC, tB1, tB2, tB3, tB4; uniform float uTime, uExp, uBloom, uVig, uFlash, uCon, uSplit;
float h(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec3 agx(vec3 c){
  const mat3 mi=mat3(.84247906,.04232824,.04237565,.0784336,.87846864,.0784336,.07922375,.07916613,.87914297);
  const mat3 mo=mat3(1.196879,-.05289685,-.05297164,-.09802088,1.1519031,-.09804345,-.09902974,-.09896118,1.1510737);
  c=mi*c; c=clamp((log2(max(c,1e-10))+12.47393)/16.5,0.,1.);
  vec3 c2=c*c, c4=c2*c2;
  return mo*(15.5*c4*c2-40.14*c4*c+31.96*c4-6.868*c2*c+.4298*c2+.1191*c-.00232);
}
void main(){
  vec3 col = texture2D(tC, vUv).rgb;
  vec3 bl = texture2D(tB1,vUv).rgb*.35 + texture2D(tB2,vUv).rgb*.30 + texture2D(tB3,vUv).rgb*.21 + texture2D(tB4,vUv).rgb*.14;
  col += bl * uBloom; col *= uExp;
  vec2 q = vUv - .5; float vg = 1. - dot(q,q) * 1.15 * uVig; col *= clamp(vg, 0., 1.) * mix(1., vg, .44);
  col += uFlash * vec3(1., .78, .5);
  col = agx(col);
  float l = dot(col, vec3(.2126,.7152,.0722));
  col = mix(vec3(l), col, 1.22); col = pow(max(col, 0.), vec3(1.24)); col = pow(max(col, 0.), vec3(1./2.2));
  if (uSplit > 0.) {
    float l2 = dot(col, vec3(.2126,.7152,.0722)); float warm = smoothstep(-.04,.12, col.r - col.b);
    col += uSplit * vec3(-.022,.006,.032) * (1.-warm) * smoothstep(.0,.05,l2) * (1.-smoothstep(.12,.48,l2));
    col += uSplit * vec3(.012,.006,-.008) * warm * smoothstep(.2,.7,l2);
    col = clamp(col, 0., 1.);
  }
  col = min(col * (1. + .2*uCon), 1.); vec3 sc = col*col*(3.-2.*col); col = mix(col, sc, uCon);
  col = max(col - .14*uCon, 0.) / (1. - .14*uCon);
  float g = h(gl_FragCoord.xy + fract(uTime*7.13)*913.) - .5;
  col += g * mix(.032, .010, smoothstep(0., .5, l));
  gl_FragColor = vec4(col, 1.);
}`
      });

      this.rtScene = null; this.rtA = null; this.rtB = []; this.W = 2; this.H = 2;
      this.resize();
    }
    _mkRT(w, h, depth) {
      const o = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: !!depth, stencilBuffer: false, generateMipmaps: false };
      if (depth) { o.samples = 4; o.depthTexture = new THREE.DepthTexture(w, h); o.depthTexture.type = THREE.UnsignedIntType; o.depthTexture.minFilter = o.depthTexture.magFilter = THREE.NearestFilter; }
      return new THREE.WebGLRenderTarget(w, h, o);
    }
    resize() {
      const cw = Math.max(2, window.innerWidth), ch = Math.max(2, window.innerHeight), dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      this.W = Math.max(2, Math.round(cw * dpr)); this.H = Math.max(2, Math.round(ch * dpr));
      this.renderer.setPixelRatio(1); this.renderer.setSize(this.W, this.H, false);
      this.canvas.style.width = cw + 'px'; this.canvas.style.height = ch + 'px';
      if (this.rtScene) { this.rtScene.depthTexture.dispose(); this.rtScene.dispose(); this.rtA.dispose(); this.rtB.forEach(r => r.dispose()); }
      this.rtScene = this._mkRT(this.W, this.H, true); this.rtA = this._mkRT(this.W, this.H, false); this.rtB = [];
      let bw = this.W, bh = this.H;
      for (let i = 0; i < 4; i++) { bw = Math.max(2, bw >> 1); bh = Math.max(2, bh >> 1); this.rtB.push(this._mkRT(bw, bh, false)); }
    }
    setVolLight(idx, pos, r, g, b) {
      const vl = this.volLights[idx]; if (!vl) return;
      vl.pos.copy(pos); vl.col.setRGB(r, g, b);
    }
    render(scene, cam, time) {
      const r = this.renderer, p = this.params;
      r.setRenderTarget(this.rtScene); r.clear(); r.render(scene, cam);
      const fu = this.mFog.uniforms;
      fu.tC.value = this.rtScene.texture; fu.tD.value = this.rtScene.depthTexture;
      fu.uInvProj.value.copy(cam.projectionMatrixInverse); fu.uCamW.value.copy(cam.matrixWorld);
      fu.uNF.value.set(cam.near, cam.far); fu.uRes.value.set(this.W, this.H);
      fu.uFog.value.setRGB(p.fogColor[0], p.fogColor[1], p.fogColor[2]); fu.uDens.value = p.fogDensity; fu.uAO.value = p.ao;
      fu.uKeyDir.value.copy(p.keyDir); fu.uKeyI.value = p.keyIntensity;
      for (let i = 0; i < this.NL; i++) { fu.uLP.value[i].copy(this.volLights[i].pos); fu.uLC.value[i].set(this.volLights[i].col.r, this.volLights[i].col.g, this.volLights[i].col.b); }
      this.quad.material = this.mFog; r.setRenderTarget(this.rtA); r.render(this.qscene, this.qcam);

      let src = this.rtA; this.quad.material = this.mDown;
      for (let i = 0; i < 4; i++) {
        this.mDown.uniforms.tC.value = src.texture; this.mDown.uniforms.uTx.value.set(1 / src.width, 1 / src.height);
        this.mDown.uniforms.uThr.value = i === 0 ? 1.05 : 0;
        r.setRenderTarget(this.rtB[i]); r.render(this.qscene, this.qcam); src = this.rtB[i];
      }
      const fin = this.mFinal.uniforms;
      fin.tC.value = this.rtA.texture; fin.tB1.value = this.rtB[0].texture; fin.tB2.value = this.rtB[1].texture; fin.tB3.value = this.rtB[2].texture; fin.tB4.value = this.rtB[3].texture;
      fin.uTime.value = time; fin.uExp.value = p.exposure; fin.uBloom.value = p.bloom; fin.uVig.value = p.vignette; fin.uFlash.value = p.flash; fin.uCon.value = p.contrast; fin.uSplit.value = p.splitTone;
      this.quad.material = this.mFinal; r.setRenderTarget(null); r.render(this.qscene, this.qcam);
    }
  }

  /* ==================== 5. WORLD MODULES (IBL, SKY, TERRAIN, GRASS, PARTICLES) ==================== */
  const World = {
    buildIBL(renderer, scene, opt) {
      opt = opt || {};
      const dir = (opt.keyDir || new THREE.Vector3(0.42, 0.44, -0.79)).clone().normalize();
      const top = opt.top || [0.014, 0.02, 0.04], hor = opt.hor || [0.04, 0.06, 0.10], key = opt.key || [0.8, 0.9, 1.2];
      const es = new THREE.Scene(), eg = new THREE.SphereGeometry(10, 24, 12);
      const em = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: { m: { value: dir }, t: { value: new THREE.Vector3(...top) }, h: { value: new THREE.Vector3(...hor) }, k: { value: new THREE.Vector3(...key) } },
        vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: 'varying vec3 d; uniform vec3 m,t,h,k; void main(){ vec3 n=normalize(d); vec3 c=mix(h,t,smoothstep(-.1,.8,n.y)); c+=k*pow(max(dot(n,m),0.),28.)*1.5; gl_FragColor=vec4(c,1.); }'
      });
      es.add(new THREE.Mesh(eg, em));
      const pm = new THREE.PMREMGenerator(renderer);
      scene.environment = pm.fromScene(es, 0.04).texture;
      pm.dispose(); eg.dispose(); em.dispose();
    },

    addSkyDome(scene, opt) {
      opt = opt || {};
      const mode = opt.mode || 'moon';
      const dir = (opt.dir || new THREE.Vector3(0.42, 0.44, -0.79)).clone().normalize();
      if (mode === 'eye') {
        const u = { uDir: { value: dir }, uTime: { value: 0 }, uBlink: { value: 0 }, uPulse: { value: 0 }, uLook: { value: new THREE.Vector2() }, uTint: { value: new THREE.Color(opt.tint || 0xff2818) } };
        const m = new THREE.Mesh(new THREE.SphereGeometry(520, 48, 32), new THREE.ShaderMaterial({
          side: THREE.BackSide, depthWrite: false, uniforms: u,
          vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position=p.xyww; }',
          fragmentShader: `precision highp float; varying vec3 vD; uniform vec3 uDir, uTint; uniform float uTime, uBlink, uPulse; uniform vec2 uLook;
float h(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y); }
float fb(vec2 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+vec2(3.1,1.7); a*=.5; } return s; }
void main(){
  vec3 d=normalize(vD), fwd=normalize(uDir), right=normalize(cross(vec3(0.,1.,0.),fwd)), up=cross(fwd,right);
  float front=dot(d,fwd); vec2 ep=vec2(dot(d,right),dot(d,up))/max(front,.15);
  vec2 cuv=d.xz/(abs(d.y)+.22)*1.1; float cl=fb(cuv+vec2(uTime*.018,-uTime*.01));
  vec3 skyCol=mix(uTint*.08, uTint*.58, cl);
  if (front>.05) {
    vec2 g=ep-uLook; float r=length(g), ang=atan(g.y,g.x), open=1.-smoothstep(0.,1.,uBlink);
    float arch=max(0.,1.-(ep.x/.72)*(ep.x/.72)), lidDist=abs(ep.y)-.56*open*pow(arch,.82);
    float inEye=smoothstep(.035,-.025,lidDist)*step(abs(ep.x),.75);
    float dil=1.+sin(uTime*1.7)*.05+uPulse*.14;
    float r0=.055*dil, r1=.24*dil, r2=.48;
    vec3 iris=mix(uTint*.18, uTint*.95, smoothstep(.66,.2,r)*(.55+.65*fb(vec2(ang*9.,r*7.5-uTime*.35))));
    iris=mix(iris, vec3(.01), smoothstep(r0*.95,r0*.45,r));
    float rings=exp(-pow((r-r0)/.014,2.))*5.+exp(-pow((r-r1)/.017,2.))*5.5+exp(-pow((r-r2)/.022,2.))*3.2;
    vec3 eyeFull=iris+uTint*rings*(1.+uPulse*.8)+vec3(2.5,2.,1.9)*exp(-pow((r-r1)/.006,2.))*1.6;
    vec3 lid=uTint*.06+uTint*exp(-pow(ep.y/.018,2.))*uBlink*.6;
    skyCol=mix(skyCol, mix(lid, eyeFull, inEye), smoothstep(.76,.56,length(ep*vec2(1.,1.25))));
  }
  gl_FragColor=vec4(skyCol,1.);
}`
        }));
        m.frustumCulled = false; m.renderOrder = -10; scene.add(m);
        return { mesh: m, uniforms: u };
      }
      // Default: Moonlit clouds + stars
      const u = { uDir: { value: dir }, uA: { value: new THREE.Color(opt.topHex || 0x060b18) }, uB: { value: new THREE.Color(opt.horHex || 0x1a2840) }, uTime: { value: 0 }, uCloud: { value: opt.cloud || 0.72 }, uMoonI: { value: opt.moonI || 1.15 } };
      const m = new THREE.Mesh(new THREE.SphereGeometry(520, 32, 16), new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, uniforms: u,
        vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position=p.xyww; }',
        fragmentShader: `varying vec3 vD; uniform vec3 uDir, uA, uB; uniform float uTime, uCloud, uMoonI;
float h(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y); }
float fb(vec2 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+vec2(3.1,1.7); a*=.5; } return s; }
void main(){
  vec3 d=normalize(vD); float hz=1.-clamp(d.y,0.,1.); vec3 c=mix(uA,uB,pow(hz,2.5)); float m=max(dot(d,uDir),0.);
  vec2 uv=d.xz/(abs(d.y)+.18)*.9; float cl=fb(uv+vec2(uTime*.005,uTime*.002)), cl2=fb(uv*2.3-vec2(uTime*.009,0.)+9.);
  float dens=smoothstep(1.02-uCloud*.75,1.25-uCloud*.6,cl+cl2*.45)*smoothstep(-.02,.08,d.y);
  float st=step(.9975,h(floor(d.xz/(abs(d.y)+.4)*420.)))*smoothstep(.05,.4,d.y);
  c+=vec3(.55,.65,.85)*st*.5*(1.-dens);
  c+=uMoonI*(vec3(.95,1.02,1.25)*smoothstep(.9986,.9992,m)*4.5*(1.-dens*.88)+vec3(.38,.48,.75)*(pow(m,260.)*.55+pow(m,22.)*.14));
  vec3 cc=mix(vec3(.012,.018,.032),vec3(.18,.23,.34)*uMoonI,pow(m,6.)*(1.-smoothstep(.2,.9,cl))*1.3+.05);
  gl_FragColor=vec4(mix(c,cc,dens*.92),1.);
}`
      }));
      m.frustumCulled = false; m.renderOrder = -10; scene.add(m);
      return { mesh: m, uniforms: u };
    },

    addTerrain(scene, heightFn, opt) {
      opt = opt || {};
      const size = opt.size || 170, segs = opt.segs || 150, mode = opt.mode || 'wet_moor';
      const geo = new THREE.PlaneGeometry(size, size, segs, segs);
      geo.rotateX(-PI / 2);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) pos.setY(i, heightFn(pos.getX(i), pos.getZ(i)));
      geo.computeVertexNormals();
      const u = { uTime: { value: 0 }, uGA: { value: new THREE.Color().setRGB(...C(opt.gA || 0x24231e)) }, uGB: { value: new THREE.Color().setRGB(...C(opt.gB || 0x383228)) }, uMud: { value: new THREE.Color().setRGB(...C(opt.mud || 0x18150f)) }, uWet: { value: opt.wet === undefined ? 0.78 : opt.wet } };
      const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 1.1 });
      mat.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, u);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp=(modelMatrix*vec4(transformed,1.)).xyz;');
        const fragBody = mode === 'lava_volcanic'
          ? `{ vec2 p=vWp.xz; float n2=gn(p*.9), n3=gn(p*3.5); vec2 dp=p-vec2(0.,-18.); float dist=length(dp), ang=atan(dp.y,dp.x);
               float crack=smoothstep(.14,.02,abs(sin(ang*11.+gn(p*.4)*3.5)))*smoothstep(22.,4.,dist)*smoothstep(2.,5.,vWp.y);
               diffuseColor.rgb=mix(vec3(.045,.02,.018),vec3(.14,.055,.042),n2*.65+n3*.35); lfRough=.9; lfH=n2*.04+n3*.015-crack*.03;
               lfEmis=mix(vec3(1.8,.25,.02),vec3(3.8,1.35,.25),crack)*crack*(.8+.25*sin(uTime*2.2-dist*.45))*2.2; }`
          : `{ vec2 p=vWp.xz; float n0=gn(p*.15), n1=gn(p*.55), n2=gn(p*1.4), n3=gn(p*5.), n4=gn(p*18.);
               float dd=abs(p.x); float track=1.-smoothstep(1.2,3.8,dd+(n2-.5)*1.6);
               vec3 col=mix(mix(uGA,uGB,smoothstep(.3,.7,n2))*(.55+.85*n4), uMud*(.55+.7*n4), track*.9);
               float wet=clamp(smoothstep(.56-.28*uWet,.76-.28*uWet,n1*.65+n0*.35)*(.4+track*.9),0.,1.);
               float water=smoothstep(.66,.72,wet+(n3-.5)*.06)*step(dd,6.);
               col*=mix(1.,.48,wet); float rough=mix(.95,.38,wet*track+wet*.3);
               col=mix(col,vec3(.008,.012,.016),water); rough=mix(rough,.035,water);
               diffuseColor.rgb=col; lfRough=rough; lfH=(n3*.014+n4*.01)*(1.-water); lfEmis=vec3(0.); }`;
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying vec3 vWp; uniform vec3 uGA,uGB,uMud; uniform float uWet,uTime; float lfRough,lfH; vec3 lfEmis;
float gh(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float gn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(gh(i),gh(i+vec2(1.,0.)),f.x),mix(gh(i+vec2(0.,1.)),gh(i+vec2(1.,1.)),f.x),f.y); }`)
          .replace('#include <color_fragment>', '#include <color_fragment>\n' + fragBody)
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = lfRough;')
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + SURF_FNORMAL)
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lfEmis;');
      };
      const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; scene.add(mesh);
      return { mesh, uniforms: u };
    },

    addParticles(scene, opt) {
      opt = opt || {};
      const n = opt.count || 320, col = opt.color || [3.2, 1.4, 0.35], spread = opt.spread || 26;
      const pos = new Float32Array(n * 3), cArr = new Float32Array(n * 4), sz = new Float32Array(n), data = [];
      for (let i = 0; i < n; i++) data.push({ x: (Math.random() - 0.5) * spread, y: Math.random() * 14, z: (Math.random() - 0.5) * spread - 6, vx: (Math.random() - 0.5) * 0.4, vy: 0.4 + Math.random() * 0.9, vz: (Math.random() - 0.5) * 0.4, life: 2 + Math.random() * 4, t: Math.random() * 4 });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('aCol', new THREE.BufferAttribute(cArr, 4).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('aSize', new THREE.BufferAttribute(sz, 1).setUsage(THREE.DynamicDrawUsage));
      const m = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uScale: { value: 650 } },
        vertexShader: 'attribute vec4 aCol; attribute float aSize; varying vec4 vC; uniform float uScale; void main(){ vC=aCol; vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; gl_PointSize=clamp(aSize*uScale/max(-mv.z,.1),0.,42.); }',
        fragmentShader: 'varying vec4 vC; void main(){ vec2 d=gl_PointCoord-.5; float r=dot(d,d)*4.; float a=exp(-r*3.5)*(1.-smoothstep(.7,1.,r)); gl_FragColor=vec4(vC.rgb*a*vC.a, 1.); }'
      });
      const pts = new THREE.Points(g, m); pts.frustumCulled = false; scene.add(pts);
      return {
        points: pts, data,
        update(dt, time) {
          for (let i = 0; i < n; i++) {
            const o = data[i]; o.t += dt;
            if (o.t >= o.life) { o.t = 0; o.x = (Math.random() - 0.5) * spread; o.y = 0.5 + Math.random() * 4; o.z = (Math.random() - 0.5) * spread - 6; }
            o.x += (o.vx + Math.sin(time + i) * 0.2) * dt; o.y += o.vy * dt; o.z += o.vz * dt;
            const u = o.t / o.life, fade = Math.sin(u * PI);
            pos[i * 3] = o.x; pos[i * 3 + 1] = o.y; pos[i * 3 + 2] = o.z;
            cArr[i * 4] = col[0]; cArr[i * 4 + 1] = col[1]; cArr[i * 4 + 2] = col[2]; cArr[i * 4 + 3] = fade * 0.9;
            sz[i] = 0.06 * (1 - u * 0.35);
          }
          g.attributes.position.needsUpdate = true; g.attributes.aCol.needsUpdate = true; g.attributes.aSize.needsUpdate = true;
        }
      };
    }
  };

  /* ==================== 6. ACTORS (CROW FLOCK, WIND CLOTH, TREES, ROCKS) ==================== */
  const Actors = {
    addFlock(scene, mat, opt) {
      opt = opt || {};
      const count = opt.count || 20, center = opt.center || [0, 12, -16], radius = opt.radius || 14;
      const gb = new Geo(); gb.mat(opt.color || 0x100e12, 0.62, 0.18, MAT.SKIN, 0.2);
      gb.tr(0, 0, 0, PI / 2, 0, 0);
      gb.loft([{ y: -0.42, rx: 0.02, rz: 0.01 }, { y: -0.22, rx: 0.1, rz: 0.025 }, { y: 0.14, rx: 0.09, rz: 0.08 }, { y: 0.42, rx: 0.012, rz: 0.012 }], { seg: 8, sub: 1, cap0: true, cap1: true });
      gb.pop();
      const bodyGeo = gb.toGeometry();
      const mkWing = s => {
        const gw = new Geo(); gw.mat(opt.color || 0x0d0b0f, 0.65, 0.15, MAT.SKIN, 0.2);
        gw.surf(8, 3, (u, v) => [u * 0.68 * s, Math.sin(u * PI) * 0.05, (0.22 * (1 - u * 0.55)) * (v - 0.35)], { closeU: false });
        return gw.toGeometry();
      };
      const wLGeo = mkWing(1), wRGeo = mkWing(-1), r = mulberry(opt.seed || 909), birds = [];
      for (let i = 0; i < count; i++) {
        const root = new THREE.Group(), wingL = new THREE.Mesh(wLGeo, mat), wingR = new THREE.Mesh(wRGeo, mat);
        wingL.position.set(0.05, 0.02, 0.04); wingR.position.set(-0.05, 0.02, 0.04);
        root.add(new THREE.Mesh(bodyGeo, mat), wingL, wingR); root.scale.setScalar(0.65 + r() * 0.7); scene.add(root);
        birds.push({ root, wingL, wingR, cx: center[0] + (r() - 0.5) * radius, cy: center[1] + (r() - 0.5) * 10, cz: center[2] + (r() - 0.5) * radius, rx: 5 + r() * radius * 0.8, rz: 5 + r() * radius * 0.7, bob: 0.6 + r() * 1.8, spd: (0.3 + r() * 0.4) * (r() < 0.5 ? 1 : -1), a: r() * TAU, fSpd: 6.5 + r() * 4, fPh: r() * TAU, scatter: 0 });
      }
      return {
        birds,
        scatter() { for (const b of birds) b.scatter = 1.0; },
        update(dt, time) {
          for (const b of birds) {
            b.scatter = Math.max(0, b.scatter - dt * 0.7);
            b.a += b.spd * (1 + b.scatter * 2.2) * dt;
            const nx = b.cx + Math.cos(b.a) * b.rx, nz = b.cz + Math.sin(b.a) * b.rz, ny = b.cy + Math.sin(b.a * 2 + b.fPh) * b.bob + b.scatter * 2.4;
            const vx = -Math.sin(b.a) * b.rx * b.spd, vz = Math.cos(b.a) * b.rz * b.spd;
            b.root.position.set(nx, ny, nz); b.root.rotation.set(0, Math.atan2(vx, vz), -Math.sign(b.spd) * (0.28 + b.scatter * 0.25));
            b.fPh += b.fSpd * (1 + b.scatter * 1.4) * dt;
            const fl = Math.sin(b.fPh) * lerp(0.22, 0.85, Math.max(smooth(-0.2, 0.4, Math.sin(time * 0.7 + b.rx)), b.scatter));
            b.wingL.rotation.z = fl; b.wingR.rotation.z = -fl;
          }
        }
      };
    },
    addDeadwoodTree(geo, x, y, z, scale, seed) {
      const r = mulberry(seed || 51);
      geo.mat(0x28211b, 0.95, 0, MAT.PEAT, 0.5);
      geo.tr(x, y - 0.2, z, 0, r() * TAU, 0, scale || 1);
      const branch = (p, d, len, rad, depth) => {
        const pts = [p.slice()]; let q = p.slice(), dir = d.slice();
        for (let i = 0; i < 4; i++) {
          dir[0] += 0.16 + (r() - 0.5) * 0.55; dir[1] += (r() - 0.3) * 0.35; dir[2] += (r() - 0.5) * 0.55;
          const l = Math.hypot(dir[0], dir[1], dir[2]); dir = dir.map(v => v / l);
          q = [q[0] + dir[0] * len / 4, q[1] + dir[1] * len / 4, q[2] + dir[2] * len / 4]; pts.push(q);
        }
        geo.tube(pts, t => rad * (1 - t * 0.62), { seg: depth > 1 ? 7 : 5, sub: 2 });
        if (depth > 0) for (let k = 0; k < 2; k++) {
          const at = pts[2 + Math.floor(r() * 2)] || pts[4];
          const nd = [dir[0] + (r() - 0.5) * 1.5, dir[1] + 0.2 + r() * 0.5, dir[2] + (r() - 0.5) * 1.5], l = Math.hypot(nd[0], nd[1], nd[2]);
          branch(at, nd.map(v => v / l), len * 0.62, rad * 0.55, depth - 1);
        }
      };
      branch([0, 0, 0], [0.06, 1, 0], 3.2, 0.22, 3);
      geo.pop();
    },
    addRock(geo, x, y, z, sx, sy, sz, seed) {
      const r = mulberry(seed || 11), ox = r() * 50, oy = r() * 50;
      geo.mat(0x464846, 0.92, 0, MAT.STONE, 0.9);
      geo.tr(x, y - 0.15, z, 0, r() * TAU, 0);
      geo.surf(12, 8, (u, v) => {
        const a = u * TAU, b = (v - 0.5) * PI, cb = Math.cos(b), cx = Math.cos(a) * cb, cy = Math.sin(b), cz = Math.sin(a) * cb;
        const d = 0.72 + 0.48 * fbm3(cx * 1.4 + ox, cy * 1.4 + oy, cz * 1.4, 3);
        return [cx * d * sx, Math.max(-0.25 * sy, cy * d * sy), cz * d * sz];
      }, { closeU: true });
      geo.pop();
    }
  };

  /* ==================== 7. SPRING CAMERA RIG ==================== */
  class CameraRig {
    constructor(cam, domElement, presets) {
      this.cam = cam; this.presets = presets;
      const firstKey = Object.keys(presets)[0];
      this.cur = Object.assign({}, presets[firstKey]);
      this.tgt = Object.assign({}, presets[firstKey]);
      this.shakeA = 0;
      let drag = false, px0 = 0, py0 = 0;
      domElement.addEventListener('pointerdown', e => { drag = true; px0 = e.clientX; py0 = e.clientY; domElement.setPointerCapture(e.pointerId); });
      domElement.addEventListener('pointermove', e => {
        if (!drag) return;
        this.tgt.yaw = clamp(this.tgt.yaw - (e.clientX - px0) * 0.005, -1.2, 1.2);
        this.tgt.pitch = clamp(this.tgt.pitch + (e.clientY - py0) * 0.004, -0.25, 0.75);
        px0 = e.clientX; py0 = e.clientY;
      });
      domElement.addEventListener('pointerup', () => { drag = false; });
      domElement.addEventListener('wheel', e => { e.preventDefault(); this.tgt.dist = clamp(this.tgt.dist + e.deltaY * 0.008, 4.0, 32.0); }, { passive: false });
    }
    setPreset(name) { if (this.presets[name]) Object.assign(this.tgt, this.presets[name]); }
    shake(power) { this.shakeA = Math.max(this.shakeA, power || 0.7); }
    update(dt, time) {
      const k = 1 - Math.exp(-dt * 5.5);
      for (const p of ['yaw', 'pitch', 'dist', 'tx', 'ty', 'tz']) this.cur[p] = lerp(this.cur[p], this.tgt[p], k);
      this.shakeA = Math.max(0, this.shakeA - dt * 2.2);
      const sh = this.shakeA * this.shakeA * 0.25, drift = Math.sin(time * 0.26) * 0.18;
      this.cam.position.set(
        this.cur.tx + Math.sin(this.cur.yaw) * Math.cos(this.cur.pitch) * this.cur.dist + drift + (Math.random() - 0.5) * sh,
        Math.max(1.2, this.cur.ty + Math.sin(this.cur.pitch) * this.cur.dist - 2.0) + (Math.random() - 0.5) * sh,
        this.cur.tz + Math.cos(this.cur.yaw) * Math.cos(this.cur.pitch) * this.cur.dist + 5.0
      );
      this.cam.lookAt(this.cur.tx, this.cur.ty, this.cur.tz);
      this.cam.updateMatrixWorld();
    }
  }

  global.LFEngine = {
    util: { PI, TAU, clamp, sat, lerp, smooth, mulberry, hash2, hash3, vnoise2, vnoise3, fbm3, C, catmull },
    MAT, Geo, makeSurfMat, Pipeline, World, Actors, CameraRig
  };
})(window);
