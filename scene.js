import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

export class MuseRoomScene {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;

    this.state = 'working'; // 'working' | 'vinyl' | 'sofa' | 'completed'
    this.lightingMode = 'day'; // 'day' | 'dusk' | 'night'
    this.lampOn = false;

    this.clock = new THREE.Clock();
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = { x: 0, y: 0 };
    this.interactables = [];

    // Character navigation targets
    this.spots = {
      working:    { pos: new THREE.Vector3(-1.55, 0.04, -1.15), rotY: Math.PI },
      chairEntry: { pos: new THREE.Vector3(-0.88, 0.0,  -1.08), rotY: -Math.PI / 2 },
      vinyl:      { pos: new THREE.Vector3(-1.95, 0.0,   1.25), rotY: -Math.PI / 2 },
      sofa:       { pos: new THREE.Vector3( 0.85, 0.05,  1.04), rotY: 0.0 },
      sofaEntry:  { pos: new THREE.Vector3( 0.85, 0.0,   1.55), rotY: Math.PI },
      bed:        { pos: new THREE.Vector3( 1.10, 0.74, -1.06), rotY: 0.0 },
      bedEntry:   { pos: new THREE.Vector3( 0.16, 0.0,  -1.45), rotY: Math.PI / 2 },
      completed:  { pos: new THREE.Vector3(-1.55, 0.04, -1.15), rotY: Math.PI },
    };

    // Solid 2D AABB colliders [minX, maxX, minZ, maxZ] so walking collides cleanly with furniture (including chair & sofa!)
    this.colliders = [
      { id: 'chair', minX: -1.86, maxX: -1.24, minZ: -1.40, maxZ: -0.74 },
      { id: 'desk',  minX: -2.56, maxX: -0.54, minZ: -2.64, maxZ: -1.66 },
      { id: 'bed',   minX:  0.48, maxX:  2.62, minZ: -2.92, maxZ: -0.58 },
      { id: 'vinyl', minX: -2.84, maxX: -2.06, minZ:  0.48, maxZ:  2.02 },
      { id: 'sofa',  minX: -0.14, maxX:  1.84, minZ:  0.46, maxZ:  1.24 },
      { id: 'table', minX:  0.48, maxX:  1.32, minZ:  1.86, maxZ:  2.68 },
    ];
    this.charRadius = 0.24;

    // 3D anchors & proximity centers for floating Chair [F] and Sofa [E] interaction buttons
    this.chairPromptAnchor = new THREE.Vector3(-0.92, 0.96, -1.06);
    this.chairCenter = new THREE.Vector3(-1.55, 0.0, -1.08);
    this.chairInteractRadius = 1.2;

    this.sofaPromptAnchor = new THREE.Vector3(1.62, 0.96, 1.05);
    this.sofaCenter = new THREE.Vector3(0.85, 0.0, 1.05);
    this.sofaInteractRadius = 1.4;

    this.bedPromptAnchor = new THREE.Vector3(0.45, 0.96, -1.55);
    this.bedCenter = new THREE.Vector3(1.15, 0.0, -1.55);
    this.bedInteractRadius = 1.55;

    // Path queue for multi-step walk-around -> sit / lie / stand-up transitions
    this.waypoints = [];
    this.isSeatedOnChair = false;
    this.isSeatedOnSofa = false;
    this.isLyingOnBed = false;
    this.isNearChair = true;
    this.isNearSofa = false;
    this.isNearBed = false;
    this.pendingSitChair = false;
    this.pendingAfterWalk = null;

    this.charTargetPos = this.spots.chairEntry.pos.clone();
    this.charTargetRotY = Math.PI;
    this.walkSpeed = 1.1; // Natural walking pace (units/sec)
    this.celebrateTimer = 0;
    this.blinkTimer = 0;
    this.nextBlink = 2.6;
    this.customModelLoaded = false;
    this.mixer = null;
    this.actions = {};
    this.currentActionName = null;

    // Camera reset animation
    this.cameraResetAnim = null;

    this._initRenderer();
    this._initCamera();
    this._initLights();
    this._buildRoom();
    this._buildDeskArea();
    this._buildBedArea();
    this._buildLoungeArea();
    this._buildVinylConsole();
    this._buildDecor();
    this._buildMuseCharacter();
    this._buildFloatingParticles();

