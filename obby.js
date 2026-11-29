/* ============================================================
   FMPlays – obby.js  (Babylon.js 3D Obby + Editor)
   ============================================================ */
(function(){
  "use strict";

  let engine, scene, camera;
  let playerMesh;
  let platforms = [];
  let editorBlocks = [];
  let selectedBlock = null;
  let selectionMesh = null;

  const P = {
    pos: new BABYLON.Vector3(0, 2.5, 0),
    vel: new BABYLON.Vector3(0, 0, 0),
    spawn: new BABYLON.Vector3(0, 2.5, 0),
    onGround: false,
    radius: 0.38,
    height: 1.8
  };

  let camYaw = 0, camPitch = 0.35, camDist = 9;
  let mouseDown = false;
  const keys = Object.create(null);
  let gameActive = false;
  let editorActive = false;
  let goalReached = false;
  let currentCP = 'Start';
  let walkPhase = 0, walkAmp = 0;

  const GRAVITY = 26, MOVE_SPEED = 8, JUMP_V = 11;

  const VALID_TYPES = ['normal','lava','checkpoint','goal','start'];

  /* ---------- Level data ---------- */
  const OBBY_DATA = [
    { x:0,  y:0,   z:0,   w:10, h:1, d:10, type:'start' },
    { x:0,  y:1,   z:-9,  w:4,  h:1, d:4,  type:'normal' },
    { x:3,  y:2,   z:-16, w:3.5,h:1, d:3.5,type:'normal' },
    { x:-2, y:3,   z:-23, w:3.5,h:1, d:3.5,type:'normal' },
    { x:0,  y:3,   z:-30, w:5,  h:1, d:5,  type:'checkpoint' },
    { x:0,  y:1,   z:-38, w:10, h:1, d:8,  type:'lava' },
    { x:-1, y:3.5, z:-33, w:2.5,h:1, d:2.5,type:'normal' },
    { x:0,  y:4,   z:-37, w:2.5,h:1, d:2.5,type:'normal' },
    { x:1,  y:3.5, z:-41, w:2.5,h:1, d:2.5,type:'normal' },
    { x:2,  y:4,   z:-46, w:3.5,h:1, d:3.5,type:'normal' },
    { x:-2, y:5,   z:-53, w:3.5,h:1, d:3.5,type:'normal' },
    { x:0,  y:5,   z:-60, w:5,  h:1, d:5,  type:'checkpoint' },
    { x:2,  y:6,   z:-68, w:3.5,h:1, d:3.5,type:'normal' },
    { x:-1, y:7,   z:-75, w:3.5,h:1, d:3.5,type:'normal' },
    { x:0,  y:8,   z:-84, w:10, h:1, d:10, type:'goal' }
  ];

  /* ---------- Init Babylon ---------- */
  function initBabylon(){
    FM.disposeCurrentEngine();
    engine = new BABYLON.Engine(FM.canvas, true, { preserveDrawingBuffer: true, stencil: true, antialias: true });
    engine.setHardwareScalingLevel(FM.GFX[FM.state.graphics].hwScale);
    FM.currentEngine = engine;

    scene = new BABYLON.Scene(engine);
    scene.clearColor = new BABYLON.Color4(0.04, 0.07, 0.13, 1);
    scene.fogMode = BABYLON.Scene.FOGMODE_LINEAR;
    scene.fogColor = new BABYLON.Color3(0.04, 0.07, 0.13);
    scene.fogStart = 30;
    scene.fogEnd = 200;

    camera = new BABYLON.FreeCamera('cam', new BABYLON.Vector3(0, 10, 15), scene);
    camera.minZ = 0.1;
    camera.maxZ = 500;

    // Lights
    const hemi = new BABYLON.HemisphericLight('hemi', new BABYLON.Vector3(0, 1, 0), scene);
    hemi.intensity = 0.85;
    hemi.groundColor = new BABYLON.Color3(0.15, 0.2, 0.3);

    const sun = new BABYLON.DirectionalLight('sun', new BABYLON.Vector3(-0.6, -1, -0.4), scene);
    sun.position = new BABYLON.Vector3(40, 80, 40);
    sun.intensity = 1.1;

    const gfx = FM.GFX[FM.state.graphics];
    if(gfx.shadows){
      const sg = new BABYLON.ShadowGenerator(gfx.shadowMap, sun);
      sg.useBlurExponentialShadowMap = true;
      sg.blurKernel = 16;
      scene._obbySG = sg;
    }

    // Background stars
    const starMat = new BABYLON.StandardMaterial('starMat', scene);
    starMat.emissiveColor = new BABYLON.Color3(1, 1, 1);
    starMat.disableLighting = true;
    for(let i = 0; i < 200; i++){
      const s = BABYLON.MeshBuilder.CreateSphere('star', { diameter: 0.6 }, scene);
      s.position.set((Math.random()-0.5) * 500, Math.random()*180 + 20, (Math.random()-0.5) * 500);
      s.material = starMat;
    }

    window.addEventListener('resize', onResize);
    engine.runRenderLoop(() => { if(scene && scene.activeCamera) scene.render(); });

    // Input
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    FM.canvas.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', () => { mouseDown = false; });
    FM.canvas.addEventListener('mousemove', onMouseMove);
    FM.canvas.addEventListener('click', onCanvasClick);

    // Chat
    const chatInput = document.getElementById('obby-chat-input');
    const chatSend = document.getElementById('obby-chat-send');
    if(chatSend) chatSend.onclick = sendChat;
    if(chatInput) chatInput.addEventListener('keydown', e => {
      if(e.key === 'Enter'){ sendChat(); }
      e.stopPropagation();
    });
  }

  function onResize(){ if(engine) engine.resize(); }

  /* ---------- Input ---------- */
  function onKeyDown(e){
    keys[e.key.toLowerCase()] = true;
    if(e.key === ' ') { keys[' '] = true; e.preventDefault(); }
    if(editorActive){
      if(e.key === 'Delete' && selectedBlock){ deleteBlock(selectedBlock); e.preventDefault(); }
    }
  }
  function onKeyUp(e){
    keys[e.key.toLowerCase()] = false;
    if(e.key === ' ') keys[' '] = false;
  }
  function onMouseDown(e){
    if(e.button === 0) mouseDown = true;
  }
  function onMouseMove(e){
    if(!mouseDown || editorActive) return;
    camYaw -= e.movementX * 0.003;
    camPitch = clamp(camPitch + e.movementY * 0.003, -0.4, 1.2);
  }

  /* ---------- Platform helpers ---------- */
  function platformColor(type){
    switch(type){
      case 'start':      return { c: new BABYLON.Color3(0.16, 0.35, 0.54), e: new BABYLON.Color3(0.05, 0.1, 0.2) };
      case 'normal':     return { c: new BABYLON.Color3(0.23, 0.43, 0.65), e: new BABYLON.Color3(0.05, 0.1, 0.2) };
      case 'checkpoint': return { c: new BABYLON.Color3(0.09, 0.79, 0.42), e: new BABYLON.Color3(0.05, 0.4, 0.15) };
      case 'goal':       return { c: new BABYLON.Color3(1.0, 0.84, 0),    e: new BABYLON.Color3(0.8, 0.5, 0) };
      case 'lava':       return { c: new BABYLON.Color3(1.0, 0.3, 0),     e: new BABYLON.Color3(0.8, 0.15, 0) };
      default:           return { c: new BABYLON.Color3(0.23, 0.43, 0.65), e: new BABYLON.Color3(0.05, 0.1, 0.2) };
    }
  }

  function makePlatform(data){
    const col = platformColor(data.type);
    let baseColor = col.c;
    if(data.type === 'normal' && data.color){
      baseColor = BABYLON.Color3.FromHexString(data.color);
    }
    const mesh = BABYLON.MeshBuilder.CreateBox('platform', { width: data.w, height: data.h, depth: data.d }, scene);
    mesh.position.set(data.x, data.y, data.z);
    mesh.receiveShadows = true;
    if(scene._obbySG) scene._obbySG.addShadowCaster(mesh);

    const mat = new BABYLON.StandardMaterial('pmat', scene);
    mat.diffuseColor = baseColor;
    mat.emissiveColor = col.e;
    mat.specularColor = new BABYLON.Color3(0.2, 0.2, 0.2);
    mesh.material = mat;

    const decos = [];
    if(data.type === 'checkpoint'){
      const pole = BABYLON.MeshBuilder.CreateCylinder('pole', { diameter: 0.14, height: 2.4 }, scene);
      pole.position.set(data.x, data.y + data.h/2 + 1.2, data.z);
      const poleMat = new BABYLON.StandardMaterial('pm', scene);
      poleMat.diffuseColor = new BABYLON.Color3(0.85, 0.85, 0.85);
      pole.material = poleMat;
      decos.push(pole);

      const flag = BABYLON.MeshBuilder.CreatePlane('flag', { width: 1.0, height: 0.6 }, scene);
      flag.position.set(data.x + 0.5, data.y + data.h/2 + 2.0, data.z);
      const flagMat = new BABYLON.StandardMaterial('fm', scene);
      flagMat.diffuseColor = new BABYLON.Color3(0.18, 0.88, 0.42);
      flagMat.emissiveColor = new BABYLON.Color3(0.1, 0.5, 0.2);
      flagMat.backFaceCulling = false;
      flag.material = flagMat;
      decos.push(flag);
    }
    if(data.type === 'goal'){
      const ring = BABYLON.MeshBuilder.CreateTorus('ring', { diameter: 3.5, thickness: 0.35, tessellation: 24 }, scene);
      ring.position.set(data.x, data.y + data.h/2 + 1.9, data.z);
      const ringMat = new BABYLON.StandardMaterial('rm', scene);
      ringMat.diffuseColor = new BABYLON.Color3(1, 0.84, 0);
      ringMat.emissiveColor = new BABYLON.Color3(0.9, 0.6, 0);
      ring.material = ringMat;
      decos.push(ring);
    }

    return {
      mesh,
      decos,
      type: data.type,
      data: Object.assign({}, data),
      box: {
        minX: data.x - data.w/2, maxX: data.x + data.w/2,
        minY: data.y - data.h/2, maxY: data.y + data.h/2,
        minZ: data.z - data.d/2, maxZ: data.z + data.d/2
      }
    };
  }

  function clearPlatforms(){
    platforms.forEach(p => {
      p.mesh.dispose();
      p.decos.forEach(d => d.dispose());
    });
    platforms = [];
  }

  function buildObby(dataList){
    clearPlatforms();
    dataList.forEach(d => platforms.push(makePlatform(Object.assign({}, d))));
  }

  /* ---------- Player ---------- */
  function createPlayer(){
    if(playerMesh) playerMesh.dispose();
    const root = new BABYLON.TransformNode('playerRoot', scene);

    const bodyMat = new BABYLON.StandardMaterial('bmat', scene);
    bodyMat.diffuseColor = BABYLON.Color3.FromHexString(FM.state.skin);
    bodyMat.specularColor = new BABYLON.Color3(0.15, 0.15, 0.15);

    const skinMat = new BABYLON.StandardMaterial('smat', scene);
    skinMat.diffuseColor = new BABYLON.Color3(1.0, 0.8, 0.6);

    const darkMat = new BABYLON.StandardMaterial('dmat', scene);
    darkMat.diffuseColor = new BABYLON.Color3(0.11, 0.14, 0.2);

    const torso = BABYLON.MeshBuilder.CreateBox('torso', { width: 0.62, height: 0.72, depth: 0.36 }, scene);
    torso.position.y = 1.06; torso.parent = root; torso.material = bodyMat;
    if(scene._obbySG) scene._obbySG.addShadowCaster(torso);

    const head = BABYLON.MeshBuilder.CreateSphere('head', { diameter: 0.46, segments: 12 }, scene);
    head.position.y = 1.66; head.parent = root; head.material = skinMat;
    if(scene._obbySG) scene._obbySG.addShadowCaster(head);

    // Arms
    const armL = BABYLON.MeshBuilder.CreateBox('armL', { width: 0.17, height: 0.62, depth: 0.17 }, scene);
    armL.position.set(-0.4, 1.05, 0); armL.setPivotPoint(new BABYLON.Vector3(0, 0.31, 0));
    armL.parent = root; armL.material = bodyMat;
    const armR = BABYLON.MeshBuilder.CreateBox('armR', { width: 0.17, height: 0.62, depth: 0.17 }, scene);
    armR.position.set(0.4, 1.05, 0); armR.setPivotPoint(new BABYLON.Vector3(0, 0.31, 0));
    armR.parent = root; armR.material = bodyMat;

    // Legs
    const legL = BABYLON.MeshBuilder.CreateBox('legL', { width: 0.21, height: 0.68, depth: 0.21 }, scene);
    legL.position.set(-0.16, 0.36, 0); legL.setPivotPoint(new BABYLON.Vector3(0, 0.34, 0));
    legL.parent = root; legL.material = darkMat;
    const legR = BABYLON.MeshBuilder.CreateBox('legR', { width: 0.21, height: 0.68, depth: 0.21 }, scene);
    legR.position.set(0.16, 0.36, 0); legR.setPivotPoint(new BABYLON.Vector3(0, 0.34, 0));
    legR.parent = root; legR.material = darkMat;

    playerMesh = { root, armL, armR, legL, legR };
  }

  /* ---------- Collision ---------- */
  function resolveCollisions(){
    const r = P.radius, h = P.height;
    for(let iter = 0; iter < 3; iter++){
      let hit = false;
      for(const pl of platforms){
        if(pl.type === 'lava') continue;
        const b = pl.box;
        const pminX = P.pos.x - r, pmaxX = P.pos.x + r;
        const pminY = P.pos.y, pmaxY = P.pos.y + h;
        const pminZ = P.pos.z - r, pmaxZ = P.pos.z + r;
        const ox = Math.min(pmaxX, b.maxX) - Math.max(pminX, b.minX);
        const oy = Math.min(pmaxY, b.maxY) - Math.max(pminY, b.minY);
        const oz = Math.min(pmaxZ, b.maxZ) - Math.max(pminZ, b.minZ);
        if(ox <= 0 || oy <= 0 || oz <= 0) continue;
        hit = true;
        if(oy <= ox && oy <= oz){
          const pC = P.pos.y + h/2, bC = (b.minY + b.maxY) / 2;
          if(pC > bC){ P.pos.y = b.maxY; if(P.vel.y < 0) P.vel.y = 0; }
          else { P.pos.y = b.minY - h; if(P.vel.y > 0) P.vel.y = 0; }
        } else if(ox <= oz){
          const pC = P.pos.x, bC = (b.minX + b.maxX) / 2;
          if(pC > bC) P.pos.x = b.maxX + r; else P.pos.x = b.minX - r;
          P.vel.x = 0;
        } else {
          const pC = P.pos.z, bC = (b.minZ + b.maxZ) / 2;
          if(pC > bC) P.pos.z = b.maxZ + r; else P.pos.z = b.minZ - r;
          P.vel.z = 0;
        }
      }
      if(!hit) break;
    }
  }

  function checkGround(){
    P.onGround = false;
    for(const pl of platforms){
      if(pl.type === 'lava') continue;
      const b = pl.box;
      if(P.pos.x + P.radius > b.minX && P.pos.x - P.radius < b.maxX &&
         P.pos.z + P.radius > b.minZ && P.pos.z - P.radius < b.maxZ){
        if(Math.abs(P.pos.y - b.maxY) < 0.22 && P.vel.y <= 0.01){
          P.pos.y = b.maxY; P.vel.y = 0; P.onGround = true; break;
        }
      }
    }
  }

  function checkHazards(){
    for(const pl of platforms){
      if(pl.type !== 'lava') continue;
      const b = pl.box;
      if(P.pos.x + 0.3 > b.minX && P.pos.x - 0.3 < b.maxX &&
         P.pos.z + 0.3 > b.minZ && P.pos.z - 0.3 < b.maxZ &&
         P.pos.y + P.height > b.minY && P.pos.y < b.maxY - 0.05){
        respawn();
        addChat('System', '🔥 Lava! Zurück zum Checkpoint.', true);
        return;
      }
    }
  }

  function checkCheckpoints(){
    if(!P.onGround) return;
    for(let i = 0; i < platforms.length; i++){
      const pl = platforms[i];
      if(pl.type !== 'checkpoint') continue;
      const b = pl.box;
      if(P.pos.x + P.radius > b.minX && P.pos.x - P.radius < b.maxX &&
         P.pos.z + P.radius > b.minZ && P.pos.z - P.radius < b.maxZ &&
         Math.abs(P.pos.y - b.maxY) < 0.25){
        const nsp = new BABYLON.Vector3(pl.data.x, b.maxY + 0.15, pl.data.z);
        if(BABYLON.Vector3.Distance(P.spawn, nsp) > 0.6){
          P.spawn.copyFrom(nsp);
          currentCP = 'CP ' + (i + 1);
          document.getElementById('obby-cp').textContent = 'Checkpoint: ' + currentCP;
          addChat('System', '🟩 Checkpoint erreicht!', true);
        }
      }
    }
  }

  function checkGoal(){
    if(goalReached || !P.onGround) return;
    for(const pl of platforms){
      if(pl.type !== 'goal') continue;
      const b = pl.box;
      if(P.pos.x + P.radius > b.minX && P.pos.x - P.radius < b.maxX &&
         P.pos.z + P.radius > b.minZ && P.pos.z - P.radius < b.maxZ &&
         Math.abs(P.pos.y - b.maxY) < 0.3){
        goalReached = true;
        FM.state.coins += 50;
        FM.save(); FM.updateHUD();
        addChat('System', '🏆 ZIEL ERREICHT! +50 FM Münzen!', true);
        FM.toast('🏆 Ziel erreicht! +50 FM Münzen', 3500);
        setTimeout(() => {
          respawn();
          const startPl = platforms.find(p => p.type === 'start');
          if(startPl) P.spawn.set(startPl.data.x, startPl.box.maxY + 0.15, startPl.data.z);
          currentCP = 'Start';
          document.getElementById('obby-cp').textContent = 'Checkpoint: Start';
          goalReached = false;
        }, 2200);
      }
    }
  }

  function respawn(){
    P.pos.copyFrom(P.spawn);
    P.vel.set(0, 0, 0);
    P.onGround = false;
    if(playerMesh) playerMesh.root.position.copyFrom(P.pos);
  }

  /* ---------- Player update ---------- */
  function updatePlayer(dt){
    const fwd = new BABYLON.Vector3(-Math.sin(camYaw), 0, -Math.cos(camYaw));
    const right = new BABYLON.Vector3(-fwd.z, 0, fwd.x);
    const dir = new BABYLON.Vector3(0, 0, 0);
    if(keys['w'] || keys['arrowup'])    dir.addInPlace(fwd);
    if(keys['s'] || keys['arrowdown'])  dir.subtractInPlace(fwd);
    if(keys['d'] || keys['arrowright']) dir.addInPlace(right);
    if(keys['a'] || keys['arrowleft'])  dir.subtractInPlace(right);

    const moving = dir.lengthSquared() > 0.001;
    if(moving) dir.normalize();

    P.vel.x = dir.x * MOVE_SPEED;
    P.vel.z = dir.z * MOVE_SPEED;

    if(keys[' '] && P.onGround){ P.vel.y = JUMP_V; P.onGround = false; }
    P.vel.y -= GRAVITY * dt;
    if(P.vel.y < -60) P.vel.y = -60;

    P.pos.x += P.vel.x * dt;
    P.pos.y += P.vel.y * dt;
    P.pos.z += P.vel.z * dt;

    resolveCollisions();
    checkGround();
    checkHazards();
    checkCheckpoints();
    checkGoal();

    if(P.pos.y < -25){
      respawn();
      addChat('System', '💀 Abgestürzt! Zurück zum Checkpoint.', true);
    }

    playerMesh.root.position.copyFrom(P.pos);

    if(moving){
      const targetYaw = Math.atan2(dir.x, dir.z);
      let cur = playerMesh.root.rotation.y;
      let d = targetYaw - cur;
      while(d > Math.PI) d -= Math.PI * 2;
      while(d < -Math.PI) d += Math.PI * 2;
      playerMesh.root.rotation.y = cur + d * 0.22;
      walkPhase += dt * 13;
      walkAmp = Math.min(1, walkAmp + dt * 8);
    } else {
      walkPhase += dt * 2.4;
      walkAmp = Math.max(0, walkAmp - dt * 8);
    }
    const s = Math.sin(walkPhase), amp = 0.75 * walkAmp;
    playerMesh.armL.rotation.x =  s * amp;
    playerMesh.armR.rotation.x = -s * amp;
    playerMesh.legL.rotation.x = -s * amp;
    playerMesh.legR.rotation.x =  s * amp;
  }

  /* ---------- Camera update ---------- */
  function updateCamera(){
    const target = new BABYLON.Vector3(P.pos.x, P.pos.y + 1.25, P.pos.z);
    const off = new BABYLON.Vector3(
      Math.sin(camYaw) * Math.cos(camPitch),
      Math.sin(camPitch),
      Math.cos(camYaw) * Math.cos(camPitch)
    ).scale(camDist);
    const desired = target.add(off);
    if(desired.y < 0.8) desired.y = 0.8;
    camera.position = BABYLON.Vector3.Lerp(camera.position, desired, 0.18);
    camera.setTarget(target);
  }

  /* ---------- Chat ---------- */
  function addChat(sender, text, isSystem){
    const log = document.getElementById('obby-chat-log');
    if(!log) return;
    const el = document.createElement('div');
    el.className = 'chat-msg' + (isSystem ? ' system' : '');
    if(isSystem){
      el.textContent = text;
    } else {
      const b = document.createElement('b');
      b.textContent = sender + ':';
      b.style.color = sender === (FM.state.user ? FM.state.user.name : '') ? '#2ee06a' : '#00a2ff';
      el.appendChild(b);
      el.appendChild(document.createTextNode(' ' + text));
    }
    log.appendChild(el);
    while(log.children.length > 60) log.removeChild(log.firstChild);
    log.scrollTop = log.scrollHeight;
  }

  function sendChat(){
    const inp = document.getElementById('obby-chat-input');
    if(!inp) return;
    const text = inp.value.trim();
    if(!text) return;
    inp.value = '';
    addChat(FM.state.user.name, text, false);
  }

  /* ---------- Game start/stop ---------- */
  function start(){
    if(!FM.state.user){ FM.toast('Bitte zuerst einloggen.'); return; }
    FM.showGame();
    document.getElementById('obby-hud').classList.remove('hidden');
    document.getElementById('editor-hud').classList.add('hidden');
    FM.activeGame = 'obby';

    initBabylon();
    createPlayer();
    buildObby(OBBY_DATA);

    const startPl = platforms.find(p => p.type === 'start') || platforms[0];
    if(startPl) P.pos.set(startPl.data.x, startPl.box.maxY + 0.5, startPl.data.z);
    P.spawn.copyFrom(P.pos);
    P.vel.set(0, 0, 0);
    playerMesh.root.position.copyFrom(P.pos);

    currentCP = 'Start';
    document.getElementById('obby-cp').textContent = 'Checkpoint: Start';
    goalReached = false;

    camYaw = 0; camPitch = 0.35;
    camera.position.set(P.pos.x, P.pos.y + 6, P.pos.z + 10);

    document.getElementById('obby-chat-log').innerHTML = '';
    addChat('System', 'Willkommen, ' + FM.state.user.name + '! 🏁', true);
    addChat('System', 'Springe zum Ziel und sammle FM Münzen!', true);

    gameActive = true;
    editorActive = false;
    FM.updateHUD();

    let last = performance.now();
    scene.registerBeforeRender(() => {
      const now = performance.now();
      let dt = (now - last) / 1000;
      last = now;
      if(dt > 0.1) dt = 0.1;
      if(gameActive && !editorActive){
        updatePlayer(dt);
        updateCamera();
      }
    });
  }

  function startWithData(dataList){
    if(!dataList || !dataList.length){ FM.toast('Keine Blöcke'); return; }
    if(!FM.state.user){ FM.toast('Bitte einloggen.'); return; }
    FM.showGame();
    document.getElementById('obby-hud').classList.remove('hidden');
    document.getElementById('editor-hud').classList.add('hidden');
    FM.activeGame = 'obby';

    initBabylon();
    createPlayer();
    const sanitized = dataList.map(d => ({
      x: Number(d.x)||0, y: Number(d.y)||0.5, z: Number(d.z)||0,
      w: clamp(Number(d.w)||4, 1, 30),
      h: clamp(Number(d.h)||1, 0.5, 5),
      d: clamp(Number(d.d)||4, 1, 30),
      type: VALID_TYPES.indexOf(d.type) >= 0 ? d.type : 'normal',
      color: typeof d.color === 'string' ? d.color : undefined
    }));
    buildObby(sanitized);

    const startPl = platforms.find(p => p.type === 'start') || platforms[0];
    if(startPl) P.pos.set(startPl.data.x, startPl.box.maxY + 0.5, startPl.data.z);
    P.spawn.copyFrom(P.pos);
    P.vel.set(0, 0, 0);
    playerMesh.root.position.copyFrom(P.pos);

    currentCP = 'Start';
    document.getElementById('obby-cp').textContent = 'Checkpoint: Start';
    goalReached = false;
    camYaw = 0; camPitch = 0.35;
    camera.position.set(P.pos.x, P.pos.y + 6, P.pos.z + 10);

    document.getElementById('obby-chat-log').innerHTML = '';
    addChat('System', '🎮 Geladenes Obby gestartet!', true);

    gameActive = true;
    editorActive = false;
    FM.updateHUD();

    let last = performance.now();
    scene.registerBeforeRender(() => {
      const now = performance.now();
      let dt = (now - last) / 1000;
      last = now;
      if(dt > 0.1) dt = 0.1;
      if(gameActive && !editorActive){
        updatePlayer(dt);
        updateCamera();
      }
    });
  }

  function exit(){
    gameActive = false;
    editorActive = false;
    clearPlatforms();
    editorBlocks.forEach(b => b.mesh.dispose());
    editorBlocks = [];
    if(playerMesh) playerMesh.root.dispose();
    playerMesh = null;
    if(selectionMesh) selectionMesh.dispose();
    selectionMesh = null;

    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('keyup', onKeyUp);

    FM.disposeCurrentEngine();
    scene = null;
    engine = null;
    FM.showLobby();
  }

  /* ============================================================
     EDITOR
     ============================================================ */
  const editorState = {
    blockType: 'normal',
    blockColor: '#3aa6ff',
    camPos: new BABYLON.Vector3(0, 16, 22),
    camYaw: 0, camPitch: -0.55,
    undoStack: [],
    nextId: 1
  };

  function startCreator(){
    if(!FM.state.user){ FM.toast('Bitte zuerst einloggen.'); return; }
    FM.showGame();
    document.getElementById('obby-hud').classList.add('hidden');
    document.getElementById('editor-hud').classList.remove('hidden');
    FM.activeGame = 'editor';

    initBabylon();
    editorActive = true;
    gameActive = false;

    // Grid
    const gridMat = new BABYLON.StandardMaterial('gm', scene);
    gridMat.diffuseColor = new BABYLON.Color3(0.1, 0.2, 0.3);
    gridMat.emissiveColor = new BABYLON.Color3(0.02, 0.06, 0.1);
    const gridGround = BABYLON.MeshBuilder.CreateGround('grid', { width: 200, height: 200 }, scene);
    gridGround.material = gridMat;

    // Restore saved
    if(FM.state.savedObby && Array.isArray(FM.state.savedObby.blocks)){
      FM.state.savedObby.blocks.forEach(d => addEditorBlock(d, true));
    }

    // Camera
    editorState.camPos = new BABYLON.Vector3(0, 16, 22);
    editorState.camYaw = 0; editorState.camPitch = -0.55;
    updateEditorCamera();

    // Selection outline
    const selMat = new BABYLON.StandardMaterial('sel', scene);
    selMat.wireframe = true;
    selMat.emissiveColor = new BABYLON.Color3(0, 1, 0.5);
    selMat.disableLighting = true;
    selectionMesh = BABYLON.MeshBuilder.CreateBox('sel', { size: 1 }, scene);
    selectionMesh.material = selMat;
    selectionMesh.isVisible = false;

    // Toolbar
    setupEditorToolbar();

    // Render loop
    let last = performance.now();
    scene.registerBeforeRender(() => {
      const now = performance.now();
      let dt = (now - last) / 1000;
      last = now;
      if(dt > 0.1) dt = 0.1;
      updateEditorCamera(dt);
    });

    document.getElementById('ed-block-count').textContent = editorBlocks.length;
    FM.toast('🛠️ Klick=Platzieren · Shift+Klick=Löschen', 4000);
  }

  function addEditorBlock(data, silent){
    const b = Object.assign({}, data);
    if(VALID_TYPES.indexOf(b.type) === -1) b.type = 'normal';
    b.x = Number(b.x)||0; b.y = Number(b.y)||0.5; b.z = Number(b.z)||0;
    b.w = Math.max(1, Number(b.w)||4);
    b.h = Math.max(0.5, Number(b.h)||1);
    b.d = Math.max(1, Number(b.d)||4);

    const col = platformColor(b.type);
    let baseColor = col.c;
    if(b.type === 'normal' && b.color) baseColor = BABYLON.Color3.FromHexString(b.color);

    const mesh = BABYLON.MeshBuilder.CreateBox('eb', { width: b.w, height: b.h, depth: b.d }, scene);
    mesh.position.set(b.x, b.y, b.z);
    const mat = new BABYLON.StandardMaterial('ebm', scene);
    mat.diffuseColor = baseColor;
    mat.emissiveColor = col.e;
    mesh.material = mat;

    const block = { data: b, mesh, id: editorState.nextId++ };
    editorBlocks.push(block);
    if(!silent){
      document.getElementById('ed-block-count').textContent = editorBlocks.length;
    }
    return block;
  }

  function selectBlock(block){
    selectedBlock = block;
    if(block && selectionMesh){
      selectionMesh.isVisible = true;
      selectionMesh.position.copyFrom(block.mesh.position);
      selectionMesh.scaling.set(block.data.w + 0.1, block.data.h + 0.1, block.data.d + 0.1);
      document.getElementById('ed-selected-info').textContent =
        'Ausgewählt: ' + block.data.type + ' (' + block.data.x.toFixed(1) + ', ' + block.data.y.toFixed(1) + ', ' + block.data.z.toFixed(1) + ')';
    } else {
      if(selectionMesh) selectionMesh.isVisible = false;
      document.getElementById('ed-selected-info').textContent = 'Kein Block';
    }
  }

  function deleteBlock(block){
    if(!block) return;
    pushUndo();
    const i = editorBlocks.indexOf(block);
    if(i >= 0){
      editorBlocks.splice(i, 1);
      block.mesh.dispose();
      if(selectedBlock === block) selectBlock(null);
    }
    document.getElementById('ed-block-count').textContent = editorBlocks.length;
  }

  function pushUndo(){
    const snap = editorBlocks.map(b => Object.assign({}, b.data));
    editorState.undoStack.push(snap);
    if(editorState.undoStack.length > 60) editorState.undoStack.shift();
  }

  function undo(){
    if(editorState.undoStack.length === 0){ FM.toast('Nichts rückgängig.'); return; }
    const snap = editorState.undoStack.pop();
    editorBlocks.forEach(b => b.mesh.dispose());
    editorBlocks = [];
    snap.forEach(d => addEditorBlock(d, true));
    document.getElementById('ed-block-count').textContent = editorBlocks.length;
    selectBlock(null);
  }

  function updateEditorCamera(dt){
    dt = dt || 0.016;
    const speed = (keys['shift'] ? 40 : 16) * dt;
    const fwd = new BABYLON.Vector3(
      -Math.sin(editorState.camYaw) * Math.cos(editorState.camPitch),
      Math.sin(editorState.camPitch),
      -Math.cos(editorState.camYaw) * Math.cos(editorState.camPitch)
    );
    const flatFwd = new BABYLON.Vector3(fwd.x, 0, fwd.z);
    flatFwd.normalize();
    const right = new BABYLON.Vector3(-flatFwd.z, 0, flatFwd.x);

    if(keys['w'] || keys['arrowup'])    editorState.camPos.addInPlace(flatFwd.scale(speed));
    if(keys['s'] || keys['arrowdown'])  editorState.camPos.addInPlace(flatFwd.scale(-speed));
    if(keys['d'] || keys['arrowright']) editorState.camPos.addInPlace(right.scale(speed));
    if(keys['a'] || keys['arrowleft'])  editorState.camPos.addInPlace(right.scale(-speed));
    if(keys['q'])                       editorState.camPos.y += speed;
    if(keys['e'])                       editorState.camPos.y -= speed;

    if(editorState.camPos.y < 1) editorState.camPos.y = 1;
    camera.position.copyFrom(editorState.camPos);
    camera.setTarget(editorState.camPos.add(fwd));
  }

  function onCanvasClick(e){
    if(!editorActive) return;

    const rect = FM.canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    const ray = scene.createPickingRay(x, y, BABYLON.Matrix.Identity(), camera);

    // Check existing blocks
    const blockMeshes = editorBlocks.map(b => b.mesh);
    const pick = scene.pick(x, y, mesh => blockMeshes.indexOf(mesh) >= 0);
    if(pick.hit && pick.pickedMesh){
      const block = editorBlocks.find(b => b.mesh === pick.pickedMesh);
      if(block){
        if(e.shiftKey){ deleteBlock(block); return; }
        // Place on top
        const size = sizeForType(editorState.blockType);
        const newY = block.data.y + block.data.h / 2 + size.h / 2;
        const newBlock = addEditorBlock({
          x: block.data.x, y: newY, z: block.data.z,
          w: size.w, h: size.h, d: size.d,
          type: editorState.blockType,
          color: editorState.blockType === 'normal' ? editorState.blockColor : undefined
        });
        selectBlock(newBlock);
        pushUndo();
        return;
      }
    }

    // Ground plane raycast
    const plane = BABYLON.Plane.FromPositionAndNormal(BABYLON.Vector3.Zero(), new BABYLON.Vector3(0, 1, 0));
    const dist = ray.intersectsPlane(plane);
    if(dist !== null){
      const point = ray.origin.add(ray.direction.scale(dist));
      const nx = Math.round(point.x / 4) * 4;
      const nz = Math.round(point.z / 4) * 4;
      const size = sizeForType(editorState.blockType);
      const newBlock = addEditorBlock({
        x: nx, y: size.h / 2, z: nz,
        w: size.w, h: size.h, d: size.d,
        type: editorState.blockType,
        color: editorState.blockType === 'normal' ? editorState.blockColor : undefined
      });
      selectBlock(newBlock);
      pushUndo();
    }
  }

  function sizeForType(type){
    switch(type){
      case 'start':      return { w: 8, h: 1, d: 8 };
      case 'goal':       return { w: 6, h: 1, d: 6 };
      case 'checkpoint': return { w: 4, h: 1, d: 4 };
      default:           return { w: 4, h: 1, d: 4 };
    }
  }

  function setupEditorToolbar(){
    document.querySelectorAll('[data-btype]').forEach(b => {
      b.onclick = () => {
        document.querySelectorAll('[data-btype]').forEach(x => x.classList.remove('active'));
        b.classList.add('active');
        editorState.blockType = b.dataset.btype;
      };
    });
    document.querySelectorAll('[data-color]').forEach(b => {
      b.onclick = () => {
        document.querySelectorAll('[data-color]').forEach(x => x.classList.remove('active'));
        b.classList.add('active');
        editorState.blockColor = b.dataset.color;
      };
    });
    const move = (dx, dy, dz) => {
      if(!selectedBlock) return;
      pushUndo();
      selectedBlock.data.x += dx;
      selectedBlock.data.y += dy;
      selectedBlock.data.z += dz;
      selectedBlock.mesh.position.set(selectedBlock.data.x, selectedBlock.data.y, selectedBlock.data.z);
      selectBlock(selectedBlock);
    };
    document.getElementById('ed-x-minus').onclick = () => move(-1, 0, 0);
    document.getElementById('ed-x-plus').onclick  = () => move(1, 0, 0);
    document.getElementById('ed-y-minus').onclick = () => move(0, -1, 0);
    document.getElementById('ed-y-plus').onclick  = () => move(0, 1, 0);
    document.getElementById('ed-z-minus').onclick = () => move(0, 0, -1);
    document.getElementById('ed-z-plus').onclick  = () => move(0, 0, 1);
    document.getElementById('ed-rotate').onclick = () => {
      if(!selectedBlock) return;
      pushUndo();
      const t = selectedBlock.data.w;
      selectedBlock.data.w = selectedBlock.data.d;
      selectedBlock.data.d = t;
      selectedBlock.mesh.dispose();
      const b = selectedBlock.data;
      selectedBlock.mesh = BABYLON.MeshBuilder.CreateBox('eb', { width: b.w, height: b.h, depth: b.d }, scene);
      selectedBlock.mesh.position.set(b.x, b.y, b.z);
      const col = platformColor(b.type);
      const mat = new BABYLON.StandardMaterial('ebm', scene);
      mat.diffuseColor = col.c;
      mat.emissiveColor = col.e;
      selectedBlock.mesh.material = mat;
      selectBlock(selectedBlock);
    };
    document.getElementById('ed-delete').onclick = () => deleteBlock(selectedBlock);
    document.getElementById('ed-undo').onclick = undo;
    document.getElementById('ed-clear').onclick = () => {
      if(editorBlocks.length === 0) return;
      if(!confirm('Alle Blöcke löschen?')) return;
      pushUndo();
      editorBlocks.forEach(b => b.mesh.dispose());
      editorBlocks = [];
      selectBlock(null);
      document.getElementById('ed-block-count').textContent = '0';
    };
    document.getElementById('ed-export').onclick = () => {
      if(editorBlocks.length === 0){ FM.toast('Kein Obby zum Exportieren.'); return; }
      const data = { v: 1, blocks: editorBlocks.map(b => Object.assign({}, b.data)) };
      const json = JSON.stringify(data);
      const bytes = new TextEncoder().encode(json);
      let bin = '';
      bytes.forEach(b => bin += String.fromCharCode(b));
      const code = btoa(bin);
      if(navigator.clipboard){
        navigator.clipboard.writeText(code).then(() => {
          FM.toast('📋 Code kopiert! (' + code.length + ' Zeichen)', 3000);
        }).catch(() => prompt('Obby-Code:', code));
      } else prompt('Obby-Code:', code);
    };
    document.getElementById('ed-test').onclick = () => {
      if(editorBlocks.length === 0){ FM.toast('Baue zuerst Blöcke.'); return; }
      const data = editorBlocks.map(b => Object.assign({}, b.data));
      exitEditorInternal();
      setTimeout(() => startWithData(data), 200);
    };
    document.getElementById('ed-exit').onclick = () => exitEditorInternal();
  }

  function exitEditorInternal(){
    // Save
    if(editorBlocks.length > 0){
      FM.state.savedObby = { v: 1, blocks: editorBlocks.map(b => Object.assign({}, b.data)) };
      FM.save();
    }
    editorActive = false;
    editorBlocks.forEach(b => b.mesh.dispose());
    editorBlocks = [];
    if(selectionMesh) selectionMesh.dispose();
    selectionMesh = null;

    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('keyup', onKeyUp);

    FM.disposeCurrentEngine();
    scene = null;
    engine = null;
    FM.showLobby();
    FM.toast('Obby gespeichert.');
  }

  /* ---------- Exit buttons ---------- */
  document.getElementById('obby-exit').onclick = () => exit();

  /* ---------- Public API ---------- */
  window.ObbyGame = {
    start,
    startWithData,
    startCreator,
    exit
  };
})();