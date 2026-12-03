// Invite section: the video is tinted near-black and the cursor clears it. Two variations, picked by URL:
//   (default)   lens  — liquid-lens (github.com/angelolibero/liquid-lens, MIT): seven soft bodies chase the
//                       cursor and merge into one liquid shape; the video shows sharp inside it, soft at its edge.
//   ?fx=fluid   fluid — a stable-fluids sim (splat, divergence, pressure, gradient subtract, advection); the
//                       cursor stirs a dye and the dye is the mask that clears the video.
// Outside the effect the CSS-dimmed <video> underneath shows, so no WebGL2 simply means a dimmed video.
const VARIANT = new URLSearchParams(location.search).get("fx") === "fluid" ? "fluid" : "lens";
const TINT = 0.1; // brightness of the video outside the effect (fluid; for lens see .invite video in index.html)

export function initInvite(section) {
  const video = section.querySelector("video");
  const canvas = document.createElement("canvas");
  canvas.className = "invite-gl";
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: false, antialias: false });
  if (!gl) return;

  // one quad, attribute 0, shared by every program
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(0);

  // video texture, row 0 = top of the frame (no flip); black until the first frame decodes
  const vidTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, vidTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const uploadVideo = () => {
    if (video.readyState < 2) return;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, vidTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
  };

  // on: the effect only runs once the section's top has come up to 10% from the screen's top
  const ctx = { gl, canvas, section, video, vidTex, dpr: 1, on: false };
  section.querySelector(`[data-fx="${VARIANT}"]`)?.setAttribute("aria-current", "true");
  const frame = VARIANT === "fluid" ? fluid(ctx) : lens(ctx);
  if (!frame) return; // e.g. no float render targets: keep the plain dimmed video
  video.after(canvas);

  const resize = () => { // device px capped at 1.5: full-screen shaders, and the effect is soft anyway
    ctx.dpr = Math.min(devicePixelRatio || 1, 1.5);
    const w = Math.max(1, Math.round(section.clientWidth * ctx.dpr)), h = Math.max(1, Math.round(section.clientHeight * ctx.dpr));
    if (canvas.width === w && canvas.height === h) return false;
    canvas.width = w; canvas.height = h;
    return true;
  };

  let visible = false;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(section);
  const loop = (now) => {
    requestAnimationFrame(loop);
    if (!visible) return;
    const resized = resize();
    ctx.on = section.getBoundingClientRect().top <= innerHeight * 0.1;
    uploadVideo();
    frame(now, resized);
  };
  requestAnimationFrame(loop);
}

function program(gl, vs, fs) {
  const make = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, make(gl.VERTEX_SHADER, vs)); gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs));
  gl.bindAttribLocation(p, 0, "a_position");
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const cache = {};
  return { use() { gl.useProgram(p); return this; }, u: (n) => n in cache ? cache[n] : (cache[n] = gl.getUniformLocation(p, n)) };
}

// object-fit: cover for a video sampled with uv in 0..1 across the canvas
const coverScale = (video, w, h) => {
  const vA = (video.videoWidth / video.videoHeight) || 16 / 9, sA = w / h;
  return sA > vA ? [1, vA / sA] : [sA / vA, 1];
};

/* ───────────────────────────── variation 1: liquid lens ───────────────────────────── */

const BODIES = 7;
// the repo's knobs, tuned to one big soft blob: round norm, a gentle coastline warp and the bodies orbiting
// each other (spacing, churn) so the outline keeps wobbling close to a circle
const K = { ball: 0.455, corner: 2, spacing: 0.14, shrink: 0, thresh: 1.3, fade: 1.25, // repo: 0.35 / 0.02. Alpha now climbs over most of the field (0.05..2.55): a long feathered edge into the tint
  blur: 1.34, soft: 71.5,
  warp: 0.45, grain: 3, swell: 0.09, tempo: 1, drift: 0.26, driftSpeed: 1, chase: 0.26, churn: 1.6, flow: 2.5 };
const LENS_SIZE = 0.6; // light radius as a fraction of the section's shorter side (repo: 0.42)

