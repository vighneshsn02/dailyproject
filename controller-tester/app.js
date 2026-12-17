import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const container = document.getElementById("canvas-container");
const connDot = document.getElementById("conn-dot");
const connStatus = document.getElementById("conn-status");
const gamepadSelect = document.getElementById("gamepad-select");
const layoutSelect = document.getElementById("layout-select");
const rumbleBtn = document.getElementById("rumble-btn");
const resetCamBtn = document.getElementById("reset-cam-btn");
const orbitToggleBtn = document.getElementById("orbit-toggle-btn");
const deadzoneInput = document.getElementById("deadzone");
const dzVal = document.getElementById("dz-val");
const lsCanvas = document.getElementById("ls-canvas");
const rsCanvas = document.getElementById("rs-canvas");
const lsCoords = document.getElementById("ls-coords");
const rsCoords = document.getElementById("rs-coords");
const ltBar = document.getElementById("lt-bar");
const rtBar = document.getElementById("rt-bar");
const ltVal = document.getElementById("lt-val");
const rtVal = document.getElementById("rt-val");
const btnGrid = document.getElementById("btn-grid");
const deviceInfo = document.getElementById("device-info");

const LAYOUT_LABELS = {
  gp100: [
    "A", "B", "X", "Y",
    "LB", "RB", "LT", "RT",
    "SELECT", "START", "L3", "R3",
    "Up", "Down", "Left", "Right", "HOME",
  ],
  xbox: [
    "A", "B", "X", "Y",
    "LB", "RB", "LT", "RT",
    "View", "Menu", "L3", "R3",
    "Up", "Down", "Left", "Right", "Xbox",
  ],
  ps: [
    "✕", "○", "□", "△",
    "L1", "R1", "L2", "R2",
    "Share", "Opt", "L3", "R3",
    "Up", "Down", "Left", "Right", "PS",
  ],
};

let currentLayout = "gp100";
let selectedSlot = 0;
let deadzone = 0.05;
const simulatedButtons = new Set();

// --- Three.js Realistic Renderer & Studio Environment ---
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, container.clientWidth / container.clientHeight, 0.1, 100);
camera.position.set(0, 3.6, 4.3);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
renderer.setSize(container.clientWidth, container.clientHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.22;
container.appendChild(renderer.domElement);

const pmremGenerator = new THREE.PMREMGenerator(renderer);
scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.minDistance = 2.4;
controls.maxDistance = 9.5;
controls.autoRotate = false;
controls.autoRotateSpeed = 1.6;

// Studio Lighting
scene.add(new THREE.AmbientLight(0xb8c4d8, 0.45));

const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.2);
keyLight.position.set(3.5, 6.5, 4.5);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
keyLight.shadow.bias = -0.0005;
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0xef4444, 1.15);
rimLight.position.set(-5, 3, -4);
scene.add(rimLight);

const coolRim = new THREE.DirectionalLight(0x38bdf8, 0.85);
coolRim.position.set(5, 2.5, -4);
scene.add(coolRim);

// Studio floor & subtle grid
const floor = new THREE.Mesh(
  new THREE.CircleGeometry(6, 64),
  new THREE.MeshStandardMaterial({ color: 0x0b101b, roughness: 0.35, metalness: 0.65 })
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -1.25;
floor.receiveShadow = true;
scene.add(floor);

const grid = new THREE.GridHelper(12, 28, 0x2a1b24, 0x111a2b);
grid.position.y = -1.245;
scene.add(grid);

// --- Procedural Textures ---
function createMicroGripTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 3) {
    for (let x = 0; x < 128; x += 3) {
      ctx.fillStyle = (x + y) % 6 === 0 ? "#a8a8a8" : "#555555";
      ctx.beginPath();
      ctx.arc(x + 1.5, y + 1.5, 0.95, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 7);
  return tex;
}

function createButtonLabelTexture(symbol, bgHex, fgHex = "#ffffff", outlineOnly = false) {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 128, 128);
  ctx.font = "bold 66px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (outlineOnly) {
    ctx.strokeStyle = fgHex;
    ctx.lineWidth = 4;
    ctx.strokeText(symbol, 64, 67);
  } else {
    ctx.fillStyle = fgHex;
    ctx.fillText(symbol, 64, 67);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFaceplateDecalTexture() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 384;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, 512, 384);

  // ANT ESPORTS logo at top center
  ctx.fillStyle = "#e2e8f0";
  ctx.textAlign = "center";
  ctx.font = "italic 900 30px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
  ctx.fillText("ANT", 256, 56);
  ctx.font = "800 26px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
  ctx.fillText("ESPORTS", 256, 86);

  // Center button labels: SELECT, START, TURBO, CLEAR, HOME
  ctx.fillStyle = "#cbd5e1";
  ctx.font = "600 14px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
  ctx.fillText("SELECT", 148, 92);
  ctx.fillText("START", 364, 92);
  ctx.fillText("TURBO", 186, 152);
  ctx.fillText("CLEAR", 326, 152);
  ctx.fillText("HOME", 256, 212);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const gripBumpTex = createMicroGripTexture();

