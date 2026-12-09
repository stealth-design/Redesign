// Event tickets unroll like paper, a scroll rolling down a wall: each ticket's artwork is painted from its live DOM
// into textures, mapped on a finely divided plane whose vertex shader winds everything past a moving edge onto a
// spiral roll IN FRONT of the paper (an Archimedean spiral, so the roll thins as the paper comes off it). The roll's
// outside is the ticket's back (its own card stock, a fine guilloche and grain that turn with the roll, so the roll
// reads as rolling); it is lit as a tube, shades the print where it meets it, and casts a soft drop shadow that
// fades as it runs out. The colours are uniforms (the ticket's --tk / --ink, read each frame), so the Day/Nightlife
// fade plays on the paper too. One WebGL renderer draws every ticket in turn and each frame is copied into the
// ticket's own 2D canvas (so CSS transforms/filters on the cards still apply). While rolled or rolling the HTML
// ticket is hidden under its canvas; once fully open the HTML ticket is back (hover tear, clicks) and the canvas clears.
// Event tickets unroll like paper (after a three.js "rolled plane" sketch): each ticket's artwork is painted from
// its live DOM into a canvas, mapped on a finely divided plane whose vertex shader winds everything past a moving
// edge onto a spiral roll (an Archimedean spiral, so the roll thins as the paper comes off it). The roll's outside
// is the paper's plain back; the paper is lit, with a soft shade where it meets the roll. One WebGL renderer draws
// every ticket in turn and each frame is copied into the ticket's own 2D canvas (so CSS transforms/filters on the
// cards still apply). While rolled or rolling, the HTML ticket is hidden under its canvas; once fully open the HTML
// ticket is back (its hover tear and clicks work), and the canvas is cleared.
import * as THREE from "three";

const PAD = 80; // canvas margin around the ticket, for the roll and its shadow
const R0 = 14, ROUT = 46; // the roll's core and full radius, px
const MS = 1900, SYNC = 400; // tickets starting within SYNC ms of each other share one clock

const VERT = `
uniform vec2 uSize; uniform float uY, uK, uR0;
varying vec2 vUv, vPx; varying vec3 vN; varying float vS, vRo;
void main() {
  vUv = uv;
  float x = uv.x * uSize.x, t = (1.0 - uv.y) * uSize.y; // t: down the paper from its top
  vPx = vec2(x, t);
  float rOut = sqrt(uR0 * uR0 + (uSize.y - uY) * uK);
  float s = t - uY; // past the edge: wound on the roll
  vec3 p = vec3(x, -t, 0.0), n = vec3(0.0, 0.0, 1.0);
  if (s > 0.0) {
    float r = sqrt(max(uR0 * uR0, uR0 * uR0 + (uSize.y - uY - s) * uK));
    float th = 2.0 * (rOut - r) / uK; // exact angle along an Archimedean spiral (ds = r dth)
    // around an axis at the edge, in front of the paper: the roll touches the paper at the edge, its outside
    // (the ticket's back) faces the viewer and the print is wound inside
    p = vec3(x, -uY - r * sin(th), rOut - r * cos(th));
    n = vec3(0.0, sin(th), cos(th)); // the printed side, toward the axis
  }
  vN = n; vS = s; vRo = rOut;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const FRAG = `
