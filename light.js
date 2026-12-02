// Volumetric light beam from the top centre down, over the room and under the logo.
// Port of the raymarched spotlight in cullenwebber/three-volumetric-light (src/shaders/beam.frag.glsl):
// a cone raymarched through a box (16 dithered steps), smooth angular falloff, a wider soft halo,
// fbm light streaks, drifting 3D smoke, inverse-square + exponential attenuation, box edge fade.
// Dropped: shadow map and scene depth (nothing 3D occludes it here), bloom compositor, beam particles.
// Drawn at half resolution (the beam is soft) onto a black canvas composited with mix-blend-mode: screen.
import * as THREE from "three";

// Everything about the beam, in one place. Open the page with ?debug to tune these live and copy the result here.
const LIGHT = {
  intensity: 0.49,      // overall beam brightness
  halo: 0.2,            // soft glow around the cone
  attenuation: 0.038,   // inverse-square fade with distance
  falloff: 0.145,       // exponential fade with distance
  angle: 0.365,         // cone half-angle (rad)
  penumbra: 0.79,       // soft edge of the cone, 0 = hard
  streaks: 1.4,         // strength of the light shafts
  smoke: 0.89,          // smoke density in the beam
  smokeScale: 1.95,     // smoke size (higher = finer)
  smokeRamp: 3.8,       // distance at which smoke is full
  speed: 4,             // animation speed of streaks and smoke
  x: 0,                 // light position (virtual room units; frame is about +-2.8 high)
  y: 4.44,
  tilt: 0.12,           // tip toward the viewer
  lean: -0.03,          // tip left/right
  colorCore: "#fff2e0",
  colorLeft: "#bf6bf2",
  colorRight: "#ff8cc7",
  parallax: 0.7,        // how far the beam follows the room's parallax
  resolution: 0.5,      // render scale (the beam is soft; lower is faster)
};

const frag = /* glsl */ `
uniform vec2 uRes;
uniform float uTime;
uniform float uFade;
uniform vec3 uLightPosition, uLightDirection, uBeamRight;
uniform float uCosInner, uCosOuter, uSinOuter, uCosHalo;
uniform vec3 uBoxMin, uBoxMax;
uniform vec3 uColorCore, uColorLeft, uColorRight;
uniform float HALO, SMOKE_SCALE, SMOKE_RAMP, SMOKE, STREAKS, INTENSITY, ATTEN, FALLOFF;

vec2 intersectBox(vec3 ro, vec3 rd) {
  vec3 inv = 1.0 / rd, t0 = (uBoxMin - ro) * inv, t1 = (uBoxMax - ro) * inv;
  vec3 tmin = min(t0, t1), tmax = max(t0, t1);
  return vec2(max(max(tmin.x, tmin.y), tmin.z), min(min(tmax.x, tmax.y), tmax.z));
}
uvec3 pcg3d(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v;
}
float hash3(vec3 p) { return float(pcg3d(uvec3(ivec3(floor(p)))).x) * (1.0 / 4294967296.0); }
float hash(vec2 p) { return hash3(vec3(p, 0.0)); }
float valueNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 3; i++) { v += a * valueNoise(p); p *= 2.1; a *= 0.5; } return v; }
float valueNoise3(vec3 p) {
  vec3 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), u.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), u.x), u.y),
    mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), u.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), u.x), u.y),
    u.z);
}
float smokeFbm(vec3 p) { float v = 0.0, a = 0.6; for (int i = 0; i < 2; i++) { v += a * valueNoise3(p); p *= 2.3; a *= 0.5; } return v; }

vec3 sampleBeam(vec3 p) {
  vec3 toP = p - uLightPosition;
  float dist = length(toP);
  float cosA = dot(toP / dist, uLightDirection);
  float halo = pow(clamp((cosA - uCosHalo) / (1.0 - uCosHalo), 0.0, 1.0), 2.0);
  if (halo <= 0.001) return vec3(0.0);
  float angular = smoothstep(uCosOuter, uCosInner, cosA);
  float attenuation = 1.0 / (1.0 + ATTEN * dist * dist) * exp(-dist * FALLOFF);

  // Colour across the beam (left/right on screen), white-hot core.
  float coneRadius = max(dist * uSinOuter, 0.001);
  float side = clamp(dot(toP, uBeamRight) / coneRadius, -1.5, 1.5);
  vec3 color = mix(uColorLeft, uColorRight, smoothstep(-1.1, 1.1, side));
  color = mix(uColorCore, color, smoothstep(0.15, 0.85, abs(side)));

  // Shafts: streaks running down the beam.
  float streak = 1.0 - STREAKS * 0.5 + STREAKS * fbm(vec2(dot(toP, uBeamRight) * 1.4 + uTime * 0.05, dist * 0.12 - uTime * 0.02));
  // Smoke drifting through the light, building up away from the source.
  float smokeAmount = SMOKE * smoothstep(2.0, max(SMOKE_RAMP, 2.01), dist);
  vec3 sc = p * SMOKE_SCALE + vec3(0.0, uTime * 0.1, 0.0) - uLightDirection * (uTime * 0.5);
  float smoke = mix(1.0, 0.35 + 1.3 * smokeFbm(sc), smokeAmount);

  vec3 hazeColor = mix(color, vec3(dot(color, vec3(0.333))), 0.45 * smoothstep(0.8, 1.5, abs(side)));
  vec3 beam = color * angular * streak * smoke;
  vec3 haze = hazeColor * halo * HALO * mix(1.0, smoke, 0.35);
  vec3 dEdge = min(p - uBoxMin, uBoxMax - p);
  float edgeFade = smoothstep(0.0, 1.4, min(dEdge.y, dEdge.z));
  return (beam + haze) * attenuation * edgeFade * INTENSITY;
}

float ignDither(vec2 p) {
  p += mod(floor(uTime * 60.0), 64.0) * 5.588238;
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

void main() {
  // Virtual camera at z = 6 looking down -z, 50 deg vertical fov.
  vec2 ndc = gl_FragCoord.xy / uRes * 2.0 - 1.0;
  vec3 ro = vec3(0.0, 0.0, 6.0);
  vec3 rd = normalize(vec3(ndc * vec2(uRes.x / uRes.y, 1.0) * 0.4663, -1.0));
  vec2 hit = intersectBox(ro, rd);
  float tNear = max(hit.x, 0.0), tFar = hit.y;
  if (tFar <= tNear) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }

  const int STEPS = 16;
  float stepLength = (tFar - tNear) / float(STEPS);
  float t = tNear + ignDither(gl_FragCoord.xy) * stepLength;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < STEPS; i++) { acc += sampleBeam(ro + rd * t) * stepLength; t += stepLength; }
  gl_FragColor = vec4(acc * uFade, 1.0);
}`;

