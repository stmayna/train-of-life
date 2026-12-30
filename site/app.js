/* Train of Life — a quiet evening train, going on.
   Raw WebGL2, no dependencies. Everything you see is generated here. */
(() => {
  'use strict';

  const doc = document.documentElement;
  const canvas = document.getElementById('scene');
  const gl = canvas.getContext('webgl2', {
    antialias: true, alpha: false, depth: true, stencil: false,
    powerPreference: 'high-performance'
  });
  if (!gl) { fail('WebGL2 is not available'); return; }

  function fail(err) {
    doc.classList.add('no-webgl');
    console.error(err);
    const p = document.querySelector('.fallback p');
    if (p && location.search.indexOf('debug') >= 0) p.textContent = String(err && err.message || err);
  }

  try { main(); } catch (err) { fail(err); }

  function main() {

    /* ---------- world constants ---------- */

    const ZMIN = -109.5, ZMAX = 10.5, ZLEN = ZMAX - ZMIN; // scenery wraps in this window
    const ZC = (ZMIN + ZMAX) / 2;
    const ZREF = 8.0;          // camera z — the track bends away from here
    const CURVE = -0.00034;    // gentle bend to the left in the distance
    const FOG_NEAR = 14, FOG_FAR = 135;
    const FOG = [0.74, 0.49, 0.40];

    const EYE = [6.4, 3.40, ZREF];
    const TARGET = [-1.4, 1.55, -10];
    const FOV = 48 * Math.PI / 180;

    const SKY = {
      horizon: [0.90, 0.56, 0.38],
      mid:     [0.33, 0.26, 0.50],
      zenith:  [0.030, 0.045, 0.14],
      sun:     [1.0, 0.82, 0.58]
    };
    const SUN_DIR = norm([-0.105, 0.027, -0.994]);

    const C = {
      ground:  [0.082, 0.070, 0.138],
      verge:   [0.112, 0.090, 0.158],
      ballast: [0.148, 0.118, 0.185],
      sleeper: [0.205, 0.152, 0.240],
      railSide:[0.160, 0.130, 0.220],
      railTop: [0.600, 0.460, 0.400],
      hillA:   [0.160, 0.125, 0.270],
      hillB:   [0.220, 0.160, 0.300],
      hillC:   [0.310, 0.210, 0.320],
      tree:    [0.085, 0.070, 0.155],
      post:    [0.110, 0.090, 0.185],
      lamp:    [1.000, 0.720, 0.400],
      body:    [0.115, 0.090, 0.185],
      loco:    [0.255, 0.170, 0.185],
      cab:     [0.135, 0.105, 0.205],
      roof:    [0.085, 0.072, 0.140],
      chassis: [0.045, 0.040, 0.090],
      trim:    [0.620, 0.410, 0.250],
      wheel:   [0.072, 0.058, 0.105],
      window:  [1.000, 0.760, 0.440]
    };

    /* ---------- deterministic randomness ---------- */

    let seed = 20261228;
    function rnd() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    const tint = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

    /* ---------- geometry accumulator ---------- */

    const W_POS = [], W_COL = [], W_WRAP = [];

    function vert(x, y, z, c, em, wrap) {
      W_POS.push(x, y, z);
      W_COL.push(c[0], c[1], c[2], em);
      W_WRAP.push(wrap);
    }

    // a,b,c,d in order around a quad
    function quad(a, b, c, d, col, em = 0, wrap = 0) {
      vert(a[0], a[1], a[2], col, em, wrap);
      vert(b[0], b[1], b[2], col, em, wrap);
      vert(c[0], c[1], c[2], col, em, wrap);
      vert(a[0], a[1], a[2], col, em, wrap);
      vert(c[0], c[1], c[2], col, em, wrap);
      vert(d[0], d[1], d[2], col, em, wrap);
    }

    function tri(a, b, c, col, em = 0, wrap = 0) {
      vert(a[0], a[1], a[2], col, em, wrap);
      vert(b[0], b[1], b[2], col, em, wrap);
      vert(c[0], c[1], c[2], col, em, wrap);
    }

    // box with per-face bake shading (top catches the sky, sides fall away)
    function box(cx, cy, cz, sx, sy, sz, col, o = {}) {
      const em = o.em || 0, wrap = o.wrap || 0;
      const top = o.top ?? 1.25, side = o.side ?? 0.82,
            front = o.front ?? 0.95, back = o.back ?? 0.70, bottom = o.bottom ?? 0.45;
      const x0 = cx - sx / 2, x1 = cx + sx / 2;
      const y0 = cy - sy / 2, y1 = cy + sy / 2;
      const z0 = cz - sz / 2, z1 = cz + sz / 2;
      quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], tint(col, top), em, wrap);
      quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], tint(col, bottom), em, wrap);
      quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], tint(col, side), em, wrap);
      quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], tint(col, side * 0.85), em, wrap);
      quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], tint(col, front), em, wrap);
      quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], tint(col, back), em, wrap);
    }

    // flat panel on a constant-x plane (side windows)
    function panelX(x, y0, y1, z0, z1, col, em = 0, wrap = 0) {
      quad([x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1], col, em, wrap);
    }
    // flat panel on a constant-z plane (ends of the train, facing camera)
    function panelZ(z, x0, x1, y0, y1, col, em = 0, wrap = 0) {
      quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], col, em, wrap);
    }

    /* ---------- ground and track ---------- */

    quad([-90, 0, -150], [90, 0, -150], [90, 0, 20], [-90, 0, 20], C.ground, 0, 0);
    box(0, 0.03, ZC, 11.0, 0.06, ZLEN, C.verge, { top: 1.0, side: 0.85, front: 0.9, back: 0.6 });
    box(0, 0.10, ZC, 4.8, 0.20, ZLEN, C.ballast, { top: 1.0, side: 0.8, front: 0.9, back: 0.6 });

    for (let z = ZMIN + 0.85; z < ZMAX; z += 1.7) {
      box(0, 0.26, z, 2.5, 0.12, 0.5, C.sleeper, { wrap: 1, top: 1.15 });
    }

    for (const sx of [-0.73, 0.73]) {
      box(sx, 0.40, ZC, 0.11, 0.14, ZLEN, C.railSide, {});
      box(sx, 0.485, ZC, 0.135, 0.035, ZLEN, C.railTop, { em: 0.12, top: 1.05, side: 0.9 });
    }

    /* ---------- the train ---------- */

    // faceted round shapes: boiler along z, chimney/dome along y
    function cylZ(cx, cy, cz, r, len, col, n = 10) {
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
        const am = (a0 + a1) / 2;
        const k = 0.70 + 0.55 * Math.max(0, Math.sin(am)) + 0.18 * Math.max(0, Math.cos(am));
        const x0 = cx + Math.cos(a0) * r, y0 = cy + Math.sin(a0) * r;
        const x1 = cx + Math.cos(a1) * r, y1 = cy + Math.sin(a1) * r;
        quad([x0, y0, cz - len / 2], [x1, y1, cz - len / 2], [x1, y1, cz + len / 2], [x0, y0, cz + len / 2], tint(col, k), 0, 0);
      }
    }
    function cylY(cx, y0, cz, r, h, col, n = 8) {
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
        const am = (a0 + a1) / 2;
        const k = 0.70 + 0.50 * Math.max(0, Math.cos(am)) + 0.15 * Math.max(0, Math.sin(am));
        const x0 = cx + Math.cos(a0) * r, z0 = cz + Math.sin(a0) * r;
        const x1 = cx + Math.cos(a1) * r, z1 = cz + Math.sin(a1) * r;
        quad([x0, y0, z0], [x1, y0, z1], [x1, y0 + h, z1], [x0, y0 + h, z0], tint(col, k), 0, 0);
      }
      for (let i = 1; i < n - 1; i++) {
        const a1 = (i / n) * Math.PI * 2, a2 = ((i + 1) / n) * Math.PI * 2;
        tri([cx + r, y0 + h, cz],
            [cx + Math.cos(a1) * r, y0 + h, cz + Math.sin(a1) * r],
            [cx + Math.cos(a2) * r, y0 + h, cz + Math.sin(a2) * r], tint(col, 1.25), 0, 0);
      }
    }

    function discX(x, cy, cz, r, col, n = 10) {
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
        tri([x, cy + Math.sin(a0) * r, cz + Math.cos(a0) * r],
            [x, cy + Math.sin(a1) * r, cz + Math.cos(a1) * r], [x, cy, cz], col, 0, 0);
      }
    }
    function wheels(z) {
      for (const sx of [-0.97, 0.97]) discX(sx, 0.80, z, 0.30, C.wheel, 10);
    }

    function carriage(zc, ems) {
      box(0, 0.72, zc, 1.9, 0.26, 4.3, C.chassis);
      box(0, 1.90, zc, 2.2, 1.80, 4.6, C.body);
      box(0, 2.88, zc, 2.34, 0.16, 4.72, C.roof, { top: 1.9, side: 1.0, front: 1.1, back: 0.9 });
      box(0, 2.70, zc, 2.225, 0.05, 4.63, C.trim, { em: 0.06 });
      box(0, 3.02, zc - 1.1, 0.5, 0.12, 0.5, C.roof, { top: 1.8 });
      box(0, 3.02, zc + 1.1, 0.5, 0.12, 0.5, C.roof, { top: 1.8 });
      for (let i = 0; i < 5; i++) {
        const z = zc - 1.8 + i * 0.9;
        panelX(1.107, 1.72, 2.44, z - 0.31, z + 0.31, C.window, ems[i]);
      }
      wheels(zc - 1.5);
      wheels(zc + 1.5);
    }

    // locomotive: z from -15.6 to -8.7 — boiler, chimney, dome, cab
    box(0, 1.06, -12.6, 1.9, 0.30, 6.9, C.chassis);
    cylZ(0, 1.75, -13.05, 0.92, 4.9, C.loco, 10);              // boiler
    cylZ(0, 1.75, -15.42, 0.97, 0.18, C.trim, 10);             // front collar
    cylZ(0, 1.75, -12.60, 0.955, 0.14, C.trim, 10);            // brass band
    cylY(0, 2.55, -12.30, 0.28, 0.36, C.trim, 8);              // dome
    cylY(0, 2.50, -15.00, 0.27, 0.82, C.loco, 8);              // chimney
    cylY(0, 3.32, -15.00, 0.34, 0.34, C.loco, 8);              // funnel flare
    cylY(0, 3.66, -15.00, 0.40, 0.12, C.roof, 8);              // chimney cap
    box(0, 2.05, -9.65, 2.30, 1.95, 1.80, C.cab);              // cab
    box(0, 3.10, -9.65, 2.52, 0.15, 2.02, C.roof, { top: 1.9, side: 1.0, front: 1.1, back: 0.9 });
    panelX(1.157, 2.20, 2.80, -10.05, -9.50, C.window, 0.90); // cab window
    box(1.00, 0.92, -12.7, 0.05, 0.07, 3.9, C.trim, { em: 0.05 }); // side rod
    for (const z of [-14.3, -12.7, -11.1]) for (const sx of [-0.98, 0.98]) discX(sx, 0.92, z, 0.42, C.wheel, 12);

    // carriages
    carriage(-6.10, [1.00, 0.85, 0.60, 1.00, 0.92]);
    carriage(-0.90, [0.88, 1.00, 0.55, 1.00, 0.80]);

    // rear of the last carriage, facing the camera
    panelZ(1.405, -0.32, -0.05, 1.80, 2.42, C.window, 0.82);
    panelZ(1.405, 0.05, 0.32, 1.80, 2.42, C.window, 0.82);
    panelZ(1.412, -0.94, -0.78, 1.12, 1.26, [0.95, 0.28, 0.18], 1.0);
    panelZ(1.412, 0.78, 0.94, 1.12, 1.26, [0.95, 0.28, 0.18], 1.0);

    /* ---------- hills, trees, lanterns (all wrap) ---------- */

    function hill(cx, cz, w, h, col, phase, edge) {
      const segs = edge || 12;
      let px0 = 0, py0 = 0;
      for (let i = 0; i <= segs; i++) {
        const u = -1 + (2 * i) / segs;
        const prof = Math.pow(Math.max(0, Math.cos(u * Math.PI * 0.5)), 1.25) *
                     (0.84 + 0.16 * Math.sin(u * 5.2 + phase));
        const x = cx + u * w, y = Math.max(0, h * prof);
        if (i > 0) quad([px0, -0.5, cz], [px0, py0, cz], [x, y, cz], [x, -0.5, cz], col, 0, 1);
        px0 = x; py0 = y;
      }
    }

    function pine(x, z, h, w, col) {
      box(x, 0.10 + h * 0.18, z, 0.16, h * 0.36, 0.16, col, { wrap: 1, side: 0.7 });
      tri([x - w * 0.5, 0.10 + h * 0.20, z], [x + w * 0.5, 0.10 + h * 0.20, z], [x, 0.10 + h * 0.80, z], col, 0, 1);
      tri([x - w * 0.36, 0.10 + h * 0.52, z], [x + w * 0.36, 0.10 + h * 0.52, z], [x, 0.10 + h, z], col, 0, 1);
    }

    // far, mid, near hill layers
    for (let i = 0; i < 5; i++) for (const side of [-1, 1]) {
      const z = ZMIN + ((i + 0.1 + rnd() * 0.8) / 5) * ZLEN;
      hill(side * (56 + rnd() * 15), z, 22 + rnd() * 8, 10 + rnd() * 11,
           tint(C.hillC, 0.9 + rnd() * 0.2), rnd() * 6);
    }
    for (let i = 0; i < 6; i++) for (const side of [-1, 1]) {
      const z = ZMIN + ((i + 0.1 + rnd() * 0.8) / 6) * ZLEN;
      hill(side * (32 + rnd() * 10), z, 14 + rnd() * 3.5, 6 + rnd() * 5.5,
           tint(C.hillB, 0.9 + rnd() * 0.2), rnd() * 6);
    }
    for (let i = 0; i < 7; i++) for (const side of [-1, 1]) {
      const z = ZMIN + ((i + 0.1 + rnd() * 0.8) / 7) * ZLEN;
      hill(side * (19 + rnd() * 6), z, 8 + rnd() * 3.5, 3.2 + rnd() * 3.8,
           tint(C.hillA, 0.9 + rnd() * 0.2), rnd() * 6);
    }
    // bushes close to the line
    for (let i = 0; i < 14; i++) {
      const z = ZMIN + rnd() * (ZLEN - 8);
      const bside = rnd() < 0.5 ? -1 : 1;
      hill(bside * (bside > 0 ? 7.8 + rnd() * 3.2 : 5.6 + rnd() * 3), z, 1.2 + rnd() * 2.0, 0.7 + rnd() * 1.2,
           tint(C.hillA, 0.85 + rnd() * 0.3), rnd() * 6, 7);
    }
    // pines
    for (let i = 0; i < 16; i++) {
      const z = ZMIN + ((i + rnd() * 0.9) / 16) * (ZLEN - 4);
      const side = i % 2 ? 1 : -1;
      const h = 3.0 + rnd() * 2.8;
      const px = 10.0 + rnd() * 5.5;
      pine(side * px, z, h, h * 0.46, tint(C.tree, 0.9 + rnd() * 0.25));
    }

    /* ---------- lanterns & static glow sprites ---------- */

    const SPR = []; // {x,y,z, col:[r,g,b], size, wrap}
    const LANTERNS = []; // where the words ride

    for (let i = 0; i < 8; i++) {
      const z = ZMIN + 6 + i * 14.4 + rnd() * 5;
      const x = -(3.7 + rnd() * 0.6);
      LANTERNS.push({ x, z });
      box(x, 1.12, z, 0.15, 2.25, 0.15, C.post, { wrap: 1, side: 0.8 });
      box(x, 2.30, z, 0.30, 0.36, 0.30, C.lamp, { wrap: 1, em: 0.85 });
      box(x, 2.53, z, 0.42, 0.08, 0.42, C.post, { wrap: 1 });
      SPR.push({ x, y: 2.30, z, col: [0.50, 0.28, 0.12], size: 1.75, wrap: 1 });
      SPR.push({ x, y: 2.30, z, col: [0.62, 0.48, 0.30], size: 0.5, wrap: 1 });
    }

    // headlight halo spilling around the boiler
    SPR.push({ x: 0, y: 2.48, z: -15.95, col: [0.24, 0.15, 0.08], size: 2.8, wrap: 0 });
    SPR.push({ x: 0, y: 2.48, z: -15.80, col: [0.34, 0.27, 0.18], size: 0.85, wrap: 0 });
    // tail lamps + soft red glow
    SPR.push({ x: 0, y: 1.19, z: 1.47, col: [0.26, 0.075, 0.045], size: 0.7, wrap: 0 });
    // warm haze beside the lit windows
    SPR.push({ x: 1.5, y: 2.08, z: -6.10, col: [0.30, 0.18, 0.09], size: 4.4, wrap: 0 });
    SPR.push({ x: 1.5, y: 2.08, z: -0.90, col: [0.30, 0.18, 0.09], size: 4.4, wrap: 0 });
    SPR.push({ x: 1.35, y: 2.4, z: -9.65, col: [0.30, 0.18, 0.09], size: 2.4, wrap: 0 });
    // low mist that lifts the distance and separates silhouettes
    SPR.push({ x: -16, y: 1.8, z: -48, col: [0.034, 0.023, 0.019], size: 42, wrap: 0 });
    SPR.push({ x: 20, y: 1.4, z: -58, col: [0.032, 0.022, 0.018], size: 48, wrap: 0 });
    SPR.push({ x: -4, y: 1.2, z: -78, col: [0.030, 0.020, 0.017], size: 60, wrap: 0 });
    SPR.push({ x: 12, y: 0.9, z: -38, col: [0.024, 0.016, 0.013], size: 32, wrap: 0 });

    /* ---------- shaders ---------- */

    const SKY_VS = `#version 300 es
precision highp float;
out vec2 vNdc;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vNdc = p * 2.0 - 1.0;
  gl_Position = vec4(vNdc, 1.0, 1.0);
}`;

    const SKY_FS = `#version 300 es
precision highp float;
in vec2 vNdc;
out vec4 outColor;
uniform vec3 uFwd, uRight, uUp;
uniform float uTan, uAspect, uTime;
uniform vec3 uHorizon, uMid, uZenith, uSun, uFog, uSunDir;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec3 d = normalize(uFwd + uRight * (vNdc.x * uAspect * uTan) + uUp * (vNdc.y * uTan));
  float h = d.y;

  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.13, h));
  col = mix(col, uZenith, smoothstep(0.05, 0.38, h));
  col = mix(uFog, col, smoothstep(-0.08, 0.005, h));

  float sd = max(dot(d, uSunDir), 0.0);
  float glow = pow(sd, 7.0) * 0.04 + pow(sd, 34.0) * 0.075 + pow(sd, 300.0) * 0.15;
  col += uSun * glow;
  float disc = smoothstep(0.99965, 0.99990, sd);
  col = mix(col, uSun, disc * 0.62);

  // stars
  vec2 sph = vec2(atan(d.x, -d.z), asin(clamp(d.y, -1.0, 1.0)));
  vec2 g = sph * vec2(46.0, 52.0);
  vec2 id = floor(g);
  vec2 f = fract(g) - 0.5;
  float rnd = hash21(id);
  vec2 off = (vec2(hash21(id + 7.1), hash21(id + 3.7)) - 0.5) * 0.62;
  float core = 1.0 - smoothstep(0.0, 0.09, length(f - off));
  float tw = 0.62 + 0.38 * sin(uTime * (0.7 + rnd * 1.8) + rnd * 50.0);
  float st = step(0.955, rnd) * core * tw;
  st *= smoothstep(0.02, 0.30, d.y) * clamp(1.0 - glow * 2.2, 0.0, 1.0);
  col += vec3(1.0, 0.92, 0.82) * st * 0.75;

  outColor = vec4(col, 1.0);
}`;

    const WORLD_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aCol;