const LENS_FRAG = `
precision highp float;
uniform sampler2D uImage;
uniform vec2 uImageSize, uRes, uCover;
uniform float uR, uTime, uOn;
uniform vec4 uBlob[${BODIES}];

vec2 coverUV(vec2 f) { return (f / uRes - 0.5) * uCover + 0.5; }
vec3 scene(vec2 f) { return texture2D(uImage, coverUV(f)).rgb; }

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// out of focus in twelve taps: golden-angle spiral, turned per pixel so it never shows spokes
vec3 sceneBlur(vec2 f, float rad) {
  if (rad < 0.7) return scene(f);
  float turn = hash(f) * 6.2831853;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 12; i++) {
    float fi = float(i), ang = turn + fi * 2.39996323, rr = sqrt((fi + 0.5) / 12.0) * rad;
    sum += scene(f + vec2(cos(ang), sin(ang)) * rr);
  }
  return sum / 12.0;
}
// gaussian bumps measured in a superellipse norm (corner ${K.corner}: between circle and rounded square); they add, so they merge
float field(vec2 p) {
  float s = 0.0;
  for (int i = 0; i < ${BODIES}; i++) {
    vec2 n = min(abs(p - uBlob[i].xy) / uBlob[i].z, 16.0), q = n * n;
    float r2 = mix(dot(n, n), sqrt(dot(q, q)), ${((K.corner - 2) * 0.5).toFixed(3)});
    s += uBlob[i].w * exp(-0.5 * r2);
  }
  return s;
}
void main() {
  vec2 f = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  // the boundary is warped by slow noise before it is found: bays and headlands instead of arcs
  float k = ${K.grain.toFixed(3)} / uR, drift = uTime * ${K.flow.toFixed(3)};
  vec2 wobble = vec2(vnoise(f * k + vec2(drift * 0.05, 0.0)), vnoise(f * k + vec2(11.3, 4.7 - drift * 0.04))) - 0.5;
  float v = field(f + wobble * (${K.warp.toFixed(3)} * uR));
  float a = smoothstep(${(K.thresh - K.fade).toFixed(3)}, ${(K.thresh + K.fade).toFixed(3)}, v);
  if (a <= 0.003) { gl_FragColor = vec4(0.0); return; }
  float clear = smoothstep(${K.thresh.toFixed(3)}, ${(K.thresh + K.blur).toFixed(3)}, v);
  gl_FragColor = vec4(sceneBlur(f, ${K.soft.toFixed(3)} * (1.0 - clear)), a * uOn);
}`;