// --- Build Ant Esports GP100 3D Controller ---
const controllerRoot = new THREE.Group();
scene.add(controllerRoot);

const controllerGroup = new THREE.Group();
controllerRoot.add(controllerGroup);

const shellMat = new THREE.MeshPhysicalMaterial({
  color: 0x202227,
  roughness: 0.42,
  metalness: 0.12,
  clearcoat: 0.18,
  clearcoatRoughness: 0.4,
});

const gripMat = new THREE.MeshStandardMaterial({
  color: 0x121316,
  roughness: 0.88,
  metalness: 0.05,
  bumpMap: gripBumpTex,
  bumpScale: 0.018,
});

const metalMat = new THREE.MeshStandardMaterial({
  color: 0x2c323d,
  roughness: 0.3,
  metalness: 0.8,
});

const redAccentMat = new THREE.MeshStandardMaterial({
  color: 0xdc2626,
  roughness: 0.28,
  metalness: 0.65,
  emissive: 0x7f1d1d,
  emissiveIntensity: 0.25,
});

// Sculpted Center Shell
const bodyShape = new THREE.Shape();
bodyShape.moveTo(-1.18, -0.74);
bodyShape.quadraticCurveTo(0, -0.80, 1.18, -0.74);
bodyShape.quadraticCurveTo(1.88, -0.68, 1.90, 0.05);
bodyShape.quadraticCurveTo(1.88, 0.64, 1.18, 0.70);
bodyShape.quadraticCurveTo(0.45, 0.56, 0, 0.56);
bodyShape.quadraticCurveTo(-0.45, 0.56, -1.18, 0.70);
bodyShape.quadraticCurveTo(-1.88, 0.64, -1.90, 0.05);
bodyShape.quadraticCurveTo(-1.88, -0.68, -1.18, -0.74);

const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
  depth: 0.36,
  bevelEnabled: true,
  bevelThickness: 0.11,
  bevelSize: 0.1,
  bevelSegments: 8,
  curveSegments: 24,
});
bodyGeo.rotateX(Math.PI / 2);
bodyGeo.translate(0, 0.18, 0);

const mainShell = new THREE.Mesh(bodyGeo, shellMat);
mainShell.castShadow = true;
mainShell.receiveShadow = true;
controllerGroup.add(mainShell);

// Faceplate decal plane (ANT ESPORTS + SELECT/START/TURBO/CLEAR/HOME labels)
const decalPlane = new THREE.Mesh(
  new THREE.PlaneGeometry(1.75, 1.3),
  new THREE.MeshBasicMaterial({
    map: createFaceplateDecalTexture(),
    transparent: true,
    depthWrite: false,
  })
);
decalPlane.rotation.x = -Math.PI / 2;
decalPlane.position.set(0, 0.296, -0.14);
controllerGroup.add(decalPlane);

