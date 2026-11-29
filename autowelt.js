/* FMPlays Auto-Welt — standalone Babylon.js implementation.
 * No remote source-code loading or source-string rewriting. GLB assets are
 * loaded from this GitHub Pages project; the Babylon glTF plugin is loaded from
 * the Babylon.js CDN only when a GLB is actually requested.
 */
(function(){
  'use strict';

  const WORLD_SIZE = 400;
  const CITY_FILES = ['stadt.glb', 'city.glb'];
  const state = { engine:null, scene:null, camera:null, carRoot:null, bodyRoot:null,
    cityRoot:null, cityMeshes:[], proceduralMeshes:[], running:false, disposed:false,
    keys:Object.create(null), heading:0, speed:0, rpm:800, fuel:50, gear:1,
    carId:'deno', audio:null, previousThrottle:0, lastFrame:0 };
  const V3 = (x,y,z) => new BABYLON.Vector3(x,y,z);

  function toast(message){
    if(window.FM && typeof FM.toast === 'function') FM.toast(message);
    else console.info(message);
  }
  function updateHud(){
    const speed = document.getElementById('car-speed-val');
    const rpm = document.getElementById('car-rpm-val');
    const gear = document.getElementById('car-gear-val');
    const fuel = document.getElementById('car-fuel-val');
    const fill = document.getElementById('car-rpm-fill');
    const fuelFill = document.getElementById('car-fuel-fill');
    if(speed) speed.textContent = Math.round(Math.abs(state.speed) * 3.6);
    if(rpm) rpm.textContent = Math.round(state.rpm);
    if(gear) gear.textContent = state.gear;
    if(fuel) fuel.textContent = state.fuel.toFixed(1);
    if(fill) fill.style.width = Math.max(0, Math.min(100, (state.rpm - 800) / 6400 * 100)) + '%';
    if(fuelFill) fuelFill.style.width = Math.max(0, state.fuel / 50 * 100) + '%';
  }

  function ensureGltfLoader(){
    if(BABYLON.SceneLoader && BABYLON.SceneLoader.IsPluginForExtensionAvailable('.glb')) return Promise.resolve();
    if(state.loaderPromise) return state.loaderPromise;
    state.loaderPromise = new Promise((resolve, reject) => {
      let script = document.querySelector('script[data-fm-gltf-loader]');
      if(!script){
        script = document.createElement('script');
        script.dataset.fmGltfLoader = 'true';
        script.src = 'https://cdn.babylonjs.com/loaders/babylonjs.loaders.min.js';
        document.head.appendChild(script);
      }
      script.addEventListener('load', () => {
        if(BABYLON.SceneLoader && BABYLON.SceneLoader.IsPluginForExtensionAvailable('.glb')) resolve();
        else reject(new Error('Babylon GLB-Loader wurde nicht registriert.'));
      }, { once:true });
      script.addEventListener('error', () => reject(new Error('Babylon GLB-Loader nicht erreichbar.')), { once:true });
    });
    return state.loaderPromise;
  }

  function createAudio(){
    if(state.audio){
      if(state.audio.context.state === 'suspended') state.audio.context.resume().catch(()=>{});
      return;
    }
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if(!AudioContextClass) return;
      const context = new AudioContextClass();
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass'; filter.frequency.value = 260; filter.Q.value = 2.2;
      const master = context.createGain(); master.gain.value = 0.0001;
      filter.connect(master); master.connect(context.destination);
      const oscillators = [
        { type:'sawtooth', frequency:42, gain:0.20 },
        { type:'triangle', frequency:43, gain:0.13 },
        { type:'sine', frequency:21, gain:0.30 }
      ].map(spec => {
        const osc = context.createOscillator();
        const gain = context.createGain();
        osc.type = spec.type; osc.frequency.value = spec.frequency; gain.gain.value = spec.gain;
        osc.connect(gain); gain.connect(filter); osc.start(); return osc;
      });
      state.audio = { context, filter, master, oscillators };
      if(context.state === 'suspended') context.resume().catch(()=>{});
    } catch(error){ console.warn('Motorsound konnte nicht gestartet werden:', error); }
  }

  function updateAudio(throttle){
    const audio = state.audio;
    if(!audio) return;
    const { context, filter, master, oscillators } = audio;
    const now = context.currentTime;
    const frequency = 34 + state.rpm * 0.072;
    oscillators[0].frequency.setTargetAtTime(frequency, now, 0.04);
    oscillators[1].frequency.setTargetAtTime(frequency * 1.006, now, 0.04);
    oscillators[2].frequency.setTargetAtTime(frequency * 0.5, now, 0.04);
    filter.frequency.setTargetAtTime(190 + state.rpm * 0.075, now, 0.06);
    master.gain.setTargetAtTime(0.12 + Math.max(0, throttle) * 0.21, now, 0.07);
    if(state.previousThrottle > 0.35 && throttle <= 0.05){
      const pop = context.createOscillator();
      const popGain = context.createGain();
      const popFilter = context.createBiquadFilter();
      pop.type = 'triangle'; pop.frequency.setValueAtTime(92, now);
      pop.frequency.exponentialRampToValueAtTime(42, now + 0.16);
      popFilter.type = 'lowpass'; popFilter.frequency.value = 300;
      popGain.gain.setValueAtTime(0.0001, now);
      popGain.gain.exponentialRampToValueAtTime(0.11, now + 0.012);
      popGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);
      pop.connect(popFilter); popFilter.connect(popGain); popGain.connect(context.destination);
      pop.start(now); pop.stop(now + 0.2);
    }
    state.previousThrottle = throttle;
  }

  function stopAudio(){
    const audio = state.audio; state.audio = null;
    if(!audio) return;
    try {
      audio.master.gain.setTargetAtTime(0.0001, audio.context.currentTime, 0.04);
      setTimeout(() => {
        audio.oscillators.forEach(osc => { try { osc.stop(); } catch(e){} });
        audio.context.close().catch(()=>{});
      }, 180);
    } catch(e){}
  }

  function material(name, color, roughness, metallic){
    const mat = new BABYLON.PBRMaterial(name, state.scene);
    mat.albedoColor = BABYLON.Color3.FromHexString(color);
    mat.roughness = roughness; mat.metallic = metallic;
    return mat;
  }

  function addBox(name, size, position, mat, parent){
    const mesh = BABYLON.MeshBuilder.CreateBox(name, size, state.scene);
    mesh.position.copyFrom(position); mesh.material = mat;
    if(parent) mesh.parent = parent;
    return mesh;
  }

  function buildBackupCity(){
    state.proceduralMeshes = [];
    const groundMat = material('cityGroundMat', '#292d34', 0.92, 0.02);
    const ground = BABYLON.MeshBuilder.CreateGround('cityGround', { width:WORLD_SIZE, height:WORLD_SIZE }, state.scene);
    ground.material = groundMat; ground.checkCollisions = true; state.proceduralMeshes.push(ground);
    const buildingMats = ['#34445c','#455264','#303a49','#56606d'].map((c,i)=>material('buildingMat'+i,c,0.3,0.25));
    for(let x=-3;x<=3;x++) for(let z=-3;z<=3;z++){
      if(Math.abs(x)%2===0 || Math.abs(z)%2===0) continue;
      const width=10+(Math.abs(x*13+z*7)%7), depth=10+(Math.abs(x*5-z*11)%7);
      const height=14+(Math.abs(x*17+z*23)%32);
      const building=addBox('cityBuilding',{width,height,depth},V3(x*40,height/2,z*40),buildingMats[(x*x+z*z)%buildingMats.length]);
      building.checkCollisions=true; building.receiveShadows=true; state.proceduralMeshes.push(building);
    }
    // Marked avenues are broad enough for the enlarged 6.2m car.
    const roadMat = material('roadMat','#14171d',0.95,0);
    for(let i=-2;i<=2;i++){
      const roadX=BABYLON.MeshBuilder.CreateGround('roadX'+i,{width:12,height:WORLD_SIZE},state.scene);
      roadX.position.x=i*40; roadX.position.y=0.015; roadX.material=roadMat; state.proceduralMeshes.push(roadX);
      const roadZ=BABYLON.MeshBuilder.CreateGround('roadZ'+i,{width:WORLD_SIZE,height:12},state.scene);
      roadZ.position.z=i*40; roadZ.position.y=0.016; roadZ.material=roadMat; state.proceduralMeshes.push(roadZ);
    }
  }

  async function loadOptionalCity(){
    try {
      await ensureGltfLoader();
      let result=null, filename='';
      for(const candidate of CITY_FILES){
        try { result=await BABYLON.SceneLoader.ImportMeshAsync('', './', candidate, state.scene); filename=candidate; break; }
        catch(error){ console.info(candidate+' nicht gefunden; Backup-Stadt bleibt aktiv.'); }
      }
      if(!result || state.disposed) return;
      const meshes=(result.meshes||[]).filter(mesh=>mesh && mesh.getTotalVertices && mesh.getTotalVertices()>0);
      if(!meshes.length){ (result.meshes||[]).forEach(mesh=>{try{mesh.dispose();}catch(e){}}); return; }
      const wrapper=new BABYLON.TransformNode('cityGlbRoot',state.scene);
      [...(result.transformNodes||[]),...(result.meshes||[])].forEach(node=>{if(node && !node.parent) node.parent=wrapper;});
      meshes.forEach(mesh=>{mesh.checkCollisions=true;mesh.receiveShadows=true;});
      state.scene.collisionsEnabled=true;
      const bounds=()=>{
        const min=V3(Infinity,Infinity,Infinity), max=V3(-Infinity,-Infinity,-Infinity);
        meshes.forEach(mesh=>{mesh.computeWorldMatrix(true);mesh.refreshBoundingInfo(true);const box=mesh.getBoundingInfo().boundingBox;min.minimizeInPlace(box.minimumWorld);max.maximizeInPlace(box.maximumWorld);});
        return {min,max};
      };
      let box=bounds();
      const span=Math.max(box.max.x-box.min.x,box.max.z-box.min.z);
      if(span>0.001){wrapper.scaling.setAll(WORLD_SIZE/span);wrapper.computeWorldMatrix(true);box=bounds();}
      wrapper.position.x-=(box.min.x+box.max.x)/2;
      wrapper.position.z-=(box.min.z+box.max.z)/2;
      wrapper.position.y-=box.min.y; wrapper.computeWorldMatrix(true);
      state.proceduralMeshes.forEach(mesh=>mesh.setEnabled(false));
      state.cityRoot=wrapper; state.cityMeshes=meshes;
      console.info(filename+' geladen; prozedurale Backup-Stadt ausgeblendet.');
    } catch(error){ console.info('Keine verwendbare Stadt-GLB gefunden; Backup-Stadt bleibt aktiv.',error); }
  }

  function buildFallbackCar(){
    const bodyMat=material('fallbackPaint','#101820',0.18,0.72);
    const glassMat=material('fallbackGlass','#182b39',0.08,0.55);
    const tireMat=material('fallbackRubber','#101012',0.9,0);
    const chromeMat=material('fallbackChrome','#bfc9d3',0.16,0.9);
    addBox('fallbackChassis',{width:2.1,height:0.58,depth:5.0},V3(0,0.65,0),bodyMat,state.bodyRoot);
    addBox('fallbackCabin',{width:1.75,height:0.8,depth:2.25},V3(0,1.3,-0.05),glassMat,state.bodyRoot);
    addBox('fallbackHood',{width:1.9,height:0.2,depth:1.4},V3(0,0.91,1.7),bodyMat,state.bodyRoot);
    for(const x of [-1,1]) for(const z of [-1.65,1.65]){
      const wheel=BABYLON.MeshBuilder.CreateCylinder('fallbackWheel',{diameter:0.84,height:0.34,tessellation:24},state.scene);
      wheel.rotation.z=Math.PI/2; wheel.position.set(x,0.42,z); wheel.parent=state.bodyRoot; wheel.material=tireMat;
      const hub=BABYLON.MeshBuilder.CreateCylinder('fallbackHub',{diameter:0.4,height:0.36,tessellation:20},state.scene);
      hub.rotation.z=Math.PI/2; hub.position.set(x*1.01,0.42,z); hub.parent=state.bodyRoot; hub.material=chromeMat;
    }
  }

  async function buildCar(){
    if(state.carRoot) state.carRoot.dispose();
    state.carRoot=new BABYLON.TransformNode('carRoot',state.scene);
    state.carRoot.position.set(0,0,-30); state.carRoot.rotation.y=state.heading;
    state.bodyRoot=new BABYLON.TransformNode('carBodyRoot',state.scene); state.bodyRoot.parent=state.carRoot;
    try {
      await ensureGltfLoader();
      if(state.disposed || !state.scene) return;
      const result=await BABYLON.SceneLoader.ImportMeshAsync('', './', 'auto.glb', state.scene);
      if(state.disposed || !state.carRoot){(result.meshes||[]).forEach(m=>{try{m.dispose();}catch(e){}});return;}
      const wrapper=new BABYLON.TransformNode('carModelRoot',state.scene);
      (result.meshes||[]).forEach(mesh=>{if(mesh && !mesh.parent) mesh.parent=wrapper;});
      const bounds=()=>{
        const min=V3(Infinity,Infinity,Infinity),max=V3(-Infinity,-Infinity,-Infinity);
        (result.meshes||[]).forEach(mesh=>{if(!mesh||!mesh.getTotalVertices||!mesh.getTotalVertices())return;mesh.computeWorldMatrix(true);mesh.refreshBoundingInfo(true);const b=mesh.getBoundingInfo().boundingBox;min.minimizeInPlace(b.minimumWorld);max.maximizeInPlace(b.maximumWorld);});
        return {min,max};
      };
      let box=bounds();
      if(box.max.x-box.min.x>box.max.z-box.min.z){wrapper.rotation.y=Math.PI/2;wrapper.computeWorldMatrix(true);box=bounds();}
      const modelLength=Math.max(0.001,box.max.z-box.min.z);
      const targetLength=6.2;
      wrapper.scaling.setAll(targetLength/modelLength); wrapper.computeWorldMatrix(true); box=bounds();
      wrapper.position.x-=(box.min.x+box.max.x)/2; wrapper.position.z-=(box.min.z+box.max.z)/2; wrapper.position.y-=box.min.y;
      wrapper.parent=state.bodyRoot;
      (result.meshes||[]).forEach(mesh=>{if(mesh && mesh.getTotalVertices && mesh.getTotalVertices()){mesh.receiveShadows=true;if(state.shadowGen)state.shadowGen.addShadowCaster(mesh,false);}});
      const beamMat=new BABYLON.StandardMaterial('headlightBeamMat',state.scene);
      beamMat.emissiveColor=new BABYLON.Color3(1,0.92,0.68);beamMat.alpha=0.1;beamMat.disableLighting=true;beamMat.backFaceCulling=false;
      for(const x of [-0.9,0.9]){
        const beam=BABYLON.MeshBuilder.CreateCylinder('headlightBeam',{diameterTop:0.28,diameterBottom:3.6,height:12.5,tessellation:16},state.scene);
        beam.rotation.x=Math.PI/2+0.04;beam.position.set(x,0.38,7.6);beam.parent=state.bodyRoot;beam.material=beamMat;beam.isPickable=false;
      }
    } catch(error){
      console.warn('auto.glb konnte nicht geladen werden; verwende das eingebaute Backup-Auto.',error);
      if(!state.disposed && state.bodyRoot) buildFallbackCar();
    }
  }

  function initScene(){
    if(!window.FM || !FM.canvas || !window.BABYLON) throw new Error('FM-Canvas oder Babylon.js fehlt.');
    state.disposed=false;
    if(FM.currentEngine) FM.disposeCurrentEngine();
    state.engine=new BABYLON.Engine(FM.canvas,true,{preserveDrawingBuffer:true,stencil:true,antialias:true});
    const gfx=FM.GFX[FM.state.graphics]||{hwScale:1,shadows:true,shadowMap:1024};
    state.engine.setHardwareScalingLevel(gfx.hwScale||1); FM.currentEngine=state.engine;
    state.scene=new BABYLON.Scene(state.engine);
    state.scene.clearColor=new BABYLON.Color4(0.38,0.58,0.84,1);
    state.scene.fogMode=BABYLON.Scene.FOGMODE_LINEAR;state.scene.fogColor=new BABYLON.Color3(0.52,0.68,0.86);state.scene.fogStart=95;state.scene.fogEnd=330;
    try{state.scene.environmentTexture=BABYLON.CubeTexture.CreateFromPrefilteredData('https://assets.babylonjs.com/environments/environmentSpecular.env',state.scene);}catch(e){console.warn('Environment texture nicht verfügbar',e);}
    state.camera=new BABYLON.FreeCamera('carCamera',V3(0,6,-42),state.scene);state.camera.minZ=0.1;state.camera.maxZ=900;state.camera.fov=0.85;
    new BABYLON.HemisphericLight('ambient',V3(0,1,0),state.scene).intensity=0.75;
    const sun=new BABYLON.DirectionalLight('sun',V3(-0.5,-1,-0.35),state.scene);sun.position=V3(35,70,-5);sun.intensity=1.2;
    state.shadowGen=new BABYLON.ShadowGenerator(gfx.shadowMap||1024,sun);state.shadowGen.useBlurExponentialShadowMap=true;state.shadowGen.blurKernel=18;
    if(typeof BABYLON.GlowLayer==='function'){const glow=new BABYLON.GlowLayer('carGlow',state.scene,{mainTextureFixedSize:512,blurKernelSize:24});glow.intensity=0.5;}
    buildBackupCity();
    state.heading=0;state.speed=0;state.rpm=800;state.gear=1;state.fuel=(FM.state.fuel||50);
    buildCar();
    loadOptionalCity();
    state.lastFrame=performance.now();
    state.engine.runRenderLoop(renderFrame);
    window.addEventListener('resize',onResize);
    window.addEventListener('keydown',onKeyDown);
    window.addEventListener('keyup',onKeyUp);
    window.addEventListener('blur',clearKeys);
    document.getElementById('car-hud')?.classList.remove('hidden');
  }

  function renderFrame(){
    if(!state.running || !state.scene) return;
    const now=performance.now(),dt=Math.min(0.05,(now-state.lastFrame)/1000);state.lastFrame=now;
    const keys=state.keys;
    const forward=keys.w||keys.arrowup, reverse=keys.s||keys.arrowdown;
    const left=keys.a||keys.arrowleft,right=keys.d||keys.arrowright;
    const throttle=forward?1:0;
    if(forward) state.speed+=18*dt;
    if(reverse) state.speed-=state.speed>0.5?25*dt:10*dt;
    if(!forward&&!reverse) state.speed*=Math.max(0,1-0.8*dt);
    state.speed=Math.max(-8,Math.min(42,state.speed));
    if(Math.abs(state.speed)>0.1) state.heading+=(left?1:0-(right?1:0))*Math.min(1,Math.abs(state.speed)/7)*1.15*dt;
    if(state.carRoot){
      state.carRoot.position.x+=Math.sin(state.heading)*state.speed*dt;
      state.carRoot.position.z+=Math.cos(state.heading)*state.speed*dt;
      state.carRoot.rotation.y=state.heading;
      const target=V3(state.carRoot.position.x-Math.sin(state.heading)*12,5.3,state.carRoot.position.z-Math.cos(state.heading)*12);
      state.camera.position=BABYLON.Vector3.Lerp(state.camera.position,target,Math.min(1,dt*4));
      state.camera.setTarget(V3(state.carRoot.position.x,1.1,state.carRoot.position.z));
    }
    state.rpm=Math.min(7200,800+Math.abs(state.speed)*145+(throttle?500:0));
    state.fuel=Math.max(0,state.fuel-(Math.abs(state.speed)>0.5?0.001:0.00005)*dt);
    if(FM.state) FM.state.fuel=state.fuel;
    updateAudio(throttle);updateHud();state.scene.render();
  }

  function clearKeys(){state.keys=Object.create(null);}
  function onKeyDown(event){
    const key=event.key.toLowerCase();state.keys[key]=true;
    if(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'].includes(key)) createAudio();
    if(key===' '){state.keys.space=true;event.preventDefault();}
    if(key==='r'&&state.carRoot){state.carRoot.position.set(0,0,-30);state.speed=0;state.heading=0;}
    if(key==='g'){state.gear=state.gear===1?2:1;}
  }
  function onKeyUp(event){delete state.keys[event.key.toLowerCase()];if(event.key===' ')delete state.keys.space;}
  function onResize(){if(state.engine)state.engine.resize();}

  function start(){
    if(!FM || !FM.state.user){toast('Bitte zuerst einloggen.');return;}
    if(state.running)return;
    try{
      FM.showGame();document.getElementById('car-hud')?.classList.remove('hidden');FM.activeGame='car';
      state.running=true;createAudio();initScene();updateHud();
      toast('Auto-Welt gestartet · WASD fahren · R zurücksetzen · Verlassen zum Beenden');
    }catch(error){
      state.running=false;console.error('Auto-Welt-Start fehlgeschlagen:',error);
      if(FM.canvas)FM.canvas.classList.add('hidden');
      toast('Auto-Welt konnte nicht gestartet werden: '+error.message);
    }
  }

  function exit(){
    state.running=false;state.disposed=true;clearKeys();stopAudio();
    window.removeEventListener('resize',onResize);window.removeEventListener('keydown',onKeyDown);window.removeEventListener('keyup',onKeyUp);window.removeEventListener('blur',clearKeys);
    if(state.engine){state.engine.stopRenderLoop(renderFrame);state.engine.dispose();state.engine=null;}
    state.scene=null;state.carRoot=null;state.bodyRoot=null;state.camera=null;state.cityRoot=null;
    if(FM){FM.currentEngine=null;FM.activeGame=null;FM.showLobby();}
  }

  window.AutoWelt={start,exit,rebuildCar:()=>{if(state.scene)buildCar();},onModalClose:clearKeys};
  document.getElementById('car-exit')?.addEventListener('click',exit);
})();
