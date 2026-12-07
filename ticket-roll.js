// Event tickets unroll like paper (after a three.js "rolled plane" sketch): each ticket's artwork is painted from
// its live DOM into a canvas, mapped on a finely divided plane whose vertex shader winds everything past a moving
// edge onto a spiral roll (an Archimedean spiral, so the roll thins as the paper comes off it). The roll's outside
// is the paper's plain back; the paper is lit, with a soft shade where it meets the roll. One WebGL renderer draws
// every ticket in turn and each frame is copied into the ticket's own 2D canvas (so CSS transforms/filters on the
// cards still apply). While rolled or rolling, the HTML ticket is hidden under its canvas; once fully open the HTML
// ticket is back (its hover tear and clicks work), and the canvas is cleared.
import * as THREE from "three";

const PAD = 80; // canvas margin around the ticket, for the roll standing out in front
const R0 = 14, ROUT = 46; // the roll's core and full radius, px
const MS = 1800, STAGGER = 180;

const VERT = `
uniform vec2 uSize; uniform float uY, uK, uR0;
varying vec2 vUv; varying vec3 vN; varying float vS;
void main() {
  vUv = uv;
  float x = uv.x * uSize.x, t = (1.0 - uv.y) * uSize.y; // t: down the paper from its top
  float rOut = sqrt(uR0 * uR0 + (uSize.y - uY) * uK);
  float s = t - uY; // past the edge: wound on the roll
  vec3 p = vec3(x, -t, 0.0), n = vec3(0.0, 0.0, 1.0);
  if (s > 0.0) {
    float r = sqrt(max(uR0 * uR0, uR0 * uR0 + (uSize.y - uY - s) * uK));
    float th = 2.0 * (rOut - r) / uK; // exact angle along an Archimedean spiral (ds = r dth)
    // around the axis at the edge, BEHIND the paper (a scroll unrolling down a wall): everything unrolled stays in
    // full view, and the roll shows below the edge as the print curling away, its upper half hidden by the paper
    p = vec3(x, -uY - r * sin(th), -(rOut - r * cos(th)));
    n = vec3(0.0, -sin(th), cos(th)); // the printed side faces out, away from the axis
  }
  vN = n; vS = s;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const FRAG = `