// Textured Rubberized Lower Grips
function createGrip(side) {
  const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 1.08, 16, 28), gripMat);
  grip.position.set(side * 1.42, -0.34, 0.72);
  grip.rotation.x = 0.75;
  grip.rotation.z = side * -0.27;
  grip.castShadow = true;
  grip.receiveShadow = true;
  controllerGroup.add(grip);

  // Diagonal grip seam line
  const seam = new THREE.Mesh(new THREE.TorusGeometry(0.365, 0.014, 10, 28), metalMat);
  seam.position.set(side * 1.24, -0.05, 0.36);
  seam.rotation.x = 0.75;
  seam.rotation.y = side * 0.25;
  controllerGroup.add(seam);
}
createGrip(-1);
createGrip(1);

// Wired USB Strain-Relief Boot & Cable (top center)
const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.085, 0.28, 16), gripMat);
boot.rotation.x = Math.PI / 2;
boot.position.set(0, 0.14, -0.96);
controllerGroup.add(boot);

const cableCurve = new THREE.CatmullRomCurve3([
  new THREE.Vector3(0, 0.14, -1.08),
  new THREE.Vector3(0, 0.12, -1.65),
  new THREE.Vector3(0.08, 0.04, -2.35),
  new THREE.Vector3(0.18, -0.12, -3.1),
]);
const cableMesh = new THREE.Mesh(
  new THREE.TubeGeometry(cableCurve, 24, 0.032, 12, false),
  gripMat
);
controllerGroup.add(cableMesh);

// 4 Red Player Indicator LED Bars (bottom center)
const playerLeds = [];
const ledMat = new THREE.MeshStandardMaterial({
  color: 0xef4444,
  emissive: 0xef4444,
  emissiveIntensity: 2.0,
  roughness: 0.2,
});
for (let i = 0; i < 4; i++) {
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.03, 0.05), ledMat);
  led.position.set(-0.21 + i * 0.14, 0.295, 0.44);
  controllerGroup.add(led);
  playerLeds.push(led);
}
const ledGlow = new THREE.PointLight(0xef4444, 0.55, 2.0);
ledGlow.position.set(0, 0.38, 0.44);
controllerGroup.add(ledGlow);

// Recessed stick wells with Red Accent Ring
function createStickWell(x, z) {
  const well = new THREE.Mesh(
    new THREE.RingGeometry(0.24, 0.34, 32),
    new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.9, side: THREE.DoubleSide })
  );
  well.rotation.x = -Math.PI / 2;
  well.position.set(x, 0.295, z);
  controllerGroup.add(well);

  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.018, 12, 32), metalMat);
  bezel.rotation.x = Math.PI / 2;
  bezel.position.set(x, 0.295, z);
  controllerGroup.add(bezel);
}
createStickWell(-1.18, -0.14);
createStickWell(0.58, 0.26);

// --- Interactive Buttons & Ripple Rings ---
const buttonMeshes = {};
const ripples = [];

function spawnRipple(pos, colorHex = 0xef4444) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.14, 0.18, 32),
    new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(pos.x, pos.y + 0.05, pos.z);
  ring.userData = { age: 0, maxAge: 0.42 };
  controllerGroup.add(ring);
  ripples.push(ring);
}

function makeButtonMesh(index, geo, pos, baseColor, activeColor = 0xef4444, labelTex = null) {
  const mat = labelTex
    ? new THREE.MeshPhysicalMaterial({
        map: labelTex,
        roughness: 0.22,
        metalness: 0.08,
        clearcoat: 0.85,
        clearcoatRoughness: 0.12,
        emissive: 0x000000,
        emissiveIntensity: 0,
      })
    : new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: 0.28,
        metalness: 0.2,
        clearcoat: 0.45,
        emissive: 0x000000,
        emissiveIntensity: 0,
      });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(pos);
  mesh.castShadow = true;
  mesh.userData = {
    baseY: pos.y,
    currentY: pos.y,
    baseRotX: 0,
    currentRotX: 0,
    baseColor,
    activeColor,
    wasPressed: false,
  };
  controllerGroup.add(mesh);
  buttonMeshes[index] = mesh;
  return mesh;
}