function lens(ctx) {
  const { gl, canvas, section, video } = ctx;
  const prog = program(gl, "attribute vec2 a_position; void main() { gl_Position = vec4(a_position, 0.0, 1.0); }", LENS_FRAG).use();
  gl.uniform1i(prog.u("uImage"), 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  // pointer in CSS px relative to the section; drifts on a lissajous until a mouse arrives, and again 2.6s after
  let box = section.getBoundingClientRect();
  const target = { x: box.width / 2, y: box.height / 2 }, held = { x: 0, y: 0 };
  let drifting = true, handoff = 1, idle = null;
  window.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return; // a finger is not a hovering hand: touch devices get the drift
    box = section.getBoundingClientRect();
    target.x = e.clientX - box.left; target.y = e.clientY - box.top;
    drifting = false;
    clearTimeout(idle);
    idle = setTimeout(() => { drifting = true; held.x = target.x; held.y = target.y; handoff = 0; }, 2600);
  }, { passive: true });

  const blob = new Float32Array(BODIES * 4);
  const bx = new Float32Array(BODIES).fill(target.x), by = new Float32Array(BODIES).fill(target.y);
  const phase = Math.random() * 6.283;
  let last = 0, clock = 0, on = 0;

  return (now) => {
    const dpr = ctx.dpr;
    const steps = Math.min(3, Math.max(0.2, (now - last || 16.7) / 16.7));
    const dt = Math.min(0.1, (now - last || 16.7) / 1000);
    last = now;
    clock += dt * K.tempo;
    on += ((ctx.on ? 1 : 0) - on) * Math.min(1, dt * 4); // fades in/out over ~0.5s rather than popping
    const w = section.clientWidth, h = section.clientHeight;

    if (drifting) {
      const pathX = w * (0.5 + K.drift * Math.sin(clock * 0.21 * K.driftSpeed + phase));
      const pathY = h * (0.5 + K.drift * 0.85 * Math.sin(clock * 0.34 * K.driftSpeed + phase * 1.7));
      handoff = Math.min(1, handoff + dt / 2.5);
      const ease = handoff * handoff * (3 - 2 * handoff);
      target.x = held.x + (pathX - held.x) * ease;
      target.y = held.y + (pathY - held.y) * ease;
    }

    const lit = Math.min(w, h) * LENS_SIZE * dpr * (1 + K.swell * 0.5 * Math.sin(clock * 0.37 + phase));
    // each body chases at its own rate, so they string out while moving and gather when the cursor stops
    for (let i = 0; i < BODIES; i++) {
      const rate = Math.max(0.02, K.chase - i * K.chase * 0.12), k = 1 - Math.pow(1 - rate, steps);
      bx[i] += (target.x * dpr - bx[i]) * k;
      by[i] += (target.y * dpr - by[i]) * k;
      const sway = lit * K.spacing, churn = clock * K.churn;
      blob[i * 4] = bx[i] + Math.cos(churn * 0.55 + i * 1.9) * sway;
      blob[i * 4 + 1] = by[i] + Math.sin(churn * 0.47 + i * 2.6) * sway;
      blob[i * 4 + 2] = lit * Math.max(0.02, K.ball - i * K.shrink);
      blob[i * 4 + 3] = 1 - i * 0.045;
    }

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(prog.u("uRes"), canvas.width, canvas.height);
    gl.uniform2f(prog.u("uImageSize"), video.videoWidth || 16, video.videoHeight || 9);
    gl.uniform2fv(prog.u("uCover"), coverScale(video, canvas.width, canvas.height));
    gl.uniform1f(prog.u("uR"), lit);
    gl.uniform1f(prog.u("uTime"), clock);
    gl.uniform1f(prog.u("uOn"), on);
    gl.uniform4fv(prog.u("uBlob"), blob);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_FAN, 0, 4);
  };
}

/* ───────────────────────────── variation 2: fluid ───────────────────────────── */

const FLUID_VERT = `
precision highp float;
attribute vec2 a_position;
varying vec2 vUv, vL, vR, vT, vB;
uniform vec2 u_texel;
void main() {
  vUv = .5 * (a_position + 1.);
  vL = vUv - vec2(u_texel.x, 0.); vR = vUv + vec2(u_texel.x, 0.);
  vT = vUv + vec2(0., u_texel.y); vB = vUv - vec2(0., u_texel.y);
  gl_Position = vec4(a_position, 0., 1.);
}`;
const FS_HEAD = "precision highp float; precision highp sampler2D; varying vec2 vUv, vL, vR, vT, vB;\n";