export function initLight({ canvas, reduceMotion }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
  renderer.setClearColor(0x000000, 1);

  const v3 = () => ({ value: new THREE.Vector3() }), f = () => ({ value: 0 }), c = () => ({ value: new THREE.Color() });
  const uniforms = {
    uRes: { value: new THREE.Vector2(1, 1) }, uTime: f(), uFade: f(),
    uLightPosition: v3(), uLightDirection: v3(), uBeamRight: v3(),
    uCosInner: f(), uCosOuter: f(), uSinOuter: f(), uCosHalo: f(),
    uBoxMin: { value: new THREE.Vector3(-6, -3.4, -2.5) }, uBoxMax: { value: new THREE.Vector3(6, 3.8, 2.5) },
    uColorCore: c(), uColorLeft: c(), uColorRight: c(),
    HALO: f(), SMOKE_SCALE: f(), SMOKE_RAMP: f(), SMOKE: f(), STREAKS: f(), INTENSITY: f(), ATTEN: f(), FALLOFF: f(),
  };
  const size = () => {
    renderer.setPixelRatio(LIGHT.resolution);
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    renderer.getDrawingBufferSize(uniforms.uRes.value);
  };
  // Applies LIGHT to the uniforms; called at start and by the debugger on every change.
  const applyLight = () => {
    const u = uniforms, L = LIGHT;
    u.uLightPosition.value.set(L.x, L.y, 0);
    u.uLightDirection.value.set(L.lean, -1, L.tilt).normalize();
    u.uBeamRight.value.crossVectors(u.uLightDirection.value, new THREE.Vector3(0, 1, 0)).normalize();
    u.uCosOuter.value = Math.cos(L.angle);
    u.uCosInner.value = Math.cos(L.angle * (1 - L.penumbra));
    u.uSinOuter.value = Math.sin(L.angle);
    u.uCosHalo.value = Math.cos(Math.min(L.angle * 2.4, 1.25));
    u.uColorCore.value.set(L.colorCore); u.uColorLeft.value.set(L.colorLeft); u.uColorRight.value.set(L.colorRight);
    u.HALO.value = L.halo; u.SMOKE_SCALE.value = L.smokeScale; u.SMOKE_RAMP.value = L.smokeRamp; u.SMOKE.value = L.smoke;
    u.STREAKS.value = L.streaks; u.INTENSITY.value = L.intensity; u.ATTEN.value = L.attenuation; u.FALLOFF.value = L.falloff;
    if (renderer.getPixelRatio() !== L.resolution) size();
  };
  applyLight();

  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: frag, uniforms, depthTest: false, depthWrite: false,
  })));
  const cam = new THREE.Camera();

  new ResizeObserver(size).observe(canvas);
  size();

  // Called from the page's frame loop: time, landing progress (0..1) and the parallax shift in px.
  // Light debugger: open the page with ?debug. The panel library loads only then.
  if (new URLSearchParams(location.search).has("debug")) {
    const defaults = { ...LIGHT };
    import("https://cdn.jsdelivr.net/npm/lil-gui@0.19/+esm").then(({ default: GUI }) => {
      const gui = new GUI({ title: "Centre light debugger" });
      gui.domElement.style.right = "auto"; gui.domElement.style.left = "15px"; // the bird panel sits on the right
      const beam = gui.addFolder("Beam");
      beam.add(LIGHT, "intensity", 0, 3, 0.01).name("intensity");
      beam.add(LIGHT, "halo", 0, 1, 0.01).name("halo");
      beam.add(LIGHT, "angle", 0.05, 0.9, 0.005).name("cone angle");
      beam.add(LIGHT, "penumbra", 0, 1, 0.01).name("soft edge");
      beam.add(LIGHT, "attenuation", 0, 0.3, 0.001).name("distance fade");
      beam.add(LIGHT, "falloff", 0, 0.6, 0.005).name("exp. falloff");
      const pos = gui.addFolder("Position");
      pos.add(LIGHT, "x", -4, 4, 0.01).name("x");
      pos.add(LIGHT, "y", 2, 9, 0.01).name("height");
      pos.add(LIGHT, "tilt", -0.8, 0.8, 0.01).name("tilt to viewer");
      pos.add(LIGHT, "lean", -0.8, 0.8, 0.01).name("lean left/right");
      pos.add(LIGHT, "parallax", 0, 2, 0.05).name("parallax");
      const air = gui.addFolder("Shafts & smoke");
      air.add(LIGHT, "streaks", 0, 1.4, 0.01).name("shafts");
      air.add(LIGHT, "smoke", 0, 1.5, 0.01).name("smoke");
      air.add(LIGHT, "smokeScale", 0.2, 5, 0.05).name("smoke size");
      air.add(LIGHT, "smokeRamp", 2, 8, 0.05).name("smoke ramp");
      air.add(LIGHT, "speed", 0, 4, 0.05).name("speed");
      const col = gui.addFolder("Colour");
      col.addColor(LIGHT, "colorCore").name("core");
      col.addColor(LIGHT, "colorLeft").name("left edge");
      col.addColor(LIGHT, "colorRight").name("right edge");
      gui.add(LIGHT, "resolution", 0.25, 1, 0.05).name("render scale");
      gui.add({
        copy() {
          const text = `const LIGHT = ${JSON.stringify(LIGHT, null, 2)};`;
          console.log(text);
          navigator.clipboard?.writeText(text).then(() => alert("Light settings copied. Paste them over LIGHT in light.js."),
            () => alert("Couldn't copy: the settings are printed in the browser console."));
        },
      }, "copy").name("📋 copy settings");
      gui.add({ reset() { Object.assign(LIGHT, defaults); gui.controllersRecursive().forEach((c) => c.updateDisplay()); applyLight(); } }, "reset").name("reset");
      gui.onChange(applyLight);
    });
  }

  return (time, reveal, sx, sy) => {
    uniforms.uTime.value = reduceMotion ? 0 : time * LIGHT.speed;
    uniforms.uFade.value = reveal;
    canvas.style.transform = `translate3d(${sx * LIGHT.parallax}px, ${sy * LIGHT.parallax}px, 0)`;
    renderer.render(scene, cam);
  };
}