// Face Buttons (0: A, 1: B, 2: X, 3: Y)
const faceGeo = new THREE.CylinderGeometry(0.145, 0.15, 0.11, 28);
const faceSpecs = [
  { idx: 0, pos: new THREE.Vector3(1.18, 0.30, 0.18), gpColor: 0x16181d, xboxColor: 0x16a34a, glow: 0xef4444, xbox: "A", ps: "✕" },
  { idx: 1, pos: new THREE.Vector3(1.48, 0.30, -0.09), gpColor: 0x16181d, xboxColor: 0xdc2626, glow: 0xef4444, xbox: "B", ps: "○" },
  { idx: 2, pos: new THREE.Vector3(0.88, 0.30, -0.09), gpColor: 0x16181d, xboxColor: 0x2563eb, glow: 0xef4444, xbox: "X", ps: "□" },
  { idx: 3, pos: new THREE.Vector3(1.18, 0.30, -0.36), gpColor: 0x16181d, xboxColor: 0xca8a04, glow: 0xef4444, xbox: "Y", ps: "△" },
];

function getFaceTexture(f) {
  if (currentLayout === "gp100") {
    return createButtonLabelTexture(f.xbox, "#181a1f", "#94a3b8", true);
  }
  return createButtonLabelTexture(f[currentLayout], "#" + f.xboxColor.toString(16).padStart(6, "0"), "#ffffff", false);
}

faceSpecs.forEach((f) => {
  makeButtonMesh(f.idx, faceGeo, f.pos, f.gpColor, f.glow, getFaceTexture(f));
});

function refreshFaceButtonTextures() {
  faceSpecs.forEach((f) => {
    const mesh = buttonMeshes[f.idx];
    if (mesh) {
      mesh.material.map = getFaceTexture(f);
      mesh.material.needsUpdate = true;
    }
  });
}

// D-Pad in circular dish (12: Up, 13: Down, 14: Left, 15: Right)
const dpadDish = new THREE.Mesh(
  new THREE.CylinderGeometry(0.36, 0.34, 0.04, 32),
  new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.7 })
);
dpadDish.position.set(-0.62, 0.285, 0.26);
controllerGroup.add(dpadDish);

const dpadHub = new THREE.Mesh(
  new THREE.BoxGeometry(0.20, 0.1, 0.20),
  new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.45 })
);
dpadHub.position.set(-0.62, 0.30, 0.26);
controllerGroup.add(dpadHub);

const dpadV = new THREE.BoxGeometry(0.19, 0.1, 0.22);
const dpadH = new THREE.BoxGeometry(0.22, 0.1, 0.19);
makeButtonMesh(12, dpadV, new THREE.Vector3(-0.62, 0.30, 0.06), 0x181a20);
makeButtonMesh(13, dpadV, new THREE.Vector3(-0.62, 0.30, 0.46), 0x181a20);
makeButtonMesh(14, dpadH, new THREE.Vector3(-0.82, 0.30, 0.26), 0x181a20);
makeButtonMesh(15, dpadH, new THREE.Vector3(-0.42, 0.30, 0.26), 0x181a20);

// Center Buttons: SELECT (8), START (9), HOME (16), plus decorative TURBO & CLEAR buttons
const smallBtnGeo = new THREE.CylinderGeometry(0.075, 0.08, 0.09, 20);
makeButtonMesh(8, smallBtnGeo, new THREE.Vector3(-0.37, 0.30, -0.44), 0x181a20);
makeButtonMesh(9, smallBtnGeo, new THREE.Vector3(0.37, 0.30, -0.44), 0x181a20);
makeButtonMesh(16, new THREE.CylinderGeometry(0.095, 0.10, 0.09, 24), new THREE.Vector3(0, 0.30, -0.02), 0x181a20, 0xef4444);

// TURBO & CLEAR physical buttons matching GP100 photo
const decoBtnMat = new THREE.MeshStandardMaterial({ color: 0x181a20, roughness: 0.35 });
const turboBtn = new THREE.Mesh(smallBtnGeo, decoBtnMat);
turboBtn.position.set(-0.24, 0.30, -0.22);
controllerGroup.add(turboBtn);
const clearBtn = new THREE.Mesh(smallBtnGeo, decoBtnMat);
clearBtn.position.set(0.24, 0.30, -0.22);
controllerGroup.add(clearBtn);

