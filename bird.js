// Hummingbird that hovers in the hero and follows the cursor.
// Blends the model's hover and forward-flight loops by speed, faces where it flies, tilts as it climbs or dives.
// It glows (a bloom that follows its silhouette) and its flapping wings shed crisp dust particles.
//
// Performance: the bird renders into a small canvas that travels with it, so the glow filter
// only ever blurs a small area. The dust is a separate plain 2D canvas, so the glow never blurs it.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";

// the model's meshes are Draco-compressed; the decoder comes from the same three.js release on the CDN
const draco = new DRACOLoader().setDecoderPath("https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/");

const MODEL = "bird/Hummingbird_v14.glb";
const BIRD_PX = 150;        // bird length in px on a 1600px-wide hero
const BOX = 2.6;            // bird canvas size, in bird lengths (room for wings, tilt and turning)
// Depth in the room: the bird shrinks toward the room's vanishing point (the far windows, just below centre)
// and grows toward the screen edges and bottom, which read as close to the viewer.
const VANISH = [0, -0.05];  // vanishing point, as a share of hero width/height from the centre
const FAR = 0.5;            // bird size at the vanishing point (x BIRD_PX)
const NEAR = 1.3;           // bird size at the edges / foreground
const FOLLOW_OFFSET = 70;   // hovers this far (px at 1600 wide) above the cursor, so it doesn't sit under it
const STIFFNESS = 7;        // spring pull toward the target (per s^2)
const DAMPING = 4.2;        // spring damping (per s)
const IDLE_AFTER = 2.5;     // seconds without pointer movement before it drifts back home
const DUST_MAX = 2000;      // particle pool size: must cover dustRate x 2.5 (fast flight) x 1.6 s max life
const PERCH = [0.30, -0.38]; // where it sits, as a share of hero width/height from the centre (bottom right)
const INTRO_IN = 1.6;        // reveal: seconds to fly in from off-screen left to the top centre (over the logo)
const INTRO_SWING = 3.4;     // reveal: seconds sweeping across the logo's width while it blooms out, before gliding to the perch

// Everything about the glow, in one place. Open the page with ?debug to tune these live and copy the result here.
const GLOW = {
  innerBlur: 27, innerColor: "#ffbeeb", innerOpacity: 0.55, // bloom hugging the silhouette
  outerBlur: 64, outerColor: "#de3ba2", outerOpacity: 0.48, // wide soft spill
  lift: 0.16, liftColor: "#ffb8e0", // even self-illumination added to the bird (0 = model's own colours)
  emissive: 1.7,                    // multiplier on the model's own "dust and stars" emissive
  exposure: 1.35,                   // overall brightness of the bird
  dustSize: 1.6,                    // px
  dustRate: 450,                    // particles per second while hovering (more when flying fast)
  dustColor: "#ffe4f6",
};

const rgba = (hex, a) => `rgba(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)}, ${a})`;