const ADVECTION = FS_HEAD + `
uniform sampler2D u_velocity_texture, u_input_texture;
uniform vec2 u_texel;
uniform float u_dt;
vec4 bilerp(sampler2D sam, vec2 uv, vec2 tsize) {
  vec2 st = uv / tsize - 0.5, iuv = floor(st), fuv = fract(st);
  vec4 a = texture2D(sam, (iuv + vec2(0.5, 0.5)) * tsize), b = texture2D(sam, (iuv + vec2(1.5, 0.5)) * tsize);
  vec4 c = texture2D(sam, (iuv + vec2(0.5, 1.5)) * tsize), d = texture2D(sam, (iuv + vec2(1.5, 1.5)) * tsize);
  return mix(mix(a, b, fuv.x), mix(c, d, fuv.x), fuv.y);
}
void main() {
  vec2 coord = vUv - u_dt * bilerp(u_velocity_texture, vUv, u_texel).xy * u_texel;
  gl_FragColor = .96 * bilerp(u_input_texture, coord, u_texel);
  gl_FragColor.a = 1.;
}`;
const DIVERGENCE = FS_HEAD + `
uniform sampler2D u_velocity_texture;
void main() {
  float L = texture2D(u_velocity_texture, vL).x, R = texture2D(u_velocity_texture, vR).x;
  float T = texture2D(u_velocity_texture, vT).y, B = texture2D(u_velocity_texture, vB).y;
  gl_FragColor = vec4(.6 * (R - L + T - B), 0., 0., 1.);
}`;
const PRESSURE = FS_HEAD + `
uniform sampler2D u_pressure_texture, u_divergence_texture;
void main() {
  float L = texture2D(u_pressure_texture, vL).x, R = texture2D(u_pressure_texture, vR).x;
  float T = texture2D(u_pressure_texture, vT).x, B = texture2D(u_pressure_texture, vB).x;
  float divergence = texture2D(u_divergence_texture, vUv).x;
  gl_FragColor = vec4((L + R + B + T - divergence) * 0.25, 0., 0., 1.);
}`;
const GRADIENT_SUBTRACT = FS_HEAD + `
uniform sampler2D u_pressure_texture, u_velocity_texture;
void main() {
  float L = texture2D(u_pressure_texture, vL).x, R = texture2D(u_pressure_texture, vR).x;
  float T = texture2D(u_pressure_texture, vT).x, B = texture2D(u_pressure_texture, vB).x;
  vec2 velocity = texture2D(u_velocity_texture, vUv).xy - vec2(R - L, T - B);
  gl_FragColor = vec4(velocity, 0., 1.);
}`;
const SPLAT = FS_HEAD + `
uniform sampler2D u_input_texture;
uniform float u_ratio, u_point_size;
uniform vec3 u_point_value;
uniform vec2 u_point;
void main() {
  vec2 p = vUv - u_point.xy;
  p.x *= u_ratio;
  vec3 splat = .7 * pow(2., -dot(p, p) / u_point_size) * u_point_value;
  gl_FragColor = vec4(texture2D(u_input_texture, vUv).xyz + splat, 1.);
}`;
// the dye is the mask: where it has flowed the video is clear, elsewhere tinted black
const DISPLAY = FS_HEAD + `
uniform sampler2D u_output_texture, u_video;
uniform vec2 u_cover;
void main() {
  float m = clamp(texture2D(u_output_texture, vUv).r, 0., 1.);
  vec3 c = texture2D(u_video, (vec2(vUv.x, 1. - vUv.y) - .5) * u_cover + .5).rgb;
  gl_FragColor = vec4(c * mix(${TINT.toFixed(3)}, 1., m), 1.);
}`;

