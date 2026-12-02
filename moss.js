// Hover-grown moss, blooming flowers and glowing spores on the tree overlay.
// Moss blade shader adapted from iMoss by Hieu Le — https://github.com/ledhieu/imoss (CC BY-NC 4.0, leduchieu.com):
// tapered instanced blades, root-to-tip gradient, wind sway, clumping, long stray strands, golden tip glow.
// Simplified to 2D. Everything reads one small CPU-painted growth texture in the vertex shader,
// so there are 3 draw calls and no per-blade CPU work.
import * as THREE from "three";

const MASK_W = 600;          // resolution the image's alpha is read at to find the wood
const GROW_W = 192;          // growth map resolution (cheap to update on the CPU every frame)
const REF_W = 1600;          // sizes below are in px at this overlay width
const GROW_RATE = 1.5;       // how fast growth eases toward the painted amount (per second)
const HOLD = 2.5;            // seconds a patch stays fully grown after the cursor last touched it
const DECAY = 0.25;          // painted amount lost per second after HOLD, so moss recedes in ~4 s

const PALE = [[0.80, 0.84, 0.90], [0.86, 0.88, 0.92], [0.72, 0.78, 0.86], [0.90, 0.88, 0.94]]; // most flowers
const GLOW = [[1.0, 0.62, 0.95], [0.86, 0.62, 1.0]];                                         // the few that glow
const GLOW_SHARE = 0.14;

const common = /* glsl */ `
uniform sampler2D uGrowth;
uniform vec2 uSize;
uniform float uTime;
uniform float uScale;
uniform float uPR;
uniform float uWind;
uniform float uTopFade;
// Growth at a spot, faded out over the top band where the tree image itself fades.
float growthAt(vec2 p) { return texture2D(uGrowth, p).r * (1.0 - smoothstep(1.0 - uTopFade, 1.0, p.y)); }
`;

const mossVert = common + /* glsl */ `
attribute vec2 aPos;    // 0..1 across the image, y up
attribute vec4 aSeed;   // x: growth threshold, y: length px, z: angle, w: colour variation
varying float vT;
varying float vVar;
varying float vLight;

void main() {
  float g = growthAt(aPos);
  // Each blade starts at its own growth level, so a patch fills in gradually rather than all at once.
  float grow = smoothstep(aSeed.x * 0.5, aSeed.x * 0.5 + 0.3, g);
  if (grow < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } // ungrown: off-screen, no fragments

  float t = uv.y;
  vT = t;
  vVar = aSeed.w;

  vec2 base = aPos * uSize;
  // Lumpy light: broad bright mounds and dark hollows, like light raking across a mossy surface.
  float lump = 0.5 + 0.5 * sin(base.x * 0.021 / uScale + sin(base.y * 0.017 / uScale) * 2.0)
                         * sin(base.y * 0.026 / uScale + base.x * 0.008 / uScale);
  vLight = mix(0.35, 1.2, lump) * mix(0.8, 1.1, aSeed.w);
  float len = aSeed.y * uScale * grow;
  float width = (1.0 - t * 0.7) * 1.0 * uScale * mix(0.5, 1.0, grow); // blunter tips, less spiky

  vec2 dir = vec2(sin(aSeed.z), cos(aSeed.z));
  vec2 side = vec2(dir.y, -dir.x);

  // Clumping: neighbours lean the same way.
  float clump = sin(base.x * 0.035 + base.y * 0.02) * 0.35;
  float wind = (sin(uTime * 1.3 + base.x * 0.012 + base.y * 0.009) * 0.18
              + sin(uTime * 2.3 + aSeed.x * 6.283) * 0.06) * uWind;

  vec2 bend = side * (clump + wind) * pow(t, 1.8) * len;
  vec2 pos = base + dir * len * t + bend + side * position.x * width;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 0.0, 1.0);
}`;

