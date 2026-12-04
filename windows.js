// Rooftop cards, "window" view: each card's photo seen through a 3D arched window on the section's white wall.
// assets/window.glb (from "Big Arched Window", prepared in Blender: Draco meshes, WebP textures, ~57 KB): the fixed
// "casing" with its arched fanlight and the whole transom ("glass_top" its glass), and "opening", the uncut glass,
// used only as the shape of the opening. Below the transom this file builds two casement sashes (rounded stiles and
// rails, glazing bars where the model had them, glass), hinged on the casing's inner edges; hovering a card swings
// them open into the room. Per card, in its own viewport of ONE canvas over the section (the page already runs many WebGL contexts):
//   1. the opening writes the stencil,
//   2. the photo, on a plane well behind the glass, draws only inside the stencil, so it is seen only through it,
//   3. the painted frame, lit, casting a soft shadow onto an invisible wall (ShadowMaterial) around the opening,
//   4. the glass again, faint, for reflections.
// The camera rises and falls a little with the scroll, so the frame shows its depth and the view shifts behind it.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const FOV = 24;          // degrees
const FILL = 0.94;       // the window's height as a share of the card's photo area
const BEHIND = 1.6;      // how far the view sits behind the glass, in window units (the window is 4.3 tall)
const LIFT = 0.9;        // how far the camera rises/falls with the scroll
const OPEN = 130;        // degrees the leaves swing open on hover: past square, folding out to the sides
const PAD = 0.5;         // extra width either side of each card's 3D view, as a share of the card, for the open leaves
const PAD_Y = 0.12;      // and above/below, as a share of its height, for their lower corners and the shadow
const MARGIN = 0.03;     // spare card width either side of the window, as a share of its height (room for the shadow)

// The sash opening, measured from the model (units: the window is 4.3 tall): inner faces of the casing at x = ±1.153,
// sill at y = -1.96, the transom's underside at y = 0.702. Glazing bars as in the model: uprights at x = ±0.611,
// rails at y = 0.0595, -0.6365, -1.2975. A sash is DEPTH thick, hinged on its room-side face.
const IN = 1.153, SILL = -1.96, HEAD = 0.702, DEPTH = 0.09, GAP = 0.003;
const BARS_X = [0.611], BARS_Y = [0.0595, -0.6365, -1.2975];