// Bumpers (4: LB, 5: RB)
const bumperGeo = new THREE.BoxGeometry(0.76, 0.15, 0.22);
makeButtonMesh(4, bumperGeo, new THREE.Vector3(-1.16, 0.25, -0.75), 0x1c1e24);
makeButtonMesh(5, bumperGeo, new THREE.Vector3(1.16, 0.25, -0.75), 0x1c1e24);

// Triggers (6: LT, 7: RT)
const triggerGeo = new THREE.BoxGeometry(0.62, 0.28, 0.25);
const ltMesh = makeButtonMesh(6, triggerGeo, new THREE.Vector3(-1.16, 0.03, -0.90), 0x16181d);
const rtMesh = makeButtonMesh(7, triggerGeo, new THREE.Vector3(1.16, 0.03, -0.90), 0x16181d);
ltMesh.rotation.x = -0.38;
rtMesh.rotation.x = -0.38;
ltMesh.userData.baseRotX = -0.38;
ltMesh.userData.currentRotX = -0.38;
rtMesh.userData.baseRotX = -0.38;
rtMesh.userData.currentRotX = -0.38;

// Analog Sticks with GP100 Red Underside Ring & Ribbed Black Cap
function createAnalogStick(x, z, btnIndex) {
  const pivot = new THREE.Group();
  pivot.position.set(x, 0.24, z);
  controllerGroup.add(pivot);

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x0b0c10, roughness: 0.75 })
  );
  pivot.add(dome);

  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.075, 0.09, 0.22, 18),
    metalMat
  );
  shaft.position.y = 0.15;
  pivot.add(shaft);

  // Signature Red Anodized Ring under thumbstick cap
  const redCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.255, 0.23, 0.055, 28),
    redAccentMat
  );
  redCollar.position.y = 0.245;
  pivot.add(redCollar);

  const capMat = new THREE.MeshStandardMaterial({
    color: 0x14161a,
    roughness: 0.85,
    bumpMap: gripBumpTex,
    bumpScale: 0.015,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.255, 0.06, 28), capMat);
  cap.position.y = 0.30;
  cap.castShadow = true;
  pivot.add(cap);

  return { pivot, cap, btnIndex, baseY: 0.24, wasPressed: false };
}

const leftStick = createAnalogStick(-1.18, -0.14, 10);
const rightStick = createAnalogStick(0.58, 0.26, 11);

// --- Vibration / Rumble Physics State ---
let rumblePower = 0;
let rumbleDecay = 0;

function triggerVisualRumble(strength = 1.0, durationSec = 0.55) {
  rumblePower = Math.max(rumblePower, strength);
  rumbleDecay = strength / Math.max(durationSec, 0.1);
}

// --- Smooth Camera Transition State ---
let camAnim = null;
function setCameraPreset(preset) {
  let targetPos;
  if (preset === "front") targetPos = new THREE.Vector3(0, 3.6, 4.3);
  else if (preset === "top") targetPos = new THREE.Vector3(0, 5.8, 0.35);
  else if (preset === "back") targetPos = new THREE.Vector3(0, 2.3, -4.7);
  else return;

  camAnim = {
    startPos: camera.position.clone(),
    endPos: targetPos,
    startTarget: controls.target.clone(),
    endTarget: new THREE.Vector3(0, 0, 0),
    t: 0,
  };
}

document.querySelectorAll("[data-cam]").forEach((btn) => {
  btn.onclick = () => setCameraPreset(btn.dataset.cam);
});
resetCamBtn.onclick = () => setCameraPreset("front");

orbitToggleBtn.onclick = () => {
  controls.autoRotate = !controls.autoRotate;
  orbitToggleBtn.textContent = `Auto-Orbit: ${controls.autoRotate ? "On" : "Off"}`;
};

// --- Button Matrix UI ---
function rebuildButtonGrid() {
  const labels = LAYOUT_LABELS[currentLayout];
  btnGrid.innerHTML = "";
  labels.forEach((label, idx) => {
    const chip = document.createElement("div");
    chip.className = "btn-chip";
    chip.textContent = `${idx}: ${label}`;
    chip.dataset.idx = idx;
    chip.addEventListener("mousedown", () => simulatedButtons.add(idx));
    chip.addEventListener("mouseup", () => simulatedButtons.delete(idx));
    chip.addEventListener("mouseleave", () => simulatedButtons.delete(idx));
    chip.addEventListener("touchstart", (e) => {
      e.preventDefault();
      simulatedButtons.add(idx);
    });
    chip.addEventListener("touchend", () => simulatedButtons.delete(idx));
    btnGrid.appendChild(chip);
  });
}
rebuildButtonGrid();