const mossFrag = /* glsl */ `
varying float vT;
varying float vVar;
varying float vLight;
void main() {
  vec3 root = vec3(0.03, 0.05, 0.015);                                   // dark at the base
  vec3 tip = mix(vec3(0.38, 0.48, 0.08), vec3(0.52, 0.60, 0.12), vVar);  // olive, a touch lighter
  vec3 c = mix(root, tip, pow(vT, 1.3)) * vLight;
  // Sheen on the tips of lit blades.
  c += vec3(0.20, 0.24, 0.04) * smoothstep(0.7, 1.0, vT) * max(vLight - 0.75, 0.0) * 1.6;
  gl_FragColor = vec4(c, 1.0);
}`;

// Flowers: one point sprite each, petals drawn in the fragment shader.
const flowerVert = common + /* glsl */ `
attribute vec4 aSeed;   // x: bloom threshold, y: size px, z: rotation, w: 1 = glowing
attribute vec3 aColor;
varying float vBloom;
varying float vRot;
varying float vGlow;
varying float vTilt;
varying vec3 vColor;
void main() {
  float g = growthAt(position.xy);
  // Flowers open only once the moss under them is mostly grown, and close first as it recedes.
  float lo = 0.5 + aSeed.x * 0.3;
  vBloom = smoothstep(lo, lo + 0.2, g);
  if (vBloom < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  vRot = aSeed.z + (1.0 - vBloom) * 1.2; // petals twist open
  vGlow = aSeed.w;
  vTilt = 1.0 + fract(aSeed.z * 3.7) * 0.8; // flowers face different ways, so some look squashed
  vColor = aColor;
  vec2 pos = position.xy * uSize;
  pos.x += sin(uTime * 1.1 + pos.y * 0.02 + aSeed.z) * 1.5 * uScale * uWind;
  // Glowing flowers get a bigger sprite to fit the halo; the petals stay the same size.
  gl_PointSize = aSeed.y * uScale * uPR * mix(0.35, 1.0, vBloom) * (1.0 + vGlow * 1.6);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 0.0, 1.0);
}`;

const flowerFrag = /* glsl */ `
varying float vBloom;
varying float vRot;
varying float vGlow;
varying float vTilt;
varying vec3 vColor;
void main() {
  vec2 p = (gl_PointCoord * 2.0 - 1.0) * (1.0 + vGlow * 1.6);
  float halo = exp(-dot(p, p) * 1.2) * vGlow;          // soft bloom around glowing flowers
  float rot = vRot;
  p = mat2(cos(rot), -sin(rot), sin(rot), cos(rot)) * p;
  p.y *= vTilt;
  float r = length(p);
  float a = atan(p.y, p.x);
  float petal = pow(abs(cos(a * 2.0)), 1.4);           // four rounded petals
  float edge = (0.25 + 0.72 * petal) * mix(0.5, 1.0, vBloom);
  float alpha = 1.0 - smoothstep(edge - 0.12, edge, r);
  if (alpha + halo < 0.01) discard;
  vec3 c = vColor * mix(0.55, 1.0, smoothstep(0.0, edge, r)); // soft shadow at the heart
  c *= 0.8 + 0.2 * petal;
  c = mix(c, vec3(1.0, 0.9, 1.0), vGlow * max(1.0 - r, 0.0) * 0.6);   // glowing ones are hot in the middle
  vec3 col = mix(vColor * 1.2, c, alpha);
  gl_FragColor = vec4(col, max(alpha, min(halo * 1.1, 1.0)) * smoothstep(0.0, 0.3, vBloom));
}`;