// One sash's frame and glazing bars as one geometry, for the left sash (local x from the hinge, 0, to the meeting
// stile, IN; local z from the room-side face, 0, back to -DEPTH); the right sash is its mirror (dir -1).
function sashGeometry(dir) {
  const W = IN - GAP, H = HEAD - SILL - GAP * 2, yc = (HEAD + SILL) / 2, parts = [];
  const add = (w, h, d, x, y) => { // rounded edges catch the light like moulded timber
    const g = new RoundedBoxGeometry(w, h, d, 3, Math.min(w, h, d) * 0.28);
    g.translate(dir * x, y, -DEPTH / 2); parts.push(g);
  };
  const stileH = 0.085, meet = 0.06, bottom = 0.11, top = 0.075, bar = 0.038, barD = DEPTH * 0.66;
  add(stileH, H, DEPTH, stileH / 2, yc);                         // hinge stile
  add(meet, H, DEPTH, W - meet / 2, yc);                          // meeting stile
  add(W, bottom, DEPTH, W / 2, SILL + GAP + bottom / 2);         // bottom rail
  add(W, top, DEPTH, W / 2, HEAD - GAP - top / 2);               // top rail
  const x0 = stileH, x1 = W - meet, y0 = SILL + GAP + bottom, y1 = HEAD - GAP - top;
  for (const bx of BARS_X) add(bar, y1 - y0, barD, IN - bx, (y0 + y1) / 2);        // upright glazing bars
  for (const by of BARS_Y) add(x1 - x0, bar, barD, (x0 + x1) / 2, by);             // horizontal glazing bars
  return { frame: mergeGeometries(parts), glass: { w: x1 - x0, h: y1 - y0, x: dir * (x0 + x1) / 2, y: (y0 + y1) / 2 } };
}
export function initWindows(section) {
  const figures = [...section.querySelectorAll(".exp-card figure")];
  const canvas = document.createElement("canvas");
  canvas.className = "win-gl";
  canvas.setAttribute("aria-hidden", "true");
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, stencil: true }); }
  catch { return; } // no WebGL: the switcher's window view just keeps the plain photos
  section.prepend(canvas);
  const small = () => innerWidth <= 760;
  renderer.setPixelRatio(Math.min(devicePixelRatio, small() ? 1.25 : 1.5)); // phones: fewer pixels, the frame is small
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setScissorTest(true);
  renderer.autoClear = false; // the cards' views overlap (PAD): colour is cleared once a frame, depth/stencil per card
  renderer.setClearColor(0x000000, 0);
  const env = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const draco = new DRACOLoader().setDecoderPath("https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/");
  new GLTFLoader().setDRACOLoader(draco).load("assets/window.glb", (gltf) => {
    const box = new THREE.Box3().setFromObject(gltf.scene), size = box.getSize(new THREE.Vector3());

    // shared materials
    const stencilMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, stencilWrite: true, stencilRef: 1,
      stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xe8f1f5, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.16,
      envMapIntensity: 1.6, depthWrite: false });
    const wallMat = new THREE.ShadowMaterial({ opacity: 0.22, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc });
    gltf.scene.getObjectByName("casing").material.envMapIntensity = 0.9;
    // the sashes: painted like the casing (its texture's white, #dadadb, and roughness, .48, sampled from the maps)
    const paint = new THREE.MeshStandardMaterial({ color: 0xdadadb, roughness: 0.48, envMapIntensity: 0.9 });
    const sashes = [1, -1].map((dir) => {
      const { frame, glass } = sashGeometry(dir);
      const pane = new THREE.PlaneGeometry(glass.w, glass.h); pane.translate(glass.x, glass.y, -DEPTH / 2);
      return { frame, pane };
    });

    const views = figures.map((fig) => {
      const scene = new THREE.Scene();
      scene.environment = env;
      const win = gltf.scene.clone(true); // geometry and materials are shared
      win.traverse((o) => {
        if (!o.isMesh) return;
        if (o.name === "opening") { o.material = stencilMat; o.renderOrder = 0; }
        else if (o.name.startsWith("glass")) { o.material = glassMat; o.renderOrder = 3; }
        else { o.castShadow = true; o.renderOrder = 2; }
      });
      // the two sashes, each pivoting on its hinge: the casing's inner edge, on the sash's room-side face
      const leaves = sashes.map(({ frame, pane }, i) => {
        const leaf = new THREE.Group();
        leaf.position.set(i === 0 ? -IN : IN, 0, DEPTH / 2);
        const f = new THREE.Mesh(frame, paint); f.castShadow = true; f.renderOrder = 2;
        const g = new THREE.Mesh(pane, glassMat); g.renderOrder = 3;
        leaf.add(f, g); win.add(leaf);
        return leaf;
      });
      // what counts as "on the window" for the hover: every part of it (the opening covers its glass)
      const hits = [];
      win.traverse((o) => { if (o.isMesh && !o.name.startsWith("glass")) hits.push(o); });
      // the wall the window sits in: invisible, it only shows the frame's shadow, and never over the opening
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), wallMat);
      wall.position.z = box.min.z; wall.receiveShadow = true; wall.renderOrder = 1;
      scene.add(win, wall);

      // the view outside: the card's own photo on a plane behind the glass, cover-fitted with room for the parallax
      const img = fig.querySelector("img");
      const tex = new THREE.TextureLoader().load(img.currentSrc || img.src, (t) => {
        const ia = t.image.width / t.image.height, needW = size.x * 1.7, needH = size.y * 1.5;
        let w = needW, h = w / ia; if (h < needH) { h = needH; w = h * ia; }
        photo.scale.set(w, h, 1);
      });
      tex.colorSpace = THREE.SRGBColorSpace;
      const photo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, depthWrite: false,
        stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc, toneMapped: false }));
      photo.position.z = -BEHIND; photo.renderOrder = 1;
      scene.add(photo);

      // light from the top left, in front, as through the room: soft shadow down and right on the wall
      scene.add(new THREE.HemisphereLight(0xffffff, 0xd8d2c8, 0.9));
      const key = new THREE.DirectionalLight(0xfff4e6, 2.2);
      key.position.set(-3, 4, 5); key.castShadow = true; // the bird's key light (bird.js), so both are lit and shadowed alike
      key.shadow.mapSize.setScalar(small() ? 512 : 1024); key.shadow.radius = 6; key.shadow.bias = -0.0005;
      Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 20 });
      scene.add(key);

      const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
      // it opens while the pointer is on the 3D window itself (tested in the loop), or the card has keyboard focus;
      // on touch screens while it is mid-screen
      const v = { fig, scene, camera, leaves, hits, open: 0, want: 0, focus: false };
      const card = fig.closest(".exp-card");
      card.addEventListener("focus", () => { v.focus = true; });
      card.addEventListener("blur", () => { v.focus = false; });
      return v;
    });
    let pointer = null; // the mouse, in client px
    addEventListener("pointermove", (e) => { pointer = e.pointerType === "touch" ? null : { x: e.clientX, y: e.clientY }; }, { passive: true });
    document.documentElement.addEventListener("pointerleave", () => { pointer = null; });
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    const touch = matchMedia("(hover: none)").matches;
    let last = performance.now();

    // the card's shape is the window's (+ shadow room): CSS sizes the cards from the screen width with it
    const ar = size.x / size.y * FILL + 2 * MARGIN;
    section.style.setProperty("--win-ar", ar.toFixed(4));
    section.style.setProperty("--win-inset", (MARGIN / ar).toFixed(4)); // the card's spare width each side, as a share of it: the caption lines up with the frame
    section.classList.add("win-ready");
    let visible = false;
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(section);
    const loop = (now = performance.now()) => {
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (!visible || section.dataset.view !== "window") return;
      const sr = section.getBoundingClientRect(), W = section.clientWidth, H = section.clientHeight;
      if (canvas.width !== Math.round(W * renderer.getPixelRatio()) || canvas.height !== Math.round(H * renderer.getPixelRatio())) renderer.setSize(W, H, false);
      renderer.setScissor(0, 0, W, H); renderer.setViewport(0, 0, W, H); renderer.clear();
      // the most open window last: its sashes swing out over its neighbours' views, so they must paint on top
      for (const v of [...views].sort((a, b) => a.open - b.open)) {
        const r = v.fig.getBoundingClientRect(), pad = r.width * PAD, padY = r.height * PAD_Y;
        // the view is bigger than the card (pad, padY), so open sashes and the shadow are never cut off; the camera
        // below widens to match, so the window keeps its place and size in the card
        const vw = r.width + 2 * pad, vh = r.height + 2 * padY;
        const x = r.left - sr.left - pad, y = H - (r.bottom - sr.top) - padY; // viewport origin is bottom-left
        renderer.setViewport(x, y, vw, vh); renderer.setScissor(x, y, vw, vh);
        const t = Math.tan(THREE.MathUtils.degToRad(FOV / 2)), aspect = r.width / r.height;
        const dist = Math.max(size.y / 2 / FILL / t, size.x / 2 / FILL / (t * aspect)) + box.max.z;
        // where the card is on screen: below the middle, you look down into it; above, up
        const k = reduceMotion ? 0 : THREE.MathUtils.clamp((r.top + r.height / 2 - innerHeight / 2) / innerHeight, -1, 1);
        // the leaves: eased toward open/shut, swinging into the room (toward the camera)
        if (touch) v.want = Math.abs(r.top + r.height / 2 - innerHeight / 2) < innerHeight * 0.2 ? 1 : 0;
        else {
          let on = false;
          if (pointer) { // is the pointer on the window, as drawn last frame (this view's camera, its padded viewport)
            ndc.set((pointer.x - (r.left - pad)) / vw * 2 - 1, -((pointer.y - (r.top - padY)) / vh) * 2 + 1);
            if (Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1) { ray.setFromCamera(ndc, v.camera); on = ray.intersectObjects(v.hits, false).length > 0; }
          }
          v.want = on || v.focus ? 1 : 0;
        }
        v.open = reduceMotion ? v.want : v.open + (v.want - v.open) * (1 - Math.exp(-5 * dt));
        const ang = THREE.MathUtils.degToRad(OPEN) * v.open * v.open * (3 - 2 * v.open);
        v.leaves[0].rotation.y = -ang; v.leaves[1].rotation.y = ang;
        v.leaves.forEach((l) => { l.position.z = DEPTH / 2 + 0.035 * v.open; }); // ease forward to clear the casing's face as they swing past it
        v.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(t * vh / r.height)); v.camera.aspect = vw / vh; v.camera.updateProjectionMatrix();
        v.camera.position.set(0, k * LIFT, dist); v.camera.lookAt(0, 0, 0);
        renderer.clear(false, true, true); // fresh depth and stencil for this card
        renderer.render(v.scene, v.camera);
      }
    };
    loop();
  }, undefined, (e) => console.error("Window model failed to load:", e));
}