    this._bindEvents();
    this.setLightingMode('day');
    this._animate();
  }

  _initRenderer() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#f6f6f3');

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    this.container.appendChild(this.renderer.domElement);
  }

  _initCamera() {
    const aspect = this.container.clientWidth / this.container.clientHeight;
    this.frustumSize = aspect < 0.8 ? 10.5 : 8.8;

    this.camera = new THREE.OrthographicCamera(
      (-this.frustumSize * aspect) / 2,
      (this.frustumSize * aspect) / 2,
      this.frustumSize / 2,
      -this.frustumSize / 2,
      0.1,
      100
    );

    this.defaultCamPos = new THREE.Vector3(11, 9.8, 11);
    this.defaultTarget = new THREE.Vector3(0, 1.05, 0);

    this.camera.position.copy(this.defaultCamPos);
    this.camera.lookAt(this.defaultTarget);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(this.defaultTarget);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.enablePan = false;
    this.controls.minZoom = 0.7;
    this.controls.maxZoom = 1.85;
    this.controls.minPolarAngle = Math.PI * 0.16;
    this.controls.maxPolarAngle = Math.PI * 0.45;
    this.controls.minAzimuthAngle = -Math.PI * 0.15;
    this.controls.maxAzimuthAngle = Math.PI * 0.65;
  }

  _initLights() {
    this.ambientLight = new THREE.AmbientLight('#ffffff', 0.85);
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight('#ffffff', '#dcdad3', 0.55);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff8ee', 1.45);
    this.sunLight.position.set(8, 13, 7);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 32;
    const d = 6.2;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.radius = 3;
    this.scene.add(this.sunLight);

    // Subtle rim light from window side
    this.windowLight = new THREE.DirectionalLight('#dbeafe', 0.4);
    this.windowLight.position.set(-7, 5, 2);
    this.scene.add(this.windowLight);
  }

  // Procedural textures for crisp minimalist look
  _makeConcreteTexture(baseHex, speckHex) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 1600; i++) {
      ctx.fillStyle = speckHex;
      ctx.globalAlpha = Math.random() * 0.08;
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }
    ctx.globalAlpha = 1;
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 2);
    return tex;
  }

  _makeGridRugTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#1d1f23';
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 3;
    const step = 64;
    for (let x = 0; x <= 512; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 512);
      ctx.stroke();
    }
    for (let y = 0; y <= 512; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }
    return new THREE.CanvasTexture(canvas);
  }

  _makeMonitorCanvas() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 160;
    this.monitorCtx = canvas.getContext('2d');
    this.monitorTexture = new THREE.CanvasTexture(canvas);
    this._drawMonitorScreen(0);
    return this.monitorTexture;
  }

  _drawMonitorScreen(t) {
    const ctx = this.monitorCtx;
    if (!ctx) return;

    const working = this.state === 'working';
    ctx.fillStyle = working ? '#141824' : '#1c2028';
    ctx.fillRect(0, 0, 256, 160);

    // Top bar
    ctx.fillStyle = '#252b3b';
    ctx.fillRect(0, 0, 256, 20);
    ['#ef4444', '#f59e0b', '#22c55e'].forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(14 + i * 12, 10, 3.2, 0, Math.PI * 2);
      ctx.fill();
    });

    // Animated UI / code blocks
    const lines = 7;
    for (let i = 0; i < lines; i++) {
      const y = 34 + i * 16;
      const pulse = working ? Math.sin(t * 4.5 + i * 0.8) * 28 : 0;
      const w = 55 + ((i * 37) % 115) + pulse;
      ctx.fillStyle = i % 3 === 0 ? '#60a5fa' : i % 3 === 1 ? '#e2e8f0' : '#94a3b8';
      ctx.globalAlpha = working ? 0.9 : 0.35;
      ctx.fillRect(20, y, Math.max(24, Math.min(200, w)), 6);
    }
    ctx.globalAlpha = 1;
    this.monitorTexture.needsUpdate = true;
  }

  _registerInteractable(mesh, type, label) {
    mesh.userData.interactType = type;
    mesh.userData.interactLabel = label;
    this.interactables.push(mesh);
  }

  _buildRoom() {
    this.roomGroup = new THREE.Group();
    this.scene.add(this.roomGroup);

    const floorTex = this._makeConcreteTexture('#e7e5df', '#b5b0a6');
    const wallTex = this._makeConcreteTexture('#dcdad5', '#9e9b93');

    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.88,
      metalness: 0.02,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      map: wallTex,
      roughness: 0.9,
      metalness: 0.02,
    });
    const slabSideMat = new THREE.MeshStandardMaterial({
      color: '#cfccc4',
      roughness: 0.92,
    });

    // Floor slab (6 x 6)
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(6.2, 0.32, 6.2),
      [slabSideMat, slabSideMat, floorMat, slabSideMat, slabSideMat, slabSideMat]
    );
    floor.position.set(0, -0.16, 0);
    floor.receiveShadow = true;
    this._registerInteractable(floor, 'floor', '地板');
    this.roomGroup.add(floor);

    // Subtle click-to-walk target ring on floor
    this.walkRing = new THREE.Mesh(
      new THREE.RingGeometry(0.14, 0.22, 32),
      new THREE.MeshBasicMaterial({ color: '#18181b', transparent: true, opacity: 0, side: THREE.DoubleSide })
    );
    this.walkRing.rotation.x = -Math.PI / 2;
    this.walkRing.position.y = 0.025;
    this.walkRingTimer = 0;
    this.scene.add(this.walkRing);

    // Back-left wall (along Z, at x = -3.0)
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.1, 6.2), wallMat);
    leftWall.position.set(-2.99, 1.55, 0);
    leftWall.receiveShadow = true;
    leftWall.castShadow = true;
    this.roomGroup.add(leftWall);

    // Back-right wall (along X, at z = -3.0)
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(6.2, 3.1, 0.22), wallMat);
    backWall.position.set(0, 1.55, -2.99);
    backWall.receiveShadow = true;
    backWall.castShadow = true;
    this.roomGroup.add(backWall);

    // Minimalist Baseboard
    const trimMat = new THREE.MeshStandardMaterial({ color: '#eceae4', roughness: 0.8 });
    const trimL = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 5.95), trimMat);
    trimL.position.set(-2.86, 0.07, 0.08);
    this.roomGroup.add(trimL);

    const trimB = new THREE.Mesh(new THREE.BoxGeometry(5.95, 0.14, 0.04), trimMat);
    trimB.position.set(0.08, 0.07, -2.86);
    this.roomGroup.add(trimB);

    // Large architectural window on left wall
    const winFrameMat = new THREE.MeshStandardMaterial({ color: '#27272a', roughness: 0.5, metalness: 0.3 });
    this.windowGlassMat = new THREE.MeshStandardMaterial({
      color: '#e0f2fe',
      emissive: '#bae6fd',
      emissiveIntensity: 0.35,
      roughness: 0.15,
    });

    const winGroup = new THREE.Group();
    winGroup.position.set(-2.87, 1.75, 0.55);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.65, 2.1), this.windowGlassMat);
    winGroup.add(glass);

    // Window frame borders + mullion
    const topF = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 2.22), winFrameMat);
    topF.position.y = 0.85;
    const botF = topF.clone();
    botF.position.y = -0.85;
    const leftF = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.78, 0.08), winFrameMat);
    leftF.position.z = -1.07;
    const rightF = leftF.clone();
    rightF.position.z = 1.07;
    const midF = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.68, 0.05), winFrameMat);
    winGroup.add(topF, botF, leftF, rightF, midF);
    this.roomGroup.add(winGroup);
  }

  _buildDeskArea() {
    const deskGroup = new THREE.Group();
    deskGroup.position.set(-1.55, 0, -2.15);

    const woodMat = new THREE.MeshStandardMaterial({ color: '#d7be9d', roughness: 0.65 });
    const metalMat = new THREE.MeshStandardMaterial({ color: '#232327', roughness: 0.45, metalness: 0.55 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: '#f4f4f5', roughness: 0.4 });

    // Tabletop
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.08, 0.92), woodMat);
    top.position.y = 0.84;
    top.castShadow = true;
    top.receiveShadow = true;
    deskGroup.add(top);

    // Legs
    [[-0.88, -0.38], [0.88, -0.38], [-0.88, 0.38], [0.88, 0.38]].forEach(([x, z]) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.82, 0.05), metalMat);
      leg.position.set(x, 0.41, z);
      leg.castShadow = true;
      deskGroup.add(leg);
    });

    // Monitor stand + slim display
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.18), metalMat);
    stand.position.set(0, 0.895, -0.2);
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.04), metalMat);
    neck.position.set(0, 1.02, -0.24);
    const monitorBody = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.56, 0.04), metalMat);
    monitorBody.position.set(0, 1.26, -0.22);
    monitorBody.castShadow = true;

    const screenMat = new THREE.MeshBasicMaterial({ map: this._makeMonitorCanvas() });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.5), screenMat);
    screen.position.set(0, 1.26, -0.198);
    deskGroup.add(stand, neck, monitorBody, screen);

    // Subtle monitor glow light
    this.monitorLight = new THREE.PointLight('#60a5fa', 0.45, 2.5);
    this.monitorLight.position.set(0, 1.22, 0.15);
    deskGroup.add(this.monitorLight);

    // Keyboard & Mouse
    const kb = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.025, 0.15), whiteMat);
    kb.position.set(-0.04, 0.895, 0.12);
    const mouse = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.024, 0.11), whiteMat);
    mouse.position.set(0.32, 0.895, 0.13);
    deskGroup.add(kb, mouse);

    // Coffee Mug
    const mug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.05, 0.11, 16),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 })
    );
    mug.position.set(0.68, 0.935, 0.14);
    mug.castShadow = true;
    deskGroup.add(mug);

    // Swivel Chair (solid physical chair with seat top at y=0.42 and backrest clear of seated torso)
    const chairGroup = new THREE.Group();
    chairGroup.position.set(0, 0, 1.08);
    chairGroup.rotation.y = 0;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.06, 0.54), metalMat);
    seat.position.y = 0.39;
    seat.castShadow = true;
    seat.receiveShadow = true;
    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.54, 0.06), metalMat);
    backrest.position.set(0, 0.69, 0.30);
    backrest.castShadow = true;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.35, 12), metalMat);
    stem.position.y = 0.20;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.05, 5), metalMat);
    base.position.y = 0.04;
    chairGroup.add(seat, backrest, stem, base);

    // Click hitbox specifically on the chair
    const chairHit = new THREE.Mesh(
      new THREE.BoxGeometry(0.66, 0.98, 0.68),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    chairHit.position.set(0, 0.49, 0.04);
    this._registerInteractable(chairHit, 'chair', '椅子');
    chairGroup.add(chairHit);
    deskGroup.add(chairGroup);

    // Invisible click hitbox for Desk (above tabletop, separate from chair)
    const hit = new THREE.Mesh(
      new THREE.BoxGeometry(2.05, 1.45, 0.98),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hit.position.set(0, 0.78, 0.0);
    this._registerInteractable(hit, 'working', '书桌');
    deskGroup.add(hit);

    this.roomGroup.add(deskGroup);
  }

  _buildBedArea() {
    const bedGroup = new THREE.Group();
    bedGroup.position.set(1.55, 0, -1.75);

    const oakMat = new THREE.MeshStandardMaterial({ color: '#d4b896', roughness: 0.7 });
    const duvetMat = new THREE.MeshStandardMaterial({ color: '#f7f7f5', roughness: 0.88 });
    const blanketMat = new THREE.MeshStandardMaterial({ color: '#a1a1aa', roughness: 0.9 });
    const pillowMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 });

    // Bed frame
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.24, 2.25), oakMat);
    frame.position.y = 0.14;
    frame.castShadow = true;
    frame.receiveShadow = true;

    const headboard = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.85, 0.12), oakMat);
    headboard.position.set(0, 0.48, -1.06);
    headboard.castShadow = true;

    // Mattress / Duvet
    const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.28, 2.08), duvetMat);
    mattress.position.set(0, 0.38, 0.02);
    mattress.castShadow = true;
    mattress.receiveShadow = true;

    // Folded gray throw blanket at foot of bed
    const throwBlanket = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.1, 0.72), blanketMat);
    throwBlanket.position.set(0, 0.5, 0.66);
    throwBlanket.castShadow = true;

    // Pillows (flat top at y=0.62 so head rests cleanly ON TOP with zero clipping)
    [-0.45, 0.45].forEach((x) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.12, 0.42), pillowMat);
      p.position.set(x, 0.56, -0.72);
      p.castShadow = true;
      p.receiveShadow = true;
      bedGroup.add(p);
    });

    // Cozy full-bed fluffy comforter (covers 100% of bed width & foot, tall enough for ZERO body clipping!)
    this.tuckedBlanket = new THREE.Group();
    const quiltMat = new THREE.MeshStandardMaterial({ color: '#fbfaf7', roughness: 0.88 });
    const cuffMat = new THREE.MeshStandardMaterial({ color: '#eceae3', roughness: 0.85 });
    const footThrowMat = new THREE.MeshStandardMaterial({ color: '#a1a1aa', roughness: 0.9 });

    // Full-bed thick comforter body (width 2.04 covers entire bed frame, length 1.62 covers to foot, top at y=0.90)
    const duvetFull = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.44, 1.62), quiltMat);
    duvetFull.position.set(0, 0.68, 0.35);
    duvetFull.castShadow = true;
    duvetFull.receiveShadow = true;

    // Smooth pillowy arched crown spanning the ENTIRE bed width (reaches y=0.96 so zero limbs/boots ever poke through!)
    const crownGeo = new THREE.CylinderGeometry(0.14, 0.14, 2.04, 20, 1, false, 0, Math.PI);
    crownGeo.rotateZ(Math.PI / 2);
    const crown = new THREE.Mesh(crownGeo, quiltMat);
    crown.scale.set(1.0, 0.52, 5.75);
    crown.position.set(0, 0.89, 0.35);
    crown.castShadow = true;
    crown.receiveShadow = true;

    // Soft full-width folded duvet cuff right below her chin/neck (local z = -0.45, top y=0.84 so face peeks out cleanly)
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.06, 18), cuffMat);
    cuff.rotation.z = Math.PI / 2;
    cuff.position.set(0, 0.78, -0.45);
    cuff.castShadow = true;

    // Full-width folded gray throw blanket draped neatly across the foot of the comforter
    const duvetThrow = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.12, 0.56), footThrowMat);
    duvetThrow.position.set(0, 0.91, 0.88);
    duvetThrow.castShadow = true;

    this.tuckedBlanket.add(duvetFull, crown, cuff, duvetThrow);
    this.tuckedBlanket.visible = false;
    bedGroup.add(this.tuckedBlanket);

    // Pair of taken-off white fur-trimmed boots placed neatly on the floor beside the bed
    this.bedsideBoots = this._createBedsideBoots();
    this.bedsideBoots.position.set(-1.18, 0.0, 0.34);
    this.bedsideBoots.rotation.y = -Math.PI / 2 + 0.12;
    this.bedsideBoots.visible = false;
    bedGroup.add(this.bedsideBoots);

    bedGroup.add(frame, headboard, mattress, throwBlanket);

    // Click hitbox for Bed
    const bedHit = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.9, 2.3),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    bedHit.position.set(0, 0.45, 0);
    this._registerInteractable(bedHit, 'bed', '床');
    bedGroup.add(bedHit);

    this.roomGroup.add(bedGroup);

    // Side Cabinet between Desk & Bed
    const cab = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.62, 0.52),
      new THREE.MeshStandardMaterial({ color: '#f2f1ed', roughness: 0.7 })
    );
    cab.position.set(0.05, 0.31, -2.52);
    cab.castShadow = true;
    cab.receiveShadow = true;
    this.roomGroup.add(cab);
  }

  _createBedsideBoots() {
    const pair = new THREE.Group();
    const bootMat = new THREE.MeshStandardMaterial({ color: '#f5f4f0', roughness: 0.75 });
    const furMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95 });
    const soleMat = new THREE.MeshStandardMaterial({ color: '#d6d3cb', roughness: 0.85 });

    [-0.085, 0.085].forEach((offsetX, idx) => {
      const boot = new THREE.Group();
      boot.position.set(offsetX, 0, idx === 0 ? 0.01 : -0.015);
      boot.rotation.y = idx === 0 ? 0.08 : -0.06;

      // Chunky sole
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.035, 0.19), soleMat);
      sole.position.set(0, 0.018, 0.015);
      sole.castShadow = true;

      // Foot / toe vamp
      const vamp = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.065, 0.175), bootMat);
      vamp.position.set(0, 0.06, 0.015);
      vamp.castShadow = true;

      // Boot shaft
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.044, 0.17, 14), bootMat);
      shaft.position.set(0, 0.155, -0.03);
      shaft.castShadow = true;

      // Fluffy fur cuff at top
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.054, 0.055, 16), furMat);
      cuff.position.set(0, 0.235, -0.03);
      cuff.castShadow = true;

      boot.add(sole, vamp, shaft, cuff);
      pair.add(boot);
    });
    return pair;
  }

  _buildLoungeArea() {
    const lounge = new THREE.Group();
    lounge.position.set(0.85, 0, 1.35);

    // Black Grid Rug
    const rugMat = new THREE.MeshStandardMaterial({
      map: this._makeGridRugTexture(),
      roughness: 0.95,
    });
    const rug = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.02, 2.2), rugMat);
    rug.position.set(0, 0.01, 0.15);
    rug.receiveShadow = true;
    lounge.add(rug);

    // Matte Black Sofa
    const sofaMat = new THREE.MeshStandardMaterial({ color: '#1f2024', roughness: 0.85 });
    const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.34, 0.86), sofaMat);
    sofaBase.position.set(0, 0.21, -0.45);
    sofaBase.castShadow = true;
    sofaBase.receiveShadow = true;

    const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.56, 0.2), sofaMat);
    sofaBack.position.set(0, 0.52, -0.78);
    sofaBack.castShadow = true;

    const armL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.42, 0.86), sofaMat);
    armL.position.set(-0.88, 0.38, -0.45);
    armL.castShadow = true;
    const armR = armL.clone();
    armR.position.x = 0.88;

    // Accent light cushion (tucked neatly to left side so seated character never clips it)
    const cushion = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.30, 0.13),
      new THREE.MeshStandardMaterial({ color: '#e4e4e7', roughness: 0.9 })
    );
    cushion.position.set(-0.68, 0.50, -0.58);
    cushion.rotation.z = 0.18;
    cushion.castShadow = true;

    lounge.add(sofaBase, sofaBack, armL, armR, cushion);

    // Minimalist Coffee Table (spaced slightly forward for a clean walkway in front of sofa)
    const tableTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 0.05, 32),
      new THREE.MeshStandardMaterial({ color: '#f5f5f4', roughness: 0.45 })
    );
    tableTop.position.set(0.05, 0.34, 0.92);
    tableTop.castShadow = true;
    tableTop.receiveShadow = true;

    const tableLeg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.14, 0.32, 20),
      new THREE.MeshStandardMaterial({ color: '#27272a', roughness: 0.5 })
    );
    tableLeg.position.set(0.05, 0.16, 0.92);
    lounge.add(tableTop, tableLeg);

    // Click hitbox for Sofa
    const hit = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.95, 1.1),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hit.position.set(0, 0.48, -0.45);
    this._registerInteractable(hit, 'sofa', '沙发');
    lounge.add(hit);

    this.roomGroup.add(lounge);
  }

  _buildVinylConsole() {
    const group = new THREE.Group();
    group.position.set(-2.45, 0, 1.25);

    const woodMat = new THREE.MeshStandardMaterial({ color: '#c49a6c', roughness: 0.65 });
    const darkMat = new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.4, metalness: 0.35 });

    // Wooden credenza
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.66, 1.48), woodMat);
    body.position.y = 0.45;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    [[-0.25, -0.6], [0.25, -0.6], [-0.25, 0.6], [0.25, 0.6]].forEach(([x, z]) => {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.02, 0.14, 10), darkMat);
      leg.position.set(x, 0.07, z);
      group.add(leg);
    });

    // Turntable plinth
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.07, 0.54), darkMat);
    plinth.position.set(0, 0.815, 0);
    plinth.castShadow = true;
    group.add(plinth);

    // Spinning Vinyl Record
    this.vinylGroup = new THREE.Group();
    this.vinylGroup.position.set(0, 0.86, 0);

    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.19, 0.014, 32),
      new THREE.MeshStandardMaterial({ color: '#0f0f12', roughness: 0.22, metalness: 0.4 })
    );
    const label = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.065, 0.018, 24),
      new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.6 })
    );
    const grooveMarker = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.019, 0.012),
      new THREE.MeshBasicMaterial({ color: '#3f3f46' })
    );
    grooveMarker.position.x = 0.08;
    this.vinylGroup.add(disc, label, grooveMarker);
    group.add(this.vinylGroup);

    // Tonearm
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.24), new THREE.MeshStandardMaterial({ color: '#d4d4d8', metalness: 0.8, roughness: 0.2 }));
    arm.position.set(0.16, 0.88, -0.06);
    arm.rotation.y = 0.35;
    group.add(arm);

    // Hitbox for Vinyl Console
    const hit = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 1.2, 1.6),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hit.position.y = 0.6;
    this._registerInteractable(hit, 'vinyl', '黑胶唱片机');
    group.add(hit);

    this.roomGroup.add(group);
  }

  _buildDecor() {
    // 1. Minimalist Framed Wall Art on Back Wall
    const artGroup = new THREE.Group();
    artGroup.position.set(1.55, 1.85, -2.86);
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.85, 0.04),
      new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.5 })
    );
    const matBoard = new THREE.Mesh(
      new THREE.BoxGeometry(1.04, 0.74, 0.05),
      new THREE.MeshStandardMaterial({ color: '#fafaf9', roughness: 0.9 })
    );
    const circleArt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.2, 0.055, 32),
      new THREE.MeshStandardMaterial({ color: '#27272a', roughness: 0.85 })
    );
    circleArt.rotation.x = Math.PI / 2;
    circleArt.position.set(-0.12, 0.04, 0.005);
    artGroup.add(frame, matBoard, circleArt);
    this.roomGroup.add(artGroup);

    // 2. Floor Lamp (interactive!)
    const lampGroup = new THREE.Group();
    lampGroup.position.set(2.35, 0, 0.72);
    const poleMat = new THREE.MeshStandardMaterial({ color: '#27272a', roughness: 0.4, metalness: 0.6 });
    const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.04, 24), poleMat);
    lampBase.position.y = 0.02;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.75, 12), poleMat);
    pole.position.y = 0.9;
    pole.castShadow = true;

    this.lampShadeMat = new THREE.MeshStandardMaterial({
      color: '#fafaf9',
      emissive: '#fbbf24',
      emissiveIntensity: 0.0,
      roughness: 0.65,
    });
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.26, 0.32, 24, 1, false), this.lampShadeMat);
    shade.position.y = 1.78;
    shade.castShadow = true;

    this.floorLampLight = new THREE.PointLight('#ffcf87', 0, 5.5, 1.5);
    this.floorLampLight.position.set(0, 1.62, 0);
    lampGroup.add(lampBase, pole, shade, this.floorLampLight);

    const lampHit = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.32, 2.0, 12),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    lampHit.position.y = 1.0;
    this._registerInteractable(lampHit, 'lamp', '落地灯');
    lampGroup.add(lampHit);
    this.roomGroup.add(lampGroup);

    // 3. Potted Plant (front-left corner)
    const plantGroup = new THREE.Group();
    plantGroup.position.set(-2.3, 0, 2.38);
    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.18, 0.38, 20),
      new THREE.MeshStandardMaterial({ color: '#e7e5e4', roughness: 0.8 })
    );
    pot.position.y = 0.19;
    pot.castShadow = true;
    plantGroup.add(pot);

    const leafMat = new THREE.MeshStandardMaterial({ color: '#4d7c59', roughness: 0.72 });
    const leafOffsets = [
      [0, 0.56, 0, 0.22, 0.2],
      [0.14, 0.52, 0.08, 0.18, -0.4],
      [-0.14, 0.5, 0.06, 0.17, 0.5],
      [0.04, 0.54, -0.14, 0.18, -0.25],
      [-0.08, 0.64, -0.04, 0.16, 0.35],
    ];
    leafOffsets.forEach(([x, y, z, r, tilt]) => {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 12), leafMat);
      leaf.scale.set(1, 1.35, 0.45);
      leaf.position.set(x, y, z);
      leaf.rotation.z = tilt;
      leaf.rotation.y = tilt * 2.1;
      leaf.castShadow = true;
      plantGroup.add(leaf);
    });
    this.roomGroup.add(plantGroup);
  }

  _buildMuseCharacter() {
    this.museGroup = new THREE.Group();
    this.museGroup.position.copy(this.spots.chairEntry.pos);
    this.museGroup.rotation.y = this.spots.chairEntry.rotY;

    // Animated visual container (holds either fallback capsule or loaded GLB)
    this.museVisualRoot = new THREE.Group();
    this.museGroup.add(this.museVisualRoot);

    // Fallback procedural Muse while GLB loads
    this.fallbackCharacter = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.28,
      metalness: 0.04,
    });
    const eyeMat = new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.2 });
    const cheekMat = new THREE.MeshStandardMaterial({ color: '#fda4af', roughness: 0.6 });

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.34, 12, 24), bodyMat);
    body.position.y = 0.42;
    body.castShadow = true;
    this.museBody = body;
    this.fallbackCharacter.add(body);

    const nub = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 16), bodyMat);
    nub.position.y = 0.85;
    this.fallbackCharacter.add(nub);

    this.faceGroup = new THREE.Group();
    this.faceGroup.position.set(0, 0.54, 0.22);

    this.leftEye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 14, 14), eyeMat);
    this.leftEye.position.set(-0.078, 0, 0);
    this.rightEye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 14, 14), eyeMat);
    this.rightEye.position.set(0.078, 0, 0);

    const cheekL = new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 12), cheekMat);
    cheekL.scale.set(1.2, 0.6, 0.4);
    cheekL.position.set(-0.125, -0.045, -0.01);
    const cheekR = cheekL.clone();
    cheekR.position.x = 0.125;

    this.faceGroup.add(this.leftEye, this.rightEye, cheekL, cheekR);
    this.fallbackCharacter.add(this.faceGroup);

    this.leftArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.14, 8, 12), bodyMat);
    this.leftArm.position.set(-0.27, 0.4, 0.08);
    this.leftArm.rotation.z = 0.35;
    this.leftArm.castShadow = true;

    this.rightArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.14, 8, 12), bodyMat);
    this.rightArm.position.set(0.27, 0.4, 0.08);
    this.rightArm.rotation.z = -0.35;
    this.rightArm.castShadow = true;

    this.fallbackCharacter.add(this.leftArm, this.rightArm);
    this.museVisualRoot.add(this.fallbackCharacter);

    // Cute 3D Open Book prop (rests directly on her upturned palms when reading on the sofa!)
    this.readingBook = this._createOpenBookProp();
    this.readingBook.position.set(0, 0.545, 0.295);
    this.readingBook.rotation.set(-0.32, 0, 0);
    this.readingBook.visible = false;
    this.museVisualRoot.add(this.readingBook);

    // Click hitbox for Muse
    const museHit = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.36, 0.65, 6, 10),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    museHit.position.y = 0.55;
    this._registerInteractable(museHit, 'muse', '袖袖');
    this.museGroup.add(museHit);

    this.scene.add(this.museGroup);

    // Load custom GLB character model (cache-busted so browser always fetches latest rig)
    this.loadCharacterModel('./models/character.glb?v=8');
  }

  _createOpenBookProp() {
    const book = new THREE.Group();
    const coverMat = new THREE.MeshStandardMaterial({ color: '#3b4c63', roughness: 0.65 });
    const pageMat = new THREE.MeshStandardMaterial({ color: '#faf8f2', roughness: 0.9 });
    const inkMat = new THREE.MeshBasicMaterial({ color: '#a1a1aa' });

    // Spine
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.016, 0.22), coverMat);
    book.add(spine);

    // Left & right angled covers + pages
    [-1, 1].forEach((side) => {
      const wing = new THREE.Group();
      wing.rotation.z = side * -0.22;

      const cover = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.012, 0.22), coverMat);
      cover.position.set(side * 0.08, -0.004, 0);
      cover.castShadow = true;

      const page = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.018, 0.205), pageMat);
      page.position.set(side * 0.075, 0.008, 0);
      page.castShadow = true;

      // Subtle text lines on pages
      for (let i = 0; i < 4; i++) {
        const line = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.002, 0.012), inkMat);
        line.position.set(side * 0.075, 0.018, -0.06 + i * 0.038);
        wing.add(line);
      }
      wing.add(cover, page);
      book.add(wing);
    });
    return book;
  }

  loadCharacterModel(url) {
    const loader = new GLTFLoader();
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/');
    loader.setDRACOLoader(dracoLoader);

    if (this.callbacks.onModelLoading) {
      this.callbacks.onModelLoading();
    }

    loader.load(
      url,
      (gltf) => {
        const model = gltf.scene;
        model.traverse((obj) => {
          if (obj.isMesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            if (obj.material) {
              const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
              mats.forEach((m) => {
                if ('envMapIntensity' in m) m.envMapIntensity = 1.0;
                m.side = THREE.DoubleSide;
              });
            }
          }
        });

        // Auto-normalize height to ~1.12 units and align feet to y = 0
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        const targetHeight = 1.42;
        const scale = size.y > 0.001 ? targetHeight / size.y : 1;
        model.scale.setScalar(scale);

        // Recompute box after scaling for exact floor & center alignment
        box.setFromObject(model);
        box.getCenter(center);
        model.position.x -= center.x;
        model.position.z -= center.z;
        model.position.y -= box.min.y;

        if (this.customModelPivot) {
          this.museVisualRoot.remove(this.customModelPivot);
        }
        this.customModelPivot = new THREE.Group();
        this.customModelPivot.add(model);
        this.museVisualRoot.add(this.customModelPivot);

        this.fallbackCharacter.visible = false;
        this.customModelLoaded = true;

        if (gltf.animations && gltf.animations.length > 0) {
          this.mixer = new THREE.AnimationMixer(model);
          this.actions = {};
          gltf.animations.forEach((clip) => {
            this.actions[clip.name] = this.mixer.clipAction(clip);
          });
          this.currentActionName = null;
          this._playSkeletalAction(this._desiredActionName(false));
        } else {
          this.mixer = null;
          this.actions = {};
        }

        if (this.callbacks.onModelLoaded) {
          this.callbacks.onModelLoaded(Object.keys(this.actions));
        }
      },
      undefined,
      (err) => {
        console.error('Failed to load GLB character:', err);
        if (this.callbacks.onModelError) {
          this.callbacks.onModelError(err);
        }
      }
    );
  }

  _desiredActionName(isMoving) {
    if (isMoving && !this.isSeatedOnChair && !this.isSeatedOnSofa && !this.isLyingOnBed && this.actions.Walk) return 'Walk';
    if (this.celebrateTimer > 0 && this.actions.Celebrate) return 'Celebrate';
    if (this.isSeatedOnChair && this.actions.Working) return 'Working';
    if (this.isSeatedOnSofa && this.actions.SitSofa) return 'SitSofa';
    if (this.isLyingOnBed && this.actions.Idle) return 'Idle';
    if (this.state === 'vinyl' && this.actions.Vinyl) return 'Vinyl';
    if (this.actions.Idle) return 'Idle';
    const firstKey = Object.keys(this.actions)[0];
    return firstKey || null;
  }

  _playSkeletalAction(name) {
    if (!name || !this.actions[name] || this.currentActionName === name) return;
    const prev = this.currentActionName ? this.actions[this.currentActionName] : null;
    const next = this.actions[name];
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(0.28).play();
    if (prev && prev !== next) {
      prev.fadeOut(0.28);
    }
    this.currentActionName = name;
  }

  rotateCustomModel(deltaRad = Math.PI / 2) {
    if (this.customModelPivot) {
      this.customModelPivot.rotation.y += deltaRad;
    }
  }

  _buildFloatingParticles() {
    // Small floating dots (music notes / focus sparks)
    this.particles = [];
    const geo = new THREE.SphereGeometry(0.035, 10, 10);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? '#60a5fa' : '#f59e0b',
        transparent: true,
        opacity: 0,
      });
      const p = new THREE.Mesh(geo, mat);
      p.userData.phase = i * 1.1;
      this.scene.add(p);
      this.particles.push(p);
    }
  }

  // Push a 2D point outside all solid furniture colliders (including chair & sofa)
  _resolveCollisions(pos, ignoreIds = []) {
    const r = this.charRadius;
    for (const c of this.colliders) {
      if (ignoreIds.includes(c.id)) continue;
      const closestX = THREE.MathUtils.clamp(pos.x, c.minX, c.maxX);
      const closestZ = THREE.MathUtils.clamp(pos.z, c.minZ, c.maxZ);
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < r * r) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const push = r - dist;
          pos.x += (dx / dist) * push;
          pos.z += (dz / dist) * push;
        } else {
          // Inside AABB: push out along nearest edge
          const penL = Math.abs(pos.x - c.minX);
          const penR = Math.abs(c.maxX - pos.x);
          const penT = Math.abs(pos.z - c.minZ);
          const penB = Math.abs(c.maxZ - pos.z);
          const minPen = Math.min(penL, penR, penT, penB);
          if (minPen === penR) pos.x = c.maxX + r;
          else if (minPen === penL) pos.x = c.minX - r;
          else if (minPen === penB) pos.z = c.maxZ + r;
          else pos.z = c.minZ - r;
        }
      }
    }
    pos.x = THREE.MathUtils.clamp(pos.x, -2.35, 2.35);
    pos.z = THREE.MathUtils.clamp(pos.z, -2.35, 2.35);
    return pos;
  }

  _notifyChairState() {
    if (this.callbacks.onChairStateChange) {
      this.callbacks.onChairStateChange(this.isSeatedOnChair);
    }
  }

  // Stand up cleanly from the sofa to the front walkway
  standUpFromSofa(thenFn = null) {
    if (!this.isSeatedOnSofa) {
      if (thenFn) thenFn();
      return;
    }
    this.isSeatedOnSofa = false;
    this.state = 'idle';
    this.museGroup.position.y = 0;
    this.waypoints = [this.spots.sofaEntry.pos.clone()];
    this.charTargetPos.copy(this.spots.sofaEntry.pos);
    this.charTargetRotY = 0;
    this.pendingAfterWalk = thenFn;
  }

  // Stand up cleanly from the bed to the open left side
  getUpFromBed(thenFn = null) {
    if (!this.isLyingOnBed) {
      if (thenFn) thenFn();
      return;
    }
    this.isLyingOnBed = false;
    this.state = 'idle';
    this.museVisualRoot.rotation.x = 0;
    this.museGroup.position.set(this.spots.bedEntry.pos.x, 0, this.spots.bedEntry.pos.z);
    this.waypoints = [this.spots.bedEntry.pos.clone()];
    this.charTargetPos.copy(this.spots.bedEntry.pos);
    this.charTargetRotY = -Math.PI / 2;
    this.pendingAfterWalk = thenFn;
  }

  // Stand up cleanly from whichever seat/bed the character is currently using
  _standUpAnySeat(thenFn = null) {
    if (this.isSeatedOnChair) {
      this.standUpFromChair(thenFn);
      return;
    }
    if (this.isSeatedOnSofa) {
      this.standUpFromSofa(thenFn);
      return;
    }
    if (this.isLyingOnBed) {
      this.getUpFromBed(thenFn);
      return;
    }
    if (thenFn) thenFn();
  }

  // Lie cleanly on top of the bed (walk to left side of bed -> lie on back with head on pillow)
  lieOnBed() {
    if (this.isLyingOnBed) return;
    const goBed = () => {
      this.state = 'bed';
      this.waypoints = [this.spots.bedEntry.pos.clone()];
      this.charTargetPos.copy(this.spots.bedEntry.pos);
      this.charTargetRotY = this.spots.bed.rotY;
      this.pendingAfterWalk = () => {
        this.isLyingOnBed = true;
        this.charTargetPos.copy(this.spots.bed.pos);
        this.charTargetRotY = this.spots.bed.rotY;
      };
    };
    this._standUpAnySeat(goBed);
  }

  // Public API: Sit cleanly on the swivel chair (walk around solid chair -> enter from open side -> sit)
  sitOnChair() {
    if (this.isSeatedOnChair) return;
    const goSit = () => {
      this.state = 'working';
      this.pendingSitChair = true;
      this.waypoints = [this.spots.chairEntry.pos.clone()];
      this.charTargetPos.copy(this.spots.chairEntry.pos);
      this.charTargetRotY = this.spots.working.rotY;
      this.pendingAfterWalk = () => {
        this.isSeatedOnChair = true;
        this.pendingSitChair = false;
        this.charTargetPos.copy(this.spots.working.pos);
        this.charTargetRotY = this.spots.working.rotY;
        this._notifyChairState();
      };
    };
    if (this.isSeatedOnSofa) {
      this._standUpAnySeat(goSit);
    } else {
      goSit();
    }
  }

  // Sit cleanly on the black sofa (walk to open front edge -> mount cushion cleanly without clipping)
  sitOnSofa() {
    if (this.isSeatedOnSofa) return;
    const goSofa = () => {
      this.state = 'sofa';
      this.waypoints = [this.spots.sofaEntry.pos.clone()];
      this.charTargetPos.copy(this.spots.sofaEntry.pos);
      this.charTargetRotY = this.spots.sofa.rotY;
      this.pendingAfterWalk = () => {
        this.isSeatedOnSofa = true;
        this.charTargetPos.copy(this.spots.sofa.pos);
        this.charTargetRotY = this.spots.sofa.rotY;
      };
    };
    if (this.isSeatedOnChair) {
      this.standUpFromChair(goSofa);
    } else {
      goSofa();
    }
  }

  // Stand up cleanly from the chair to its open right side (never clipping through backrest)
  standUpFromChair(thenFn = null) {
    if (!this.isSeatedOnChair) {
      if (thenFn) thenFn();
      return;
    }
    this.isSeatedOnChair = false;
    this.pendingSitChair = false;
    this.state = 'idle';
    this._notifyChairState();
    this.museGroup.position.y = 0;
    this.waypoints = [this.spots.chairEntry.pos.clone()];
    this.charTargetPos.copy(this.spots.chairEntry.pos);
    this.charTargetRotY = 0;
    this.pendingAfterWalk = thenFn;
  }

  setState(newState) {
    if (newState === 'working') {
      if (this.isSeatedOnChair) {
        this.state = 'working';
      } else {
        this.sitOnChair();
      }
      return;
    }
    if (newState === 'sofa') {
      this.sitOnSofa();
      return;
    }
    if (newState === 'bed') {
      this.lieOnBed();
      return;
    }
    if (newState === 'completed') {
      this.state = 'completed';
      this.celebrateTimer = 1.4;
      if (!this.isSeatedOnChair) this.sitOnChair();
      return;
    }

    const goToSpot = () => {
      this.state = newState;
      const spot = this.spots[newState] || this.spots.vinyl;
      this.waypoints = [spot.pos.clone()];
      this.charTargetPos.copy(spot.pos);
      this.charTargetRotY = spot.rotY;
      this.pendingAfterWalk = null;
    };

    this._standUpAnySeat(goToSpot);
  }

  walkToPoint(point) {
    const dest = new THREE.Vector3(
      THREE.MathUtils.clamp(point.x, -2.15, 2.25),
      0,
      THREE.MathUtils.clamp(point.z, -1.35, 2.25)
    );
    // Clamp destination outside solid furniture (chair, sofa, desk, bed, vinyl, table)
    this._resolveCollisions(dest, []);

    const startWalk = () => {
      this.state = 'idle';
      this.pendingSitChair = false;
      this.waypoints = [dest.clone()];
      this.charTargetPos.copy(dest);
      const dx = dest.x - this.museGroup.position.x;
      const dz = dest.z - this.museGroup.position.z;
      if (Math.hypot(dx, dz) > 0.05) {
        this.charTargetRotY = Math.atan2(dx, dz);
      }
      this.pendingAfterWalk = null;
    };

    this._standUpAnySeat(startWalk);

    // Show subtle floor ripple ring at resolved walkable spot
    if (this.walkRing) {
      this.walkRing.position.set(dest.x, 0.025, dest.z);
      this.walkRingTimer = 0.7;
    }
  }

  pingMuse() {
    this.celebrateTimer = 0.9;
  }

  toggleLamp(forceValue) {
    this.lampOn = typeof forceValue === 'boolean' ? forceValue : !this.lampOn;
    this._applyLampVisuals();
    return this.lampOn;
  }

  _applyLampVisuals() {
    this.floorLampLight.intensity = this.lampOn ? 2.6 : 0;
    this.lampShadeMat.emissiveIntensity = this.lampOn ? 0.9 : 0;
  }

  setLightingMode(mode) {
    this.lightingMode = mode;
    document.body.dataset.theme = mode;

    if (mode === 'day') {
      this.scene.background.set('#f6f6f3');
      this.ambientLight.intensity = 0.85;
      this.ambientLight.color.set('#ffffff');
      this.sunLight.intensity = 1.45;
      this.sunLight.color.set('#fff8ee');
      this.windowGlassMat.emissive.set('#bae6fd');
      this.windowGlassMat.emissiveIntensity = 0.35;
      this.lampOn = false;
    } else if (mode === 'dusk') {
      this.scene.background.set('#efe5dc');
      this.ambientLight.intensity = 0.65;
      this.ambientLight.color.set('#fde68a');
      this.sunLight.intensity = 1.15;
      this.sunLight.color.set('#fb923c');
      this.windowGlassMat.emissive.set('#fdba74');
      this.windowGlassMat.emissiveIntensity = 0.55;
      this.lampOn = true;
    } else {
      this.scene.background.set('#12151e');
      this.ambientLight.intensity = 0.35;
      this.ambientLight.color.set('#93c5fd');
      this.sunLight.intensity = 0.28;
      this.sunLight.color.set('#60a5fa');
      this.windowGlassMat.emissive.set('#1e3a8a');
      this.windowGlassMat.emissiveIntensity = 0.45;
      this.lampOn = true;
    }
    this._applyLampVisuals();
  }

  resetCamera() {
    this.cameraResetAnim = {
      t: 0,
      startPos: this.camera.position.clone(),
      startZoom: this.camera.zoom,
      startTarget: this.controls.target.clone(),
    };
  }

  _bindEvents() {
    window.addEventListener('resize', () => this._onResize());

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    });

    dom.addEventListener('pointerup', (e) => {
      const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      if (dist > 6) return; // Was a drag, not a click

      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.interactables, false);
      if (hits.length > 0 && this.callbacks.onInteract) {
        const hit = hits[0];
        const { interactType, interactLabel } = hit.object.userData;
        this.callbacks.onInteract(interactType, interactLabel, hit.point);
      }
    });
  }

  _onResize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const aspect = w / h;
    this.frustumSize = aspect < 0.8 ? 10.5 : 8.8;

    this.camera.left = (-this.frustumSize * aspect) / 2;
    this.camera.right = (this.frustumSize * aspect) / 2;
    this.camera.top = this.frustumSize / 2;
    this.camera.bottom = -this.frustumSize / 2;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;

    // 1. Constant-speed walking with solid furniture collision + smooth sit/stand mounting
    const hasSkeletalAnim = Boolean(this.mixer && Object.keys(this.actions).length > 0);
    if (this.mixer) {
      this.mixer.update(dt);
    }

    const dx = this.charTargetPos.x - this.museGroup.position.x;
    const dz = this.charTargetPos.z - this.museGroup.position.z;
    const horizDist = Math.hypot(dx, dz);
    const isMoving = horizDist > 0.04;

    let desiredRotY = this.charTargetRotY;
    if (this.isSeatedOnChair) {
      // Smoothly slide onto exact chair seat center without clipping
      this.museGroup.position.lerp(this.spots.working.pos, Math.min(1, dt * 8));
      desiredRotY = this.spots.working.rotY;
      this.museVisualRoot.rotation.x = 0;
    } else if (this.isSeatedOnSofa) {
      // Smoothly slide onto exact sofa cushion without clipping
      this.museGroup.position.lerp(this.spots.sofa.pos, Math.min(1, dt * 8));
      desiredRotY = this.spots.sofa.rotY;
      this.museVisualRoot.rotation.x = THREE.MathUtils.lerp(this.museVisualRoot.rotation.x, 0, Math.min(1, dt * 10));
    } else if (this.isLyingOnBed) {
      // Smoothly lie supine on top of mattress with head centered on pillow (Rx = -90 deg -> face UP)
      this.museGroup.position.lerp(this.spots.bed.pos, Math.min(1, dt * 7));
      desiredRotY = this.spots.bed.rotY;
      this.museVisualRoot.rotation.x = THREE.MathUtils.lerp(this.museVisualRoot.rotation.x, -Math.PI / 2, Math.min(1, dt * 8));
    } else if (isMoving) {
      const step = Math.min(horizDist, this.walkSpeed * dt);
      const nextPos = this.museGroup.position.clone();
      nextPos.x += (dx / horizDist) * step;
      nextPos.z += (dz / horizDist) * step;
      nextPos.y = THREE.MathUtils.lerp(nextPos.y, this.charTargetPos.y, Math.min(1, dt * 8));

      // Enforce solid chair, sofa & furniture collision while walking!
      this._resolveCollisions(nextPos, []);

      // If blocked by solid furniture and not making progress toward target, stop cleanly beside it
      const movedDist = Math.hypot(nextPos.x - this.museGroup.position.x, nextPos.z - this.museGroup.position.z);
      this.museGroup.position.copy(nextPos);
      if (movedDist < step * 0.15 && horizDist < 0.45) {
        this.charTargetPos.copy(this.museGroup.position);
      }

      // Face the direction of travel while walking
      if (movedDist > 0.001) {
        desiredRotY = Math.atan2(dx, dz);
      }
      if (!hasSkeletalAnim) {
        this.museVisualRoot.position.y = Math.abs(Math.sin(t * 14)) * 0.1;
        this.museVisualRoot.rotation.x = 0.08;
      }
    } else {
      this.museGroup.position.copy(this.charTargetPos);
      this.museVisualRoot.rotation.x = 0;
      if (this.pendingAfterWalk) {
        const fn = this.pendingAfterWalk;
        this.pendingAfterWalk = null;
        fn();
      }
    }

    // Smooth angle lerp
    let angleDiff = desiredRotY - this.museGroup.rotation.y;
    while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
    while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
    this.museGroup.rotation.y += angleDiff * Math.min(1, dt * (isMoving ? 10 : 8));

    // Show open book prop only when reading on sofa; show tucked duvet + taken-off boots only when in bed
    if (this.readingBook) {
      this.readingBook.visible = this.isSeatedOnSofa;
    }
    if (this.tuckedBlanket) {
      this.tuckedBlanket.visible = this.isLyingOnBed;
    }
    if (this.bedsideBoots) {
      this.bedsideBoots.visible = this.isLyingOnBed;
    }

    // Proximity checks: only show & allow chair [F] and sofa [E] prompts when near or seated
    const distToChair = Math.hypot(
      this.museGroup.position.x - this.chairCenter.x,
      this.museGroup.position.z - this.chairCenter.z
    );
    this.isNearChair = this.isSeatedOnChair || distToChair <= this.chairInteractRadius;

    const distToSofa = Math.hypot(
      this.museGroup.position.x - this.sofaCenter.x,
      this.museGroup.position.z - this.sofaCenter.z
    );
    this.isNearSofa = this.isSeatedOnSofa || distToSofa <= this.sofaInteractRadius;

    const distToBed = Math.hypot(
      this.museGroup.position.x - this.bedCenter.x,
      this.museGroup.position.z - this.bedCenter.z
    );
    this.isNearBed = this.isLyingOnBed || distToBed <= this.bedInteractRadius;

    // Project 3D chair, sofa & bed interaction anchors to 2D viewport screen coords
    if (this.callbacks.onUpdateChairPrompt) {
      const proj = this.chairPromptAnchor.clone().project(this.camera);
      const sx = (proj.x * 0.5 + 0.5) * this.container.clientWidth;
      const sy = (-proj.y * 0.5 + 0.5) * this.container.clientHeight;
      this.callbacks.onUpdateChairPrompt(sx, sy, this.isSeatedOnChair, this.isNearChair);
    }
    if (this.callbacks.onUpdateSofaPrompt) {
      const proj = this.sofaPromptAnchor.clone().project(this.camera);
      const sx = (proj.x * 0.5 + 0.5) * this.container.clientWidth;
      const sy = (-proj.y * 0.5 + 0.5) * this.container.clientHeight;
      this.callbacks.onUpdateSofaPrompt(sx, sy, this.isSeatedOnSofa, this.isNearSofa);
    }
    if (this.callbacks.onUpdateBedPrompt) {
      const proj = this.bedPromptAnchor.clone().project(this.camera);
      const sx = (proj.x * 0.5 + 0.5) * this.container.clientWidth;
      const sy = (-proj.y * 0.5 + 0.5) * this.container.clientHeight;
      this.callbacks.onUpdateBedPrompt(sx, sy, this.isLyingOnBed, this.isNearBed);
    }

    // Animate floor click ripple ring
    if (this.walkRing && this.walkRingTimer > 0) {
      this.walkRingTimer = Math.max(0, this.walkRingTimer - dt);
      const progress = 1 - this.walkRingTimer / 0.7;
      this.walkRing.scale.setScalar(0.6 + progress * 1.1);
      this.walkRing.material.opacity = (1 - progress) * 0.45;
    }

    // 2. State-specific character animations
    if (this.celebrateTimer > 0) {
      this.celebrateTimer = Math.max(0, this.celebrateTimer - dt);
    }

    if (hasSkeletalAnim) {
      this._playSkeletalAction(this._desiredActionName(isMoving));
      // Keep root completely steady so standing never wobbles
      this.museVisualRoot.position.y = 0;
      this.museVisualRoot.scale.set(1, 1, 1);
      this.museGroup.rotation.z = 0;
    } else if (!isMoving) {
      if (this.celebrateTimer > 0) {
        const hop = Math.abs(Math.sin(t * 11)) * 0.22;
        this.museVisualRoot.position.y = hop;
        this.museVisualRoot.scale.set(1, 1 + hop * 0.18, 1);
        this.leftArm.rotation.x = -0.9;
        this.rightArm.rotation.x = -0.9;
      } else if (this.state === 'working') {
        this.museVisualRoot.position.y = Math.sin(t * 6.5) * 0.018;
        this.museVisualRoot.rotation.x = 0.06 + Math.sin(t * 10) * 0.02;
        this.museVisualRoot.scale.set(1, 1 + Math.sin(t * 3.5) * 0.012, 1);
        this.leftArm.rotation.x = -0.85 + Math.sin(t * 18) * 0.22;
        this.rightArm.rotation.x = -0.85 + Math.cos(t * 18) * 0.22;
      } else if (this.state === 'vinyl') {
        this.museVisualRoot.position.y = Math.sin(t * 4.2) * 0.03;
        this.museGroup.rotation.z = Math.sin(t * 2.4) * 0.08;
        this.museVisualRoot.scale.set(1, 1, 1);
        this.leftArm.rotation.x = Math.sin(t * 4.2) * 0.25;
        this.rightArm.rotation.x = -Math.sin(t * 4.2) * 0.25;
      } else {
        this.museVisualRoot.position.y = Math.sin(t * 2.4) * 0.018;
        this.museGroup.rotation.z *= 0.9;
        this.museVisualRoot.scale.set(1, 1 + Math.sin(t * 2.2) * 0.012, 1);
        this.leftArm.rotation.x = -0.15;
        this.rightArm.rotation.x = -0.15;
      }
    }
    if (!hasSkeletalAnim && this.state !== 'vinyl') {
      this.museGroup.rotation.z *= 0.88;
    }

    // 3. Eye blinking
    this.blinkTimer += dt;
    if (this.blinkTimer > this.nextBlink) {
      const blinkPhase = this.blinkTimer - this.nextBlink;
      const scaleY = blinkPhase < 0.12 ? 0.15 : 1;
      this.leftEye.scale.y = scaleY;
      this.rightEye.scale.y = scaleY;
      if (blinkPhase > 0.15) {
        this.blinkTimer = 0;
        this.nextBlink = 2.4 + Math.random() * 2.5;
      }
    }

    // 4. Vinyl spinning & live monitor refresh
    if (this.vinylGroup) {
      const spinSpeed = this.state === 'vinyl' ? 2.4 : 0.45;
      this.vinylGroup.rotation.y -= dt * spinSpeed;
    }
    if (Math.floor(t * 10) !== Math.floor((t - dt) * 10)) {
      this._drawMonitorScreen(t);
    }

    // 5. Floating focus / music particles
    const showParticles = this.state === 'working' || this.state === 'vinyl' || this.celebrateTimer > 0;
    this.particles.forEach((p, idx) => {
      if (!showParticles) {
        p.material.opacity *= 0.85;
        return;
      }
      const cycle = (t * 0.9 + p.userData.phase) % 2.2;
      const anchor = this.state === 'vinyl'
        ? new THREE.Vector3(-2.45, 0.95, 1.25)
        : this.museGroup.position.clone().add(new THREE.Vector3(0, 0.95, 0));

      p.position.set(
        anchor.x + Math.sin(t * 2 + idx) * 0.26,
        anchor.y + cycle * 0.45,
        anchor.z + Math.cos(t * 2 + idx) * 0.26
      );
      p.material.color.set(this.state === 'vinyl' ? '#f59e0b' : '#60a5fa');
      p.material.opacity = Math.sin((cycle / 2.2) * Math.PI) * 0.78;
    });

    // 6. Camera reset interpolation
    if (this.cameraResetAnim) {
      this.cameraResetAnim.t += dt * 3.2;
      const k = Math.min(1, this.cameraResetAnim.t);
      const ease = 1 - Math.pow(1 - k, 3);
      this.camera.position.lerpVectors(this.cameraResetAnim.startPos, this.defaultCamPos, ease);
      this.controls.target.lerpVectors(this.cameraResetAnim.startTarget, this.defaultTarget, ease);
      this.camera.zoom = THREE.MathUtils.lerp(this.cameraResetAnim.startZoom, 1, ease);
      this.camera.updateProjectionMatrix();
      if (k >= 1) this.cameraResetAnim = null;
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
