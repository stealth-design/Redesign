// The hero badge's "SV" monogram as polished silver in 3D. assets/sv-logo.glb was made from the flat badge image:
// its letters traced to vector (potrace), extruded with a rounded bevel and exported in Blender (Draco, ~140 KB).
// It sways gently so light runs over the bevels; the flat image stays in place until the model is ready, and is
// kept if WebGL or the model fails. The badge's own wrapper (.hero-badge) still does the reveal and the pinning.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

// where the mark sat in the flat 474x402 image: 70% of its width, centred a touch below the middle
const IMG_W = 474, IMG_H = 402, MARK_SHARE = (406 - 73) / IMG_W, DROP = ((75 + 337) / 2 - IMG_H / 2) / IMG_H;
const FOV = 18;

export function initSvLogo(badge) {
  const img = badge.querySelector("img");
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true }); }
  catch { return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); // tiny canvas: full sharpness is cheap
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.02).texture;
  // a moving glint: a small bright light circling in front, so the silver flashes as it turns
  const glint = new THREE.PointLight(0xffffff, 6, 0, 1.6);
  // a soft key from the front, just above: lights the flat faces silver
  const front = new THREE.DirectionalLight(0xffffff, 2.4); front.position.set(0.3, 0.8, 2);
  scene.add(glint, front, new THREE.AmbientLight(0xffffff, 0.2));
  const camera = new THREE.PerspectiveCamera(FOV, IMG_W / IMG_H, 0.1, 50);
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const draco = new DRACOLoader().setDecoderPath("https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/");
  new GLTFLoader().setDRACOLoader(draco).load("assets/sv-logo.glb", (gltf) => {
    const mark = gltf.scene;
    mark.traverse((o) => {
      if (!o.isMesh) return;
      // a little rough, so the flat letter faces pick up the soft room light instead of mirroring the dark in front
      o.material = new THREE.MeshPhysicalMaterial({ color: 0xf2f3f6, metalness: 1, roughness: 0.3,
        clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 2.2 });
    });
    const size = new THREE.Box3().setFromObject(mark).getSize(new THREE.Vector3());
    // frame it like the flat image: the mark's width is MARK_SHARE of the view's width, nudged down by DROP
    const viewW = size.x / MARK_SHARE, viewH = viewW * IMG_H / IMG_W;
    const dist = viewH / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    camera.position.set(0, viewH * DROP, dist); camera.lookAt(0, viewH * DROP, 0);
    const pivot = new THREE.Group(); pivot.add(mark); scene.add(pivot);

    img.replaceWith(canvas);
    const resize = () => {
      const w = canvas.clientWidth || badge.clientWidth;
      if (w && canvas.width !== Math.round(w * renderer.getPixelRatio())) renderer.setSize(w, w * IMG_H / IMG_W, false);
    };
    const t0 = performance.now();
    renderer.setAnimationLoop((now) => {
      resize();
      const t = reduceMotion ? 1.2 : (now - t0) / 1000;
      // every 3s a full flip round the vertical axis (eased, 0.9s), over a slight sway
      const k = Math.min(1, (t % 3) / 0.9), flip = Math.floor(t / 3) + (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
      pivot.rotation.y = reduceMotion ? -0.25 : flip * Math.PI * 2 + Math.sin(t * 0.55) * 0.2;
      pivot.rotation.x = reduceMotion ? 0.06 : Math.sin(t * 0.37 + 1) * 0.08;
      glint.position.set(Math.cos(t * 0.8) * 1.6, 0.8 + Math.sin(t * 1.1) * 0.5, 1.4);
      renderer.render(scene, camera);
    });
  }, undefined, (e) => console.error("SV logo model failed to load:", e));
}
