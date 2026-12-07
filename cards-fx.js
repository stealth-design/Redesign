// Card images: a scroll parallax on every card photo, and on hover the "liquid glass" drop from Codrops'
// Lookbook Hover Effects, variation 02 (github.com/codrops/LookbookHoverEffects, MIT): a drop swells from the
// photo's middle, rounds into a tile as it spreads, bends the picture in around its edge with split colour
// fringes, and shows through it a crimson card with the card's title. Leave and it draws back into the middle.
//
// The page already runs several WebGL contexts (browsers drop the oldest past ~16), so the hover uses ONE
// context whose canvas moves into whichever card is hovered.
// shortcut: hovering a new card while the last one's glass is still drawing back cuts that one off; fine for a pointer.

const CONFIG = { duration: 1.3, edge: 25, bend: 0.9, pull: 44, pullBend: 0.65, fringe: 0.64, dome: 0.1, wobble: 0.1,
  card: "#dc143c", ink: "#fff" };
const PARALLAX = 0.07; // the photo travels this share of its frame's height either way as the card crosses the screen

const VERT = `#version 300 es
const vec2 corners[3] = vec2[](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
void main() { gl_Position = vec4(corners[gl_VertexID], 0.0, 1.0); }`;

// from the demo's glass.js; the photo is sampled through uImg/uCover so it lines up with the page's parallaxed,
// object-fit: cover <img>
const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uPhoto, uCard;
uniform vec2 uResolution, uCenter, uHalf, uCover;
uniform vec4 uImg; // the <img>'s box in the frame: left, bottom, width, height (CSS px, y up)
uniform float uPixel, uRound, uFringe, uDome, uWobble, uPhase;
uniform vec4 uBend;
out vec4 color;
float glass(vec2 p, out vec2 outward) {
  vec2 q = p - uCenter;
  float angle = atan(q.y, q.x);
  vec2 half_ = uHalf * (1.0 + uWobble * (0.6 * sin(3.0 * angle + uPhase) + 0.4 * sin(5.0 * angle - 1.3 * uPhase)));
  vec2 a = max(abs(q / half_), vec2(1e-6));
  float g = pow(pow(a.x, uRound) + pow(a.y, uRound), 1.0 / uRound);
  vec2 grad = sign(q) * pow(a, vec2(uRound - 1.0)) * pow(g, 1.0 - uRound) / half_;
  float l = max(length(grad), 1e-6);
  outward = grad / l;
  return (g - 1.0) / l;
}
vec3 photo(vec2 q) { return texture(uPhoto, ((q - uImg.xy) / uImg.zw - 0.5) * uCover + 0.5).rgb; }
void main() {
  vec2 size = uResolution / uPixel, p = gl_FragCoord.xy / uPixel, outward;
  float aa = 0.75 / uPixel, sd = glass(p, outward);
  float inside = 1.0 - smoothstep(-aa, aa, sd);
  float x = clamp(-sd / uBend.x, 0.0, 1.0);
  float off = -uBend.y * uBend.x * (1.0 - x) * (1.0 - x);
  float y = clamp(sd / uBend.z, 0.0, 1.0);
  off = mix(off, uBend.w * uBend.z * (1.0 - y) * (1.0 - y), 1.0 - inside);
  vec3 c;
  for (int k = 0; k < 3; k++) {
    vec2 q = p + outward * off * (1.0 + uFringe * float(1 - k));
    vec3 card = texture(uCard, (uCenter + (q - uCenter) * (1.0 - uDome)) / size).rgb;
    c[k] = mix(photo(q), card, inside)[k];
  }
  c = mix(c, vec3(1.0), 0.1 * uDome * inside);
  color = vec4(c, 1.0) * max(inside, 1.0 - step(1.0, y));
}`;

// figures: every card photo (all get the scroll parallax); hover: those that also get the glass hover (default: all)
export function initCardsFx(figures, hover = figures) {
  figures = [...figures];
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // parallax: each visible photo shifts against the scroll (CSS does the scale, see .card-photo in index.html)
  const seen = new Set();
  const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting ? seen.add(e.target) : seen.delete(e.target)));
  figures.forEach((f) => { f.classList.add("card-photo"); io.observe(f); });
  const parallax = () => {
    for (const f of seen) {
      const r = f.getBoundingClientRect();
      const k = (r.top + r.height / 2 - innerHeight / 2) / (innerHeight / 2 + r.height / 2); // -1 .. 1 across the screen
      f.style.setProperty("--py", `${(-k * PARALLAX * r.height).toFixed(1)}px`);
    }
  };

  // hover glass
  const canvas = document.createElement("canvas");
  canvas.className = "card-glass";
  canvas.setAttribute("aria-hidden", "true");
  const gl = reduceMotion ? null : canvas.getContext("webgl2", { antialias: false });
  let render = () => {};
  if (gl) render = glass(gl, canvas, [...hover]);

  const loop = () => { requestAnimationFrame(loop); if (!reduceMotion) parallax(); render(); };
  requestAnimationFrame(loop);
}

function glass(gl, canvas, figures) {
  const make = (type, src) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, make(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, make(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog); gl.useProgram(prog);
  const u = {};
  for (let i = 0; i < gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i++) {
    const { name } = gl.getActiveUniform(prog, i); u[name] = gl.getUniformLocation(prog, name);
  }
  const tex = (unit, source, mip) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  };
  gl.uniform1i(u.uPhoto, 0); gl.uniform1i(u.uCard, 1); gl.uniform1f(u.uFringe, CONFIG.fringe);

  let fig = null, img = null, photoTex = null, cardTex = null, p = 0, from = 0, to = 0, start = 0, w = 1, h = 1;
  const paper = document.createElement("canvas");

  // the card under the glass: crimson, the card's title in Bebas, wrapped to fit
  const paint = (scale) => {
    paper.width = Math.round(w * scale); paper.height = Math.round(h * scale);
    const ctx = paper.getContext("2d");
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.fillStyle = CONFIG.card; ctx.fillRect(0, 0, w, h);
    const card = fig.closest("a");
    const title = (card.querySelector("h3")?.textContent || card.querySelector(".row")?.firstChild?.textContent || "").trim();
    const size = Math.min(w * 0.14, 64);
    ctx.font = `400 ${size}px "Bebas Neue", sans-serif`; ctx.fillStyle = CONFIG.ink; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const lines = [];
    for (const word of title.toUpperCase().split(/\s+/)) {
      const last = lines.length - 1;
      if (last >= 0 && ctx.measureText(lines[last] + " " + word).width < w * 0.8) lines[last] += " " + word; else lines.push(word);
    }
    lines.forEach((l, i) => ctx.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 0.95));
  };

  const enter = (f) => {
    if (f.closest('[data-view="window"]')) return; // the rooftop cards' 3D window view has its own depth: no glass
    if (fig !== f) {
      fig = f; img = f.querySelector("img"); p = 0;
      const r = f.getBoundingClientRect(); w = r.width; h = r.height;
      const dpr = Math.min(devicePixelRatio, 2);
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(u.uResolution, canvas.width, canvas.height); gl.uniform1f(u.uPixel, canvas.width / w);
      if (photoTex) gl.deleteTexture(photoTex);
      if (cardTex) gl.deleteTexture(cardTex);
      photoTex = tex(0, img, true);
      paint(canvas.width / w); cardTex = tex(1, paper, false);
      f.append(canvas);
    }
    from = p; to = 1; start = performance.now();
  };
  const leave = (f) => { if (fig === f) { from = p; to = 0; start = performance.now(); } };
  for (const f of figures) {
    const card = f.closest("a");
    card.addEventListener("pointerenter", () => { if (f.querySelector("img").complete) enter(f); });
    card.addEventListener("pointerleave", () => leave(f));
    card.addEventListener("focus", () => { if (f.querySelector("img").complete) enter(f); });
    card.addEventListener("blur", () => leave(f));
  }

  const ROUND = 5;
  return () => {
    if (!fig) return;
    const k = Math.min(1, (performance.now() - start) / (CONFIG.duration * 1000));
    p = from + (to - from) * (1 - (1 - k) ** 3); // power3.out both ways, as in the demo
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (p <= 0.001 && to === 0) { canvas.remove(); fig = null; return; }
    // the parallaxed <img> as it sits in the frame now, for the photo around the drop
    const fr = fig.getBoundingClientRect(), ir = img.getBoundingClientRect();
    gl.uniform4f(u.uImg, ir.left - fr.left, fr.bottom - ir.bottom, ir.width, ir.height);
    const ia = (img.naturalWidth / img.naturalHeight) || 1, ba = ir.width / ir.height;
    gl.uniform2f(u.uCover, ...(ba > ia ? [1, ia / ba] : [ba / ia, 1]));
    const reach = 2 ** (1 / ROUND), full = [0.5 * w * reach + CONFIG.edge + 2, 0.5 * h * reach + CONFIG.edge + 2];
    const round = Math.min(...full) * p, lerp = (a, b, t) => a + (b - a) * t;
    const half = [lerp(round, full[0], p * p), lerp(round, full[1], p * p)];
    const small = Math.min(1, Math.min(...half) / CONFIG.pull);
    gl.uniform2f(u.uCenter, w / 2, h / 2);
    gl.uniform2f(u.uHalf, ...half);
    gl.uniform4f(u.uBend, CONFIG.edge * small, CONFIG.bend, CONFIG.pull * small, CONFIG.pullBend);
    gl.uniform1f(u.uRound, lerp(2, ROUND, p));
    gl.uniform1f(u.uDome, CONFIG.dome * (1 - p));
    gl.uniform1f(u.uWobble, CONFIG.wobble * Math.sin(Math.PI * p));
    gl.uniform1f(u.uPhase, performance.now() / 500);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}
