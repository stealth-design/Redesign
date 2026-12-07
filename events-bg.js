// Events section background: a slow domain-warped fluid, and on each Day/Nightlife switch the new mode's colour
// spreads as ink from where you clicked (or the pressed button, for keyboard) until it fills the section.
// No WebGL: the section keeps its plain CSS background.
const FRAG = `
precision highp float;
uniform vec2 uRes, uO;
uniform float uTime, uR;
uniform vec3 uFrom, uTo;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s;
}
// colour plus its fluid streaks: lighter smoke on dark, soft grey on light
vec3 tone(vec3 c, float n) { return c + (n - 0.5) * (c.r > 0.5 ? -0.09 : 0.12); }
void main() {
  float s = min(uRes.x, uRes.y);
  vec2 p = gl_FragCoord.xy / s, t = vec2(uTime * 0.04, -uTime * 0.03);
  vec2 q = vec2(fbm(p * 1.6 + t), fbm(p * 1.6 + vec2(5.2, 1.3) - t));
  float n = fbm(p * 1.6 + 2.2 * q + t * 0.5);
  // calm the streaks to the plain colour at the top edge, so the section above can fade into it exactly (no seam line)
  n = mix(0.5, n, smoothstep(uRes.y, uRes.y * 0.82, gl_FragCoord.y));
  // ink front: a growing circle whose edge is pushed around by the same flow, so it spreads in tendrils
  float d = length(gl_FragCoord.xy - uO) / s + (q.x - 0.5) * 0.45 + (n - 0.5) * 0.3;
  float m = smoothstep(uR + 0.03, uR - 0.05, d);
  vec3 col = mix(tone(uFrom, n), tone(uTo, n), m);
  col = mix(col, (uFrom + uTo) * 0.5, smoothstep(0.06, 0.0, abs(d - uR)) * 0.35 * (1.0 - step(1.0, m))); // wet rim
  gl_FragColor = vec4(col, 1.0);
}`;

const COLOR = { nightlife: [0, 0, 0], day: [1, 1, 1] };
const SPREAD_MS = 1400;

export function initEventsBg(section) {
  const canvas = document.createElement("canvas");
  canvas.className = "ev-gl";
  const gl = canvas.getContext("webgl", { antialias: false });
  if (!gl) return;
  const make = (type, src) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    return sh;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, make(gl.VERTEX_SHADER, "attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }"));
  gl.attachShader(prog, make(gl.FRAGMENT_SHADER, FRAG));
  gl.bindAttribLocation(prog, 0, "a");
  gl.linkProgram(prog);
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(0);
  const u = (n) => gl.getUniformLocation(prog, n);
  const uRes = u("uRes"), uO = u("uO"), uTime = u("uTime"), uR = u("uR"), uFrom = u("uFrom"), uTo = u("uTo");

  section.prepend(canvas);
  section.classList.add("gl");

  // state: from -> to, spreading from origin (CSS px in the section) since start
  let from = COLOR[section.dataset.mode], to = from, origin = { x: 0, y: 0 }, start = -1e9, lastDown = null;
  section.addEventListener("pointerdown", (e) => {
    const r = section.getBoundingClientRect();
    lastDown = { x: e.clientX - r.left, y: e.clientY - r.top, at: performance.now() };
  });
  new MutationObserver(() => {
    const now = performance.now();
    // shortcut: a switch mid-spread restarts from the target colour, so the uncovered part snaps; fine at 1.4s
    from = to; to = COLOR[section.dataset.mode]; start = now;
    if (lastDown && now - lastDown.at < 500) origin = lastDown;
    else {
      const r = section.getBoundingClientRect(), b = section.querySelector(".ev-toggle [data-mode][aria-pressed='true']").getBoundingClientRect();
      origin = { x: b.left + b.width / 2 - r.left, y: b.top + b.height / 2 - r.top };
    }
  }).observe(section, { attributes: true, attributeFilter: ["data-mode"] });

  let visible = false;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(section);
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const loop = (now) => {
    requestAnimationFrame(loop);
    if (!visible) return;
    const dpr = Math.min(devicePixelRatio || 1, 1); // soft image: 1 device px per CSS px is plenty
    const w = Math.max(1, Math.round(section.clientWidth * dpr)), h = Math.max(1, Math.round(section.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
    const s = Math.min(w, h), ox = origin.x * dpr, oy = h - origin.y * dpr;
    const far = Math.max(Math.hypot(ox, oy), Math.hypot(w - ox, oy), Math.hypot(ox, h - oy), Math.hypot(w - ox, h - oy)) / s + 0.5;
    const k = Math.min(1, (now - start) / (reduceMotion ? 1 : SPREAD_MS)), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    gl.uniform2f(uRes, w, h);
    gl.uniform2f(uO, ox, oy);
    gl.uniform1f(uTime, reduceMotion ? 0 : now / 1000);
    gl.uniform1f(uR, k >= 1 ? 1e3 : e * far);
    gl.uniform3fv(uFrom, from);
    gl.uniform3fv(uTo, to);
    gl.drawArrays(gl.TRIANGLE_FAN, 0, 4);
  };
  requestAnimationFrame(loop);
}