uniform sampler2D uTex, uMask; uniform vec3 uTk, uInk; uniform float uOpen;
varying vec2 vUv, vPx; varying vec3 vN; varying float vS, vRo;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec4 a = texture2D(uTex, vUv);
  if (a.a < 0.5) discard; // the notches
  vec4 m = texture2D(uMask, vUv); // r: ink cover, g: photo cover
  vec3 col, n = normalize(gl_FrontFacing ? vN : -vN), L = normalize(vec3(-0.25, 0.7, 1.0));
  if (gl_FrontFacing) col = mix(mix(uTk, uInk, m.r), a.rgb, m.g);
  else {
    float g = 0.5 + 0.5 * sin((vPx.x + vPx.y) * 0.9) * sin((vPx.x - vPx.y) * 0.9);
    col = mix(max(uTk, vec3(0.07)), uInk, 0.07 * g) + (hash(floor(vPx)) - 0.5) * 0.04;
  }
  float light = 1.0, spec = 0.0;
  if (vS <= 0.0) light -= 0.3 * (1.0 - uOpen) * exp(-max(-vS - vRo * 0.8, 0.0) / 12.0); // the print darkens next to the roll
  else {
    light = 0.38 + 0.72 * max(dot(n, L), 0.0);
    spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 24.0) * 0.22;
  }
  gl_FragColor = vec4(col * light + spec, 1.0);
}`;

// a CSS colour as 0..1 rgb (the canvas normalizes any syntax to #rrggbb or rgba())
const nx = document.createElement("canvas").getContext("2d");
const rgb = (s) => {
  nx.fillStyle = "#000"; nx.fillStyle = s.trim() || "#000";
  const c = nx.fillStyle;
  return c[0] === "#" ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255) : c.match(/[\d.]+/g).slice(0, 3).map((v) => v / 255);
};
// a computed colour's alpha: rgba(r, g, b, a) or color(srgb r g b / a)
const alphaOf = (c) => { const m = c.match(/\/\s*([\d.]+)\s*\)$/) || c.match(/^rgba\([^)]*,\s*([\d.]+)\)$/); return m ? +m[1] : 1; };

export function initTicketRoll(tickets) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !tickets.length) return;
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true }); } catch { return; } // no WebGL: plain tickets
  renderer.setClearColor(0x000000, 0);
  const dpr = Math.min(2, devicePixelRatio);
  renderer.setPixelRatio(dpr);
  // orthographic: the roll stands out in front of the page but is drawn at the ticket's own size, so nothing
  // shifts or grows when the HTML ticket takes over
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -2000, 2000);
  camera.position.z = 1000;

  const items = [...tickets].map((el) => {
    const canvas = Object.assign(document.createElement("canvas"), { className: "tk-gl" });
    canvas.setAttribute("aria-hidden", "true");
    el.append(canvas);
    el.classList.add("rolled");
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide,
      uniforms: { uTex: { value: null }, uMask: { value: null }, uTk: { value: new THREE.Vector3() }, uInk: { value: new THREE.Vector3() }, uSize: { value: new THREE.Vector2() }, uY: { value: 0 }, uK: { value: 1 }, uR0: { value: R0 }, uOpen: { value: 0 } } });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 4, 360).translate(0.5, 0.5, 0), mat); // unit plane, 0..1
    return { el, canvas, ctx: canvas.getContext("2d"), mat, mesh, u: 0, from: 0, to: 0, t0: 0, w: 0, h: 0, ready: false };
  });

  // paint the ticket's artwork, laid out exactly as the live HTML ticket
  async function paint(it) {
    const paper = it.el.querySelector(".tk-paper");
    if (!paper.getBoundingClientRect().width) return false; // not shown (poster view)
    const img = paper.querySelector(".tk-photo img");
    img.loading = "eager";
    await Promise.all([document.fonts.ready, img.decode().catch(() => {})]);
    // measured after the wait, in the same frame as every box below: a scroll meanwhile would shift them all against it
    const R = paper.getBoundingClientRect();
    if (!R.width) return false;
    // two textures, so the colours stay uniforms: the shape and photo, and a mask (r: ink cover, g: photo cover)
    const tex = (draw) => {
      const c = document.createElement("canvas"), g = c.getContext("2d");
      c.width = Math.round(R.width * dpr); c.height = Math.round(R.height * dpr);
      g.scale(dpr, dpr); draw(g);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.NoColorSpace; // raw sRGB in, raw out: exactly the CSS colours
      t.anisotropy = 4;
      return t;
    };
    const box = (el) => { const r = el.getBoundingClientRect(); return { x: r.left - R.left, y: r.top - R.top, w: r.width, h: r.height }; };
    const W = R.width, n = 0.024 * W; // --n: 2.4cqw
    const body = box(paper.querySelector(".tk-body")), stub = box(paper.querySelector(".tk-stub")), ph = box(paper.querySelector(".tk-photo"));
    const art = tex((g) => {
      g.fillRect(body.x, body.y, body.w, body.h);
      g.fillRect(stub.x, stub.y, stub.w, stub.h);
      if (img.naturalWidth) { // object-fit: cover, 3px corners
        const k = Math.max(ph.w / img.naturalWidth, ph.h / img.naturalHeight), sw = ph.w / k, sh = ph.h / k;
        g.save(); g.beginPath(); g.roundRect(ph.x, ph.y, ph.w, ph.h, 3); g.clip();
        g.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, ph.x, ph.y, ph.w, ph.h);
        g.restore();
      }
      g.globalCompositeOperation = "destination-out"; // the notches: half circles cut at the perforation's ends
      for (const [x, y] of [[0, stub.y], [W, stub.y]]) { g.beginPath(); g.arc(x, y, n, 0, Math.PI * 2); g.fill(); }
    });
    const mask = tex((g) => {
      g.fillRect(0, 0, W, R.height);
      g.fillStyle = "#0f0"; g.beginPath(); g.roundRect(ph.x, ph.y, ph.w, ph.h, 3); g.fill();
      g.fillStyle = g.strokeStyle = "#f00"; // ink, at each element's own alpha
      // the stub's perforation (3px dotted)
      g.globalAlpha = alphaOf(getComputedStyle(paper.querySelector(".tk-stub"), "::before").borderTopColor);
      g.lineWidth = 3; g.setLineDash([3, 3]);
      g.beginPath(); g.moveTo(0.028 * W, stub.y); g.lineTo(W - 0.028 * W, stub.y); g.stroke();
      g.setLineDash([]);
      // the stub's framed "Book Now"
      const b = paper.querySelector(".tk-stub b"), bb = box(b), bs = getComputedStyle(b), bw = parseFloat(bs.borderTopWidth) || 0;
      g.globalAlpha = alphaOf(bs.borderTopColor); g.lineWidth = bw;
      g.strokeRect(bb.x + bw / 2, bb.y + bw / 2, bb.w - bw, bb.h - bw);
      // every word where the browser laid it out, in its element's font
      const walk = document.createTreeWalker(paper, NodeFilter.SHOW_TEXT), range = document.createRange();
      for (let node; (node = walk.nextNode());) {
        const el = node.parentElement, cs = getComputedStyle(el);
        if (el.closest(".tk-photo")) continue; // (the paper itself is hidden while rolled: its words still lay out)
        g.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        g.globalAlpha = alphaOf(cs.color); g.textBaseline = "alphabetic";
        if ("letterSpacing" in g) g.letterSpacing = cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing;
        for (const m of node.data.matchAll(/\S+/g)) {
          range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
          const r = range.getBoundingClientRect(), y = r.top - R.top;
          if (!r.width) continue;
          const word = cs.textTransform === "uppercase" ? m[0].toUpperCase() : m[0];
          g.fillText(word, r.left - R.left, y + g.measureText(word).fontBoundingBoxAscent);
        }
      }
    });
    it.mat.uniforms.uTex.value?.dispose(); it.mat.uniforms.uMask.value?.dispose();
    it.mat.uniforms.uTex.value = art; it.mat.uniforms.uMask.value = mask;
    it.w = W; it.h = R.height;
    it.mat.uniforms.uSize.value.set(W, R.height);
    it.mat.uniforms.uK.value = (ROUT * ROUT - R0 * R0) / R.height; // full roll: ROUT
    it.canvas.width = Math.round((W + PAD * 2) * dpr); it.canvas.height = Math.round((R.height + PAD * 2) * dpr);
    it.ready = true;
    return true;
  }

  function draw(it) {
    if (!it.ready) return;
    const ease = it.u < 0.5 ? 4 * it.u ** 3 : 1 - (2 - 2 * it.u) ** 3 / 2; // gathers pace, then runs out gently
    const cs = getComputedStyle(it.el); // mid-fade on a Day/Nightlife switch
    it.mat.uniforms.uTk.value.fromArray(rgb(cs.getPropertyValue("--tk")));
    it.mat.uniforms.uInk.value.fromArray(rgb(cs.getPropertyValue("--ink")));
    const W = it.w + PAD * 2, H = it.h + PAD * 2;
    it.mat.uniforms.uOpen.value = it.u;
    // the core shrinks away over the last stretch, so the roll is gone (not a 2*R0 tube) when the HTML ticket takes over
    const r0 = R0 * (1 - THREE.MathUtils.smoothstep(it.u, 0.75, 1)), K = it.mat.uniforms.uK.value, h = it.h;
    // the roll's foot (edge + its radius) runs from the rolled-up tube to exactly the ticket's foot, never past it
    // (the roll is centred on the edge, so driving the edge itself let the roll hang below the ticket at the end).
    // Edge uY = h - d where the foot h - d + sqrt(r0² + dK) = h - e: d² - (2e + K)d + e² - r0² = 0
    const foot0 = ROUT + Math.sqrt(R0 * R0 + (h - ROUT) * K), e = (h - foot0) * (1 - ease), q = 2 * e + K;
    it.mat.uniforms.uY.value = h - (q + Math.sqrt(q * q - 4 * (e * e - r0 * r0))) / 2;
    it.mat.uniforms.uR0.value = r0;
    renderer.setSize(W, H, false);
    Object.assign(camera, { left: -W / 2, right: W / 2, top: H / 2, bottom: -H / 2 }); // 1:1 with CSS pixels
    camera.updateProjectionMatrix();
    it.mesh.position.set(-W / 2 + PAD, H / 2 - PAD, 0);
    scene.add(it.mesh);
    renderer.render(scene, camera);
    scene.remove(it.mesh);
    // a soft drop shadow under paper and roll, gone by the time the (shadowless) HTML ticket takes over
    const sh = 1 - THREE.MathUtils.smoothstep(it.u, 0.6, 1), g = it.ctx;
    g.clearRect(0, 0, it.canvas.width, it.canvas.height);
    g.save();
    Object.assign(g, { shadowColor: `rgba(0,0,0,${0.32 * sh})`, shadowBlur: 26 * dpr, shadowOffsetY: 14 * dpr });
    g.drawImage(renderer.domElement, 0, 0);
    g.restore();
  }

  let raf = 0, start = -1e9;
  function frame(now) {
    raf = 0;
    for (const it of items) {
      if (it.u === it.to || !it.ready) continue;
      const t = Math.min(1, Math.max(0, (now - it.t0) / MS));
      it.u = it.from + (it.to - it.from) * t;
      draw(it);
      if (it.u === 1) { it.el.classList.remove("rolled"); it.ctx.clearRect(0, 0, it.canvas.width, it.canvas.height); }
      else raf ||= requestAnimationFrame(frame);
    }
  }
  async function go(it, to) {
    if (to === 1 && !it.ready && !(await paint(it))) return;
    if (to === 0) { it.u = it.to = it.from = 0; it.el.classList.add("rolled"); draw(it); return; } // off screen: just roll it up
    // all tickets of a row unroll as one, at the same height at every moment: one that finished painting a moment
    // later joins the row's clock (the ease barely moves at first, so it doesn't visibly jump)
    const now = performance.now();
    if (now - start > SYNC) start = now;
    it.from = it.u; it.to = 1; it.t0 = start;
    raf ||= requestAnimationFrame(frame);
  }

  // unroll as soon as the ticket enters the screen, once: after that it stays open
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    const it = items.find((x) => x.el === e.target);
    io.unobserve(it.el); near.unobserve(it.el);
    go(it, 1);
  }));
  // show the rolled-up tube as soon as a ticket is near (painted ahead of time)
  const near = new IntersectionObserver((es) => es.forEach(async (e) => {
    const it = items.find((x) => x.el === e.target);
    if (e.isIntersecting && !it.ready && it.to === 0 && (await paint(it))) draw(it);
  }), { rootMargin: "50% 0px" });
  for (const it of items) { io.observe(it.el); near.observe(it.el); }
  // a new layout (resize, fonts) needs a new painting
  let rt = 0;
  addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => items.forEach(async (it) => {
    if (!it.ready || it.u === 1) { it.ready = false; return; }
    it.ready = false; if (await paint(it)) draw(it);
  }), 200); });
  // Day/Nightlife: the colours fade in CSS (--tk/--ink, .9s); redraw the paper that is still rolled while they do
  let rc = 0;
  const ev = items[0]?.el.closest(".events");
  if (ev) new MutationObserver(() => {
    const end = performance.now() + 1000;
    cancelAnimationFrame(rc);
    const tick = (now) => {
      for (const it of items) if (it.ready && it.u === it.to && it.el.classList.contains("rolled")) draw(it); // (unrolling ones draw anyway)
      if (now < end) rc = requestAnimationFrame(tick);
    };
    rc = requestAnimationFrame(tick);
  }).observe(ev, { attributes: true, attributeFilter: ["data-mode"] });
}
