// Seams between two sections, ported from Codrops' Seam Transitions (github.com/codrops/SeamTransitions, MIT).
//   mist    (variation 07): as the lower section scrolls up, fog in its colour rises from the boundary into the
//           section above: a bank along the edge plus three curling layers of wisps, thicker and higher the further
//           the boundary has come up the screen.
//   contour (variation 05): the upper section's photograph gives way to a contour map of itself, flooding up from the
//           edge through its dark places first, with a heavy waterline and spot heights; the lines flow on as you scroll.
// Both only move while the page scrolls; scroll back and they clear.
//
// Markup: an empty <div class="seam"> between the two sections (height 0, see index.html). The canvas hangs from
// it `above` px up into the upper section and `below` px down into the lower one.

const VERTEX = `#version 300 es
uniform vec2 uSize;
uniform float uFlip; // 1: flipped, y measured up from the canvas' bottom (up and reveal)
out vec2 vPx;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); // one triangle over the canvas
  vPx = vec2(p.x, mix(1.0 - p.y, p.y, uFlip)) * uSize;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// uSize canvas size and vPx this pixel, CSS px, y down from the canvas top; uEdge the boundary (= above);
// uTravel how far the boundary has come up from the screen's bottom, px; uProgress the same, 0..1 over one screen
const HEADER = `#version 300 es
precision highp float;
uniform vec2 uSize;
uniform float uEdge, uTravel, uProgress, uBelow, uBank, uUp, uFade;
uniform vec3 uPaper;
uniform sampler2D uHero; // contour: the upper section's photograph
uniform vec4 uHeroBox;   // where it's drawn (cover), canvas px: x, y, width, height
in vec2 vPx;
out vec4 outColor;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v / 0.97;
}
`;

const MIST = HEADER + `
void main() {
  if (uProgress <= 0.0) { outColor = vec4(0.0); return; } // before the page moves: the plain edge
  vec2 px = vPx;
  float h = (uEdge - px.y) / uEdge; // up from the edge, 0 to 1
  // flipped: one fixed shape, already formed, that only scrolls with its section (P, T: the shape's own
  // progress and travel); otherwise it forms and curls as the seam travels
  float P = uUp > 0.5 ? 0.5 : uProgress, T = uUp > 0.5 ? 450.0 : uTravel;
  float rise = smoothstep(0.0, 0.85, P); // faint haze at first, full height most of the way up

  // three layers of fog, each a noise field folded into itself so it curls, rising as the seam travels;
  // nearer layers larger and faster, each reaching higher as the mist rises, thickest at the edge
  float clear = 1.0;
  for (int i = 0; i < 3; i++) {
    float layer = float(i), size = 260.0 - layer * 70.0;
    vec2 q = (px + vec2(0.15, 0.6) * T * (1.0 - layer * 0.3)) / size + layer * 13.1;
    vec2 fold = vec2(fbm(q), fbm(q + vec2(5.2, 1.3)));
    float wisp = fbm(q + 1.6 * fold);
    float reach = rise * 1.4 - 0.25 - h * (1.1 + layer * 0.35);
    clear *= 1.0 - smoothstep(0.0, 0.45, wisp + reach - 0.3) * (1.0 - layer * 0.25);
  }
  float wisps = (1.0 - clear) * smoothstep(1.0, 0.7, h) * smoothstep(0.0, 0.04, P), w0 = wisps;
  // wisps only: thinning out toward the edge (the section's own edge blends there)
  if (uBank < 0.5) wisps *= smoothstep(0.0, 0.3, h);

  // a bank of fog along the edge, solid where it meets the lower section, its height wandering
  float bank = (20.0 + 70.0 * fbm(vec2(px.x / 180.0 + T / 900.0, 2.0))) * sqrt(rise);
  float dist = uEdge - px.y;
  if (uUp > 0.5) { // flipped: a taller bank whose edge breaks into billows, not a straight fade
    bank = (30.0 + 90.0 * fbm(vec2(px.x / 260.0 + T / 900.0, 2.0))) * sqrt(rise);
    // billows at two sizes, pushing the edge up to ~250px either way, so it never reads as a line
    dist += ((fbm(px / 220.0 + vec2(0.0, T / 600.0)) - 0.5) * 2.0 * 0.65
           + (fbm(px / 70.0 + vec2(3.1, T / 300.0)) - 0.5) * 2.0 * 0.35) * 260.0 * sqrt(rise);
  }
  float ground = (1.0 - smoothstep(0.0, max(bank, 0.001), dist)) * uBank; // bank: false = wisps only
  float a = 1.0 - (1.0 - wisps) * (1.0 - ground);
  // below the edge: solid at the boundary, thinning down into the lower section along a wandering line, so a
  // section that isn't a flat colour (the video) still meets the fog without a line
  if (px.y >= uEdge && uBank < 0.5) a = 0.0; // wisps only: nothing at or under the edge
  else if (px.y >= uEdge) {
    float depth = uBelow * (0.55 + 0.45 * fbm(vec2(px.x / 220.0 + T / 1200.0, 5.0)));
    a = 1.0 - smoothstep(0.0, max(depth, 2.0), px.y - uEdge);
  }
  // flipped: the smoke starts up inside the upper section's dissolving edge, along a billowy line (never a straight
  // one), and thins away again over the second half, as the upper section clears and the lower one is revealed
  if (uUp > 0.5) {
    float start = h + (fbm(px / 150.0 + vec2(T / 700.0, 0.0)) - 0.5) * 0.35;
    a = (1.0 - (1.0 - w0) * (1.0 - ground)) * smoothstep(-0.4, 0.05, start) * mix(1.0, 1.0 - smoothstep(0.45, 0.8, uProgress), uFade);
    a *= smoothstep(0.0, 0.25, uProgress); // fades in as the section starts lifting, never pops on
  }
  outColor = vec4(uPaper * a, a); // premultiplied
}`;


// Contour, recoloured for a dark page: the map is drawn on the lower section's near-black in warm gold lines
// (the original: brown on white). Change LINE / INDEX here and SPOT_COLOUR below to recolour it.
const CONTOUR = HEADER + `
const vec3 LINE = vec3(0.55, 0.43, 0.29);  // contours
const vec3 INDEX = vec3(0.86, 0.70, 0.48); // every fifth one, and the waterline
const float LINES = 10.0; // contours across the photograph's range of tones
const float FLOW = 240.0; // px the seam travels while each contour slides on to the next