// Spores: small crisp bright points that drift up from grown moss and fade with it.
const sporeVert = common + /* glsl */ `
attribute vec4 aSeed;   // x: phase, y: speed, z: unused, w: sway
varying float vAlpha;
varying float vSize;
void main() {
  float g = growthAt(position.xy);
  float life = smoothstep(0.1, 0.5, g); // appear early while moss is still growing in
  if (life < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  float cyc = fract(uTime * aSeed.y + aSeed.x);
  vec2 pos = position.xy * uSize;
  pos.y += cyc * 140.0 * uScale;
  pos.x += sin(uTime * 0.9 + aSeed.x * 20.0) * 18.0 * aSeed.w * uScale;
  vAlpha = sin(cyc * 3.14159) * life * (0.6 + 0.4 * sin(uTime * 3.0 + aSeed.x * 40.0)); // fade in, twinkle, fade out
  // Small crisp dots: the size of the bright core only, no soft halo.
  vSize = 2.4 * uPR; // every particle the same 2.4 CSS px
  gl_PointSize = vSize;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 0.0, 1.0);
}`;

const sporeFrag = /* glsl */ `
varying float vAlpha;
varying float vSize;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(1.0 - 2.0 / vSize, 1.0, d)) * vAlpha; // hard edge, ~1px anti-aliasing
  vec3 c = vec3(0.9, 1.0, 0.65);
  gl_FragColor = vec4(c * a, a); // premultiplied, added on top
}`;

// Points on the thick wood: opaque pixels whose whole neighbourhood is opaque (skips leaves, twigs, the soft halo).
function woodPoints(img) {
  const w = MASK_W, h = Math.round(MASK_W * img.naturalHeight / img.naturalWidth), k = Math.round(w / 120);
  const ctx = Object.assign(document.createElement("canvas"), { width: w, height: h }).getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const a = ctx.getImageData(0, 0, w, h).data;
  const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && a[(y * w + x) * 4 + 3] > 230;
  const pts = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (solid(x, y) && solid(x + k, y) && solid(x - k, y) && solid(x, y + k) && solid(x, y - k)
      && solid(x + k, y + k) && solid(x - k, y - k) && solid(x + k, y - k) && solid(x - k, y + k)) pts.push(x, y);
  }
  return { pts, w, h };
}