uniform sampler2D uTex; uniform float uOpen;
varying vec2 vUv; varying vec3 vN; varying float vS;
void main() {
  vec4 tex = texture2D(uTex, vUv);
  if (tex.a < 0.5) discard; // the notches
  vec3 n = normalize(gl_FrontFacing ? vN : -vN), L = normalize(vec3(-0.2, 0.6, 1.0));
  vec3 base = gl_FrontFacing ? tex.rgb : vec3(0.95, 0.93, 0.89); // printed face, or plain paper back
  float light;
  if (vS <= 0.0) light = 1.0 - 0.3 * exp(vS / 16.0) * (1.0 - uOpen); // flat: true colour, shaded where it meets the roll
  else light = 0.3 + 0.8 * max(dot(n, L), 0.0);
  float spec = vS > 0.0 ? pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 18.0) * 0.3 : 0.0;
  gl_FragColor = vec4(base * light + spec, 1.0);
}`;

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

  const items = [...tickets].map((el, i) => {
    const canvas = Object.assign(document.createElement("canvas"), { className: "tk-gl" });
    canvas.setAttribute("aria-hidden", "true");
    el.append(canvas);
    el.classList.add("rolled");
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide,
      uniforms: { uTex: { value: null }, uSize: { value: new THREE.Vector2() }, uY: { value: 0 }, uK: { value: 1 }, uR0: { value: R0 }, uOpen: { value: 0 } } });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 4, 360).translate(0.5, 0.5, 0), mat); // unit plane, 0..1
    return { el, canvas, ctx: canvas.getContext("2d"), mat, mesh, i, u: 0, from: 0, to: 0, t0: 0, w: 0, h: 0, ready: false };
  });

  // paint the ticket's artwork, laid out exactly as the live HTML ticket
  async function paint(it) {
    const paper = it.el.querySelector(".tk-paper"), R = paper.getBoundingClientRect();
    if (!R.width) return false; // not shown (poster view)
    const img = paper.querySelector(".tk-photo img");
    img.loading = "eager";
    await Promise.all([document.fonts.ready, img.decode().catch(() => {})]);
    const c = document.createElement("canvas"), g = c.getContext("2d");
    c.width = Math.round(R.width * dpr); c.height = Math.round(R.height * dpr);
    g.scale(dpr, dpr);
    const box = (el) => { const r = el.getBoundingClientRect(); return { x: r.left - R.left, y: r.top - R.top, w: r.width, h: r.height }; };
    const tk = getComputedStyle(it.el).getPropertyValue("--tk").trim() || "#e8424f", W = R.width, n = 0.024 * W; // --n: 2.4cqw
    const body = box(paper.querySelector(".tk-body")), stub = box(paper.querySelector(".tk-stub"));
    g.fillStyle = tk;
    g.fillRect(body.x, body.y, body.w, body.h);
    g.fillRect(stub.x, stub.y, stub.w, stub.h);
    // the stub's perforation (3px dotted)
    g.strokeStyle = "rgba(0,0,0,.45)"; g.lineWidth = 3; g.setLineDash([3, 3]);
    g.beginPath(); g.moveTo(0.028 * W, stub.y); g.lineTo(W - 0.028 * W, stub.y); g.stroke();
    g.setLineDash([]);
    // photo, object-fit: cover, 3px corners
    const ph = box(paper.querySelector(".tk-photo"));
    if (img.naturalWidth) {
      const k = Math.max(ph.w / img.naturalWidth, ph.h / img.naturalHeight), sw = ph.w / k, sh = ph.h / k;
      g.save(); g.beginPath(); g.roundRect(ph.x, ph.y, ph.w, ph.h, 3); g.clip();
      g.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, ph.x, ph.y, ph.w, ph.h);
      g.restore();
    }
    // the stub's framed "Book Now"
    const b = paper.querySelector(".tk-stub b"), bb = box(b), bw = parseFloat(getComputedStyle(b).borderTopWidth) || 0;
    g.strokeStyle = getComputedStyle(b).borderTopColor; g.lineWidth = bw;
    g.strokeRect(bb.x + bw / 2, bb.y + bw / 2, bb.w - bw, bb.h - bw);
    // every word where the browser laid it out, in its element's font and colour
    const walk = document.createTreeWalker(paper, NodeFilter.SHOW_TEXT), range = document.createRange();
    for (let node; (node = walk.nextNode());) {
      const el = node.parentElement, cs = getComputedStyle(el);
      if (el.closest(".tk-photo")) continue; // (the paper itself is hidden while rolled: its words still lay out)
      g.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      g.fillStyle = cs.color; g.textBaseline = "alphabetic";
      if ("letterSpacing" in g) g.letterSpacing = cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing;
      for (const m of node.data.matchAll(/\S+/g)) {
        range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
        const r = range.getBoundingClientRect(), y = r.top - R.top;
        if (!r.width) continue;
        const word = cs.textTransform === "uppercase" ? m[0].toUpperCase() : m[0];
        g.fillText(word, r.left - R.left, y + g.measureText(word).fontBoundingBoxAscent);
      }
    }
    // the notches: half circles cut at the perforation's ends
    g.globalCompositeOperation = "destination-out";
    for (const [x, y] of [[0, stub.y], [W, stub.y]]) {
      g.beginPath(); g.arc(x, y, n, 0, Math.PI * 2); g.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.NoColorSpace; // raw sRGB in, raw out: exactly the CSS colours
    tex.anisotropy = 4;
    it.mat.uniforms.uTex.value?.dispose();
    it.mat.uniforms.uTex.value = tex;
    it.w = W; it.h = R.height;
    it.mat.uniforms.uSize.value.set(W, R.height);
    it.mat.uniforms.uK.value = (ROUT * ROUT - R0 * R0) / R.height; // full roll: ROUT
    it.canvas.width = Math.round((W + PAD * 2) * dpr); it.canvas.height = Math.round((R.height + PAD * 2) * dpr);
    it.ready = true;
    return true;
  }

  function draw(it) {
    if (!it.ready) return;
    const ease = it.u < 0.5 ? 2 * it.u * it.u : 1 - (2 - 2 * it.u) ** 2 / 2;
    const W = it.w + PAD * 2, H = it.h + PAD * 2;
    it.mat.uniforms.uY.value = ROUT + ease * (it.h - ROUT); // starts a roll's radius down: the full roll sits just inside the ticket's top
    it.mat.uniforms.uOpen.value = it.u;
    // the core shrinks away over the last stretch, so the roll is gone (not a 2*R0 tube) when the HTML ticket takes over
    it.mat.uniforms.uR0.value = R0 * (1 - THREE.MathUtils.smoothstep(it.u, 0.75, 1));
    renderer.setSize(W, H, false);
    Object.assign(camera, { left: -W / 2, right: W / 2, top: H / 2, bottom: -H / 2 }); // 1:1 with CSS pixels
    camera.updateProjectionMatrix();
    it.mesh.position.set(-W / 2 + PAD, H / 2 - PAD, 0);
    scene.add(it.mesh);
    renderer.render(scene, camera);
    scene.remove(it.mesh);
    it.ctx.clearRect(0, 0, it.canvas.width, it.canvas.height);
    it.ctx.drawImage(renderer.domElement, 0, 0);
  }

  let raf = 0;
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
    it.from = it.u; it.to = 1; it.t0 = performance.now() + it.i * STAGGER;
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
}