// logo: element the bird reveals as it sweeps over it. --rl/--rr (0..1 across the logo) are the left/right edges
// of the stretch the bird has actually flown over; a CSS mask shows only that stretch, so reveal and flight stay in sync.
// For a second bird (no logo): perch, where it sits; from, -1 enters from the left, 1 from the right; follow, its
// offset from the cursor in px at 1600 wide (x right, y up); stiffness, a lower value trails further behind;
// mirror, multiplies the cursor's position about the hero centre: [-1, 1] flies the mirror image of the cursor
// left-right (cursor goes right, bird goes left), [-1, -1] reverses both directions; orbit, [x, y, rx, ry] as shares of
// the hero from its centre (y up): instead of sweeping a logo, its intro flies in at that height and loops an oval there;
// scrollTo, { spots: [{ el, at: [x, y] }, ...] }: once the page scrolls it leaves the hero, flies down and sits on
// the first spot, then hops from spot to spot in a loop while it's there; a spot is x (share of el's width) and
// y (em from el's box's middle, + down); feet: true puts its feet (not its middle) on the spot; face: 1 / -1 sits
// facing right / left. With rooftop: { section, tour: [spots] }, once that section's top is a third
// of the way up the screen it flies the tour's spots in turn and sits on the last one. With events: { section, spot() },
// likewise once that section is reached it sits on the spot spot() returns each frame, flying over when it changes. Its canvases are then fixed to
// the screen, since the hero clips.
export function initBird({ hero, canvas, reduceMotion, logo, perch: perchAt = PERCH, from = -1,
  follow = [0, FOLLOW_OFFSET], stiffness = STIFFNESS, mirror = [1, 1], orbit, scrollTo }) {
  let rl = null, rr = null; // null until the bird first reaches the logo
  const showSpan = () => { logo?.style.setProperty("--rl", rl); logo?.style.setProperty("--rr", rr);
    if (logo && rl <= -0.2 && rr >= 1.2) hero.classList.add("logo-revealed"); }; // top logo fully shown: CSS reveals the bottom badge
  const revealAll = () => { rl = -0.2; rr = 1.2; showSpan(); };
  logo?.style.setProperty("--rl", -1); logo?.style.setProperty("--rr", -1); // fully hidden until then (a span at 0.5 leaves a sliver)
  if (reduceMotion) revealAll();
  // The logo's box in bird space (px from the hero centre, y up).
  const logoBox = () => {
    const h = hero.getBoundingClientRect(), r = logo.getBoundingClientRect();
    return { x0: r.left - h.left - W / 2, x1: r.right - h.left - W / 2, y: H / 2 - (r.top + r.height / 2 - h.top) };
  };
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  // Applies GLOW to the canvas filter, shader and renderer; called at start and by the debugger on every change.
  const liftUniform = { value: new THREE.Color() };
  const glowMaterials = [];
  let pinned = false; // debugger: hold the bird still at its home spot
  const applyGlow = () => {
    canvas.style.filter = `drop-shadow(0 0 ${GLOW.innerBlur}px ${rgba(GLOW.innerColor, GLOW.innerOpacity)}) `
      + `drop-shadow(0 0 ${GLOW.outerBlur}px ${rgba(GLOW.outerColor, GLOW.outerOpacity)})`;
    liftUniform.value.setHex(parseInt(GLOW.liftColor.slice(1), 16), THREE.LinearSRGBColorSpace).multiplyScalar(GLOW.lift);
    for (const m of glowMaterials) m.emissiveIntensity = m.userData.baseEmissive * GLOW.emissive;
    renderer.toneMappingExposure = GLOW.exposure;
  };
  applyGlow();

  const scene = new THREE.Scene();
  // Soft white-pink light all round, a strong warm-white key from above, and a cool rim from the windows.
  scene.add(new THREE.HemisphereLight(0xfff0f8, 0x40304a, 2.2));
  const key = new THREE.DirectionalLight(0xffeef4, 3.0); key.position.set(-3, 4, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0xa8c8ff, 1.6); rim.position.set(4, 1, -3); scene.add(rim);

  // Orthographic camera in CSS px centred on the bird; the canvas itself is moved to where the bird is.
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -2000, 2000);
  camera.position.z = 1000;

  const rig = new THREE.Group();      // bob + tilt in the screen plane
  const yawGroup = new THREE.Group(); // which way it faces
  rig.add(yawGroup);
  scene.add(rig);

  // Dust canvas: full hero, plain 2D, no filter, so the particles stay crisp.
  const dustCanvas = document.createElement("canvas");
  dustCanvas.className = "hero-bird-dust";
  if (scrollTo) { // outside the hero's clip, and over the section seams (z-index 5), under the top bar (1000)
    canvas.style.position = dustCanvas.style.position = "fixed";
    canvas.style.zIndex = dustCanvas.style.zIndex = 6;
  }
  canvas.after(dustCanvas);
  // Below the hero (Join Us, rooftop, events): a black, blurred copy of the bird offset down-right (light from the
  // top left), cast on the section; none in the hero
  let shadow = null, sctx = null, shadowOn = 0;
  if (scrollTo) {
    shadow = document.createElement("canvas");
    Object.assign(shadow.style, { position: "fixed", left: 0, top: 0, zIndex: 6, pointerEvents: "none", opacity: 0, willChange: "transform" });
    canvas.before(shadow); // same z-index, earlier in the page: under the bird
    sctx = shadow.getContext("2d");
  }
  const dctx = dustCanvas.getContext("2d");
  const dX = new Float32Array(DUST_MAX), dY = new Float32Array(DUST_MAX);
  const dVX = new Float32Array(DUST_MAX), dVY = new Float32Array(DUST_MAX);
  const dAge = new Float32Array(DUST_MAX), dLife = new Float32Array(DUST_MAX);
  let dustNext = 0, dustAcc = 0;

  let W = 1, H = 1, scale = 1, box = 1;
  const dpr = Math.min(devicePixelRatio, 2);
  const size = () => {
    W = hero.clientWidth; H = hero.clientHeight; scale = W / 1600;
    box = Math.ceil(BIRD_PX * scale * BOX * NEAR); // big enough for the bird at its nearest
    renderer.setSize(box, box);
    Object.assign(camera, { left: -box / 2, right: box / 2, top: box / 2, bottom: -box / 2 });
    camera.updateProjectionMatrix();
    // fixed (scrollTo): the canvas covers the window, not the hero (shorter than the window once its height is capped)
    const dh = scrollTo ? innerHeight : H;
    dustCanvas.width = W * dpr; dustCanvas.height = dh * dpr;
    dustCanvas.style.width = W + "px"; dustCanvas.style.height = dh + "px";
    if (shadow) { shadow.width = shadow.height = renderer.domElement.width; shadow.style.width = shadow.style.height = box + "px"; }
  };
  addEventListener("resize", size);
  size();

  // Positions are in px from the hero centre, y up.
  const perch = () => new THREE.Vector2(W * perchAt[0], H * perchAt[1]);
  const entry = () => new THREE.Vector2(from * W * 0.65, orbit ? H * orbit[1] : H * 0.22); // off-screen, left or right
  const perchYaw = perchAt[0] > 0 ? Math.PI + 0.35 : -0.35; // perched, it looks into the page
  const pos = entry(), vel = new THREE.Vector2(), target = pos.clone();
  let pointer = null, lastMove = -Infinity, yaw = -0.35, mixer, hover, fly, sit;
  // intro -> return (glide to the perch) -> perched -> free (follows the cursor) -> return ...
  let mode = reduceMotion ? "perched" : "intro", introStart = 0, perchedAt = 0, sitWeight = reduceMotion ? 1 : 0;
  let depthScale = NEAR; // current size from depth; starts near, since it enters from the foreground
  // Size for a position: FAR at the vanishing point, easing to NEAR toward the edges.
  const depthAt = (p) => {
    const d = Math.hypot((p.x - W * VANISH[0]) / (W / 2), (p.y - H * VANISH[1]) / (H / 2));
    return THREE.MathUtils.lerp(FAR, NEAR, THREE.MathUtils.smoothstep(d, 0.1, 1.0));
  };
  let sat = false, satAt = 0, spotIdx = 0, hop = null; // scrollTo: sitting on a spot, since when, which, hopping
  const DWELL = 2.5, HOP = 1.4; // s sitting on each spot, s for the hop to the next
  // a spot in viewport px: x a share of el's width; y em from its middle (- up), or with share: true a share of its height
  const spotOf = ({ el, at, share }) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width * at[0], y: share ? r.top + r.height * at[1] : r.top + r.height / 2 + at[1] * parseFloat(getComputedStyle(el).fontSize) };
  };
  const spotAt = (i) => spotOf(scrollTo.spots[i]);
  let sitFace = 0; // a spot's face: 1 sits facing right, -1 left, 0 as it arrived
  let stage = "invite", tourIdx = 0; // scrollTo: which section it's in, and how far along the rooftop tour
  let anchorPrev = null, anchorElPrev = null; // scrollTo: the current text's page position last frame (pinned stages, see below)
  let simTime = 0; // sum of the (capped) frame steps: the reveal follows this, so slow devices play it fully, not skip it
  if (reduceMotion) pos.copy(perch());
  const wingBones = [], tmp = new THREE.Vector3();

  hero.addEventListener("pointermove", (e) => {
    const r = hero.getBoundingClientRect();
    pointer = new THREE.Vector2(e.clientX - r.left - W / 2, H / 2 - (e.clientY - r.top));
    lastMove = performance.now() / 1000;
  });
  hero.addEventListener("pointerleave", () => { pointer = null; });

  new GLTFLoader().setDRACOLoader(draco).load(MODEL, (gltf) => {
    const model = gltf.scene;
    // Centre the model and normalise it to 1 unit long, so BIRD_PX sets its on-screen size.
    const b = new THREE.Box3().setFromObject(model);
    const s = 1 / b.getSize(new THREE.Vector3()).x;
    model.scale.setScalar(s);
    model.position.copy(b.getCenter(new THREE.Vector3()).multiplyScalar(-s));
    yawGroup.add(model);

    // Pale, lit-from-within look: keep the model's "dust and stars" emissive and add an even pale-pink
    // self-illumination on top, which washes the purple texture toward pink-white.
    model.traverse((o) => {
      const m = o.material;
      if (!m?.emissiveMap) return;
      m.userData.baseEmissive = m.emissiveIntensity;
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uLift = liftUniform;
        sh.fragmentShader = "uniform vec3 uLift;\n" + sh.fragmentShader.replace("#include <emissivemap_fragment>",
          "#include <emissivemap_fragment>\n totalEmissiveRadiance += uLift;");
      };
      m.needsUpdate = true;
      glowMaterials.push(m);
    });
    applyGlow();
    // Wing bones to shed dust from: primaries plus the leading and trailing edges of each hand.
    model.traverse((o) => { if (/^(prim[12]|hand_?(leading|trailing))/i.test(o.name)) wingBones.push(o); });

    mixer = new THREE.AnimationMixer(model);
    const clip = (name) => gltf.animations.find((c) => c.name.includes(name));
    hover = mixer.clipAction(clip("Hover_Idle")).play();
    fly = mixer.clipAction(clip("Forward_Flight")).play();
    sit = mixer.clipAction(clip("Perched_Idle")).play();
    fly.setEffectiveWeight(0);
    sit.setEffectiveWeight(sitWeight);
    introStart = simTime;
    canvas.style.opacity = 1;
  }, undefined, (e) => { console.error("Hummingbird failed to load:", e); revealAll(); }); // no bird: just show the logo

  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
    simTime += dt;
    if (!mixer) return;

    const now = performance.now() / 1000;
    // fixed canvases are placed on the screen, so they need the hero's offset; the bird's maths stays in hero space
    const heroTop = scrollTo ? hero.getBoundingClientRect().top : 0;
    if (scrollTo && mode !== "intro") {
      if (-heroTop > 40) {
        // Scrolled: fly down to the text and hop between its spots, sitting a while on each. While the current spot
        // is still low off-screen the bird is held low on the screen, hovering as the hero scrolls away under it;
        // once it's reachable the target is fixed to the text (in hero space it no longer moves), so a sitting
        // bird scrolls with the page.
        const spot = spotAt(spotIdx), low = innerHeight * 0.72, held = spot.y > low;
        const toHero = (x, y) => target.set(x - W / 2, H / 2 - (y - heroTop)); // viewport px -> hero space
        if (mode !== "scroll") { mode = "scroll"; sat = false; hop = null; stage = "invite"; }
        const roof = scrollTo.rooftop, evs = scrollTo.events, reached = (sec) => sec.getBoundingClientRect().top < innerHeight * 0.35;
        const next = evs && reached(evs.section) ? "events" : roof && reached(roof.section) ? "rooftop" : "invite";
        if (next !== stage) { stage = next; tourIdx = 0; sat = false; hop = null; }
        // Every stage's text is pinned to the screen at some point (the invite's stage, the rooftop, the events) and
        // moved by script, not by the page, so in hero space (which scrolls) its spots slide with every scroll step,
        // a fast scroll flinging them far in one frame. Carry the bird by its text's own motion, so the spring only
        // does the flying and the bird never trails off the screen and back (not across a change of text: no jump).
        const anchorEl = stage === "invite" ? scrollTo.spots[0].el : stage === "events" ? evs.spot().el : roof.tour[tourIdx].el;
        const anchor = anchorEl.getBoundingClientRect().top - heroTop;
        if (anchorEl === anchorElPrev && anchorPrev !== null) pos.y -= anchor - anchorPrev;
        anchorPrev = anchor; anchorElPrev = anchorEl;
        if (stage === "events") {
          // Events: sit on whatever spot evs.spot() names now (the active toggle); when that changes, fly over to it
          const sp = evs.spot(), p = spotOf(sp);
          toHero(p.x, p.y - (sp.feet ? BIRD_PX * scale * depthScale * 0.22 : 0));
          sitFace = sp.face || 0;
          const d = pos.distanceTo(target);
          if (!sat && d < 6 * scale && vel.length() < 40 * scale) sat = true; // landed
          else if (sat && d > 20 * scale) sat = false; // its spot moved away: take off
        } else if (stage === "rooftop") {
          // Rooftop: fly the tour's waypoints over the cards, then land on its last spot and stay. Each waypoint is
          // passed, not stopped at: the next one is taken once the bird is near, and the spring rounds the corners.
          const last = roof.tour.length - 1, sp = roof.tour[tourIdx], p = spotOf(sp);
          // feet: the spot is where its feet go, so the bird's centre sits that far above it
          toHero(p.x, p.y - (sp.feet ? BIRD_PX * scale * depthScale * 0.22 : 0));
          sitFace = tourIdx === last ? sp.face || 0 : 0;
          const d = pos.distanceTo(target);
          if (tourIdx < last) { if (d < 70 * scale) tourIdx++; }
          else if (!sat && d < 6 * scale && vel.length() < 40 * scale) sat = true; // landed
        } else if (held) {
          sat = false; hop = null;
          toHero(spot.x + Math.sin(t * 0.7) * W * 0.03, low + Math.sin(t * 1.3) * H * 0.015); // lazy drift while waiting
        } else if (hop) {
          const u = Math.min(1, (t - hop.start) / HOP), e = u * u * (3 - 2 * u), a = spotAt(hop.from), b = spotAt(hop.to);
          toHero(a.x + (b.x - a.x) * e, a.y + (b.y - a.y) * e - Math.sin(u * Math.PI) * H * 0.1); // an arc up and over
          if (u >= 1) { spotIdx = hop.to; hop = null; }
        } else {
          toHero(spot.x, spot.y);
          if (!sat && pos.distanceTo(target) < 6 * scale && vel.length() < 40 * scale) { sat = true; satAt = t; } // landed
          else if (sat && t - satAt > DWELL) { sat = false; hop = { from: spotIdx, to: (spotIdx + 1) % scrollTo.spots.length, start: t }; }
        }
      } else if (mode === "scroll") { mode = "return"; sat = false; hop = null; anchorPrev = null; } // back at the top: home to the perch
    }
    if (mode === "intro") {
      // Fly in from the left to the top centre, sweep the logo's width revealing it, then go to the perch.
      const k = simTime - introStart, L = logo ? logoBox() : { x0: 0, x1: 0, y: H * 0.3 };
      const centre = new THREE.Vector2((L.x0 + L.x1) / 2, L.y);
      if (k < INTRO_IN) {
        const e = 1 - (1 - k / INTRO_IN) ** 3; // ease out
        // the orbit starts at the oval's near end (the side it came in), so the hand-over has no jump
        const start = orbit ? new THREE.Vector2(W * (orbit[0] + from * orbit[2]), H * orbit[1]) : centre;
        target.copy(entry()).lerp(start, e);
      } else if (k < INTRO_IN + INTRO_SWING) {
        const u = (k - INTRO_IN) / INTRO_SWING;
        // Sweep the logo's full width: centre -> right end -> left end -> centre, dipping gently through each pass.
        const half = (L.x1 - L.x0) / 2 || W * 0.14;
        if (orbit) // one oval lap, away from the logo: from the near end, under, round and back
          target.set(W * (orbit[0] + from * orbit[2] * Math.cos(u * Math.PI * 2)), H * (orbit[1] - orbit[3] * Math.sin(u * Math.PI * 2)));
        else target.set(centre.x + Math.sin(u * Math.PI * 2) * half * 1.08, centre.y + Math.sin(u * Math.PI * 4) * H * 0.02); // past the ends: the spring lags
      } else mode = "return";
      // The revealed stretch is exactly where the bird itself (not its target: the spring lags) has flown over
      // the logo, starting from the moment it first reaches it on the way in.
      if (logo) {
        const f = (pos.x - L.x0) / (L.x1 - L.x0), over = f >= 0 && f <= 1 && Math.abs(pos.y - L.y) < H * 0.15;
        if (rl === null && over) rl = rr = f;
        if (rl !== null) { rl = Math.min(rl, Math.max(f, -0.2)); rr = Math.max(rr, Math.min(f, 1.2)); showSpan(); }
      }
    } else if (logo && (rl === null || rl > -0.2 || rr < 1.2)) {
      if (rl === null) rl = rr = 0.5; // never reached it (e.g. resized mid-intro): open from the centre
      // Intro over: open whatever the bird missed, smoothly.
      rl = Math.max(-0.2, rl - dt * 0.6); rr = Math.min(1.2, rr + dt * 0.6); showSpan();
    }
    if (mode === "free") {
      // Follow just above the cursor; once it rests or leaves, go back and sit.
      if (pinned || !pointer || now - lastMove > IDLE_AFTER) mode = "return";
      else target.set(pointer.x * mirror[0] + follow[0] * scale * depthScale, pointer.y * mirror[1] + follow[1] * scale * depthScale);
    } else if (mode === "perched") {
      target.copy(perch());
      if (!pinned && pointer && lastMove > perchedAt) mode = "free"; // cursor moved: take off
    }
    if (mode === "return") {
      target.copy(perch());
      if (pos.distanceTo(target) < 6 * scale && vel.length() < 40 * scale) { mode = "perched"; perchedAt = now; }
    }

    // Damped spring toward the target.
    vel.addScaledVector(target.clone().sub(pos), stiffness * dt).multiplyScalar(Math.exp(-DAMPING * dt));
    pos.addScaledVector(vel, dt);
    // Sitting: crossfade into the perched pose (and out again on take-off).
    sitWeight += ((mode === "perched" || sat ? 1 : 0) - sitWeight) * (1 - Math.exp(-3 * dt));
    // Depth: size follows where it is in the room, eased so it never pops.
    depthScale += (depthAt(pos) - depthScale) * (1 - Math.exp(-4 * dt));
    rig.scale.setScalar(BIRD_PX * scale * depthScale);
    const bob = Math.sin(t * 2.2) * 4 * scale * depthScale * (1 - sitWeight); // hover bob only while flying
    rig.position.y = bob;
    // Move the small canvas so its centre sits on the bird.
    const cx = W / 2 + pos.x - box / 2, cy = H / 2 - pos.y - box / 2 + heroTop;
    canvas.style.transform = `translate3d(${cx}px, ${cy}px, 0)`;

    // Face the direction of travel, turned a little toward the viewer (3/4 view).
    // Perched, it turns to look into the page.
    const vx = vel.x / scale, turn = 1 - Math.exp(-6 * dt);
    if (mode === "perched") yaw += (perchYaw - yaw) * turn * 0.5;
    else if (sat && sitFace) yaw += ((sitFace > 0 ? -0.35 : Math.PI + 0.35) - yaw) * turn * 0.5; // sits facing its spot's way
    else if (vx > 25) yaw += (-0.35 - yaw) * turn;
    else if (vx < -25) yaw += (Math.PI + 0.35 - yaw) * turn;
    yawGroup.rotation.y = yaw;
    // Nose up when climbing, down when diving, mirrored when facing left.
    const tilt = THREE.MathUtils.clamp(vel.y / scale / 900, -0.45, 0.45) * Math.cos(yaw);
    rig.rotation.z += (tilt - rig.rotation.z) * (1 - Math.exp(-8 * dt));

    // Blend hover -> forward flight with speed.
    const w = THREE.MathUtils.smoothstep(vel.length() / scale, 120, 520);
    hover.setEffectiveWeight((1 - w) * (1 - sitWeight));
    fly.setEffectiveWeight(w * (1 - sitWeight));
    sit.setEffectiveWeight(sitWeight);
    mixer.update(dt);
    renderer.render(scene, camera);

    if (shadow) {
      shadowOn += ((mode === "scroll" ? 1 : 0) - shadowOn) * (1 - Math.exp(-3 * dt));
      shadow.style.opacity = (shadowOn * (0.6 - 0.25 * (1 - sitWeight))).toFixed(3); // flying: higher up, fainter
      if (shadowOn > 0.01) {
        // copied in the same frame as the render, so the WebGL buffer is still there to read
        sctx.clearRect(0, 0, shadow.width, shadow.height);
        sctx.drawImage(renderer.domElement, 0, 0);
        const lift = 1 - sitWeight, off = (8 + 34 * lift) * scale * depthScale; // further off and softer the higher it is
        shadow.style.transform = `translate3d(${cx + off}px, ${cy + off * 1.3}px, 0)`;
        shadow.style.filter = `brightness(0) blur(${((3 + 9 * lift) * scale).toFixed(1)}px)`;
      }
    }

    // Shed dust from the flapping wings: more the faster it flies. Stored in hero px, y down.
    if (!reduceMotion && wingBones.length) {
      scene.updateMatrixWorld();
      dustAcc += GLOW.dustRate * (1 + w * 1.5) * (1 - sitWeight) * dt; // no flapping, no dust while sitting
      for (; dustAcc >= 1; dustAcc--) {
        const i = dustNext, bone = wingBones[(Math.random() * wingBones.length) | 0];
        dustNext = (dustNext + 1) % DUST_MAX;
        bone.getWorldPosition(tmp);
        dX[i] = W / 2 + pos.x + tmp.x + (Math.random() - 0.5) * 6 * scale;
        dY[i] = H / 2 - pos.y - tmp.y + (Math.random() - 0.5) * 6 * scale;
        // Left behind the bird a little, scattered, then drifting down.
        dVX[i] = -vel.x * 0.15 + (Math.random() - 0.5) * 60 * scale;
        dVY[i] = vel.y * 0.15 + (Math.random() - 0.5) * 60 * scale;
        dAge[i] = 0;
        dLife[i] = 0.7 + Math.random() * 0.9;
      }
    }
    dctx.setTransform(1, 0, 0, 1, 0, 0);
    dctx.clearRect(0, 0, dustCanvas.width, dustCanvas.height);
    dctx.setTransform(dpr, 0, 0, dpr, 0, heroTop * dpr);
    const drag = Math.exp(-1.8 * dt), r = GLOW.dustSize / 2;
    for (let i = 0; i < DUST_MAX; i++) {
      if (dAge[i] >= dLife[i]) continue;
      dAge[i] += dt;
      dVX[i] *= drag;
      dVY[i] = dVY[i] * drag + 25 * scale * dt;
      dX[i] += dVX[i] * dt;
      dY[i] += dVY[i] * dt;
      const k = dAge[i] / dLife[i];
      const a = Math.min(1, k * 8) * (1 - k) * (0.7 + 0.3 * Math.sin(dAge[i] * 25 + i)); // pop in, twinkle, fade
      dctx.fillStyle = rgba(GLOW.dustColor, a.toFixed(3));
      dctx.beginPath();
      dctx.arc(dX[i], dY[i], r, 0, 6.283);
      dctx.fill();
    }
  });

  // Glow debugger: open the page with ?debug. The panel library loads only then.
  if (logo && new URLSearchParams(location.search).has("debug")) { // one panel, on the first bird
    const defaults = { ...GLOW };
    import("https://cdn.jsdelivr.net/npm/lil-gui@0.19/+esm").then(({ default: GUI }) => {
      const gui = new GUI({ title: "Bird glow debugger" });
      const inner = gui.addFolder("Glow: inner (hugs the bird)");
      inner.add(GLOW, "innerBlur", 0, 40, 0.5).name("blur (px)");
      inner.addColor(GLOW, "innerColor").name("colour");
      inner.add(GLOW, "innerOpacity", 0, 1, 0.01).name("strength");
      const outer = gui.addFolder("Glow: outer (soft spill)");
      outer.add(GLOW, "outerBlur", 0, 120, 1).name("blur (px)");
      outer.addColor(GLOW, "outerColor").name("colour");
      outer.add(GLOW, "outerOpacity", 0, 1, 0.01).name("strength");
      const bird = gui.addFolder("Bird");
      bird.add(GLOW, "lift", 0, 1, 0.01).name("self-light");
      bird.addColor(GLOW, "liftColor").name("self-light colour");
      bird.add(GLOW, "emissive", 0, 4, 0.05).name("sparkle (emissive)");
      bird.add(GLOW, "exposure", 0.3, 3, 0.05).name("brightness");
      const dust = gui.addFolder("Wing particles");
      dust.add(GLOW, "dustSize", 0.5, 8, 0.1).name("size (px)");
      dust.add(GLOW, "dustRate", 0, 300, 1).name("per second");
      dust.addColor(GLOW, "dustColor").name("colour");
      gui.add({ hold: false }, "hold").name("hold bird still").onChange((v) => { pinned = v; });
      gui.add({
        copy() {
          const text = `const GLOW = ${JSON.stringify(GLOW, null, 2)};`;
          console.log(text);
          navigator.clipboard?.writeText(text).then(() => alert("Glow settings copied. Paste them over GLOW in bird.js."),
            () => alert("Couldn't copy: the settings are printed in the browser console."));
        },
      }, "copy").name("📋 copy settings");
      gui.add({ reset() { Object.assign(GLOW, defaults); gui.controllersRecursive().forEach((c) => c.updateDisplay()); applyGlow(); } }, "reset").name("reset");
      gui.onChange(applyGlow);
    });
  }
}
