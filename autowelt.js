/* ============================================================
   FMPlays – autowelt.js  (Babylon.js 3D Auto-Welt)
   GLB-Loader (auto.glb) + DefaultRenderingPipeline (CarX)
   + Sub-Step-Kollision mit Abprallen an Gebäuden & Laternen
   ============================================================ */
(function(){
  "use strict";

  let engine, scene, camera, glowLayer, defaultPipeline;
  let carRoot;
  let carBodyParts = {};
  let carWheels = [];
  let glbWheelMeshes = [];
  let headlightCones = [];
  let ground;
  let buildings = [];
  let circleObstacles = [];
  let sunLight;
  let shadowGen;
  let carLoadToken = 0;
  let impactShake = 0;
  let infoBannerEl = null;
  let infoBannerTimer = null;

  const gasStationPos = new BABYLON.Vector3(45, 0, -30);

  const keys = Object.create(null);
  let gameActive = false;

  const car = {
    heading: 0,
    speed: 0,
    steer: 0,
    gear: 1,
    rpm: 800,
    autoGear: true,
    wheelRoll: 0,
    gearCooldown: 0,
    position: new BABYLON.Vector3(0, 0, -30)
  };

  let currentCarId = 'deno';
  let fuel = 50;
  let inGasZone = false;

  const CAR_BRAKE = 24;
  const CAR_MAX_STEER = 1.8;
  const GEAR_MAX_MS = [0, 12.5, 21, 31, 40, 52];
  const GEAR_MAX_KMH = [0, 45, 75, 110, 145, 185];
  const FUEL_BURN_IDLE = 0.003;
  const FUEL_BURN_DRIVE = 0.05;

  const STREETS_X = [-80, -40, 0, 40, 80];
  const STREETS_Z = [-80, -40, 0, 40, 80];
  const ROAD_WIDTH = 10;
  const WORLD_SIZE = 400;

  /* ============================================================
     UNTERE INFO-LEISTE (z. B. bei file://-Protokoll-Blockade)
     ============================================================ */
  function hideBottomInfo(){
    if(infoBannerTimer){
      clearTimeout(infoBannerTimer);
      infoBannerTimer = null;
    }
    if(infoBannerEl){
      infoBannerEl.remove();
      infoBannerEl = null;
    }
  }

  function showBottomInfo(message, durationMs){
    hideBottomInfo();
    const el = document.createElement('div');
    el.id = 'autowelt-glb-info';
    el.style.cssText = [
      'position:fixed',
      'bottom:58px',
      'left:50%',
      'transform:translateX(-50%)',
      'z-index:55',
      'max-width:min(560px, calc(100vw - 32px))',
      'padding:10px 16px',
      'border-radius:12px',
      'background:rgba(12,18,30,0.92)',
      'backdrop-filter:blur(10px)',
      'border:1px solid #f59e0b',
      'color:#fde68a',
      'font-size:13px',
      'font-weight:600',
      'line-height:1.4',
      'text-align:center',
      'box-shadow:0 10px 30px rgba(0,0,0,0.55)',
      'pointer-events:auto',
      'display:flex',
      'align-items:center',
      'gap:10px'
    ].join(';');

    const textSpan = document.createElement('span');
    textSpan.textContent = message;
    el.appendChild(textSpan);

    const closeBtn = document.createElement('button');
    closeBtn.textContent = '✕';
    closeBtn.style.cssText = [
      'background:transparent',
      'border:1px solid rgba(253,230,138,0.35)',
      'color:#fde68a',
      'border-radius:6px',
      'padding:2px 7px',
      'font-size:12px',
      'cursor:pointer',
      'flex-shrink:0'
    ].join(';');
    closeBtn.onclick = hideBottomInfo;
    el.appendChild(closeBtn);

    document.body.appendChild(el);
    infoBannerEl = el;

    if(durationMs !== 0){
      infoBannerTimer = setTimeout(hideBottomInfo, durationMs || 9000);
    }
  }

  /* ============================================================
     GLTF / GLB LOADER SICHERSTELLEN
     ============================================================ */
  function ensureGltfLoader(){
    if(BABYLON.SceneLoader && BABYLON.SceneLoader.IsPluginForExtensionAvailable('.glb')){
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-babylon-loaders="1"]');
      if(existing){
        if(BABYLON.SceneLoader && BABYLON.SceneLoader.IsPluginForExtensionAvailable('.glb')){
          resolve();
          return;
        }
        existing.addEventListener('load', () => {
          if(BABYLON.SceneLoader && BABYLON.SceneLoader.IsPluginForExtensionAvailable('.glb')) resolve();
          else reject(new Error('GLB-Plugin konnte nicht registriert werden.'));
        }, { once: true });
        existing.addEventListener('error', () => reject(new Error('Babylon-Loader konnte nicht geladen werden.')), { once: true });
        return;
      }

      const script = document.createElement('script');
      script.src = 'https://cdn.babylonjs.com/loaders/babylonjs.loaders.min.js';
      script.dataset.babylonLoaders = '1';
      script.onload = () => {
        if(BABYLON.SceneLoader && BABYLON.SceneLoader.IsPluginForExtensionAvailable('.glb')){
          resolve();
        } else {
          reject(new Error('GLB-Plugin nicht verfügbar.'));
        }
      };
      script.onerror = () => reject(new Error('Babylon-GLTF-Loader nicht erreichbar.'));
      document.head.appendChild(script);
    });
  }

  /* ============================================================
     AUDIO – Satter tiefer Bass-Motorensound
     ============================================================ */
  let audioCtx = null;
  let engineAudio = null;

  function initAudio(){
    if(audioCtx) return;
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); }
    catch(e){ return; }

    const osc1 = audioCtx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 42;

    const osc2 = audioCtx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 43;

    const osc3 = audioCtx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.value = 21;

    const lp = audioCtx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 200;
    lp.Q.value = 3.5;

    const gain = audioCtx.createGain();
    gain.gain.value = 0;

    osc1.connect(lp);
    osc2.connect(lp);
    osc3.connect(lp);
    lp.connect(gain);
    gain.connect(audioCtx.destination);

    osc1.start(); osc2.start(); osc3.start();

    engineAudio = { osc1, osc2, osc3, lp, gain };
  }

  function updateEngineAudio(rpm, throttle, exhaustLevel){
    if(!audioCtx || !engineAudio) return;
    const t = audioCtx.currentTime;
    const baseFreq = 34 + rpm * 0.072;
    engineAudio.osc1.frequency.setTargetAtTime(baseFreq, t, 0.05);
    engineAudio.osc2.frequency.setTargetAtTime(baseFreq * 1.01, t, 0.05);
    engineAudio.osc3.frequency.setTargetAtTime(baseFreq * 0.5, t, 0.05);
    engineAudio.lp.frequency.setTargetAtTime(160 + rpm * 0.06 + exhaustLevel * 80, t, 0.06);
    const targetGain = 0.055 + Math.max(0, throttle) * 0.12 + exhaustLevel * 0.02;
    engineAudio.gain.gain.setTargetAtTime(targetGain, t, 0.08);
  }

  function stopAudio(){
    if(!audioCtx || !engineAudio) return;
    try {
      engineAudio.gain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.15);
      setTimeout(() => {
        if(engineAudio){
          try { engineAudio.osc1.stop(); } catch(e){}
          try { engineAudio.osc2.stop(); } catch(e){}
          try { engineAudio.osc3.stop(); } catch(e){}
          engineAudio = null;
        }
        if(audioCtx){ try { audioCtx.close(); } catch(e){} audioCtx = null; }
      }, 300);
    } catch(e){}
  }

  /* ============================================================
     TEXTUR-GENERATOREN
     ============================================================ */
  function createAsphaltTexture(size){
    size = size || 2048;
    const dt = new BABYLON.DynamicTexture('asphaltTex', { width: size, height: size }, scene, true);
    const ctx = dt.getContext();

    ctx.fillStyle = '#1c1c20';
    ctx.fillRect(0, 0, size, size);

    // Grain noise
    const imgData = ctx.getImageData(0, 0, size, size);
    const data = imgData.data;
    for(let i = 0; i < data.length; i += 4){
      const n = (Math.random() - 0.5) * 34;
      data[i]   = Math.max(0, Math.min(255, data[i]   + n));
      data[i+1] = Math.max(0, Math.min(255, data[i+1] + n));
      data[i+2] = Math.max(0, Math.min(255, data[i+2] + n));
    }
    ctx.putImageData(imgData, 0, 0);

    const worldToTex = (w) => (w + WORLD_SIZE/2) / WORLD_SIZE * size;
    const roadPx = ROAD_WIDTH / WORLD_SIZE * size;

    // Roads (darker asphalt)
    ctx.fillStyle = '#111116';
    STREETS_X.forEach(x => {
      const px = worldToTex(x);
      ctx.fillRect(px - roadPx/2, 0, roadPx, size);
    });
    STREETS_Z.forEach(z => {
      const py = worldToTex(z);
      ctx.fillRect(0, py - roadPx/2, size, roadPx);
    });

    // Curb stripes (red-white) on road edges
    STREETS_X.forEach(x => {
      const px = worldToTex(x);
      const stripeW = 3;
      for(let yy = 0; yy < size; yy += 16){
        ctx.fillStyle = (Math.floor(yy/16) % 2 === 0) ? '#c02828' : '#dcdcdc';
        ctx.fillRect(px - roadPx/2 - stripeW - 2, yy, stripeW, 16);
        ctx.fillRect(px + roadPx/2 + 2, yy, stripeW, 16);
      }
    });
    STREETS_Z.forEach(z => {
      const py = worldToTex(z);
      const stripeW = 3;
      for(let xx = 0; xx < size; xx += 16){
        ctx.fillStyle = (Math.floor(xx/16) % 2 === 0) ? '#c02828' : '#dcdcdc';
        ctx.fillRect(xx, py - roadPx/2 - stripeW - 2, 16, stripeW);
        ctx.fillRect(xx, py + roadPx/2 + 2, 16, stripeW);
      }
    });

    // Center dashed yellow lines
    ctx.fillStyle = '#e0c050';
    const dashLen = 22, gapLen = 22;
    STREETS_X.forEach(x => {
      const px = worldToTex(x);
      for(let yy = 0; yy < size; yy += dashLen + gapLen){
        ctx.fillRect(px - 2, yy, 4, dashLen);
      }
    });
    STREETS_Z.forEach(z => {
      const py = worldToTex(z);
      for(let xx = 0; xx < size; xx += dashLen + gapLen){
        ctx.fillRect(xx, py - 2, dashLen, 4);
      }
    });

    // Edge solid white lines
    ctx.fillStyle = 'rgba(240,240,240,0.85)';
    STREETS_X.forEach(x => {
      const px = worldToTex(x);
      ctx.fillRect(px - roadPx/2 + 6, 0, 2, size);
      ctx.fillRect(px + roadPx/2 - 8, 0, 2, size);
    });
    STREETS_Z.forEach(z => {
      const py = worldToTex(z);
      ctx.fillRect(0, py - roadPx/2 + 6, size, 2);
      ctx.fillRect(0, py + roadPx/2 - 8, size, 2);
    });

    dt.update();
    return dt;
  }

  function createRimTexture(){
    const size = 256;
    const dt = new BABYLON.DynamicTexture('rimTex', { width: size, height: size }, scene, false);
    const ctx = dt.getContext();

    ctx.fillStyle = '#0a0a0c';
    ctx.fillRect(0, 0, size, size);

    ctx.fillStyle = '#b8b8c0';
    ctx.beginPath();
    ctx.arc(128, 128, 122, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#15151a';
    ctx.beginPath();
    ctx.arc(128, 128, 96, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#cfcfd6';
    for(let i = 0; i < 5; i++){
      ctx.save();
      ctx.translate(128, 128);
      ctx.rotate(i * Math.PI * 2 / 5 - Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(-16, 0);
      ctx.lineTo(16, 0);
      ctx.lineTo(9, -92);
      ctx.lineTo(-9, -92);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.fillStyle = '#8a8a92';
    ctx.beginPath();
    ctx.arc(128, 128, 34, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffc531';
    ctx.beginPath();
    ctx.arc(128, 128, 16, 0, Math.PI * 2);
    ctx.fill();

    dt.update();
    return dt;
  }

  /* ============================================================
     BABYLON INIT + CARX RENDERING PIPELINE
     ============================================================ */
  function initBabylon(){
    FM.disposeCurrentEngine();
    engine = new BABYLON.Engine(FM.canvas, true, {
      preserveDrawingBuffer: true, stencil: true, antialias: true
    });
    const gfx = FM.GFX[FM.state.graphics] || { hwScale: 1.0, shadows: true, shadowMap: 1024 };
    engine.setHardwareScalingLevel(gfx.hwScale);
    FM.currentEngine = engine;

    scene = new BABYLON.Scene(engine);
    scene.clearColor = new BABYLON.Color4(0.38, 0.58, 0.84, 1);
    scene.fogMode = BABYLON.Scene.FOGMODE_LINEAR;
    scene.fogColor = new BABYLON.Color3(0.52, 0.68, 0.86);
    scene.fogStart = 95;
    scene.fogEnd = 330;

    // Fallback-ImageProcessing (falls Pipeline nicht aktiv)
    scene.imageProcessingConfiguration.toneMappingEnabled = true;
    scene.imageProcessingConfiguration.toneMappingType = BABYLON.ImageProcessingConfiguration.TONEMAPPING_ACES;
    scene.imageProcessingConfiguration.exposure = 1.15;
    scene.imageProcessingConfiguration.contrast = 1.1;

    // Prefiltered PBR Environment für glänzende Lack-Spiegelungen
    try {
      scene.environmentTexture = BABYLON.CubeTexture.CreateFromPrefilteredData(
        "https://assets.babylonjs.com/environments/environmentSpecular.env", scene
      );
      scene.environmentIntensity = 1.15;
    } catch(e){ console.warn('Env texture failed:', e); }

    // Camera
    camera = new BABYLON.FreeCamera('cam', new BABYLON.Vector3(0, 5, -45), scene);
    camera.minZ = 0.1;
    camera.maxZ = 900;
    camera.fov = 0.85;

    // DefaultRenderingPipeline (CarX-Grafik: Bloom, FXAA, ACES-ToneMapping)
    if(typeof BABYLON.DefaultRenderingPipeline === 'function'){
      defaultPipeline = new BABYLON.DefaultRenderingPipeline(
        'carxPipeline',
        true,
        scene,
        [camera]
      );
      // FXAA-Kantenglättung + MSAA
      defaultPipeline.fxaaEnabled = true;
      defaultPipeline.samples = gfx.shadows ? 4 : 1;

      // Bloom für Scheinwerfer, Rücklichter & Lack-Glanzpunkte
      defaultPipeline.bloomEnabled = true;
      defaultPipeline.bloomThreshold = 0.72;
      defaultPipeline.bloomWeight = 0.48;
      defaultPipeline.bloomKernel = 64;
      defaultPipeline.bloomScale = 0.5;

      // ACES ToneMapping & CarX-Kontrast
      defaultPipeline.imageProcessingEnabled = true;
      defaultPipeline.imageProcessing.toneMappingEnabled = true;
      defaultPipeline.imageProcessing.toneMappingType = BABYLON.ImageProcessingConfiguration.TONEMAPPING_ACES;
      defaultPipeline.imageProcessing.exposure = 1.16;
      defaultPipeline.imageProcessing.contrast = 1.12;
      defaultPipeline.imageProcessing.vignetteEnabled = true;
      defaultPipeline.imageProcessing.vignetteWeight = 1.1;
      defaultPipeline.imageProcessing.vignetteStretch = 0.5;
      defaultPipeline.imageProcessing.vignetteColor = new BABYLON.Color4(0, 0, 0, 1);

      // Leichte Schärfung
      defaultPipeline.sharpenEnabled = true;
      defaultPipeline.sharpen.edgeAmount = 0.22;
      defaultPipeline.sharpen.colorAmount = 1.0;
    }

    // Lights
    const hemi = new BABYLON.HemisphericLight('hemi', new BABYLON.Vector3(0, 1, 0), scene);
    hemi.intensity = 0.52;
    hemi.groundColor = new BABYLON.Color3(0.24, 0.28, 0.38);

    sunLight = new BABYLON.DirectionalLight('sun', new BABYLON.Vector3(-0.5, -1, -0.35), scene);
    sunLight.position = new BABYLON.Vector3(35, 70, -5);
    sunLight.intensity = 1.25;
    sunLight.diffuse = new BABYLON.Color3(1.0, 0.96, 0.88);
    sunLight.autoUpdateExtends = false;
    sunLight.orthoLeft = -65;
    sunLight.orthoRight = 65;
    sunLight.orthoTop = 65;
    sunLight.orthoBottom = -65;
    sunLight.shadowMinZ = 1;
    sunLight.shadowMaxZ = 220;

    // Fill light
    const fill = new BABYLON.DirectionalLight('fill', new BABYLON.Vector3(0.4, -0.8, 0.5), scene);
    fill.intensity = 0.35;
    fill.diffuse = new BABYLON.Color3(0.65, 0.75, 1.0);

    // Echtzeit-Schatten
    const shadowSize = gfx.shadowMap || 1024;
    shadowGen = new BABYLON.ShadowGenerator(shadowSize, sunLight);
    shadowGen.useBlurExponentialShadowMap = true;
    shadowGen.blurKernel = 20;
    shadowGen.darkness = 0.32;

    // GlowLayer (Scheinwerfer, Rücklichter, Neon, Fenster)
    glowLayer = new BABYLON.GlowLayer('glow', scene, {
      mainTextureFixedSize: 512,
      blurKernelSize: 32
    });
    glowLayer.intensity = 0.65;

    buildCity();
    buildCar(currentCarId);

    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearKeys);

    let last = performance.now();
    engine.runRenderLoop(() => {
      const now = performance.now();
      let dt = (now - last) / 1000;
      last = now;
      if(dt > 0.1) dt = 0.1;
      if(gameActive && scene && scene.activeCamera){
        update(dt);
        scene.render();
      }
    });
  }

  function onResize(){ if(engine) engine.resize(); }

  function clearKeys(){
    for(const k in keys) keys[k] = false;
  }

  function onKeyDown(e){
    const k = e.key.toLowerCase();
    keys[k] = true;
    if(e.key === ' '){ keys[' '] = true; e.preventDefault(); }
    if(k === 'g'){ car.autoGear = !car.autoGear; FM.toast(car.autoGear ? 'Automatik' : 'Manuell (Q/E)'); }
    if(k === 'r'){ resetCar(); FM.toast('Auto zurückgesetzt'); }
    if(k === 't'){ openTuningModal(); }
    if(k === 'b'){ openDealerModal(); }
    if(k === 'e' && !car.autoGear && car.gearCooldown <= 0){ shiftUp(); }
    if(k === 'q' && !car.autoGear && car.gearCooldown <= 0){ shiftDown(); }
  }
  function onKeyUp(e){
    keys[e.key.toLowerCase()] = false;
    if(e.key === ' ') keys[' '] = false;
  }

  function shiftUp(){ if(car.gear < 5){ car.gear++; car.gearCooldown = 0.3; } }
  function shiftDown(){ if(car.gear > 1){ car.gear--; car.gearCooldown = 0.3; } }

  function resetCar(){
    car.position.set(0, 0, -30);
    car.heading = 0; car.speed = 0; car.steer = 0; car.gear = 1;
    impactShake = 0;
  }

  /* ============================================================
     STADT + KOLLISIONSOBJEKTE (Gebäude, Laternen, Bäume, Zapfsäule)
     ============================================================ */
  function buildCity(){
    buildings = [];
    circleObstacles = [];

    const gfx = FM.GFX[FM.state.graphics] || { shadows: true };
    const highQuality = (gfx.shadows === true);

    // ---- GROUND ----
    const texSize = highQuality ? 2048 : 1024;
    const asphaltTex = createAsphaltTexture(texSize);

    ground = BABYLON.MeshBuilder.CreateGround('ground', {
      width: WORLD_SIZE, height: WORLD_SIZE, subdivisions: 4
    }, scene);
    ground.receiveShadows = true;

    const gMat = new BABYLON.PBRMaterial('gmat', scene);
    gMat.albedoTexture = asphaltTex;
    gMat.metallic = 0.06;
    gMat.roughness = 0.78;
    gMat.reflectionTexture = scene.environmentTexture;
    gMat.reflectionIntensity = 0.45;
    ground.material = gMat;

    // Grass ring around the outside
    const grassMat = new BABYLON.PBRMaterial('gr', scene);
    grassMat.albedoColor = new BABYLON.Color3(0.14, 0.28, 0.14);
    grassMat.metallic = 0.0;
    grassMat.roughness = 0.95;
    const grass = BABYLON.MeshBuilder.CreateGround('grass', { width: 900, height: 900 }, scene);
    grass.position.y = -0.06;
    grass.material = grassMat;

    // ---- BUILDINGS (PBR glass skyscrapers) ----
    const glassColors = [
      new BABYLON.Color3(0.18, 0.28, 0.42),
      new BABYLON.Color3(0.22, 0.24, 0.30),
      new BABYLON.Color3(0.30, 0.35, 0.42),
      new BABYLON.Color3(0.16, 0.22, 0.32),
      new BABYLON.Color3(0.25, 0.30, 0.36)
    ];
    const windowEmissiveColors = [
      new BABYLON.Color3(0.9, 0.75, 0.35),
      new BABYLON.Color3(0.4, 0.7, 1.0),
      new BABYLON.Color3(1.0, 0.55, 0.3),
      new BABYLON.Color3(0.7, 1.0, 0.6)
    ];

    const blocksX = [-60, -20, 20, 60];
    const blocksZ = [-60, -20, 20, 60];

    blocksX.forEach(bx => {
      blocksZ.forEach(bz => {
        const count = 2 + Math.floor(Math.random() * 2);
        for(let i = 0; i < count; i++){
          const w = 6 + Math.random() * 8;
          const d = 6 + Math.random() * 8;
          const h = 10 + Math.random() * 40;
          const offX = (Math.random() - 0.5) * 18;
          const offZ = (Math.random() - 0.5) * 18;
          const bxPos = bx + offX;
          const bzPos = bz + offZ;

          if(BABYLON.Vector3.Distance(new BABYLON.Vector3(bxPos, 0, bzPos), gasStationPos) < 22) continue;

          const bMesh = BABYLON.MeshBuilder.CreateBox('b', { width: w, height: h, depth: d }, scene);
          bMesh.position.set(bxPos, h/2, bzPos);
          bMesh.receiveShadows = true;
          if(shadowGen) shadowGen.addShadowCaster(bMesh);

          const bMat = new BABYLON.PBRMaterial('bm', scene);
          const gc = glassColors[Math.floor(Math.random() * glassColors.length)];
          bMat.albedoColor = gc;
          bMat.metallic = 0.85;
          bMat.roughness = 0.14;
          bMat.reflectionTexture = scene.environmentTexture;
          bMat.reflectionIntensity = 1.1;
          bMat.clearCoat.isEnabled = true;
          bMat.clearCoat.intensity = 0.9;
          bMat.clearCoat.roughness = 0.05;
          bMesh.material = bMat;

          buildings.push({
            mesh: bMesh,
            minX: bxPos - w/2, maxX: bxPos + w/2,
            minZ: bzPos - d/2, maxZ: bzPos + d/2
          });

          const windowColor = windowEmissiveColors[Math.floor(Math.random() * windowEmissiveColors.length)];
          const wMat = new BABYLON.StandardMaterial('wm', scene);
          wMat.emissiveColor = windowColor;
          wMat.diffuseColor = windowColor.scale(0.3);
          wMat.disableLighting = true;

          const rows = Math.floor(h / 3);
          for(let r = 1; r < rows; r++){
            if(Math.random() < 0.4) continue;
            const y = r * 3;

            for(const face of [0, 1]){
              const strip = BABYLON.MeshBuilder.CreateBox('ws', {
                width: w * 0.85, height: 0.9, depth: 0.06
              }, scene);
              strip.position.set(bxPos, y, bzPos + (face === 0 ? -d/2 - 0.03 : d/2 + 0.03));
              strip.material = wMat;
            }
            for(const face of [0, 1]){
              const strip = BABYLON.MeshBuilder.CreateBox('ws', {
                width: 0.06, height: 0.9, depth: d * 0.85
              }, scene);
              strip.position.set(bxPos + (face === 0 ? -w/2 - 0.03 : w/2 + 0.03), y, bzPos);
              strip.material = wMat;
            }
          }

          if(Math.random() < 0.55){
            const neon = BABYLON.MeshBuilder.CreateBox('neon', {
              width: w * 0.6, height: 0.3, depth: 0.3
            }, scene);
            neon.position.set(bxPos, h + 0.2, bzPos + d/2 + 0.2);
            const neonMat = new BABYLON.StandardMaterial('nm', scene);
            const neonColor = new BABYLON.Color3(
              Math.random() * 0.7 + 0.3,
              Math.random() * 0.7 + 0.3,
              Math.random() * 0.7 + 0.3
            );
            neonMat.emissiveColor = neonColor;
            neonMat.disableLighting = true;
            neon.material = neonMat;
          }
        }
      });
    });

    // ---- STREET LAMPS (mit Kollisions-Radius!) ----
    const lampPoleMat = new BABYLON.PBRMaterial('lampPole', scene);
    lampPoleMat.albedoColor = new BABYLON.Color3(0.28, 0.28, 0.32);
    lampPoleMat.metallic = 0.9;
    lampPoleMat.roughness = 0.35;

    const lampHeadMat = new BABYLON.StandardMaterial('lampHead', scene);
    lampHeadMat.emissiveColor = new BABYLON.Color3(1.0, 0.85, 0.4);
    lampHeadMat.diffuseColor = new BABYLON.Color3(1, 1, 0.8);
    lampHeadMat.disableLighting = true;

    const lampPositions = [];
    STREETS_Z.forEach(z => {
      for(let x = -160; x <= 160; x += 40){
        if(Math.abs(x) < 6) continue;
        lampPositions.push({ x, z: z + 6 });
        lampPositions.push({ x, z: z - 6 });
      }
    });
    STREETS_X.forEach(x => {
      for(let z = -160; z <= 160; z += 40){
        if(Math.abs(z) < 6) continue;
        lampPositions.push({ x: x + 6, z });
        lampPositions.push({ x: x - 6, z });
      }
    });

    const maxLamps = highQuality ? lampPositions.length : Math.min(60, lampPositions.length);
    for(let i = 0; i < maxLamps; i++){
      const lp = lampPositions[i];
      const pole = BABYLON.MeshBuilder.CreateCylinder('pole', { diameter: 0.24, height: 7 }, scene);
      pole.position.set(lp.x, 3.5, lp.z);
      pole.material = lampPoleMat;
      pole.receiveShadows = true;
      if(shadowGen) shadowGen.addShadowCaster(pole);

      const head = BABYLON.MeshBuilder.CreateSphere('head', { diameter: 0.55, segments: 8 }, scene);
      head.position.set(lp.x, 7.2, lp.z);
      head.material = lampHeadMat;

      circleObstacles.push({ x: lp.x, z: lp.z, r: 0.32 });
    }

    // ---- GAS STATION ----
    buildGasStation();

    // ---- TREES (mit Stamm-Kollision) ----
    const trunkMat = new BABYLON.PBRMaterial('trunk', scene);
    trunkMat.albedoColor = new BABYLON.Color3(0.28, 0.16, 0.08);
    trunkMat.metallic = 0.0;
    trunkMat.roughness = 0.9;

    const leafMat = new BABYLON.PBRMaterial('leaf', scene);
    leafMat.albedoColor = new BABYLON.Color3(0.16, 0.42, 0.16);
    leafMat.metallic = 0.0;
    leafMat.roughness = 0.85;

    for(let i = 0; i < 40; i++){
      const x = (Math.random() - 0.5) * 340;
      const z = (Math.random() - 0.5) * 340;
      const nearRoadX = STREETS_X.some(s => Math.abs(x - s) < 8);
      const nearRoadZ = STREETS_Z.some(s => Math.abs(z - s) < 8);
      if(nearRoadX || nearRoadZ) continue;
      if(BABYLON.Vector3.Distance(new BABYLON.Vector3(x, 0, z), gasStationPos) < 18) continue;

      const trunk = BABYLON.MeshBuilder.CreateCylinder('trunk', { diameter: 0.38, height: 2.4 }, scene);
      trunk.position.set(x, 1.2, z);
      trunk.material = trunkMat;

      const leaves = BABYLON.MeshBuilder.CreateSphere('leaves', { diameter: 2.8, segments: 6 }, scene);
      leaves.position.set(x, 3.8, z);
      leaves.material = leafMat;
      if(shadowGen) shadowGen.addShadowCaster(leaves);

      circleObstacles.push({ x, z, r: 0.35 });
    }
  }

  function buildGasStation(){
    const px = gasStationPos.x, pz = gasStationPos.z;

    const pad = BABYLON.MeshBuilder.CreateGround('pad', { width: 24, height: 24 }, scene);
    pad.position.set(px, 0.03, pz);
    pad.receiveShadows = true;
    const padMat = new BABYLON.PBRMaterial('padM', scene);
    padMat.albedoColor = new BABYLON.Color3(0.35, 0.35, 0.38);
    padMat.metallic = 0.1;
    padMat.roughness = 0.65;
    padMat.reflectionTexture = scene.environmentTexture;
    padMat.reflectionIntensity = 0.5;
    pad.material = padMat;

    const canopy = BABYLON.MeshBuilder.CreateBox('canopy', { width: 22, height: 0.6, depth: 16 }, scene);
    canopy.position.set(px, 5.5, pz);
    if(shadowGen) shadowGen.addShadowCaster(canopy);
    const cMat = new BABYLON.PBRMaterial('cMat', scene);
    cMat.albedoColor = new BABYLON.Color3(0.85, 0.15, 0.15);
    cMat.metallic = 0.6;
    cMat.roughness = 0.2;
    cMat.reflectionTexture = scene.environmentTexture;
    cMat.clearCoat.isEnabled = true;
    cMat.clearCoat.intensity = 1.0;
    canopy.material = cMat;

    const neonMat = new BABYLON.StandardMaterial('nMat', scene);
    neonMat.emissiveColor = new BABYLON.Color3(0.2, 1.0, 0.4);
    neonMat.disableLighting = true;
    for(const dz of [-8, 8]){
      const bar = BABYLON.MeshBuilder.CreateBox('bar', { width: 22, height: 0.15, depth: 0.15 }, scene);
      bar.position.set(px, 5.2, pz + dz);
      bar.material = neonMat;
    }

    const pillarMat = new BABYLON.PBRMaterial('pilM', scene);
    pillarMat.albedoColor = new BABYLON.Color3(0.75, 0.75, 0.78);
    pillarMat.metallic = 0.85;
    pillarMat.roughness = 0.25;
    pillarMat.reflectionTexture = scene.environmentTexture;

    for(const dx of [-9, 9]){
      for(const dz of [-6, 6]){
        const p = BABYLON.MeshBuilder.CreateCylinder('cp', { diameter: 0.45, height: 5.5 }, scene);
        p.position.set(px + dx, 2.75, pz + dz);
        p.material = pillarMat;
        if(shadowGen) shadowGen.addShadowCaster(p);
        circleObstacles.push({ x: px + dx, z: pz + dz, r: 0.35 });
      }
    }

    const pump = BABYLON.MeshBuilder.CreateBox('pump', { width: 1.3, height: 2.1, depth: 1.3 }, scene);
    pump.position.set(px, 1.05, pz);
    if(shadowGen) shadowGen.addShadowCaster(pump);
    const pumpMat = new BABYLON.PBRMaterial('pumpM', scene);
    pumpMat.albedoColor = new BABYLON.Color3(0.9, 0.9, 0.92);
    pumpMat.metallic = 0.55;
    pumpMat.roughness = 0.28;
    pumpMat.reflectionTexture = scene.environmentTexture;
    pump.material = pumpMat;

    buildings.push({
      mesh: pump,
      minX: px - 0.7, maxX: px + 0.7,
      minZ: pz - 0.7, maxZ: pz + 0.7
    });

    const screenMat = new BABYLON.StandardMaterial('sm', scene);
    screenMat.emissiveColor = new BABYLON.Color3(0.15, 0.95, 0.35);
    screenMat.disableLighting = true;
    const screen = BABYLON.MeshBuilder.CreatePlane('screen', { width: 0.85, height: 0.55 }, scene);
    screen.position.set(px, 1.5, pz - 0.66);
    screen.material = screenMat;

    const ringMat = new BABYLON.StandardMaterial('ringM', scene);
    ringMat.emissiveColor = new BABYLON.Color3(0.15, 0.85, 0.3);
    ringMat.alpha = 0.28;
    ringMat.disableLighting = true;
    ringMat.backFaceCulling = false;
    const ring = BABYLON.MeshBuilder.CreateDisc('ring', { radius: 10, tessellation: 48 }, scene);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(px, 0.04, pz);
    ring.material = ringMat;
  }

  /* ============================================================
     AUTO – ECHTES 3D-MODELL (auto.glb) + BACKUP-AUTO
     ============================================================ */
  function computeMeshesBounds(meshes){
    const min = new BABYLON.Vector3(Infinity, Infinity, Infinity);
    const max = new BABYLON.Vector3(-Infinity, -Infinity, -Infinity);
    let found = false;

    for(const m of meshes){
      if(!m || typeof m.getTotalVertices !== 'function' || m.getTotalVertices() === 0) continue;
      m.computeWorldMatrix(true);
      m.refreshBoundingInfo(true);
      const bb = m.getBoundingInfo().boundingBox;
      min.minimizeInPlace(bb.minimumWorld);
      max.maximizeInPlace(bb.maximumWorld);
      found = true;
    }

    if(!found){
      return {
        min: new BABYLON.Vector3(-1, 0, -2.2),
        max: new BABYLON.Vector3(1, 1.4, 2.2),
        size: new BABYLON.Vector3(2, 1.4, 4.4)
      };
    }
    return { min, max, size: max.subtract(min) };
  }

  function enhanceGlbMaterial(mat, meshName, paintMats){
    if(!mat) return;
    if(mat.getClassName && mat.getClassName() === 'MultiMaterial' && Array.isArray(mat.subMaterials)){
      mat.subMaterials.forEach(sub => enhanceGlbMaterial(sub, meshName, paintMats));
      return;
    }

    const label = ((mat.name || '') + ' ' + (meshName || '')).toLowerCase();
    const isTire = /tire|tyre|rubber|reifen|gummi/.test(label);
    const isGlass = /glass|window|windshield|scheibe|glas/.test(label);
    const isLight = /light|lamp|head|tail|scheinwerfer|ruecklicht|blink|emissive/.test(label);
    const isInterior = /interior|seat|dash|steering|innen|sitz|lenkrad/.test(label);
    const isChrome = /chrome|chrom|exhaust|auspuff|rim|felge|metal|grill/.test(label);

    if(mat instanceof BABYLON.PBRMaterial){
      mat.reflectionTexture = scene.environmentTexture;
      mat.environmentIntensity = isTire || isInterior ? 0.45 : 1.35;

      if(isGlass){
        mat.metallic = 0.55;
        mat.roughness = 0.04;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 1.0;
        mat.clearCoat.roughness = 0.03;
      } else if(isChrome){
        mat.metallic = Math.max(mat.metallic ?? 0.9, 0.92);
        mat.roughness = Math.min(mat.roughness ?? 0.12, 0.14);
      } else if(!isTire && !isInterior && !isLight && (mat.alpha === undefined || mat.alpha >= 0.98)){
        // Glänzender PBR-Autolack mit Klarlack-Spiegelung
        mat.metallic = Math.max(mat.metallic ?? 0.65, 0.72);
        mat.roughness = Math.min(mat.roughness ?? 0.22, 0.2);
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 1.0;
        mat.clearCoat.roughness = 0.03;
        mat.clearCoat.indexOfRefraction = 1.5;

        if(/paint|body|car|lack|chassis|hood|door|fender|roof|spoiler|bumper|karosserie/.test(label) ||
           (!mat.albedoTexture && !/wheel|felge|rim|brake|bremse|plate|kennzeichen/.test(label))){
          if(paintMats.indexOf(mat) === -1) paintMats.push(mat);
        }
      }
    }
  }

  function buildCar(carId){
    if(carRoot){ carRoot.dispose(); carRoot = null; }
    carWheels = [];
    glbWheelMeshes = [];
    carBodyParts = { glbPaintMats: [] };
    headlightCones = [];

    currentCarId = carId;
    const myToken = ++carLoadToken;
    const carData = FM.CARS[carId];
    const tuning = FM.getTuning(carId);

    carRoot = new BABYLON.TransformNode('carRoot', scene);
    carRoot.position.copyFrom(car.position);
    carRoot.rotation.y = car.heading;

    const bodyRoot = new BABYLON.TransformNode('bodyRoot', scene);
    bodyRoot.parent = carRoot;
    carBodyParts.bodyRoot = bodyRoot;

    loadGlbCar(carId, myToken, bodyRoot, carData, tuning);
  }

  async function loadGlbCar(carId, myToken, bodyRoot, carData, tuning){
    try {
      await ensureGltfLoader();
      if(myToken !== carLoadToken || !scene || !carRoot || carRoot.isDisposed()) return;

      const result = await BABYLON.SceneLoader.ImportMeshAsync("", "./", "auto.glb", scene);

      if(myToken !== carLoadToken || !scene || !carRoot || carRoot.isDisposed()){
        result.meshes.forEach(m => { try { m.dispose(); } catch(e){} });
        return;
      }

      // Unparented wrapper am Ursprung (0,0,0) aufbauen, damit Größe & Ausrichtung sauber gemessen werden
      const glbWrapper = new BABYLON.TransformNode('glbCarWrapper', scene);

      result.meshes.forEach(m => {
        if(!m.parent){
          m.parent = glbWrapper;
        }
      });

      // 1) Ausrichtung prüfen: längste horizontale Achse auf Z ausrichten
      let bounds = computeMeshesBounds(result.meshes);
      if(bounds.size.x > bounds.size.z * 1.15){
        glbWrapper.rotation.y = Math.PI / 2;
        bounds = computeMeshesBounds(result.meshes);
      }

      // 2) Größe automatisch auf Straßenmaßstab (~4.4m Länge) skalieren
      const targetLength = 4.4;
      const curLength = Math.max(0.001, bounds.size.z);
      const scaleFactor = targetLength / curLength;
      glbWrapper.scaling.scaleInPlace(scaleFactor);

      // 3) Modell mittig über X/Z und bündig auf die Straße (y = 0) setzen
      bounds = computeMeshesBounds(result.meshes);
      glbWrapper.position.x -= (bounds.min.x + bounds.max.x) * 0.5;
      glbWrapper.position.z -= (bounds.min.z + bounds.max.z) * 0.5;
      glbWrapper.position.y -= bounds.min.y;

      // Jetzt ans Fahrzeug-Root hängen
      glbWrapper.parent = bodyRoot;
      carBodyParts.glbWrapper = glbWrapper;

      // 4) PBR-Spiegelungen, Schatten & optional zentrierte Räder einrichten
      const paintMats = [];
      result.meshes.forEach(m => {
        m.receiveShadows = true;
        if(shadowGen && m.getTotalVertices() > 0){
          shadowGen.addShadowCaster(m, false);
        }
        enhanceGlbMaterial(m.material, m.name, paintMats);

        // Räder nur drehen, wenn ihr lokaler Pivot tatsächlich im Radzentrum liegt
        if(m.getTotalVertices() > 0 && /wheel|tire|tyre|rad|rim|felge/i.test(m.name || '')){
          const localCenter = m.getBoundingInfo().boundingBox.center;
          if(localCenter.length() < 0.18){
            glbWheelMeshes.push(m);
          }
        }
      });
      carBodyParts.glbPaintMats = paintMats;

      // Dezente Scheinwerfer-Lichtkegel vor dem Auto
      const beamMat = new BABYLON.StandardMaterial('beamM', scene);
      beamMat.emissiveColor = new BABYLON.Color3(1.0, 0.95, 0.72);
      beamMat.diffuseColor = new BABYLON.Color3(1, 1, 1);
      beamMat.alpha = 0.09;
      beamMat.disableLighting = true;
      beamMat.backFaceCulling = false;
      carBodyParts.beam = beamMat;

      for(const hx of [-0.68, 0.68]){
        const beam = BABYLON.MeshBuilder.CreateCylinder('beam', {
          diameterTop: 0.22,
          diameterBottom: 2.8,
          height: 9.5,
          tessellation: 14
        }, scene);
        beam.rotation.x = Math.PI / 2 + 0.04;
        beam.position.set(hx, 0.32, 6.2);
        beam.material = beamMat;
        beam.parent = bodyRoot;
        beam.isPickable = false;
        headlightCones.push(beam);
      }

      // Falls der Nutzer bereits manuell eine Tuning-Farbe geändert hat, direkt anwenden
      if(tuning.color && tuning.color.toLowerCase() !== carData.color.toLowerCase()){
        applyCarColor(tuning.color);
      }
      applyTuningVisuals();

      hideBottomInfo();
    } catch(err){
      console.warn('auto.glb konnte nicht geladen werden:', err);
      if(myToken !== carLoadToken || !scene || !carRoot || carRoot.isDisposed()) return;

      const isFileProtocol = window.location.protocol === 'file:';
      const hint = isFileProtocol
        ? 'ℹ️ Hinweis: „auto.glb“ wird vom Browser im lokalen file://-Modus blockiert (CORS). Starte einen lokalen Server (z. B. Live Server) – Backup-Auto wurde geladen.'
        : 'ℹ️ Hinweis: „auto.glb“ konnte nicht geladen werden – Backup-Auto wurde geladen.';
      showBottomInfo(hint, 10000);

      buildBackupCar(carId, bodyRoot, carData, tuning);
    }
  }

  function buildBackupCar(carId, bodyRoot, carData, tuning){
    // ---- Materials ----
    const paintMat = new BABYLON.PBRMaterial('paint', scene);
    paintMat.albedoColor = BABYLON.Color3.FromHexString(tuning.color || carData.color);
    paintMat.metallic = 0.92;
    paintMat.roughness = 0.13;
    paintMat.reflectionTexture = scene.environmentTexture;
    paintMat.reflectionIntensity = 1.25;
    paintMat.clearCoat.isEnabled = true;
    paintMat.clearCoat.intensity = 1.0;
    paintMat.clearCoat.roughness = 0.03;
    paintMat.clearCoat.indexOfRefraction = 1.5;
    carBodyParts.paint = paintMat;

    const glassMat = new BABYLON.PBRMaterial('glass', scene);
    glassMat.albedoColor = new BABYLON.Color3(0.03, 0.05, 0.08);
    glassMat.metallic = 0.55;
    glassMat.roughness = 0.04;
    glassMat.alpha = 0.72;
    glassMat.reflectionTexture = scene.environmentTexture;
    glassMat.reflectionIntensity = 1.4;
    glassMat.clearCoat.isEnabled = true;
    glassMat.clearCoat.intensity = 1.0;

    const chromeMat = new BABYLON.PBRMaterial('chrome', scene);
    chromeMat.albedoColor = new BABYLON.Color3(0.92, 0.92, 0.95);
    chromeMat.metallic = 1.0;
    chromeMat.roughness = 0.05;
    chromeMat.reflectionTexture = scene.environmentTexture;
    chromeMat.reflectionIntensity = 1.3;

    const darkMat = new BABYLON.PBRMaterial('dark', scene);
    darkMat.albedoColor = new BABYLON.Color3(0.05, 0.05, 0.06);
    darkMat.metallic = 0.4;
    darkMat.roughness = 0.55;

    const tireMat = new BABYLON.PBRMaterial('tire', scene);
    tireMat.albedoColor = new BABYLON.Color3(0.035, 0.035, 0.04);
    tireMat.metallic = 0.0;
    tireMat.roughness = 0.95;

    const rimTex = createRimTexture();
    const rimMat = new BABYLON.PBRMaterial('rim', scene);
    rimMat.albedoTexture = rimTex;
    rimMat.metallic = 1.0;
    rimMat.roughness = 0.14;
    rimMat.reflectionTexture = scene.environmentTexture;
    rimMat.reflectionIntensity = 1.2;
    carBodyParts.rim = rimMat;

    const headlightMat = new BABYLON.StandardMaterial('hlM', scene);
    headlightMat.emissiveColor = new BABYLON.Color3(1.0, 0.97, 0.78);
    headlightMat.diffuseColor = new BABYLON.Color3(1.0, 0.97, 0.85);
    headlightMat.disableLighting = true;

    const tailMat = new BABYLON.StandardMaterial('tlM', scene);
    tailMat.emissiveColor = new BABYLON.Color3(1.0, 0.12, 0.12);
    tailMat.diffuseColor = new BABYLON.Color3(1.0, 0.2, 0.2);
    tailMat.disableLighting = true;

    const beamMat = new BABYLON.StandardMaterial('beamM', scene);
    beamMat.emissiveColor = new BABYLON.Color3(1.0, 0.95, 0.7);
    beamMat.diffuseColor = new BABYLON.Color3(1, 1, 1);
    beamMat.alpha = 0.14;
    beamMat.disableLighting = true;
    beamMat.backFaceCulling = false;
    carBodyParts.beam = beamMat;

    // ---- BODY STRUCTURE ----
    const chassis = BABYLON.MeshBuilder.CreateBox('chassis', { width: 1.95, height: 0.5, depth: 4.2 }, scene);
    chassis.position.y = 0.55;
    chassis.parent = bodyRoot;
    chassis.material = paintMat;
    chassis.receiveShadows = true;
    if(shadowGen) shadowGen.addShadowCaster(chassis);

    const hood = BABYLON.MeshBuilder.CreateBox('hood', { width: 1.85, height: 0.18, depth: 1.4 }, scene);
    hood.position.set(0, 0.86, 1.35);
    hood.rotation.x = -0.09;
    hood.parent = bodyRoot;
    hood.material = paintMat;
    if(shadowGen) shadowGen.addShadowCaster(hood);

    const nose = BABYLON.MeshBuilder.CreateBox('nose', { width: 1.8, height: 0.3, depth: 0.5 }, scene);
    nose.position.set(0, 0.7, 2.1);
    nose.rotation.x = -0.35;
    nose.parent = bodyRoot;
    nose.material = paintMat;

    const trunk = BABYLON.MeshBuilder.CreateBox('trunk', { width: 1.85, height: 0.18, depth: 1.0 }, scene);
    trunk.position.set(0, 0.88, -1.55);
    trunk.rotation.x = 0.05;
    trunk.parent = bodyRoot;
    trunk.material = paintMat;

    const cabin = BABYLON.MeshBuilder.CreateBox('cabin', { width: 1.68, height: 0.55, depth: 1.85 }, scene);
    cabin.position.set(0, 1.18, -0.15);
    cabin.parent = bodyRoot;
    cabin.material = paintMat;
    if(shadowGen) shadowGen.addShadowCaster(cabin);

    const windshield = BABYLON.MeshBuilder.CreateBox('ws', { width: 1.62, height: 0.55, depth: 0.05 }, scene);
    windshield.position.set(0, 1.22, 0.82);
    windshield.rotation.x = -0.42;
    windshield.parent = bodyRoot;
    windshield.material = glassMat;

    const rearGlass = BABYLON.MeshBuilder.CreateBox('rg', { width: 1.62, height: 0.5, depth: 0.05 }, scene);
    rearGlass.position.set(0, 1.22, -1.02);
    rearGlass.rotation.x = 0.42;
    rearGlass.parent = bodyRoot;
    rearGlass.material = glassMat;

    for(const sx of [-0.84, 0.84]){
      const sideWin = BABYLON.MeshBuilder.CreateBox('sw', { width: 0.05, height: 0.42, depth: 1.55 }, scene);
      sideWin.position.set(sx, 1.2, -0.15);
      sideWin.parent = bodyRoot;
      sideWin.material = glassMat;
    }

    [
      { x: -0.96, z: 1.35 }, { x: 0.96, z: 1.35 },
      { x: -0.96, z: -1.35 }, { x: 0.96, z: -1.35 }
    ].forEach(fp => {
      const fender = BABYLON.MeshBuilder.CreateBox('fender', { width: 0.15, height: 0.25, depth: 0.95 }, scene);
      fender.position.set(fp.x, 0.72, fp.z);
      fender.parent = bodyRoot;
      fender.material = paintMat;
    });

    const bumper = BABYLON.MeshBuilder.CreateBox('bumper', { width: 1.92, height: 0.3, depth: 0.35 }, scene);
    bumper.position.set(0, 0.45, 2.15);
    bumper.parent = bodyRoot;
    bumper.material = chromeMat;

    const rearBumper = BABYLON.MeshBuilder.CreateBox('rbumper', { width: 1.92, height: 0.28, depth: 0.3 }, scene);
    rearBumper.position.set(0, 0.48, -2.12);
    rearBumper.parent = bodyRoot;
    rearBumper.material = darkMat;

    const grille = BABYLON.MeshBuilder.CreateBox('grille', { width: 1.25, height: 0.22, depth: 0.06 }, scene);
    grille.position.set(0, 0.62, 2.16);
    grille.parent = bodyRoot;
    grille.material = chromeMat;

    [-0.68, 0.68].forEach(hx => {
      const hl = BABYLON.MeshBuilder.CreateBox('hl', { width: 0.4, height: 0.18, depth: 0.1 }, scene);
      hl.position.set(hx, 0.72, 2.12);
      hl.parent = bodyRoot;
      hl.material = headlightMat;

      const core = BABYLON.MeshBuilder.CreateBox('hlc', { width: 0.24, height: 0.1, depth: 0.12 }, scene);
      core.position.set(hx, 0.72, 2.13);
      core.parent = bodyRoot;
      const coreMat = new BABYLON.StandardMaterial('hlCoreM', scene);
      coreMat.emissiveColor = new BABYLON.Color3(2.2, 2.1, 1.6);
      coreMat.disableLighting = true;
      core.material = coreMat;
    });

    [-0.72, 0.72].forEach(tx => {
      const tl = BABYLON.MeshBuilder.CreateBox('tl', { width: 0.45, height: 0.16, depth: 0.1 }, scene);
      tl.position.set(tx, 0.78, -2.12);
      tl.parent = bodyRoot;
      tl.material = tailMat;
    });

    [-1.0, 1.0].forEach(mx => {
      const mirror = BABYLON.MeshBuilder.CreateBox('mirror', { width: 0.15, height: 0.1, depth: 0.2 }, scene);
      mirror.position.set(mx, 1.15, 0.75);
      mirror.parent = bodyRoot;
      mirror.material = paintMat;
    });

    const spoiler = BABYLON.MeshBuilder.CreateBox('spoiler', { width: 1.72, height: 0.08, depth: 0.35 }, scene);
    spoiler.position.set(0, 1.02, -2.0);
    spoiler.parent = bodyRoot;
    spoiler.material = paintMat;

    [-0.7, 0.7].forEach(sx => {
      const support = BABYLON.MeshBuilder.CreateBox('spSupport', { width: 0.06, height: 0.22, depth: 0.1 }, scene);
      support.position.set(sx, 0.9, -2.0);
      support.parent = bodyRoot;
      support.material = darkMat;
    });

    [-0.5, 0.5].forEach(ex => {
      const pipe = BABYLON.MeshBuilder.CreateCylinder('ex', { diameter: 0.12, height: 0.25 }, scene);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(ex, 0.32, -2.15);
      pipe.parent = bodyRoot;
      pipe.material = chromeMat;
    });

    for(const hx of [-0.68, 0.68]){
      const beam = BABYLON.MeshBuilder.CreateCylinder('beam', {
        diameterTop: 0.22,
        diameterBottom: 3.0,
        height: 10,
        tessellation: 14
      }, scene);
      beam.rotation.x = Math.PI / 2 + 0.04;
      beam.position.set(hx, 0.35, 6.5);
      beam.material = beamMat;
      beam.parent = bodyRoot;
      beam.isPickable = false;
      headlightCones.push(beam);
    }

    const wheelPositions = [
      { x: -0.98, z: 1.35, steer: true },
      { x: 0.98,  z: 1.35, steer: true },
      { x: -0.98, z: -1.35, steer: false },
      { x: 0.98,  z: -1.35, steer: false }
    ];

    wheelPositions.forEach(wp => {
      const steerPivot = new BABYLON.TransformNode('steerPivot', scene);
      steerPivot.parent = carRoot;
      steerPivot.position.set(wp.x, 0.4, wp.z);

      const axleNode = new BABYLON.TransformNode('axle', scene);
      axleNode.parent = steerPivot;
      axleNode.rotation.z = Math.PI / 2;

      const tire = BABYLON.MeshBuilder.CreateCylinder('tire', {
        diameter: 0.78, height: 0.3, tessellation: 28
      }, scene);
      tire.parent = axleNode;
      tire.material = tireMat;
      if(shadowGen) shadowGen.addShadowCaster(tire);

      const rimDisc = BABYLON.MeshBuilder.CreateDisc('rimDisc', {
        radius: 0.28, tessellation: 24
      }, scene);
      rimDisc.parent = axleNode;
      rimDisc.rotation.y = Math.PI / 2;
      rimDisc.position.x = (wp.x > 0 ? 1 : -1) * 0.16;
      rimDisc.material = rimMat;
      rimDisc.isPickable = false;

      const hub = BABYLON.MeshBuilder.CreateCylinder('hub', {
        diameter: 0.14, height: 0.32, tessellation: 12
      }, scene);
      hub.parent = axleNode;
      hub.material = new BABYLON.StandardMaterial('hubM', scene);
      hub.material.emissiveColor = new BABYLON.Color3(0.85, 0.65, 0.15);

      carWheels.push({
        steerPivot, axleNode, tire, rim: rimDisc, hub, isFront: wp.steer
      });
    });

    applyTuningVisuals();
    applyCarColor(tuning.color || carData.color);
  }

  function applyCarColor(hex){
    const color = BABYLON.Color3.FromHexString(hex);
    if(carBodyParts.paint){
      carBodyParts.paint.albedoColor = color;
    }
    if(Array.isArray(carBodyParts.glbPaintMats)){
      carBodyParts.glbPaintMats.forEach(mat => {
        mat.albedoColor = color;
      });
    }
  }

  function applyTuningVisuals(){
    const tuning = FM.getTuning(currentCarId);
    if(carBodyParts.bodyRoot){
      carBodyParts.bodyRoot.position.y = tuning.height * 0.012;
    }
    carWheels.forEach(w => {
      const camberRad = (tuning.camber * Math.PI / 180) * 0.4;
      w.axleNode.rotation.z = Math.PI / 2 + camberRad;
    });
  }

  /* ============================================================
     KOLLISIONEN – REPARIERT (Gebäude + Laternen + Abprallen)
     ============================================================ */
  function applyBounceResponse(nx, nz, forward){
    const vx = forward.x * car.speed;
    const vz = forward.z * car.speed;
    const vn = vx * nx + vz * nz;

    // Nur abprallen, wenn das Auto sich auf das Hindernis zu bewegt
    if(vn >= -0.05) return;

    const absSpeed = Math.abs(car.speed);
    const align = Math.abs(forward.x * nx + forward.z * nz);
    const hitSide = forward.x * nz - forward.z * nx;

    if(align > 0.36){
      // Frontaler oder stark schräger Aufprall -> echtes Abprallen zurück!
      const bounceSpeed = Math.min(18, Math.max(3.6, absSpeed * 0.46));
      car.speed = (car.speed >= 0 ? -1 : 1) * bounceSpeed;
      car.heading += (hitSide >= 0 ? 1 : -1) * Math.min(0.18, absSpeed * 0.004);
    } else {
      // Streifschuss seitlich -> abweisen & Geschwindigkeit dämpfen
      car.speed *= 0.8;
      car.heading += (hitSide >= 0 ? 1 : -1) * Math.min(0.12, absSpeed * 0.003);
    }

    impactShake = Math.min(0.45, Math.max(impactShake, Math.abs(vn) * 0.025));
  }

  function resolveCarCollisions(forward){
    const offsets = [-1.25, 0, 1.25];
    const carR = 1.02;
    const worldLimit = WORLD_SIZE * 0.5 - 2.2;

    for(let pass = 0; pass < 2; pass++){
      // 1) Gebäude & Zapfsäule (AABB vs. 3 Auto-Kreise)
      for(const b of buildings){
        for(const off of offsets){
          const cx = car.position.x + forward.x * off;
          const cz = car.position.z + forward.z * off;

          const qx = Math.max(b.minX, Math.min(cx, b.maxX));
          const qz = Math.max(b.minZ, Math.min(cz, b.maxZ));
          const dx = cx - qx;
          const dz = cz - qz;
          const distSq = dx * dx + dz * dz;

          if(distSq < carR * carR){
            let nx = 0, nz = 0, pen = 0;
            if(distSq > 1e-6){
              const dist = Math.sqrt(distSq);
              nx = dx / dist;
              nz = dz / dist;
              pen = carR - dist;
            } else {
              // Kreismittelpunkt tief im Gebäude -> kürzesten Ausweg wählen
              const midX = (b.minX + b.maxX) * 0.5;
              const midZ = (b.minZ + b.maxZ) * 0.5;
              const halfW = (b.maxX - b.minX) * 0.5;
              const halfD = (b.maxZ - b.minZ) * 0.5;
              const ox = halfW + carR - Math.abs(cx - midX);
              const oz = halfD + carR - Math.abs(cz - midZ);
              if(ox < oz){
                nx = (cx >= midX) ? 1 : -1;
                pen = ox;
              } else {
                nz = (cz >= midZ) ? 1 : -1;
                pen = oz;
              }
            }
            car.position.x += nx * pen;
            car.position.z += nz * pen;
            applyBounceResponse(nx, nz, forward);
          }
        }
      }

      // 2) Straßenlaternen, Tankstellen-Säulen & Bäume (Kreis vs. 3 Auto-Kreise)
      for(const c of circleObstacles){
        const minD = carR + c.r;
        const minDSq = minD * minD;
        for(const off of offsets){
          const cx = car.position.x + forward.x * off;
          const cz = car.position.z + forward.z * off;
          const dx = cx - c.x;
          const dz = cz - c.z;
          const distSq = dx * dx + dz * dz;

          if(distSq < minDSq){
            const dist = Math.sqrt(distSq) || 0.0001;
            const nx = dx / dist;
            const nz = dz / dist;
            const pen = minD - dist;
            car.position.x += nx * pen;
            car.position.z += nz * pen;
            applyBounceResponse(nx, nz, forward);
          }
        }
      }

      // 3) Weltgrenzen
      if(car.position.x > worldLimit){
        car.position.x = worldLimit;
        applyBounceResponse(-1, 0, forward);
      } else if(car.position.x < -worldLimit){
        car.position.x = -worldLimit;
        applyBounceResponse(1, 0, forward);
      }
      if(car.position.z > worldLimit){
        car.position.z = worldLimit;
        applyBounceResponse(0, -1, forward);
      } else if(car.position.z < -worldLimit){
        car.position.z = -worldLimit;
        applyBounceResponse(0, 1, forward);
      }
    }
  }

  /* ============================================================
     UPDATE-LOOP
     ============================================================ */
  function update(dt){
    if(!carRoot) return;

    const up = keys['w'] || keys['arrowup'];
    const down = keys['s'] || keys['arrowdown'];
    const left = keys['a'] || keys['arrowleft'];
    const right = keys['d'] || keys['arrowright'];
    const handbrake = keys[' '];
    const tuning = FM.getTuning(currentCarId);
    const carData = FM.CARS[currentCarId];

    const turboBonus = 1 + tuning.turbo * 0.15;
    const maxSpeedMS = carData.maxSpeed * turboBonus;
    const accelMS = carData.accel * turboBonus;

    let throttle = 0;
    if(up){
      if(car.gear === 1 && car.speed < -0.3) car.speed += CAR_BRAKE * dt;
      else car.speed += accelMS * dt;
      throttle = 1;
    }
    if(down){
      if(car.speed > 0.5) car.speed -= CAR_BRAKE * dt;
      else car.speed -= accelMS * 0.55 * dt;
      throttle = -0.5;
    }
    if(!up && !down){
      car.speed -= car.speed * 0.75 * dt;
      if(Math.abs(car.speed) < 0.05) car.speed = 0;
    }
    if(handbrake){
      car.speed -= car.speed * 2.6 * dt;
    }

    if(car.autoGear){
      const kmh = Math.abs(car.speed) * 3.6;
      if(kmh > GEAR_MAX_KMH[car.gear] * 0.92 && car.gear < 5) shiftUp();
      if(car.gear > 1 && kmh < GEAR_MAX_KMH[car.gear - 1] * 0.5) shiftDown();
    } else {
      const gMax = GEAR_MAX_MS[car.gear] || GEAR_MAX_MS[5];
      if(car.speed > gMax) car.speed = gMax;
    }

    if(car.speed < -maxSpeedMS * 0.3) car.speed = -maxSpeedMS * 0.3;
    if(car.speed > maxSpeedMS) car.speed = maxSpeedMS;

    let steerInput = 0;
    if(left)  steerInput += 1;
    if(right) steerInput -= 1;

    car.steer += (steerInput - car.steer) * Math.min(1, dt * 8);

    const steerRate = CAR_MAX_STEER * Math.min(1, Math.abs(car.speed) / 5);
    const speedSign = car.speed >= 0 ? 1 : -1;

    if(Math.abs(car.speed) > 0.1){
      car.heading -= car.steer * speedSign * steerRate * dt;
    }

    // Sub-stepping verhindert Durchtunneln an schmalen Laternenpfählen & Gebäudeecken
    const travelDist = Math.abs(car.speed * dt);
    const subSteps = Math.max(1, Math.ceil(travelDist / 0.35));
    const subDt = dt / subSteps;

    for(let s = 0; s < subSteps; s++){
      carRoot.rotation.y = car.heading;
      carRoot.computeWorldMatrix(true);
      const worldMat = carRoot.getWorldMatrix();
      const forward = BABYLON.Vector3.TransformNormal(new BABYLON.Vector3(0, 0, 1), worldMat);
      forward.y = 0;
      forward.normalize();

      car.position.x += forward.x * car.speed * subDt;
      car.position.z += forward.z * car.speed * subDt;

      resolveCarCollisions(forward);
    }

    carRoot.rotation.y = car.heading;
    carRoot.position.copyFrom(car.position);
    carRoot.computeWorldMatrix(true);
    const finalForward = BABYLON.Vector3.TransformNormal(new BABYLON.Vector3(0, 0, 1), carRoot.getWorldMatrix());
    finalForward.y = 0;
    finalForward.normalize();

    // Räder drehen & einlenken
    const wheelRoll = car.speed * dt * 2.0;
    carWheels.forEach(w => {
      w.tire.rotation.y += wheelRoll;
      if(w.rim) w.rim.rotation.y += wheelRoll;
      if(w.hub) w.hub.rotation.y += wheelRoll;
      if(w.isFront){
        w.steerPivot.rotation.y = -car.steer * 0.5;
      }
    });
    glbWheelMeshes.forEach(wm => {
      wm.rotation.x += wheelRoll;
    });

    // Schattenlicht folgt dem Auto für scharfe Echtzeit-Schatten überall in der Stadt
    if(sunLight){
      sunLight.position.set(car.position.x + 35, 70, car.position.z + 25);
    }

    // Spritverbrauch
    const fuelRate = (Math.abs(car.speed) > 0.5 ? FUEL_BURN_DRIVE : FUEL_BURN_IDLE) * dt;
    fuel = Math.max(0, fuel - fuelRate);
    FM.state.fuel = fuel;

    // Drehzahl
    const speedInGear = Math.abs(car.speed) / (GEAR_MAX_MS[car.gear] || 1);
    car.rpm = 800 + speedInGear * 6000 + (throttle > 0 ? 400 : 0);
    if(car.rpm > 7200) car.rpm = 7200;
    if(Math.abs(car.speed) < 0.2 && throttle === 0){
      car.rpm = 800 + Math.sin(performance.now() * 0.005) * 25;
    }

    // Kamera + dezenter Aufprall-Impuls
    impactShake = Math.max(0, impactShake - dt * 1.8);
    const shakeX = impactShake > 0 ? (Math.random() - 0.5) * impactShake : 0;
    const shakeY = impactShake > 0 ? (Math.random() - 0.5) * impactShake * 0.6 : 0;

    const camOffset = new BABYLON.Vector3(finalForward.x * -10, 4.8, finalForward.z * -10);
    const camTarget = new BABYLON.Vector3(
      car.position.x + camOffset.x + shakeX,
      camOffset.y + shakeY,
      car.position.z + camOffset.z
    );
    camera.position = BABYLON.Vector3.Lerp(camera.position, camTarget, 0.15);
    camera.setTarget(new BABYLON.Vector3(
      car.position.x + finalForward.x * 3,
      1.2,
      car.position.z + finalForward.z * 3
    ));

    if(audioCtx && engineAudio){
      updateEngineAudio(car.rpm, Math.max(0, throttle), tuning.exhaust);
    }

    const distToGas = BABYLON.Vector3.Distance(car.position, gasStationPos);
    const wasIn = inGasZone;
    inGasZone = distToGas < 10;
    if(inGasZone !== wasIn){
      document.getElementById('gas-panel').classList.toggle('hidden', !inGasZone);
    }

    updateCarHUD();

    if(car.gearCooldown > 0) car.gearCooldown -= dt;
  }

  function updateCarHUD(){
    const kmh = Math.round(Math.abs(car.speed) * 3.6);
    document.getElementById('car-speed-val').textContent = kmh;
    document.getElementById('car-gear-val').textContent = car.gear;
    document.getElementById('car-rpm-val').textContent = Math.round(car.rpm);
    const rpmPct = Math.max(0, Math.min(100, (car.rpm - 800) / 6400 * 100));
    document.getElementById('car-rpm-fill').style.width = rpmPct + '%';
    document.getElementById('car-mode-val').textContent = car.autoGear ? 'Automatik' : 'Manuell';
    const fuelPct = (fuel / 50) * 100;
    const ff = document.getElementById('car-fuel-fill');
    ff.style.width = fuelPct + '%';
    ff.classList.toggle('low', fuelPct < 25);
    document.getElementById('car-fuel-val').textContent = fuel.toFixed(1);
  }

  /* ============================================================
     TANKEN
     ============================================================ */
  function refuel(liters, cost){
    if(FM.state.money < cost){ FM.toast('Nicht genug Geld!'); return; }
    if(fuel >= 50){ FM.toast('Tank ist voll!'); return; }
    const actual = Math.min(liters, 50 - fuel);
    FM.state.money -= Math.round(actual * (cost / liters));
    fuel += actual;
    FM.state.fuel = fuel;
    FM.save(); FM.updateHUD();
    FM.toast('⛽ ' + actual.toFixed(1) + 'L getankt');
  }

  /* ============================================================
     HÄNDLER
     ============================================================ */
  function openDealerModal(){
    clearKeys();
    const grid = document.getElementById('dealer-grid');
    const s = FM.state;
    document.getElementById('dealer-money').textContent = fmt(s.money);
    document.getElementById('dealer-coins').textContent = fmt(s.coins);
    grid.innerHTML = '';

    Object.keys(FM.CARS).forEach(carId => {
      const c = FM.CARS[carId];
      const owned = s.ownedCars.indexOf(carId) >= 0;
      const isCurrent = s.currentCar === carId;

      const card = document.createElement('div');
      card.className = 'car-card' + (owned ? ' owned' : '') + (isCurrent ? ' current' : '');

      const priceClass = c.priceType === 'free' ? 'free' : (c.priceType === 'coins' ? 'coins' : '');
      const priceLabel = c.priceType === 'free' ? 'GRATIS' :
        (c.priceType === 'coins' ? c.price + ' 🪙' : fmt(c.price) + ' 💵');

      card.innerHTML = `
        <h3>${c.name}</h3>
        <div class="car-desc">${c.desc}</div>
        <div class="car-stats">
          <span>🚀 ${Math.round(c.maxSpeed * 3.6)} km/h</span>
          <span>⚡ ${c.accel}</span>
        </div>
        <div class="car-price ${priceClass}">${priceLabel}</div>
      `;

      const btn = document.createElement('button');
      if(isCurrent){
        btn.className = 'equipped';
        btn.textContent = '✓ Ausgerüstet';
      } else if(owned){
        btn.className = 'equip';
        btn.textContent = 'Auswählen';
        btn.onclick = () => {
          s.currentCar = carId;
          FM.save();
          buildCar(carId);
          FM.toast('Auto gewechselt: ' + c.name);
          openDealerModal();
        };
      } else {
        btn.className = 'buy';
        btn.textContent = 'Kaufen';
        const canAfford = c.priceType === 'money' ? s.money >= c.price :
                          c.priceType === 'coins' ? s.coins >= c.price : true;
        if(!canAfford) btn.disabled = true;
        btn.onclick = () => {
          if(c.priceType === 'money'){
            if(s.money < c.price){ FM.toast('Nicht genug Geld!'); return; }
            s.money -= c.price;
          } else if(c.priceType === 'coins'){
            if(s.coins < c.price){ FM.toast('Nicht genug FM Münzen!'); return; }
            s.coins -= c.price;
          }
          s.ownedCars.push(carId);
          s.currentCar = carId;
          FM.save(); FM.updateHUD();
          buildCar(carId);
          FM.toast('🎉 Gekauft: ' + c.name);
          openDealerModal();
        };
      }
      card.appendChild(btn);
      grid.appendChild(card);
    });

    document.getElementById('modal-dealer').classList.add('active');
  }

  /* ============================================================
     TUNING
     ============================================================ */
  function openTuningModal(){
    clearKeys();
    const tuning = FM.getTuning(currentCarId);
    const c = FM.CARS[currentCarId];
    document.getElementById('tuning-current-car').textContent = c.name;
    document.getElementById('tun-color').value = tuning.color;
    document.getElementById('tun-color-val').textContent = tuning.color;
    document.getElementById('tun-camber').value = tuning.camber;
    document.getElementById('tun-camber-val').textContent = tuning.camber + '°';
    document.getElementById('tun-height').value = tuning.height;
    document.getElementById('tun-height-val').textContent = tuning.height;
    document.getElementById('tun-turbo').value = tuning.turbo;
    document.getElementById('tun-turbo-val').textContent = tuning.turbo;
    document.getElementById('tun-exhaust').value = tuning.exhaust;
    document.getElementById('tun-exhaust-val').textContent = tuning.exhaust;
    document.getElementById('modal-tuning').classList.add('active');
  }

  document.getElementById('tun-color').oninput = e => {
    document.getElementById('tun-color-val').textContent = e.target.value;
  };
  document.getElementById('tun-camber').oninput = e => {
    document.getElementById('tun-camber-val').textContent = e.target.value + '°';
  };
  document.getElementById('tun-height').oninput = e => {
    document.getElementById('tun-height-val').textContent = e.target.value;
  };
  document.getElementById('tun-turbo').oninput = e => {
    document.getElementById('tun-turbo-val').textContent = e.target.value;
  };
  document.getElementById('tun-exhaust').oninput = e => {
    document.getElementById('tun-exhaust-val').textContent = e.target.value;
  };

  document.getElementById('tun-apply').onclick = () => {
    const tuning = FM.getTuning(currentCarId);
    tuning.color = document.getElementById('tun-color').value;
    tuning.camber = Number(document.getElementById('tun-camber').value);
    tuning.height = Number(document.getElementById('tun-height').value);
    tuning.turbo = Number(document.getElementById('tun-turbo').value);
    tuning.exhaust = Number(document.getElementById('tun-exhaust').value);
    FM.save();
    applyCarColor(tuning.color);
    applyTuningVisuals();
    FM.toast('🔧 Tuning übernommen');
    document.getElementById('modal-tuning').classList.remove('active');
  };

  /* ============================================================
     BUTTONS
     ============================================================ */
  document.getElementById('btn-gas-10').onclick = () => refuel(10, 10);
  document.getElementById('btn-gas-full').onclick = () => refuel(50, 100);
  document.getElementById('btn-open-dealer').onclick = () => openDealerModal();
  document.getElementById('btn-open-tuning').onclick = () => openTuningModal();

  /* ============================================================
     START / EXIT
     ============================================================ */
  function start(){
    if(!FM.state.user){ FM.toast('Bitte einloggen.'); return; }
    FM.showGame();
    document.getElementById('car-hud').classList.remove('hidden');
    FM.activeGame = 'car';

    currentCarId = FM.state.currentCar;
    if(FM.state.ownedCars.indexOf(currentCarId) === -1) currentCarId = 'deno';
    fuel = FM.state.fuel || 50;

    clearKeys();
    impactShake = 0;

    car.position.set(0, 0, -30);
    car.heading = 0; car.speed = 0; car.steer = 0; car.gear = 1;

    initAudio();
    initBabylon();

    carRoot.position.copyFrom(car.position);
    carRoot.rotation.y = 0;

    camera.position.set(0, 5, -45);

    gameActive = true;
    FM.updateHUD();
    FM.toast('🚗 Auto-Welt · A/D Lenken · B Händler · T Tuning', 3600);
  }

  function exit(){
    gameActive = false;
    carLoadToken++;
    clearKeys();
    hideBottomInfo();

    window.removeEventListener('resize', onResize);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', clearKeys);

    stopAudio();

    if(defaultPipeline){
      try { defaultPipeline.dispose(); } catch(e){}
      defaultPipeline = null;
    }
    if(carRoot){ carRoot.dispose(); carRoot = null; }
    buildings = [];
    circleObstacles = [];
    carWheels = [];
    glbWheelMeshes = [];
    carBodyParts = {};
    headlightCones = [];
    shadowGen = null;
    sunLight = null;
    glowLayer = null;

    FM.state.fuel = fuel;
    FM.save();
    FM.disposeCurrentEngine();
    scene = null;
    engine = null;
    FM.showLobby();
  }

  document.getElementById('car-exit').onclick = () => exit();

  /* ============================================================
     PUBLIC API
     ============================================================ */
  window.AutoWelt = {
    start,
    exit,
    rebuildCar: (id) => buildCar(id),
    onModalClose: () => clearKeys()
  };
})();