layoutSelect.onchange = () => {
  currentLayout = layoutSelect.value;
  rebuildButtonGrid();
  refreshFaceButtonTextures();
};

deadzoneInput.oninput = () => {
  deadzone = parseFloat(deadzoneInput.value);
  dzVal.textContent = deadzone.toFixed(2);
};

// Gamepad slot discovery
function refreshGamepadList() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const prev = gamepadSelect.value;
  gamepadSelect.innerHTML = "";
  let anyConnected = false;
  for (let i = 0; i < 4; i++) {
    const gp = pads[i];
    const opt = document.createElement("option");
    opt.value = String(i);
    opt.textContent = gp ? `Slot ${i + 1} — ${gp.id.slice(0, 32)}` : `Slot ${i + 1} — Empty`;
    gamepadSelect.appendChild(opt);
    if (gp && !anyConnected) {
      anyConnected = true;
      if (!pads[Number(prev)]) selectedSlot = i;
    }
  }
  if (pads[Number(prev)]) gamepadSelect.value = prev;
  else gamepadSelect.value = String(selectedSlot);
}

gamepadSelect.onchange = () => {
  selectedSlot = Number(gamepadSelect.value);
};

window.addEventListener("gamepadconnected", (e) => {
  selectedSlot = e.gamepad.index;
  refreshGamepadList();
});
window.addEventListener("gamepaddisconnected", refreshGamepadList);

rumbleBtn.onclick = async () => {
  triggerVisualRumble(1.0, 0.65);
  spawnRipple(new THREE.Vector3(0, -1.2, 0), 0xef4444);

  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = pads[selectedSlot];
  if (gp && gp.vibrationActuator) {
    try {
      await gp.vibrationActuator.playEffect("dual-rumble", {
        startDelay: 0,
        duration: 550,
        weakMagnitude: 0.75,
        strongMagnitude: 1.0,
      });
    } catch {
      // Ignore if browser blocks vibration without focus
    }
  }
};

function drawStickRadar(canvas, rawX, rawY, dz) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  const cx = w / 2;
  const cy = h / 2;
  const r = w / 2 - 8;

  ctx.clearRect(0, 0, w, h);

  ctx.strokeStyle = "#263145";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx, 6);
  ctx.lineTo(cx, h - 6);
  ctx.moveTo(6, cy);
  ctx.lineTo(w - 6, cy);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = "#334155";
  ctx.stroke();

  if (dz > 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * dz, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(245, 158, 11, 0.14)";
    ctx.fill();
    ctx.strokeStyle = "rgba(245, 158, 11, 0.5)";
    ctx.stroke();
  }

  const px = cx + rawX * r;
  const py = cy + rawY * r;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(px, py);
  ctx.strokeStyle = "#ef4444";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(px, py, 5, 0, Math.PI * 2);
  ctx.fillStyle = Math.hypot(rawX, rawY) > dz ? "#22c55e" : "#ef4444";
  ctx.fill();
}

function applyDeadzone(val, dz) {
  return Math.abs(val) < dz ? 0 : val;
}