function fluid(ctx) {
  const { gl, canvas, section, video, vidTex } = ctx;
  if (!gl.getExtension("EXT_color_buffer_float")) return null; // can't render to half-float targets
  const splatP = program(gl, FLUID_VERT, SPLAT), divP = program(gl, FLUID_VERT, DIVERGENCE),
    presP = program(gl, FLUID_VERT, PRESSURE), gradP = program(gl, FLUID_VERT, GRADIENT_SUBTRACT),
    advP = program(gl, FLUID_VERT, ADVECTION), showP = program(gl, FLUID_VERT, DISPLAY);

  const fbo = (w, h) => {
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { fb, w, h, attach(i) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex); return i; },
      free() { gl.deleteTexture(tex); gl.deleteFramebuffer(fb); } };
  };
  const double = (w, h) => {
    let a = fbo(w, h), b = fbo(w, h);
    return { tx: 1 / w, ty: 1 / h, read: () => a, write: () => b, swap() { [a, b] = [b, a]; }, free() { a.free(); b.free(); } };
  };
  const blit = (t) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null);
    gl.viewport(0, 0, t ? t.w : canvas.width, t ? t.h : canvas.height);
    gl.drawArrays(gl.TRIANGLE_FAN, 0, 4);
  };

  let dye, velocity, divergence, pressure;
  const initFBOs = () => {
    [dye, velocity, divergence, pressure].forEach((f) => f?.free());
    const w = Math.max(1, Math.floor(section.clientWidth * 0.5)), h = Math.max(1, Math.floor(section.clientHeight * 0.5));
    dye = double(w, h); velocity = double(w, h); divergence = fbo(w, h); pressure = double(w, h);
  };

  // pointer in CSS px relative to the section; a scripted path plays until the first real move (as in the reference)
  const pointer = { x: 0, y: 0, dx: 0, dy: 0, moved: false };
  let preview = true;
  const move = (x, y) => {
    pointer.moved = true;
    pointer.dx = 5 * (x - pointer.x); pointer.dy = 5 * (y - pointer.y);
    pointer.x = x; pointer.y = y;
  };
  section.addEventListener("pointermove", (e) => {
    const r = section.getBoundingClientRect();
    preview = false;
    move(e.clientX - r.left, e.clientY - r.top);
  });

  const dt = 1 / 60; // shortcut: fixed step as in the reference; on 120Hz screens the fluid runs ~2x faster
  return (t, resized) => {
    if (resized || !dye) initFBOs();
    const w = section.clientWidth, h = section.clientHeight;
    if (preview) move((.5 - .45 * Math.sin(.003 * t - 2)) * w, (.5 + .1 * Math.sin(.0025 * t) + .1 * Math.cos(.002 * t)) * h);

    if (!ctx.on) pointer.moved = false; // not stirred yet: the dye already there just fades
    if (pointer.moved) {
      if (!preview) pointer.moved = false;
      splatP.use();
      gl.uniform1i(splatP.u("u_input_texture"), velocity.read().attach(1));
      gl.uniform1f(splatP.u("u_ratio"), w / h);
      gl.uniform2f(splatP.u("u_point"), pointer.x / w, 1 - pointer.y / h);
      gl.uniform3f(splatP.u("u_point_value"), pointer.dx, -pointer.dy, 1);
      gl.uniform1f(splatP.u("u_point_size"), 4 / h);
      blit(velocity.write()); velocity.swap();
      gl.uniform1i(splatP.u("u_input_texture"), dye.read().attach(1));
      gl.uniform3f(splatP.u("u_point_value"), 1, 1, 1);
      blit(dye.write()); dye.swap();
    }

    divP.use();
    gl.uniform2f(divP.u("u_texel"), velocity.tx, velocity.ty);
    gl.uniform1i(divP.u("u_velocity_texture"), velocity.read().attach(1));
    blit(divergence);

    presP.use();
    gl.uniform2f(presP.u("u_texel"), velocity.tx, velocity.ty);
    gl.uniform1i(presP.u("u_divergence_texture"), divergence.attach(1));
    for (let i = 0; i < 10; i++) {
      gl.uniform1i(presP.u("u_pressure_texture"), pressure.read().attach(2));
      blit(pressure.write()); pressure.swap();
    }

    gradP.use();
    gl.uniform2f(gradP.u("u_texel"), velocity.tx, velocity.ty);
    gl.uniform1i(gradP.u("u_pressure_texture"), pressure.read().attach(1));
    gl.uniform1i(gradP.u("u_velocity_texture"), velocity.read().attach(2));
    blit(velocity.write()); velocity.swap();

    advP.use();
    gl.uniform2f(advP.u("u_texel"), velocity.tx, velocity.ty);
    gl.uniform1f(advP.u("u_dt"), dt);
    gl.uniform1i(advP.u("u_velocity_texture"), velocity.read().attach(1));
    gl.uniform1i(advP.u("u_input_texture"), velocity.read().attach(1));
    blit(velocity.write()); velocity.swap();
    gl.uniform1i(advP.u("u_input_texture"), dye.read().attach(2));
    blit(dye.write()); dye.swap();

    showP.use();
    gl.uniform1i(showP.u("u_output_texture"), dye.read().attach(1));
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, vidTex);
    gl.uniform1i(showP.u("u_video"), 3);
    gl.uniform2fv(showP.u("u_cover"), coverScale(video, w, h));
    blit(null);
  };
}