export async function initMoss({ hero, wrap, img, canvas, reduceMotion, topFade = 0 }) {
  await img.decode();
  const { pts, w: mw, h: mh } = woodPoints(img);
  const cells = pts.length / 2;
  if (!cells) return;
  const small = innerWidth < 800;

  // Random spot on the wood, as 0..1 image coords with y up.
  const spot = () => {
    const c = (Math.random() * cells) | 0;
    return [(pts[c * 2] + Math.random()) / mw, 1 - (pts[c * 2 + 1] + Math.random()) / mh];
  };

  // Growth map: target is painted by the cursor, held, then fades; cur eases toward it so everything grows in and recedes.
  const gw = GROW_W, gh = Math.round(GROW_W * mh / mw);
  const target = new Float32Array(gw * gh), cur = new Float32Array(gw * gh), age = new Float32Array(gw * gh);
  const texData = new Uint8Array(gw * gh);
  const growth = new THREE.DataTexture(texData, gw, gh, THREE.RedFormat);
  growth.magFilter = growth.minFilter = THREE.LinearFilter;
  growth.needsUpdate = true;
  let active = false; // skip the CPU pass entirely once everything has receded

  const uniforms = {
    uGrowth: { value: growth }, uSize: { value: new THREE.Vector2() },
    uTime: { value: 0 }, uScale: { value: 1 }, uPR: { value: 1 }, uWind: { value: reduceMotion ? 0 : 1 }, uTopFade: { value: topFade },
  };
  const scene = new THREE.Scene();

  // Moss blades.
  {
    // Dense, short, mostly upright blades: a soft carpet rather than spiky grass.
    const count = Math.min(small ? 26000 : 75000, cells * 8);
    const aPos = new Float32Array(count * 2), aSeed = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      aPos.set(spot(), i * 2);
      aSeed.set([Math.random(), 3.5 + Math.random() * 4.5, (Math.random() - 0.5) * 1.6, Math.random()], i * 4);
    }
    const blade = new THREE.PlaneGeometry(1, 1, 1, 4);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = blade.index;
    geo.setAttribute("position", blade.getAttribute("position"));
    geo.setAttribute("uv", blade.getAttribute("uv"));
    geo.setAttribute("aPos", new THREE.InstancedBufferAttribute(aPos, 2));
    geo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(aSeed, 4));
    geo.instanceCount = count;
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: mossVert, fragmentShader: mossFrag, uniforms }));
    mesh.frustumCulled = false; // placed in the shader, the bounding box is meaningless
    scene.add(mesh);
  }

  // Point layers share the same setup: position.xy is the spot on the wood.
  const pointLayer = (count, seed, extra, material) => {
    const pos = new Float32Array(count * 3), s = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) { pos.set(spot(), i * 3); s.set(seed(), i * 4); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSeed", new THREE.BufferAttribute(s, 4));
    if (extra) extra(geo, count);
    const pts = new THREE.Points(geo, material);
    pts.frustumCulled = false;
    scene.add(pts);
  };

  const pick = (list) => list[(Math.random() * list.length) | 0];
  pointLayer(small ? 160 : 420,
    () => [Math.random(), 6 + Math.random() * 5, Math.random() * 6.283, Math.random() < GLOW_SHARE ? 1 : 0],
    (geo, n) => {
      const col = new Float32Array(n * 3), seed = geo.getAttribute("aSeed").array;
      for (let i = 0; i < n; i++) col.set(seed[i * 4 + 3] ? pick(GLOW) : pick(PALE), i * 3);
      geo.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
    },
    new THREE.ShaderMaterial({ vertexShader: flowerVert, fragmentShader: flowerFrag, uniforms, transparent: true, depthTest: false }));

  pointLayer(small ? 600 : 1600, // glowing particles
    () => [Math.random(), 0.08 + Math.random() * 0.12, Math.random(), 0.3 + Math.random() * 0.7],
    null,
    new THREE.ShaderMaterial({
      vertexShader: sporeVert, fragmentShader: sporeFrag, uniforms, transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    }));

  const camera = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  uniforms.uPR.value = renderer.getPixelRatio();

  const size = () => {
    const w = wrap.clientWidth, h = wrap.clientHeight;
    renderer.setSize(w, h, false);
    camera.right = w; camera.top = h; camera.updateProjectionMatrix();
    uniforms.uSize.value.set(w, h);
    uniforms.uScale.value = w / REF_W;
  };
  new ResizeObserver(size).observe(wrap);
  size();

  hero.addEventListener("pointermove", (e) => {
    const r = wrap.getBoundingClientRect(); // includes the parallax transform
    const u = (e.clientX - r.left) / r.width, v = 1 - (e.clientY - r.top) / r.height;
    // Paint growth with a soft round brush; touching a cell restarts its hold timer.
    const cx = u * gw, cy = v * gh, R = gw * 0.05;
    for (let y = Math.max(0, cy - R | 0); y <= Math.min(gh - 1, cy + R); y++)
      for (let x = Math.max(0, cx - R | 0); x <= Math.min(gw - 1, cx + R); x++) {
        const f = 1 - Math.hypot(x - cx, y - cy) / R;
        if (f <= 0) continue;
        const i = y * gw + x;
        target[i] = Math.min(1, target[i] + f * 0.6);
        age[i] = 0;
      }
    active = true;
  });

  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.1); // clamp so a background tab doesn't wipe the moss in one frame
    uniforms.uTime.value += dt;
    if (active) {
      active = false;
      const fall = DECAY * dt, k = reduceMotion ? 1 : 1 - Math.exp(-GROW_RATE * dt);
      for (let i = 0; i < cur.length; i++) {
        if (target[i] > 0 && (age[i] += dt) > HOLD) target[i] = Math.max(0, target[i] - fall);
        const d = target[i] - cur[i];
        cur[i] = Math.abs(d) > 0.002 ? cur[i] + d * k : target[i];
        if (cur[i] > 0) active = true;
        texData[i] = cur[i] * 255;
      }
      growth.needsUpdate = true;
    }
    renderer.render(scene, camera);
  });
}