// the photograph's broad tones, from a small mipmap level, so the contours follow its shapes rather than its grain
vec3 broad(vec2 px) {
  vec2 uv = clamp((px - uHeroBox.xy) / uHeroBox.zw, 0.0, 1.0);
  return textureLod(uHero, uv, 3.5).rgb;
}

void main() {
  vec2 px = vPx;
  float d = px.y - uEdge; // below the edge, positive
  float below = uSize.y - uEdge;
  float tone = dot(broad(px), vec3(0.299, 0.587, 0.114));

  // where the map is: above the edge, wherever the water has risen to (dark places first);
  // below it, down to a ragged depth that grows with it
  float level = uProgress * 1.4 - 0.25;
  float shore = -d / uEdge + 0.35 * (tone - 0.5) + 0.1 * (fbm(px / 120.0) - 0.5);
  float depth = uProgress * 1.6 * below * (0.7 + 0.6 * fbm(vec2(px.x / 140.0, 3.0)));

  // the ground the contours are drawn on: the photograph's tones, roughened; below the edge more noise hills
  float fade = clamp(d / below, 0.0, 1.0);
  float ground = tone + (fbm(px / 200.0 + 4.0) - 0.5) * fade + (fbm(px / 70.0) - 0.5) * 0.12;

  // contours every 1/LINES of the ground's range, flowing as the seam travels; measured in px (fwidth),
  // before any pixel leaves, as fwidth needs its neighbours
  float g = ground * LINES + uTravel / FLOW;
  float dist = abs(fract(g + 0.5) - 0.5) / fwidth(g);
  float waterline = (level - shore) / fwidth(shore);
  if (d < 0.0 ? shore >= level : d >= depth) { outColor = vec4(0.0); return; }
  float index = mod(floor(g + 0.5), 5.0) == 0.0 ? 1.0 : 0.0;
  float weight = mix(0.45, 1.1, index);
  float line = 1.0 - smoothstep(weight - 0.5, weight + 0.5, dist);

  float shoreline = d < 0.0 ? 1.0 - smoothstep(1.2, 2.2, waterline) : 0.0; // the waterline, heaviest
  index = max(index, shoreline);
  line = max(line, shoreline);

  // below the edge the lines thin out towards where the map ends; unlike the original (solid over a flat white
  // page) the map itself fades out there too, since the section below is a video, not a flat colour
  float thin = clamp(d / min(below, depth), 0.0, 1.0);
  line *= 1.0 - thin * thin;
  float a = d < 0.0 ? 1.0 : 1.0 - thin * thin;
  outColor = vec4(mix(uPaper, mix(LINE, INDEX, index), line) * a, a); // premultiplied
}`;
const SPOT_COLOUR = "rgb(219, 180, 125)";

// el: the .seam div; type: "mist" or "contour"; paper: the lower section's colour, [r, g, b] 0..1;
// above(): px the seam may climb into the upper section; below(): px it reaches down into the lower one
// (2 is enough when that section is a flat colour); contour also needs photo: { src, host }, the upper
// section's photograph and the element it covers (object-fit: cover)
// bank (mist): false draws only the rising wisps, no solid fog along the edge, for an overlay on a section whose
// own edge already blends (the ?sky rooftop's cloud edge)
// up (mist): flipped top to bottom: the wisps hang `above` px DOWN from the edge into the lower section and start
// `below` px up, over the upper one's dissolving edge (which must dissolve on its own: no solid fade here); for an upper section lifting away (the ?sky sky's foot
// over after work), the fog trailing behind its rising edge
// progress (optional): () => 0..1, drives the seam instead of its own climb up the screen
// fade (up): false keeps the smoke at full strength instead of thinning it away over the second half
// reveal (mist): () => 0..1; el is then a box the canvas fills, covered in paper whose edge rises from its bottom
// past its top (0 covered .. 1 clear), the fog bank trailing behind it (pass above: () => 0, below: el's height)
export function initSeam(el, { type = "mist", paper, above, below = () => 2, photo, bank = true, up: flip = false, progress: drive, fade = true, reveal }) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return; // plain edge, as in the original
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, antialias: false });
  if (!gl) return;
  el.append(canvas);

  const compile = (kind, src) => {
    const sh = gl.createShader(kind);
    gl.shaderSource(sh, src); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    return sh;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, type === "contour" ? CONTOUR : MIST));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const u = (n) => gl.getUniformLocation(prog, n);
  gl.uniform1f(u("uBank"), bank ? 1 : 0);
  gl.uniform1f(u("uUp"), flip ? 1 : 0);
  gl.uniform1f(u("uFlip"), flip || reveal ? 1 : 0);
  gl.uniform1f(u("uFade"), fade ? 1 : 0);
  if (flip) el.classList.add("up");
  // paper: [r, g, b] 0..1, or a function returning one, read every frame (a section whose colour switches)
  const paperOf = typeof paper === "function" ? paper : () => paper;
  let paperKey = "";

  let up = 0, down = 2, last = NaN;
  let img = null, spots = [], marks = null, pen = null, dpr = 1;

  // contour: the photograph as a mipmapped texture (grey until it loads), and a 2D canvas for the spot heights
  if (type === "contour") {
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([90, 90, 90, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(u("uHero"), 0);
    img = new Image();
    img.onload = () => {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      resize();
    };
    img.src = photo.src;
    marks = document.createElement("canvas");
    marks.style.cssText = "position: absolute; left: 0; top: calc(-1 * var(--above, 0px)); width: 100%; height: calc(var(--above, 0px) + var(--below, 2px));";
    el.append(marks);
    pen = marks.getContext("2d");
  }

  // where the photograph is drawn, in canvas px (cover over the host, whose bottom is the boundary)
  const photoBox = () => {
    const w = photo.host.offsetWidth, h = photo.host.offsetHeight;
    const iw = img.naturalWidth || 1, ih = img.naturalHeight || 1, k = Math.max(w / iw, h / ih);
    return [(w - iw * k) / 2, (h - ih * k) / 2 - (h - up), iw * k, ih * k];
  };

  // spot heights, as a survey sheet marks them: a dot and a height in metres following the photograph's tone
  // (the brighter, the higher, 120 to 480 m), placed once per size
  const place = () => {
    const width = el.clientWidth, height = up + down;
    dpr = Math.min(2, devicePixelRatio || 1);
    marks.width = Math.round(width * dpr); marks.height = Math.round(height * dpr);
    let tone = () => 0.5;
    try { // the photograph's tones over the band above the edge, 24 x 8 cells
      const [bx, by, bw, bh] = photoBox(), cells = document.createElement("canvas");
      cells.width = 24; cells.height = 8;
      const c = cells.getContext("2d", { willReadFrequently: true });
      const sx = img.naturalWidth / bw, sy = img.naturalHeight / bh;
      c.drawImage(img, -bx * sx, -by * sy, width * sx, up * sy, 0, 0, 24, 8);
      const data = c.getImageData(0, 0, 24, 8).data;
      tone = (col, row) => { const i = (row * 24 + col) * 4; return (data[i] + data[i + 1] + data[i + 2]) / 765; };
    } catch { /* not loaded yet: every spot mid-height */ }
    const rand = (a, b) => a + Math.random() * (b - a);
    spots = [];
    for (let x = rand(60, 160); x < width - 60; x += rand(180, 300)) {
      const y = rand(up * 0.4, Math.min(height - 40, up + down * 0.6));
      const col = Math.min(23, Math.floor((x / width) * 24));
      const light = y < up ? tone(col, Math.min(7, Math.floor((y / up) * 8))) : tone(col, 7);
      const metres = 120 + 360 * light + (y < up ? 0 : rand(-20, 20));
      spots.push({ x, y, h: Math.round(Math.min(480, Math.max(120, metres))) });
    }
  };
  const mark = (progress) => {
    const level = progress * 1.4 - 0.25;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, marks.width, marks.height);
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    pen.font = '500 10px "Raleway", sans-serif';
    pen.textBaseline = "middle";
    pen.fillStyle = SPOT_COLOUR;
    for (const { x, y, h } of spots) {
      // how far the map has come past the spot: up from the edge its waterline, down from it its least depth
      const past = y < up ? (level - (up - y) / up - 0.05) / 0.08 : (progress * 1.6 * down * 0.7 - (y - up) - 8) / 20;
      const shown = Math.min(1, Math.max(0, past));
      if (!shown) continue;
      pen.globalAlpha = shown;
      pen.beginPath(); pen.arc(x, y, 1.6, 0, Math.PI * 2); pen.fill();
      pen.fillText(String(h), x + 5, y);
    }
    pen.globalAlpha = 1;
  };

  const resize = () => {
    up = Math.round(above()); down = Math.max(2, Math.round(below()));
    el.style.setProperty("--above", `${up}px`);
    el.style.setProperty("--below", `${down}px`);
    const dpr = reveal ? 1 : Math.min(2, devicePixelRatio || 1); // full res, so the solid base doesn't blur over the edge (reveal: a whole box of soft fog, 1x is plenty)
    canvas.width = Math.round(el.clientWidth * dpr);
    canvas.height = Math.round((up + down) * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u("uSize"), el.clientWidth, up + down);
    gl.uniform1f(u("uBelow"), reveal ? 1e5 : down); // reveal: solid all the way past the edge
    gl.uniform1f(u("uEdge"), up);
    if (img) { gl.uniform4fv(u("uHeroBox"), photoBox()); place(); }
    last = NaN;
  };
  resize();
  addEventListener("resize", resize);

  const tick = () => {
    requestAnimationFrame(tick);
    const edge = el.getBoundingClientRect().top; // the boundary, in the viewport
    if (edge - (flip ? down : up) > innerHeight || edge + (flip ? up : down) < 0) return; // none of the seam on screen
    if (reveal) {
      const m = Math.min(1, Math.max(0, reveal()));
      const p = paperOf(), key = p.join();
      if (key !== paperKey) { paperKey = key; gl.uniform3fv(u("uPaper"), p); last = NaN; }
      if (m === last) return;
      last = m;
      const e = m * m * (3 - 2 * m) * (down + 260); // the edge, px up from the box's bottom, till the bank is past its top
      gl.uniform1f(u("uEdge"), e);
      gl.uniform1f(u("uTravel"), e);
      gl.uniform1f(u("uProgress"), 1 - Math.pow(m, 1.6)); // the fog rises full at once, thinning away as it clears
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return;
    }
    const travel = drive ? drive() * innerHeight : innerHeight - edge;
    const p = paperOf(), key = p.join();
    if (key !== paperKey) { paperKey = key; gl.uniform3fv(u("uPaper"), p); last = NaN; } // its colour changed: redraw
    if (travel === last) return; // only moves while the page does
    last = travel;
    const progress = Math.min(1, Math.max(0, travel / innerHeight));
    gl.uniform1f(u("uTravel"), travel);
    gl.uniform1f(u("uProgress"), progress);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (pen) mark(progress);
  };
  requestAnimationFrame(tick);
}