layout(location = 2) in float aWrap;
uniform mat4 uViewProj;
uniform float uScroll, uZMin, uZLen, uCurve, uZRef;
out vec4 vCol;
out vec3 vWorld;
void main() {
  vec3 p = aPos;
  if (aWrap > 0.5) p.z = mod(p.z + uScroll - uZMin, uZLen) + uZMin;
  float dz = p.z - uZRef;
  p.x += uCurve * dz * dz;
  vWorld = p;
  vCol = aCol;
  gl_Position = uViewProj * vec4(p, 1.0);
}`;

    const WORLD_FS = `#version 300 es
precision highp float;
in vec4 vCol;
in vec3 vWorld;
uniform vec3 uEye, uFogCol;
uniform float uFogNear, uFogFar;
out vec4 outColor;
void main() {
  float d = distance(vWorld, uEye);
  float f = clamp((d - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
  f = f * f * (3.0 - 2.0 * f);
  f *= (1.0 - vCol.a);
  vec3 c = mix(vCol.rgb, uFogCol, f);
  outColor = vec4(c, 1.0);
}`;

    const SPRITE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aCenter;
layout(location = 1) in vec2 aCorner;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aSize;
layout(location = 4) in float aWrap;
uniform mat4 uView, uProj;
uniform float uScroll, uZMin, uZLen, uCurve, uZRef;
out vec2 vC;
out vec3 vCol;
void main() {
  vec3 p = aCenter;
  if (aWrap > 0.5) p.z = mod(p.z + uScroll - uZMin, uZLen) + uZMin;
  float dz = p.z - uZRef;
  p.x += uCurve * dz * dz;
  vec4 vc = uView * vec4(p, 1.0);
  vc.xy += aCorner * aSize;
  vC = aCorner;
  vCol = aColor;
  gl_Position = uProj * vc;
}`;

    const SPRITE_FS = `#version 300 es
precision highp float;
in vec2 vC;
in vec3 vCol;
out vec4 outColor;
void main() {
  float r2 = dot(vC, vC);
  float a = max(0.0, 1.0 - r2);
  a = a * a * (0.45 + 0.55 * a);
  outColor = vec4(vCol * a, 1.0);
}`;

    /* ---------- GL helpers ---------- */

    function compile(type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader compile failed');
      return s;
    }
    function link(vs, fs) {
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'program link failed');
      return p;
    }
    function locs(p, names) {
      const o = {};
      for (const n of names) o[n] = gl.getUniformLocation(p, n);
      return o;
    }

    const skyP = link(SKY_VS, SKY_FS);
    const worldP = link(WORLD_VS, WORLD_FS);
    const spriteP = link(SPRITE_VS, SPRITE_FS);

    const skyU = locs(skyP, ['uFwd', 'uRight', 'uUp', 'uTan', 'uAspect', 'uTime', 'uHorizon', 'uMid', 'uZenith', 'uSun', 'uFog', 'uSunDir']);
    const worldU = locs(worldP, ['uViewProj', 'uScroll', 'uZMin', 'uZLen', 'uCurve', 'uZRef', 'uEye', 'uFogCol', 'uFogNear', 'uFogFar']);
    const spriteU = locs(spriteP, ['uView', 'uProj', 'uScroll', 'uZMin', 'uZLen', 'uCurve', 'uZRef']);

    /* ---------- buffers ---------- */

    const skyVao = gl.createVertexArray();

    // world mesh: interleaved [pos3, col4(em), wrap1] = 8 floats
    const nWorld = W_POS.length / 3;
    const worldData = new Float32Array(nWorld * 8);
    for (let i = 0; i < nWorld; i++) {
      const o = i * 8;
      worldData[o] = W_POS[i * 3]; worldData[o + 1] = W_POS[i * 3 + 1]; worldData[o + 2] = W_POS[i * 3 + 2];
      worldData[o + 3] = W_COL[i * 4]; worldData[o + 4] = W_COL[i * 4 + 1]; worldData[o + 5] = W_COL[i * 4 + 2];
      worldData[o + 6] = W_COL[i * 4 + 3]; worldData[o + 7] = W_WRAP[i];
    }

    const worldVao = gl.createVertexArray();
    gl.bindVertexArray(worldVao);
    const worldBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, worldBuf);
    gl.bufferData(gl.ARRAY_BUFFER, worldData, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 32, 28);

    // sprites: interleaved [center3, corner2, color3, size1, wrap1] = 10 floats
    const N_PUFF = 16;
    const SPRITE_STRIDE = 10;
    const nStaticSprites = SPR.length;
    const totalSprites = nStaticSprites + N_PUFF;
    const spriteData = new Float32Array(totalSprites * 6 * SPRITE_STRIDE);

    const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];

    function writeSprite(buf, vBase, cx, cy, cz, col, size, wrap) {
      for (let k = 0; k < 6; k++) {
        const o = (vBase + k) * SPRITE_STRIDE;
        buf[o] = cx; buf[o + 1] = cy; buf[o + 2] = cz;
        buf[o + 3] = CORNERS[k][0]; buf[o + 4] = CORNERS[k][1];
        buf[o + 5] = col[0]; buf[o + 6] = col[1]; buf[o + 7] = col[2];
        buf[o + 8] = size; buf[o + 9] = wrap;
      }
    }
    for (let i = 0; i < nStaticSprites; i++) {
      const s = SPR[i];
      writeSprite(spriteData, i * 6, s.x, s.y, s.z, s.col, s.size, s.wrap || 0);
    }

    const spriteVao = gl.createVertexArray();
    gl.bindVertexArray(spriteVao);
    const spriteBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, spriteBuf);
    gl.bufferData(gl.ARRAY_BUFFER, spriteData.byteLength, gl.DYNAMIC_DRAW);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, spriteData.subarray(0, nStaticSprites * 6 * SPRITE_STRIDE));
    const SB = SPRITE_STRIDE * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, SB, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, SB, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, SB, 20);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, SB, 32);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, SB, 36);

    gl.bindVertexArray(null);

    /* ---------- math ---------- */

    function norm(v) {
      const l = 1 / Math.hypot(v[0], v[1], v[2]);
      return [v[0] * l, v[1] * l, v[2] * l];
    }
    function perspective(fovy, aspect, near, far) {
      const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
      return new Float32Array([
        f / aspect, 0, 0, 0,
        0, f, 0, 0,
        0, 0, (far + near) * nf, -1,
        0, 0, 2 * far * near * nf, 0
      ]);
    }
    function lookAt(eye, target, up) {
      const zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
      let l = 1 / Math.hypot(zx, zy, zz);
      const fx = zx * l, fy = zy * l, fz = zz * l;
      let xx = up[1] * fz - up[2] * fy, xy = up[2] * fx - up[0] * fz, xz = up[0] * fy - up[1] * fx;
      l = 1 / Math.hypot(xx, xy, xz);
      xx *= l; xy *= l; xz *= l;
      const yx = fy * xz - fz * xy, yy = fz * xx - fx * xz, yz = fx * xy - fy * xx;
      return new Float32Array([
        xx, yx, fx, 0,
        xy, yy, fy, 0,
        xz, yz, fz, 0,
        -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
        -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
        -(fx * eye[0] + fy * eye[1] + fz * eye[2]),
        1
      ]);
    }
    function mul(a, b) {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 4; r++) {
          o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
        }
      }
      return o;
    }

    /* ---------- state ---------- */

    let reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', e => { reduced = e.matches; });

    let W = 1, H = 1, aspect = 1;
    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = Math.max(1, Math.round(window.innerWidth * dpr));
      H = Math.max(1, Math.round(window.innerHeight * dpr));
      canvas.width = W; canvas.height = H;
      aspect = W / H;
      gl.viewport(0, 0, W, H);
    }
    window.addEventListener('resize', resize);
    resize();

    let ptrTX = 0, ptrTY = 0, ptrX = 0, ptrY = 0;
    const finePointer = matchMedia('(hover: hover)').matches;
    if (finePointer && !reduced) {
      window.addEventListener('pointermove', e => {
        ptrTX = (e.clientX / window.innerWidth) * 2 - 1;
        ptrTY = -((e.clientY / window.innerHeight) * 2 - 1);
      }, { passive: true });
    }

    const hint = document.getElementById('hint');
    if (!finePointer) hint.style.display = 'none';
    setTimeout(() => hint.classList.add('is-off'), 9000);

    // the quiet text, one line at a time
    const lines = Array.from(document.querySelectorAll('.line'));
    let lineIx = 0;
    setInterval(() => {
      if (document.hidden) return;
      lines[lineIx].classList.remove('is-on');
      lineIx = (lineIx + 1) % lines.length;
      lines[lineIx].classList.add('is-on');
    }, 7000);

    /* ---------- words left on lanterns ---------- */

    const API = (location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.protocol === 'file:')
      ? 'http://127.0.0.1:8790' : 'https://api.train.mayden.id';

    const leaveBtn = document.getElementById('leave');
    const note = document.getElementById('note');
    const noteForm = document.getElementById('note-form');
    const noteText = document.getElementById('note-text');
    const noteMsg = document.getElementById('note-msg');
    const noteCancel = document.getElementById('note-cancel');

    let words = [];
    const wordEls = LANTERNS.map(() => {
      const el = document.createElement('div');
      el.className = 'w';
      document.body.appendChild(el);
      return el;
    });

    function fetchWords() {
      return fetch(API + '/words', { mode: 'cors', cache: 'no-store' })
        .then(r => { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
        .then(d => {
          if (Array.isArray(d.words)) words = d.words.map(w => ({ t: String(w.t) }));
          leaveBtn.hidden = false;
        })
        .catch(() => { /* the scene is complete without the word service */ });
    }
    fetchWords();

    function openNote() {
      note.hidden = false;
      noteMsg.textContent = '';
      setTimeout(() => noteText.focus(), 30);
    }
    function closeNote() {
      note.hidden = true;
      noteText.blur();
    }
    leaveBtn.addEventListener('click', openNote);
    noteCancel.addEventListener('click', closeNote);
    note.addEventListener('click', e => { if (e.target === note) closeNote(); });
    window.addEventListener('keydown', e => { if (e.key === 'Escape' && !note.hidden) closeNote(); });
    noteForm.addEventListener('submit', e => {
      e.preventDefault();
      const text = noteText.value.trim();
      if (text.length < 2) { noteMsg.textContent = 'a few more letters.'; return; }
      noteMsg.textContent = 'leaving it...';
      fetch(API + '/words', {
        method: 'POST',
        mode: 'cors',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text })
      })
        .then(r => r.json().catch(() => ({})).then(d => ({ ok: r.ok, status: r.status, d })))
        .then(({ ok, status, d }) => {
          if (ok) {
            noteText.value = '';
            noteMsg.textContent = 'left on a lantern.';
            fetchWords();
            setTimeout(closeNote, 900);
          } else if (status === 429) {
            noteMsg.textContent = 'one at a time — try again a little later.';
          } else {
            noteMsg.textContent = (d && d.error) || 'that did not take.';
          }
        })
        .catch(() => { noteMsg.textContent = 'the track is quiet right now — try again soon.'; });
    });

    function projectPoint(x, y, z, m) {
      const w4 = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (w4 <= 0.05) return null;
      const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
      const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
      return [(cx / w4 * 0.5 + 0.5) * window.innerWidth, (1 - (cy / w4 * 0.5 + 0.5)) * window.innerHeight];
    }
    const sstep = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };

    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); });
    canvas.addEventListener('webglcontextrestored', () => location.reload());

    /* ---------- frame ---------- */

    let t = 0, scroll = 0, last = performance.now(), frames = 0;

    function frame(now) {
      const dt = Math.min(0.06, Math.max(0, (now - last) / 1000));
      last = now;
      t += dt;

      const k = reduced ? 0.35 : 1;
      scroll += dt * 5.2 * k * (1 + 0.10 * Math.sin(t * 0.13));

      ptrX += (ptrTX - ptrX) * Math.min(1, dt * 2.5);
      ptrY += (ptrTY - ptrY) * Math.min(1, dt * 2.5);

      const sway = reduced ? 0 : 1;
      const eye = [
        EYE[0] + ptrX * 0.85,
        EYE[1] + ptrY * 0.35 + Math.sin(t * 0.9) * 0.018 * sway,
        EYE[2]
      ];
      const target = [
        TARGET[0] + ptrX * 0.28,
        TARGET[1] + ptrY * 0.12 + Math.sin(t * 0.6) * 0.05 * sway,
        TARGET[2]
      ];
      const roll = Math.sin(t * 0.52) * 0.007 * sway;
      const up = [Math.sin(roll), Math.cos(roll), 0];

      const view = lookAt(eye, target, up);
      const proj = perspective(FOV, aspect, 0.1, 400);
      const vp = mul(proj, view);

      // words ride on the lanterns: one at a time, while its lantern is 29 to 14.5 m out
      if (words.length) {
        for (let i = 0; i < LANTERNS.length; i++) {
          const el = wordEls[i], L = LANTERNS[i];
          const zw = ((L.z + scroll - ZMIN) % ZLEN + ZLEN) % ZLEN + ZMIN;
          let a = 0, px = 0, py = 0;
          if (zw > -29 && zw < -14.5) {
            a = sstep(-29, -26.5, zw) * (1 - sstep(-17, -14.5, zw));
            const lx = L.x + CURVE * (zw - ZREF) * (zw - ZREF);
            const pt = projectPoint(lx, 2.78, zw, vp);
            if (pt) { px = pt[0]; py = pt[1]; } else a = 0;
            if (px < 40 || px > window.innerWidth - 40 || py < 40) a = 0;
          }
          if (a > 0.01) {
            const wrap = Math.floor((L.z + scroll - ZMIN) / ZLEN);
            const idx = ((wrap * LANTERNS.length + i) % words.length + words.length) % words.length;
            if (el.dataset.i !== String(idx)) { el.dataset.i = idx; el.textContent = words[idx].t; }
            el.style.opacity = a.toFixed(3);
            el.style.transform = 'translate(' + Math.round(px) + 'px,' + Math.round(py) + 'px) translate(-50%,-100%)';
          } else if (el.style.opacity !== '0') {
            el.style.opacity = '0';
          }
        }
      }

      gl.clearColor(FOG[0], FOG[1], FOG[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.CULL_FACE);

      /* sky */
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.disable(gl.BLEND);
      gl.useProgram(skyP);
      gl.bindVertexArray(skyVao);
      gl.uniform3f(skyU.uFwd, -view[2], -view[6], -view[10]);
      gl.uniform3f(skyU.uRight, view[0], view[4], view[8]);
      gl.uniform3f(skyU.uUp, view[1], view[5], view[9]);
      gl.uniform1f(skyU.uTan, Math.tan(FOV / 2));
      gl.uniform1f(skyU.uAspect, aspect);
      gl.uniform1f(skyU.uTime, t);
      gl.uniform3fv(skyU.uHorizon, SKY.horizon);
      gl.uniform3fv(skyU.uMid, SKY.mid);
      gl.uniform3fv(skyU.uZenith, SKY.zenith);
      gl.uniform3fv(skyU.uSun, SKY.sun);
      gl.uniform3fv(skyU.uFog, FOG);
      gl.uniform3fv(skyU.uSunDir, SUN_DIR);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      /* world */
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      gl.useProgram(worldP);
      gl.bindVertexArray(worldVao);
      gl.uniformMatrix4fv(worldU.uViewProj, false, vp);
      gl.uniform1f(worldU.uScroll, scroll);
      gl.uniform1f(worldU.uZMin, ZMIN);
      gl.uniform1f(worldU.uZLen, ZLEN);
      gl.uniform1f(worldU.uCurve, CURVE);
      gl.uniform1f(worldU.uZRef, ZREF);
      gl.uniform3fv(worldU.uEye, eye);
      gl.uniform3fv(worldU.uFogCol, FOG);
      gl.uniform1f(worldU.uFogNear, FOG_NEAR);
      gl.uniform1f(worldU.uFogFar, FOG_FAR);
      gl.drawArrays(gl.TRIANGLES, 0, nWorld);

      /* steam from the chimney, relative to the moving train */
      const base = nStaticSprites * 6 * SPRITE_STRIDE;
      const PUFF_LIFE = 4.4, PUFF_GAP = PUFF_LIFE / N_PUFF;
      for (let i = 0; i < N_PUFF; i++) {
        let age = (t - i * PUFF_GAP) % PUFF_LIFE;
        if (age < 0) age += PUFF_LIFE;
        const u = age / PUFF_LIFE;
        const a = Math.min(1, u / 0.12) * Math.pow(1 - u, 1.8);
        const size = 0.45 + u * 2.1;
        const cx = Math.sin(i * 1.9 + u * 2.6) * 0.42 * u;
        const cy = 3.78 + u * 3.8 + 0.2 * Math.sin(i * 0.7 + u * 4.0);
        const cz = -15.0 + u * 13.0;
        const g = 0.13 * a;
        writeSprite(spriteData, (nStaticSprites + i) * 6,
                    cx, cy, cz, [0.92 * g, 0.80 * g, 0.74 * g], size, 0);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, spriteBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, base * 4,
        spriteData.subarray(base, base + N_PUFF * 6 * SPRITE_STRIDE));

      /* glow sprites, additive */
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.depthMask(false);
      gl.useProgram(spriteP);
      gl.bindVertexArray(spriteVao);
      gl.uniformMatrix4fv(spriteU.uView, false, view);
      gl.uniformMatrix4fv(spriteU.uProj, false, proj);
      gl.uniform1f(spriteU.uScroll, scroll);
      gl.uniform1f(spriteU.uZMin, ZMIN);
      gl.uniform1f(spriteU.uZLen, ZLEN);
      gl.uniform1f(spriteU.uCurve, CURVE);
      gl.uniform1f(spriteU.uZRef, ZREF);
      gl.drawArrays(gl.TRIANGLES, 0, nStaticSprites * 6);
      gl.drawArrays(gl.TRIANGLES, nStaticSprites * 6, N_PUFF * 6);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(null);

      frames++;
      if (frames === 3) doc.dataset.ready = '1';
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
})();