const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = pads[selectedSlot];

  if (gp) {
    connDot.classList.add("connected");
    connStatus.textContent = `Connected: ${gp.id}`;
    deviceInfo.innerHTML =
      `<strong>ID:</strong> ${gp.id}<br/>` +
      `<strong>Mapping:</strong> ${gp.mapping || "non-standard"} | ` +
      `<strong>Buttons:</strong> ${gp.buttons.length} | <strong>Axes:</strong> ${gp.axes.length}`;
  } else {
    connDot.classList.remove("connected");
    connStatus.textContent = "Waiting for controller... (press any button)";
  }

  const rawLX = gp ? gp.axes[0] || 0 : 0;
  const rawLY = gp ? gp.axes[1] || 0 : 0;
  const rawRX = gp ? gp.axes[2] || 0 : 0;
  const rawRY = gp ? gp.axes[3] || 0 : 0;

  const lx = applyDeadzone(rawLX, deadzone);
  const ly = applyDeadzone(rawLY, deadzone);
  const rx = applyDeadzone(rawRX, deadzone);
  const ry = applyDeadzone(rawRY, deadzone);

  lsCoords.textContent = `${rawLX.toFixed(2)}, ${rawLY.toFixed(2)}`;
  rsCoords.textContent = `${rawRX.toFixed(2)}, ${rawRY.toFixed(2)}`;
  drawStickRadar(lsCanvas, rawLX, rawLY, deadzone);
  drawStickRadar(rsCanvas, rawRX, rawRY, deadzone);

  const maxTilt = 0.44;
  leftStick.pivot.rotation.z = THREE.MathUtils.lerp(leftStick.pivot.rotation.z, -lx * maxTilt, 0.35);
  leftStick.pivot.rotation.x = THREE.MathUtils.lerp(leftStick.pivot.rotation.x, ly * maxTilt, 0.35);
  rightStick.pivot.rotation.z = THREE.MathUtils.lerp(rightStick.pivot.rotation.z, -rx * maxTilt, 0.35);
  rightStick.pivot.rotation.x = THREE.MathUtils.lerp(rightStick.pivot.rotation.x, ry * maxTilt, 0.35);

  const l3 = (gp && gp.buttons[10]?.pressed) || simulatedButtons.has(10);
  const r3 = (gp && gp.buttons[11]?.pressed) || simulatedButtons.has(11);
  if (l3 && !leftStick.wasPressed) spawnRipple(new THREE.Vector3(-1.18, 0.56, -0.14), 0xef4444);
  if (r3 && !rightStick.wasPressed) spawnRipple(new THREE.Vector3(0.58, 0.56, 0.26), 0xef4444);
  leftStick.wasPressed = Boolean(l3);
  rightStick.wasPressed = Boolean(r3);

  leftStick.pivot.position.y = THREE.MathUtils.lerp(
    leftStick.pivot.position.y,
    leftStick.baseY - (l3 ? 0.06 : 0),
    0.4
  );
  leftStick.cap.material.emissive.setHex(l3 ? 0xef4444 : 0x000000);
  leftStick.cap.material.emissiveIntensity = l3 ? 0.8 : 0;

  rightStick.pivot.position.y = THREE.MathUtils.lerp(
    rightStick.pivot.position.y,
    rightStick.baseY - (r3 ? 0.06 : 0),
    0.4
  );
  rightStick.cap.material.emissive.setHex(r3 ? 0xef4444 : 0x000000);
  rightStick.cap.material.emissiveIntensity = r3 ? 0.8 : 0;

  const ltValNum = simulatedButtons.has(6) ? 1 : gp && gp.buttons[6] ? gp.buttons[6].value : 0;
  const rtValNum = simulatedButtons.has(7) ? 1 : gp && gp.buttons[7] ? gp.buttons[7].value : 0;
  ltBar.style.width = `${Math.round(ltValNum * 100)}%`;
  rtBar.style.width = `${Math.round(rtValNum * 100)}%`;
  ltVal.textContent = `${Math.round(ltValNum * 100)}%`;
  rtVal.textContent = `${Math.round(rtValNum * 100)}%`;

  ltMesh.userData.currentRotX = THREE.MathUtils.lerp(
    ltMesh.userData.currentRotX,
    ltMesh.userData.baseRotX + ltValNum * 0.48,
    0.35
  );
  rtMesh.userData.currentRotX = THREE.MathUtils.lerp(
    rtMesh.userData.currentRotX,
    rtMesh.userData.baseRotX + rtValNum * 0.48,
    0.35
  );
  ltMesh.rotation.x = ltMesh.userData.currentRotX;
  rtMesh.rotation.x = rtMesh.userData.currentRotX;
  ltMesh.material.emissive.setHex(ltValNum > 0.05 ? 0xef4444 : 0x000000);
  ltMesh.material.emissiveIntensity = ltValNum * 1.1;
  rtMesh.material.emissive.setHex(rtValNum > 0.05 ? 0xef4444 : 0x000000);
  rtMesh.material.emissiveIntensity = rtValNum * 1.1;

  let activeCount = 0;
  const chips = btnGrid.querySelectorAll(".btn-chip");
  chips.forEach((chip) => {
    const idx = Number(chip.dataset.idx);
    const pressed = Boolean((gp && gp.buttons[idx]?.pressed) || simulatedButtons.has(idx));
    if (pressed) activeCount++;
    chip.classList.toggle("active", pressed);

    const mesh = buttonMeshes[idx];
    if (mesh && idx !== 6 && idx !== 7) {
      if (pressed && !mesh.userData.wasPressed) {
        spawnRipple(mesh.position, mesh.userData.activeColor);
      }
      mesh.userData.wasPressed = pressed;
      mesh.userData.currentY = THREE.MathUtils.lerp(
        mesh.userData.currentY,
        mesh.userData.baseY - (pressed ? 0.06 : 0),
        0.42
      );
      mesh.position.y = mesh.userData.currentY;
      mesh.material.emissive.setHex(pressed ? mesh.userData.activeColor : 0x000000);
      mesh.material.emissiveIntensity = pressed ? 0.95 : 0;
    }
  });

  // 4 Red Player LEDs pulse
  const ledPulse = 1.6 + Math.sin(elapsed * 3.0) * 0.4 + activeCount * 0.5 + rumblePower * 2.0;
  ledMat.emissiveIntensity = ledPulse;
  ledGlow.intensity = 0.45 + ledPulse * 0.25;

  // Idle hover + 3D Vibration Physics
  const triggerRumble = Math.max(ltValNum, rtValNum) * 0.28;
  const totalVib = Math.min(1.0, rumblePower + triggerRumble);

  if (rumblePower > 0) {
    rumblePower = Math.max(0, rumblePower - rumbleDecay * dt);
  }

  const hoverY = Math.sin(elapsed * 1.8) * 0.032;
  const hoverTilt = Math.sin(elapsed * 1.1) * 0.016;

  if (totalVib > 0.01) {
    const vibX = Math.sin(elapsed * 85) * 0.038 * totalVib;
    const vibY = Math.cos(elapsed * 110) * 0.028 * totalVib;
    const vibZ = Math.sin(elapsed * 73) * 0.032 * totalVib;
    const vibRotZ = Math.sin(elapsed * 95) * 0.045 * totalVib;
    const vibRotX = Math.cos(elapsed * 82) * 0.03 * totalVib;
    controllerRoot.position.set(vibX, hoverY + vibY, vibZ);
    controllerRoot.rotation.set(vibRotX, 0, hoverTilt + vibRotZ);
  } else {
    controllerRoot.position.set(0, hoverY, 0);
    controllerRoot.rotation.set(0, 0, hoverTilt);
  }

  for (let i = ripples.length - 1; i >= 0; i--) {
    const r = ripples[i];
    r.userData.age += dt;
    const p = r.userData.age / r.userData.maxAge;
    if (p >= 1) {
      controllerGroup.remove(r);
      r.geometry.dispose();
      r.material.dispose();
      ripples.splice(i, 1);
    } else {
      const s = 1 + p * 2.4;
      r.scale.set(s, s, 1);
      r.material.opacity = (1 - p) * 0.85;
    }
  }

  if (camAnim) {
    camAnim.t = Math.min(1, camAnim.t + dt * 3.2);
    const ease = 1 - Math.pow(1 - camAnim.t, 3);
    camera.position.lerpVectors(camAnim.startPos, camAnim.endPos, ease);
    controls.target.lerpVectors(camAnim.startTarget, camAnim.endTarget, ease);
    if (camAnim.t >= 1) camAnim = null;
  }

  controls.update();
  renderer.render(scene, camera);
}

window.addEventListener("resize", () => {
  camera.aspect = container.clientWidth / container.clientHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(container.clientWidth, container.clientHeight);
});

refreshGamepadList();
animate();
