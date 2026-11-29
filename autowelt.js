/* FMPlays Auto-Welt — standalone Babylon.js game implementation.
 * No remote code imports and no source-string patching. Local GLB assets are
 * optional; the procedural night city and built-in car remain usable offline.
 */
(function(){
  'use strict';

  const WORLD = 400;
  const CITY_FILES = ['stadt.glb', 'city.glb'];
  const CAR_CATALOG = {
    deno: {name:'Deno Lio', price:0, currency:'money', color:'#111820', speed:180, accel:18},
    bavaria: {name:'Bavaria 3er', price:10000, currency:'money', color:'#1a3a6a', speed:205, accel:20},
    emw: {name:'EMW d36', price:30000, currency:'money', color:'#eeeeee', speed:220, accel:22},
    skyline: {name:'Nismo Skyline R34', price:100000, currency:'money', color:'#2457a5', speed:245, accel:25},
    tesla: {name:'Rainbow Tesla', price:20, currency:'coins', color:'#ffffff', speed:260, accel:28}
  };
  const game = {
    engine:null, scene:null, camera:null, carRoot:null, bodyRoot:null, cityRoot:null,
    cityMeshes:[], backupMeshes:[], obstacleMeshes:[], collectibles:[], checkpoints:[],
    keys:Object.create(null), running:false, disposed:false, loading:false,
    heading:0, speed:0, rpm:800, gear:1, fuel:50, money:10000, coins:0,
    currentCar:'deno', owned:['deno'], tuning:{color:null,camber:0,height:0,turbo:0,exhaust:0},
    job:'Bürger', audio:null, prevThrottle:0, lastTime:0, driftMeters:0,
    chestKeys:0, chestCount:0, xp:0, race:null, quest:{id:'drift',progress:0,target:500},
    ui:null, cityAttempt:0, loaderPromise:null, siren:null, carMeshes:[], steeringWheels:[]
  };
  const V = (x,y,z)=>new BABYLON.Vector3(x,y,z);
  const el = id=>document.getElementById(id);
  const toast = msg => { if(window.FM && FM.toast) FM.toast(msg,3000); else console.info(msg); };
  const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));

  function syncFromFM(){
    if(!window.FM) return;
    const s=FM.state||{};
    game.money=Number.isFinite(s.money)?s.money:10000;
    game.coins=Number.isFinite(s.coins)?s.coins:0;
    game.fuel=Number.isFinite(s.fuel)?s.fuel:50;
    game.currentCar=CAR_CATALOG[s.currentCar]?s.currentCar:(game.currentCar||'deno');
    game.owned=Array.isArray(s.ownedCars)&&s.ownedCars.length?s.ownedCars.slice():['deno'];
    game.tuning=Object.assign(game.tuning,s.tuning&&s.tuning[game.currentCar]||{});
  }
  function persist(){
    if(!window.FM||!FM.state) return;
    FM.state.money=game.money; FM.state.coins=game.coins; FM.state.fuel=game.fuel;
    FM.state.currentCar=game.currentCar; FM.state.ownedCars=game.owned.slice();
    FM.state.tuning=FM.state.tuning||{}; FM.state.tuning[game.currentCar]=Object.assign({},game.tuning);
    if(FM.save) FM.save();
    if(FM.updateHUD) FM.updateHUD();
  }

  function ensureLoader(){
    if(BABYLON.SceneLoader && BABYLON.SceneLoader.IsPluginForExtensionAvailable('.glb')) return Promise.resolve();
    if(game.loaderPromise) return game.loaderPromise;
    game.loaderPromise=new Promise((resolve,reject)=>{
      let script=document.querySelector('script[data-fm-gltf-loader]');
      const done=()=>BABYLON.SceneLoader&&BABYLON.SceneLoader.IsPluginForExtensionAvailable('.glb')?resolve():reject(new Error('Babylon GLB-Loader wurde nicht registriert.'));
      if(script){ script.addEventListener('load',done,{once:true}); script.addEventListener('error',()=>reject(new Error('Babylon GLB-Loader konnte nicht geladen werden.')),{once:true}); return; }
      script=document.createElement('script'); script.dataset.fmGltfLoader='true';
      script.src='https://cdn.babylonjs.com/loaders/babylonjs.loaders.min.js';
      script.onload=done; script.onerror=()=>reject(new Error('Babylon GLB-Loader nicht erreichbar.'));
      document.head.appendChild(script);
    });
    return game.loaderPromise;
  }

  function colorMat(name,color,roughness=.5,metallic=.05,emissive=null){
    const m=new BABYLON.PBRMaterial(name,game.scene);
    m.albedoColor=BABYLON.Color3.FromHexString(color); m.roughness=roughness; m.metallic=metallic;
    if(emissive) m.emissiveColor=BABYLON.Color3.FromHexString(emissive);
    return m;
  }
  function box(name,w,h,d,x,y,z,mat,parent=null){
    const m=BABYLON.MeshBuilder.CreateBox(name,{width:w,height:h,depth:d},game.scene);
    m.position.set(x,y,z); m.material=mat; if(parent)m.parent=parent; return m;
  }

  function makeUI(){
    let style=document.getElementById('fm-aw-style');
    if(!style){
      style=document.createElement('style'); style.id='fm-aw-style';
      style.textContent='.aw-panel{position:fixed;z-index:90;top:50%;left:50%;transform:translate(-50%,-50%);width:min(560px,92vw);max-height:82vh;overflow:auto;background:rgba(9,15,25,.97);color:#eaf2ff;border:1px solid #536985;border-radius:16px;padding:20px;font:14px system-ui;box-shadow:0 20px 70px #000b}.aw-panel h2{margin:0 0 12px}.aw-panel button,.aw-panel select,.aw-panel input{background:#1b2b40;color:#fff;border:1px solid #536985;border-radius:8px;padding:9px;margin:4px;cursor:pointer}.aw-panel button:hover{background:#275080}.aw-panel .aw-close{float:right}.aw-hud{position:fixed;z-index:25;top:72px;left:16px;color:white;background:#09111ddd;border:1px solid #32445e;border-radius:10px;padding:9px 12px;font:13px system-ui;pointer-events:none;line-height:1.55}.aw-job-light{animation:awblink .5s infinite alternate}@keyframes awblink{to{opacity:.2}}';
      document.head.appendChild(style);
    }
    let hud=document.getElementById('aw-extra-hud');
    if(!hud){hud=document.createElement('div');hud.id='aw-extra-hud';hud.className='aw-hud';document.body.appendChild(hud);}
    game.ui={hud, panel:null}; renderHud();
  }
  function renderHud(){
    if(!game.ui||!game.ui.hud)return;
    const q=game.quest;
    game.ui.hud.innerHTML=`🧰 Kisten: ${game.chestCount} · 🗝️ Schlüssel: ${game.chestKeys}<br>⭐ XP: ${game.xp} · ${q?questLabel(q):'Quest erledigt'}<br>💵 ${Math.floor(game.money).toLocaleString('de-DE')} · ⛽ ${game.fuel.toFixed(1)} L<br>Job: ${game.job} · B Händler · T Tuning · K Kiste · J Job`;
  }
  function panel(title,content){
    closePanel(); const p=document.createElement('div');p.className='aw-panel';
    p.innerHTML=`<button class="aw-close">✕</button><h2>${title}</h2><div class="aw-content">${content}</div>`;
    p.querySelector('.aw-close').onclick=closePanel;document.body.appendChild(p);game.ui.panel=p;return p;
  }
  function closePanel(){if(game.ui&&game.ui.panel){game.ui.panel.remove();game.ui.panel=null;}}

  function updateCarHud(){
    const speed=el('car-speed-val'),rpm=el('car-rpm-val'),gear=el('car-gear-val'),fuel=el('car-fuel-val');
    if(speed)speed.textContent=Math.round(Math.abs(game.speed)*3.6);
    if(rpm)rpm.textContent=Math.round(game.rpm);
    if(gear)gear.textContent=game.gear;
    if(fuel)fuel.textContent=game.fuel.toFixed(1);
    const rp=el('car-rpm-fill');if(rp)rp.style.width=clamp((game.rpm-800)/6400*100,0,100)+'%';
    const fp=el('car-fuel-fill');if(fp)fp.style.width=clamp(game.fuel/50*100,0,100)+'%';
    const mon=el('car-money');if(mon)mon.textContent=Math.floor(game.money).toLocaleString('de-DE');
    const coins=el('car-coins');if(coins)coins.textContent=game.coins.toLocaleString('de-DE');
    renderHud();
  }

  function startAudio(){
    if(game.audio){if(game.audio.ctx.state==='suspended')game.audio.ctx.resume().catch(()=>{});return;}
    try{
      const C=window.AudioContext||window.webkitAudioContext;if(!C)return;
      const ctx=new C(), master=ctx.createGain(), filter=ctx.createBiquadFilter();
      filter.type='lowpass';filter.frequency.value=300;filter.Q.value=3;
      master.gain.value=.0001;filter.connect(master);master.connect(ctx.destination);
      const specs=[['sawtooth',34,.18],['triangle',35,.16],['sine',17,.34],['square',68,.025]];
      const oscs=specs.map(([type,freq,gainValue])=>{const o=ctx.createOscillator(),g=ctx.createGain();o.type=type;o.frequency.value=freq;g.gain.value=gainValue;o.connect(g);g.connect(filter);o.start();return o;});
      game.audio={ctx,master,filter,oscs}; if(ctx.state==='suspended')ctx.resume().catch(()=>{});
    }catch(error){console.warn('Audio nicht verfügbar:',error);}
  }
  function oneShot(freq,duration,gainValue,type='triangle',endFreq=null){
    if(!game.audio)return;
    const {ctx}=game.audio,now=ctx.currentTime,o=ctx.createOscillator(),g=ctx.createGain();
    o.type=type;o.frequency.setValueAtTime(freq,now);
    if(endFreq)o.frequency.exponentialRampToValueAtTime(endFreq,now+duration);
    g.gain.setValueAtTime(.0001,now);g.gain.exponentialRampToValueAtTime(gainValue,now+.012);g.gain.exponentialRampToValueAtTime(.0001,now+duration);
    o.connect(g);g.connect(ctx.destination);o.start(now);o.stop(now+duration+.01);
  }
  function updateAudio(throttle,drifting){
    if(!game.audio)return;
    const {ctx,master,filter,oscs}=game.audio,now=ctx.currentTime;
    const base=28+game.rpm*.075;
    oscs[0].frequency.setTargetAtTime(base,now,.04);oscs[1].frequency.setTargetAtTime(base*1.012,now,.04);
    oscs[2].frequency.setTargetAtTime(base*.5,now,.04);oscs[3].frequency.setTargetAtTime(base*2,now,.04);
    filter.frequency.setTargetAtTime(190+game.rpm*.085+game.tuning.exhaust*90,now,.06);
    master.gain.setTargetAtTime(.12+throttle*.21+game.tuning.exhaust*.025,now,.06);
    if(game.prevThrottle>.3&&throttle<.05)oneShot(105,.18,.13,'triangle',43);
    if(game.lastGear!==game.gear){game.lastGear=game.gear;oneShot(620,.14,.07,'sawtooth',180);}
    if(drifting&&Math.random()<.12)oneShot(900+Math.random()*300,.12,.028,'sawtooth',550);
    game.prevThrottle=throttle;
  }
  function stopAudio(){
    if(!game.audio)return;const a=game.audio;game.audio=null;
    try{a.master.gain.setTargetAtTime(.0001,a.ctx.currentTime,.04);setTimeout(()=>{a.oscs.forEach(o=>{try{o.stop();}catch(e){}});a.ctx.close().catch(()=>{});},160);}catch(e){}
    stopSiren();
  }

  function buildNightCity(){
    game.backupMeshes=[];game.obstacleMeshes=[];
    const groundMat=colorMat('nightGround','#232830',.95,.02);
    const ground=BABYLON.MeshBuilder.CreateGround('nightCityGround',{width:WORLD,height:WORLD},game.scene);
    ground.material=groundMat;ground.receiveShadows=true;game.backupMeshes.push(ground);
    const roadMat=colorMat('asphalt','#11151b',.98,0), lineMat=new BABYLON.StandardMaterial('roadLines',game.scene);
    lineMat.emissiveColor=new BABYLON.Color3(.85,.68,.18);lineMat.disableLighting=true;
    for(let i=-2;i<=2;i++){
      const x=i*40,z=i*40;
      const rx=BABYLON.MeshBuilder.CreateGround('roadX'+i,{width:14,height:WORLD},game.scene);rx.position.set(x,.025,0);rx.material=roadMat;game.backupMeshes.push(rx);
      const rz=BABYLON.MeshBuilder.CreateGround('roadZ'+i,{width:WORLD,height:14},game.scene);rz.position.set(0,.026,z);rz.material=roadMat;game.backupMeshes.push(rz);
      for(let d=-190;d<190;d+=16){
        const lx=box('laneX',.12,.025,5,x,.05,d,lineMat);game.backupMeshes.push(lx);
        const lz=box('laneZ',5,.025,.12,d,.051,z,lineMat);game.backupMeshes.push(lz);
      }
    }
    const towerColors=['#223752','#343d50','#294453','#43364e','#30465b'];
    const glassMats=towerColors.map((c,i)=>colorMat('towerMat'+i,c,.22,.55));
    const windowMats=['#ffcc6a','#80d8ff','#b4ffbd','#ffa7e8'].map((c,i)=>{const m=new BABYLON.StandardMaterial('windowGlow'+i,game.scene);m.emissiveColor=BABYLON.Color3.FromHexString(c);m.disableLighting=true;return m;});
    for(let bx=-3;bx<=3;bx++)for(let bz=-3;bz<=3;bz++){
      if(bx%2===0||bz%2===0||(!bx&&Math.abs(bz)<2)||(!bz&&Math.abs(bx)<2))continue;
      const x=bx*40+(bx%2?4:-4),z=bz*40+(bz%2?3:-3),w=12+(Math.abs(bx*3+bz)%5),d=12+(Math.abs(bx-bz*2)%5),h=22+Math.abs(bx*17+bz*13)%48;
      const tower=box('glassTower',w,h,d,x,h/2,z,glassMats[Math.abs(bx+bz)%glassMats.length]);tower.checkCollisions=true;tower.receiveShadows=true;game.backupMeshes.push(tower);game.obstacleMeshes.push({x,z,w,d});
      for(let y=4;y<h-2;y+=5){
        for(const side of [-1,1]){
          const win=box('litWindow',w*.72,.65,.06,x,y,z+side*(d/2+.035),windowMats[(Math.abs(bx+bz+y)%windowMats.length)]);game.backupMeshes.push(win);
          const win2=box('litWindowSide',.06,.65,d*.72,x+side*(w/2+.035),y,z,windowMats[(Math.abs(bx-bz+y)%windowMats.length)]);game.backupMeshes.push(win2);
        }
      }
    }
    // Lamps along the main roads, with warm emissive globes.
    const poleMat=colorMat('lampMetal','#454d58',.3,.85),lampGlow=new BABYLON.StandardMaterial('lampGlow',game.scene);
    lampGlow.emissiveColor=new BABYLON.Color3(1,.72,.28);lampGlow.disableLighting=true;
    for(let road=-2;road<=2;road++)for(let p=-180;p<=180;p+=30){
      for(const side of [-1,1]){
        const x=road*40+side*9,z=p;
        const pole=BABYLON.MeshBuilder.CreateCylinder('streetLamp',{height:6,diameter:.16},game.scene);pole.position.set(x,3,z);pole.material=poleMat;game.backupMeshes.push(pole);
        const arm=box('lampArm',1.1,.12,.12,x-side*.48,5.8,z,poleMat);game.backupMeshes.push(arm);
        const bulb=BABYLON.MeshBuilder.CreateSphere('lampBulb',{diameter:.38,segments:10},game.scene);bulb.position.set(x-side*.9,5.72,z);bulb.material=lampGlow;game.backupMeshes.push(bulb);
      }
    }
    // Continuous safety rails at the edges of selected blocks.
    const railMat=colorMat('guardrail','#8b98a5',.25,.85);
    for(let z=-160;z<=160;z+=40){for(const x of [-14,14]){const r=box('guardrail',.18,.75,24,x,.48,z,railMat);r.checkCollisions=true;game.backupMeshes.push(r);game.obstacleMeshes.push({x,z,w:.4,d:24});}}
    buildGasStation();
  }
  function buildGasStation(){
    const x=45,z=-30,canopyMat=colorMat('stationRed','#b8202e',.24,.45),white=colorMat('stationWhite','#e7edf3',.28,.4);
    const pad=BABYLON.MeshBuilder.CreateGround('stationPad',{width:25,height:22},game.scene);pad.position.set(x,.04,z);pad.material=colorMat('stationConcrete','#575c62',.75,.1);game.backupMeshes.push(pad);
    const roof=box('stationCanopy',20,.55,14,x,5.5,z,canopyMat);game.backupMeshes.push(roof);
    for(const dx of [-8,8])for(const dz of [-5,5]){const col=BABYLON.MeshBuilder.CreateCylinder('stationColumn',{height:5.2,diameter:.4},game.scene);col.position.set(x+dx,2.7,z+dz);col.material=white;game.backupMeshes.push(col);}
    const pump=box('fuelPump',1.4,2.2,1.3,x,1.15,z,white);game.backupMeshes.push(pump);
    const text=new BABYLON.DynamicTexture('stationText',{width:512,height:128},game.scene,false);text.drawText('⛽ TANKSTELLE',20,82,'bold 48px Arial','#72ff9a','#102018',true);
    const signMat=new BABYLON.StandardMaterial('stationSignMat',game.scene);signMat.diffuseTexture=text;signMat.emissiveColor=new BABYLON.Color3(.6,1,.65);
    const sign=BABYLON.MeshBuilder.CreatePlane('stationSign',{width:8,height:2},game.scene);sign.position.set(x,6,z+7.2);sign.material=signMat;game.backupMeshes.push(sign);
    game.fuelZone={x,z,r:10};
  }
  async function loadCityGLB(){
    try{
      await ensureLoader();if(game.disposed)return;
      let result=null,filename='';
      for(const name of CITY_FILES){try{result=await BABYLON.SceneLoader.ImportMeshAsync('', './', name, game.scene);filename=name;break;}catch(e){}}
      if(!result||game.disposed)return;
      const meshes=(result.meshes||[]).filter(m=>m&&m.getTotalVertices&&m.getTotalVertices()>0);
      if(!meshes.length){(result.meshes||[]).forEach(m=>{try{m.dispose();}catch(e){}});return;}
      const root=new BABYLON.TransformNode('cityAssetRoot',game.scene);
      [...(result.transformNodes||[]),...(result.meshes||[])].forEach(n=>{if(n&&!n.parent)n.parent=root;});
      game.scene.collisionsEnabled=true;meshes.forEach(m=>{m.checkCollisions=true;m.receiveShadows=true;});
      const bounds=()=>{const min=V(Infinity,Infinity,Infinity),max=V(-Infinity,-Infinity,-Infinity);meshes.forEach(m=>{m.computeWorldMatrix(true);m.refreshBoundingInfo(true);const b=m.getBoundingInfo().boundingBox;min.minimizeInPlace(b.minimumWorld);max.maximizeInPlace(b.maximumWorld);});return{min,max};};
      let b=bounds(),span=Math.max(b.max.x-b.min.x,b.max.z-b.min.z);if(span>.001){root.scaling.setAll(WORLD/span);root.computeWorldMatrix(true);b=bounds();}
      root.position.x-=(b.min.x+b.max.x)/2;root.position.z-=(b.min.z+b.max.z)/2;root.position.y-=b.min.y;
      game.backupMeshes.forEach(m=>m.setEnabled(false));game.cityRoot=root;game.cityMeshes=meshes;console.info(filename+' geladen; Kollisionen aktiviert.');
    }catch(error){console.info('Keine stadt.glb gefunden; detaillierte Nachtstadt bleibt aktiv.');}
  }

  function boundsOf(meshes){
    const min=V(Infinity,Infinity,Infinity),max=V(-Infinity,-Infinity,-Infinity);let found=false;
    meshes.forEach(m=>{if(!m||!m.getTotalVertices||m.getTotalVertices()===0)return;m.computeWorldMatrix(true);m.refreshBoundingInfo(true);const b=m.getBoundingInfo().boundingBox;min.minimizeInPlace(b.minimumWorld);max.maximizeInPlace(b.maximumWorld);found=true;});
    return found?{min,max}:{min:V(-1,0,-2),max:V(1,1.5,2)};
  }
  function buildFallbackCar(){
    const paint=colorMat('fallbackPaint',game.tuning.color||CAR_CATALOG[game.currentCar].color,.18,.75),glass=colorMat('fallbackGlass','#172a36',.08,.6),rubber=colorMat('fallbackTire','#101013',.95,0),chrome=colorMat('fallbackRim','#c2cad2',.2,.9);
    box('fallbackChassis',2.2,.62,5.2,0,.68,0,paint,game.bodyRoot);box('fallbackCabin',1.78,.82,2.35,0,1.32,-.05,glass,game.bodyRoot);box('fallbackHood',2,.2,1.5,0,.94,1.75,paint,game.bodyRoot);
    for(const x of [-1,1])for(const z of [-1.7,1.7]){const wheel=BABYLON.MeshBuilder.CreateCylinder('fallbackWheel',{diameter:.86,height:.35,tessellation:24},game.scene);wheel.rotation.z=Math.PI/2;wheel.position.set(x,.42,z);wheel.parent=game.bodyRoot;wheel.material=rubber;game.carMeshes.push(wheel);const hub=BABYLON.MeshBuilder.CreateCylinder('fallbackHub',{diameter:.42,height:.37,tessellation:20},game.scene);hub.rotation.z=Math.PI/2;hub.position.set(x*1.01,.42,z);hub.parent=game.bodyRoot;hub.material=chrome;}
  }
  async function buildCar(){
    if(game.carRoot)game.carRoot.dispose();game.carMeshes=[];
    game.carRoot=new BABYLON.TransformNode('carRoot',game.scene);game.carRoot.position.set(0,0,-30);game.carRoot.rotation.y=game.heading;
    game.bodyRoot=new BABYLON.TransformNode('carBodyRoot',game.scene);game.bodyRoot.parent=game.carRoot;
    try{
      await ensureLoader();if(game.disposed)return;
      const result=await BABYLON.SceneLoader.ImportMeshAsync('', './', 'auto.glb', game.scene);
      if(game.disposed||!game.carRoot){(result.meshes||[]).forEach(m=>{try{m.dispose();}catch(e){}});return;}
      const wrapper=new BABYLON.TransformNode('carModelRoot',game.scene);(result.meshes||[]).forEach(m=>{if(m&&!m.parent)m.parent=wrapper;});
      let b=boundsOf(result.meshes||[]);if(b.max.x-b.min.x>b.max.z-b.min.z){wrapper.rotation.y=Math.PI/2;wrapper.computeWorldMatrix(true);b=boundsOf(result.meshes||[]);}
      const targetLength=6.2, length=Math.max(.001,b.max.z-b.min.z);wrapper.scaling.setAll(targetLength/length);wrapper.computeWorldMatrix(true);b=boundsOf(result.meshes||[]);
      wrapper.position.x-=(b.min.x+b.max.x)/2;wrapper.position.z-=(b.min.z+b.max.z)/2;wrapper.position.y-=b.min.y;wrapper.parent=game.bodyRoot;
      (result.meshes||[]).forEach(m=>{if(m&&m.getTotalVertices&&m.getTotalVertices()){m.receiveShadows=true;game.carMeshes.push(m);if(game.shadow)game.shadow.addShadowCaster(m,false);}});
      const beamMat=new BABYLON.StandardMaterial('headlightBeamMat',game.scene);beamMat.emissiveColor=new BABYLON.Color3(1,.94,.7);beamMat.alpha=.1;beamMat.disableLighting=true;beamMat.backFaceCulling=false;
      for(const x of [-.9,.9]){const beam=BABYLON.MeshBuilder.CreateCylinder('headlightBeam',{diameterTop:.28,diameterBottom:3.6,height:12.5,tessellation:16},game.scene);beam.rotation.x=Math.PI/2+.04;beam.position.set(x,.38,7.6);beam.parent=game.bodyRoot;beam.material=beamMat;beam.isPickable=false;}
    }catch(error){console.warn('Lokales auto.glb nicht verfügbar; eingebautes Auto wird verwendet.',error);if(!game.disposed&&game.bodyRoot)buildFallbackCar();}
  }

  function createCollectibles(){
    game.collectibles=[];
    const gold=colorMat('chestGold','#ffc62e',.22,.7,'#ffb400'),silver=colorMat('keySilver','#cbd6e2',.2,.85,'#d7eaff');
    for(let i=0;i<12;i++){
      const x=((i*73)%320)-160,z=((i*119)%320)-160;
      if(Math.abs(x%40)<13||Math.abs(z%40)<13)continue;
      const chest=box('goldChest',1.25,.85,1,x,.46,z,gold);chest.checkCollisions=false;
      const latch=box('chestLatch',.22,.28,.08,x,.5,z+.55,silver);latch.parent=chest;
      game.collectibles.push({mesh:chest,type:'chest',x,z});
      const key=BABYLON.MeshBuilder.CreateTorus('silverKey',{diameter:.75,thickness:.12,tessellation:16},game.scene);key.position.set(x+5,.8,z+4);key.material=silver;
      game.collectibles.push({mesh:key,type:'key',x:x+5,z:z+4});
    }
  }
  function questLabel(q){return q.id==='drift'?`Drifte ${Math.floor(q.progress)}/${q.target} m`:q.id==='speed'?`Fahre 200 km/h (${Math.floor(q.progress)}/200)`:q.id==='chest'?`Öffne ${q.target} Kiste(n) (${q.progress}/${q.target})`:'Aufgabe erledigt';}
  function rewardQuest(){game.xp+=100;game.money+=2500;toast('Quest abgeschlossen: +100 XP und 2.500 Geld!');game.quest=chooseQuest();persist();}
  function chooseQuest(){const qs=[{id:'drift',progress:0,target:500},{id:'speed',progress:0,target:200},{id:'chest',progress:0,target:1}];return qs[Math.floor(Math.random()*qs.length)];}
  function collectNearby(){
    if(!game.carRoot)return;
    for(const item of game.collectibles){if(item.gone)continue;const dx=item.x-game.carRoot.position.x,dz=item.z-game.carRoot.position.z;if(dx*dx+dz*dz>9)continue;
      item.gone=true;item.mesh.setEnabled(false);
      if(item.type==='chest'){game.chestCount++;toast('Goldkiste gefunden! Drücke K zum Öffnen.');}
      else{game.chestKeys++;toast('Silberner Kistenschlüssel eingesammelt!');}
      renderHud();
    }
  }
  function openChest(){
    if(game.chestCount<1){toast('Du hast keine Kiste.');return;}
    if(game.chestKeys<1){toast('Zum Öffnen brauchst du einen Schlüssel.');return;}
    game.chestCount--;game.chestKeys--;closePanel();
    const p=panel('🎁 Kiste wird geöffnet …','<p class="aw-spin">✨ Die Kiste wird geschüttelt … ✨</p><p>Belohnung wird ausgelost…</p>');
    setTimeout(()=>{
      if(!p.isConnected)return;
      const r=Math.random()*100;let prize='';
      if(r<70){const amount=1000+Math.floor(Math.random()*9001);game.money+=amount;prize=`${amount.toLocaleString('de-DE')} Geld (70 %)`;}
      else if(r<90){game.money+=100000;prize='100.000 Geld (20 %)';}
      else if(r<97){const rewards=['1.000-Liter-Tankgutschein','Sport-Felgen','Auspuff-Sound +2'];const reward=rewards[Math.floor(Math.random()*rewards.length)];if(reward.includes('Tank'))game.fuel+=1000;else if(reward.includes('Auspuff'))game.tuning.exhaust=Math.min(3,game.tuning.exhaust+2);prize=reward+' (7 %)';}
      else if(r<98){const rewards=['Starker Turbo','Starker Motor','Design-Mod','Exklusiv-Skin'];const reward=rewards[Math.floor(Math.random()*rewards.length)];if(reward.includes('Turbo'))game.tuning.turbo=3;prize=reward+' (1 %)';}
      else if(r<98.8){game.chestKeys+=10;prize='+10 Kistenschlüssel (0,8 %)';}
      else if(r<98.9){const amount=500000+Math.floor(Math.random()*500001);game.money+=amount;game.quest={id:'drift',progress:0,target:5000};prize=`${amount.toLocaleString('de-DE')} Geld + Extreme Quest (0,1 %)`;}
      else{game.owned.push('holiday');prize='Legendäres Weihnachts-Spezial-Auto (0,1 %)';}
      game.xp+=20;game.chestQuestProgress=(game.chestQuestProgress||0)+1;
      if(game.quest.id==='chest'){game.quest.progress++;if(game.quest.progress>=game.quest.target)rewardQuest();}
      persist();p.querySelector('.aw-content').innerHTML=`<h3>🎉 ${prize}</h3><p>+20 XP</p><button id="aw-ok">Weiter</button>`;p.querySelector('#aw-ok').onclick=closePanel;updateCarHud();
    },1500);
  }

  function showDealer(){
    let html='<p>Wähle ein Auto. Geld: <b>'+Math.floor(game.money).toLocaleString('de-DE')+'</b> · FM: <b>'+game.coins+'</b></p><div>';
    for(const [id,c] of Object.entries(CAR_CATALOG))html+=`<button data-car="${id}">${c.name} — ${c.price===0?'GRATIS':c.price.toLocaleString('de-DE')+' '+(c.currency==='coins'?'FM':'Geld')} ${game.owned.includes(id)?'✓':'+'}</button>`;
    html+='</div><button id="aw-build-car">🔩 Eigenbau-Projekt (Einzelteile)</button>';
    const p=panel('🏪 Autohändler',html);
    p.querySelectorAll('[data-car]').forEach(btn=>btn.onclick=()=>{
      const id=btn.dataset.car,c=CAR_CATALOG[id];
      if(!game.owned.includes(id)){if(c.currency==='money'&&game.money<c.price){toast('Nicht genug Geld.');return;}if(c.currency==='coins'&&game.coins<c.price){toast('Nicht genug FM-Münzen.');return;}if(c.currency==='money')game.money-=c.price;else game.coins-=c.price;game.owned.push(id);}
      game.currentCar=id;if(FM.state){FM.state.currentCar=id;FM.state.ownedCars=game.owned.slice();}persist();closePanel();buildCar();toast(c.name+' ausgewählt.');
    });
    p.querySelector('#aw-build-car').onclick=()=>{closePanel();panel('🔩 Eigenbau-Projekt','<p>Bauteile gesammelt: Karosserie, Motor, Räder und Lack.</p><button id="aw-build-project">Eigenbau starten (5.000 Geld)</button>').querySelector('#aw-build-project').onclick=()=>{if(game.money<5000){toast('Nicht genug Geld.');return;}game.money-=5000;game.tuning.turbo=Math.min(3,game.tuning.turbo+1);persist();closePanel();toast('Eigenbau fertig: Turbo +1!');};};
  }
  function showTuning(){
    const t=game.tuning;
    const p=panel('🔧 Tuning-Garage',`<label>Lackfarbe <input id="aw-color" type="color" value="${t.color||CAR_CATALOG[game.currentCar]?.color||'#101820'}"></label><p>Radsturz <input id="aw-camber" type="range" min="-15" max="15" value="${t.camber||0}"> <span id="aw-cv">${t.camber||0}°</span></p><p>Tieferlegen <input id="aw-height" type="range" min="-15" max="10" value="${t.height||0}"></p><p>Turbo <input id="aw-turbo" type="range" min="0" max="3" value="${t.turbo||0}"></p><p>Auspuff-Sound <input id="aw-exhaust" type="range" min="0" max="3" value="${t.exhaust||0}"></p><button id="aw-apply">Änderungen übernehmen</button>`);
    p.querySelector('#aw-camber').oninput=e=>p.querySelector('#aw-cv').textContent=e.target.value+'°';
    p.querySelector('#aw-apply').onclick=()=>{game.tuning={color:p.querySelector('#aw-color').value,camber:+p.querySelector('#aw-camber').value,height:+p.querySelector('#aw-height').value,turbo:+p.querySelector('#aw-turbo').value,exhaust:+p.querySelector('#aw-exhaust').value};persist();closePanel();buildCar();toast('Tuning übernommen!');};
  }
  function showJobs(){
    const p=panel('🏙️ Rolle / Job auswählen','<button data-job="Bürger">Bürger</button><button data-job="Polizei">Polizei</button><button data-job="Feuerwehr">Feuerwehr</button><p>Jobs: Fahre zu den markierten Einsatzorten in der Stadt.</p>');
    p.querySelectorAll('[data-job]').forEach(b=>b.onclick=()=>{game.job=b.dataset.job;closePanel();addServiceLights();if(game.job!=='Bürger')spawnJob();toast('Rolle gewechselt: '+game.job);renderHud();});
  }
  function addServiceLights(){
    if(!game.bodyRoot)return;
    game.scene.getMeshesByName('serviceLight').forEach(m=>m.dispose());
    if(game.job==='Bürger')return;
    const red=new BABYLON.StandardMaterial('serviceRed',game.scene),blue=new BABYLON.StandardMaterial('serviceBlue',game.scene);
    red.emissiveColor=new BABYLON.Color3(1,.01,.01);blue.emissiveColor=new BABYLON.Color3(.02,.15,1);red.disableLighting=true;blue.disableLighting=true;
    box('serviceLight',.38,.2,.3,-.25,1.85,-.2,red,game.bodyRoot);box('serviceLight',.38,.2,.3,.25,1.85,-.2,blue,game.bodyRoot);
    if(game.job==='Polizei')startSiren();else stopSiren();
  }
  function startSiren(){stopSiren();if(!game.audio)return;const o=game.audio.ctx.createOscillator(),g=game.audio.ctx.createGain();o.type='sawtooth';g.gain.value=.035;o.frequency.value=650;o.connect(g);g.connect(game.audio.ctx.destination);o.start();game.siren={o,g};}
  function stopSiren(){if(game.siren){try{game.siren.o.stop();}catch(e){}game.siren=null;}}
  function spawnJob(){game.jobTarget={x:Math.floor(Math.random()*7-3)*40,z:Math.floor(Math.random()*7-3)*40};toast('Einsatz: Fahre zum markierten Ziel!');}

  function spawnRace(){
    if(game.race){toast('Ein Rennen läuft bereits.');return;}
    const p=panel('🏁 Straßenrennen','<button id="aw-street">Straßenrennen</button><button id="aw-drag">Drag-Race</button>');
    p.querySelector('#aw-street').onclick=()=>beginRace('Straßenrennen');p.querySelector('#aw-drag').onclick=()=>beginRace('Drag-Race');
  }
  function beginRace(type){
    closePanel();game.race={type,start:0,finish:V(game.carRoot.position.x+Math.sin(game.heading)*500,0,game.carRoot.position.z+Math.cos(game.heading)*500),started:false};
    const p=panel(type,'<h1 id="aw-count">3</h1>');let n=3;const timer=setInterval(()=>{n--;if(!p.isConnected){clearInterval(timer);game.race=null;return;}if(n>0)p.querySelector('#aw-count').textContent=n;else{p.querySelector('#aw-count').textContent='GO!';game.race.started=true;game.race.start=performance.now();setTimeout(()=>{if(p.isConnected)closePanel();},700);}},900);
    toast(type+' startet!');
  }
  function checkRace(){if(!game.race||!game.race.started)return;const f=game.race.finish,dx=f.x-game.carRoot.position.x,dz=f.z-game.carRoot.position.z;if(dx*dx+dz*dz<64){const time=((performance.now()-game.race.start)/1000).toFixed(2);game.money+=5000;game.xp+=150;game.race=null;persist();toast('🏆 Rennen beendet in '+time+'s · +5.000 Geld!');}}
  function openFuel(){
    const p=panel('⛽ Tankstelle','<p>1 Liter = 1 Geld · Tankinhalt: '+game.fuel.toFixed(1)+' L</p><button id="aw-fuel10">+10 Liter (10 Geld)</button><button id="aw-fuelmax">Volltanken</button>');
    p.querySelector('#aw-fuel10').onclick=()=>refuel(10);p.querySelector('#aw-fuelmax').onclick=()=>refuel(50-game.fuel);
  }
  function refuel(liters){const amount=Math.max(0,Math.min(liters,50-game.fuel,game.money));if(!amount){toast('Kein Geld oder Tank ist voll.');return;}game.money-=amount;game.fuel+=amount;persist();updateCarHud();openFuel();}

  function createRaceMarkers(){
    const mat=new BABYLON.StandardMaterial('raceMarkerGlow',game.scene);mat.emissiveColor=new BABYLON.Color3(.05,.8,1);mat.disableLighting=true;
    for(const z of [-90,90]){const ring=BABYLON.MeshBuilder.CreateTorus('raceCheckpoint',{diameter:9,thickness:.38,tessellation:40},game.scene);ring.position.set(0,.4,z);ring.rotation.x=Math.PI/2;ring.material=mat;game.checkpoints.push(ring);}
  }
  function createRoadProps(){
    const railMat=colorMat('railSteel','#9aa8b3',.25,.85);
    for(let z=-170;z<=170;z+=34){for(const side of [-1,1]){const m=box('railSegment',.22,.72,18,side*16,.42,z,railMat);m.checkCollisions=true;game.backupMeshes.push(m);game.obstacleMeshes.push({x:side*16,z,w:.5,d:18});}}
  }

  function initScene(){
    if(!window.FM||!FM.canvas||!window.BABYLON)throw new Error('FM-Canvas oder Babylon.js fehlt.');
    game.disposed=false;if(FM.currentEngine)FM.disposeCurrentEngine();
    game.engine=new BABYLON.Engine(FM.canvas,true,{preserveDrawingBuffer:true,stencil:true,antialias:true});
    const gfx=FM.GFX[FM.state.graphics]||{hwScale:1,shadows:true,shadowMap:1024};game.engine.setHardwareScalingLevel(gfx.hwScale||1);FM.currentEngine=game.engine;
    game.scene=new BABYLON.Scene(game.engine);game.scene.clearColor=new BABYLON.Color4(.055,.075,.12,1);game.scene.collisionsEnabled=true;
    game.scene.fogMode=BABYLON.Scene.FOGMODE_LINEAR;game.scene.fogColor=new BABYLON.Color3(.055,.075,.12);game.scene.fogStart=130;game.scene.fogEnd=360;
    try{game.scene.environmentTexture=BABYLON.CubeTexture.CreateFromPrefilteredData('https://assets.babylonjs.com/environments/environmentSpecular.env',game.scene);}catch(e){}
    game.camera=new BABYLON.FreeCamera('followCamera',V(0,7,-46),game.scene);game.camera.minZ=.1;game.camera.maxZ=1000;game.camera.fov=.85;
    new BABYLON.HemisphericLight('ambientLight',V(0,1,0),game.scene).intensity=.8;
    const sun=new BABYLON.DirectionalLight('citySun',V(-.5,-1,-.35),game.scene);sun.position=V(35,70,-5);sun.intensity=1.1;
    game.shadow=new BABYLON.ShadowGenerator(gfx.shadowMap||1024,sun);game.shadow.useBlurExponentialShadowMap=true;game.shadow.blurKernel=18;
    if(BABYLON.GlowLayer){const glow=new BABYLON.GlowLayer('nightGlow',game.scene,{mainTextureFixedSize:512,blurKernelSize:24});glow.intensity=.55;}
    buildNightCity();createRoadProps();createCollectibles();createRaceMarkers();
    game.heading=0;game.speed=0;game.gear=1;game.rpm=800;game.fuel=clamp(FM.state.fuel||50,0,50);
    game.currentCar=CAR_CATALOG[FM.state.currentCar]?FM.state.currentCar:'deno';game.money=FM.state.money||10000;game.coins=FM.state.coins||0;
    game.owned=FM.state.ownedCars||['deno'];game.tuning=Object.assign({color:CAR_CATALOG[game.currentCar].color,camber:0,height:0,turbo:0,exhaust:0},FM.state.tuning&&FM.state.tuning[game.currentCar]||{});
    makeUI();buildCar();loadCityGLB();game.lastTime=performance.now();game.engine.runRenderLoop(frame);
    window.addEventListener('resize',resize);window.addEventListener('keydown',keyDown);window.addEventListener('keyup',keyUp);window.addEventListener('blur',clearKeys);
    const hud=el('car-hud');if(hud)hud.classList.remove('hidden');
  }
  function frame(){
    if(!game.running||!game.scene)return;
    const now=performance.now(),dt=Math.min(.05,(now-game.lastTime)/1000);game.lastTime=now;
    const k=game.keys,up=k.w||k.arrowup,down=k.s||k.arrowdown,left=k.a||k.arrowleft,right=k.d||k.arrowright;
    const throttle=up?1:0,car=CAR_CATALOG[game.currentCar]||CAR_CATALOG.deno;
    const maxSpeed=(car.speed/3.6)*(1+(game.tuning.turbo||0)*.15);
    if(up)game.speed+=car.accel*(1+(game.tuning.turbo||0)*.13)*dt;
    if(down)game.speed-=game.speed>.5?25*dt:10*dt;
    if(!up&&!down)game.speed*=Math.max(0,1-.75*dt);
    game.speed=clamp(game.speed,-8,maxSpeed);
    const drifting=(left||right)&&Math.abs(game.speed)>8;
    if(drifting){game.heading+=(left?1:0)-(right?1:0);game.heading*=1;game.heading+=((left?1:0)-(right?1:0))*Math.min(1,Math.abs(game.speed)/12)*1.1*dt;game.driftMeters+=Math.abs(game.speed)*dt;if(game.driftMeters>=game.quest.target&&game.quest.id==='drift')completeQuest();}
    if(game.carRoot){game.carRoot.position.x+=Math.sin(game.heading)*game.speed*dt;game.carRoot.position.z+=Math.cos(game.heading)*game.speed*dt;game.carRoot.rotation.y=game.heading;game.bodyRoot.position.y=(game.tuning.height||0)*.012;}
    game.rpm=clamp(800+Math.abs(game.speed)/(maxSpeed||1)*6200+(up?350:0),800,7200);
    if(Math.abs(game.speed)*3.6>=200&&game.quest.id==='speed'){game.quest.progress=200;completeQuest();}
    game.fuel=Math.max(0,game.fuel-(Math.abs(game.speed)>1?.0009:.00008)*dt);FM.state.fuel=game.fuel;
    updateAudio(throttle,drifting);collectNearby();checkFuelZone();checkRace();checkJob();updateCarHud();game.scene.render();
  }
  function completeQuest(){game.xp+=100;game.money+=2500;toast('Quest geschafft! +100 XP · +2.500 Geld');game.quest=chooseQuest();game.driftMeters=0;persist();}
  function chooseQuest(){const a=[{id:'drift',progress:0,target:500},{id:'speed',progress:0,target:200},{id:'chest',progress:0,target:1}];return a[Math.floor(Math.random()*a.length)];}
  function collectNearby(){if(!game.carRoot)return;for(const c of game.collectibles){if(c.gone)continue;const dx=c.x-game.carRoot.position.x,dz=c.z-game.carRoot.position.z;if(dx*dx+dz*dz>10)continue;c.gone=true;c.mesh.setEnabled(false);if(c.type==='chest'){game.chestCount++;toast('Kiste gefunden · K zum Öffnen');}else{game.chestKeys++;toast('Schlüssel eingesammelt');}updateCarHud();}}
  function checkFuelZone(){if(!game.fuelZone||!game.carRoot)return;const dx=game.carRoot.position.x-game.fuelZone.x,dz=game.carRoot.position.z-game.fuelZone.z;if(dx*dx+dz*dz<100&&!game.fuelPanel){game.fuelPanel=true;const p=panel('⛽ TANKSTELLE','<p>1 Liter kostet genau 1 Geld.</p><button id="fuel-10">+10 Liter</button><button id="fuel-full">Volltanken</button>');p.querySelector('#fuel-10').onclick=()=>refuel(10);p.querySelector('#fuel-full').onclick=()=>refuel(50-game.fuel);}if(dx*dx+dz*dz>144)game.fuelPanel=false;}
  function checkJob(){if(!game.jobTarget||!game.carRoot)return;const dx=game.jobTarget.x-game.carRoot.position.x,dz=game.jobTarget.z-game.carRoot.position.z;if(dx*dx+dz*dz<100){game.jobTarget=null;game.money+=3000;game.xp+=80;persist();toast('Einsatz erledigt · +3.000 Geld');if(game.job!=='Bürger')spawnJob();}}
  function resize(){if(game.engine)game.engine.resize();}
  function clearKeys(){game.keys=Object.create(null);}
  function keyDown(e){const k=e.key.toLowerCase();game.keys[k]=true;if(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'].includes(k))startAudio();if(k===' ')e.preventDefault();if(k==='b')showDealer();if(k==='t')showTuning();if(k==='k')openChest();if(k==='j')showJobs();if(k==='r'&&game.carRoot){game.carRoot.position.set(0,0,-30);game.speed=0;game.heading=0;}if(k==='g'){game.gear=game.gear>=5?1:game.gear+1;oneShot(680,.13,.06,'sawtooth',160);}if(k==='escape')closePanel();if(k==='f')spawnRace();}
  function keyUp(e){delete game.keys[e.key.toLowerCase()];}

  function showDealer(){
    let html=`<p>Geld ${Math.floor(game.money).toLocaleString('de-DE')} · FM ${game.coins}</p>`;
    Object.entries(CAR_CATALOG).forEach(([id,c])=>html+=`<button data-car="${id}">${c.name} · ${c.price?c.price.toLocaleString('de-DE')+(c.currency==='coins'?' FM':' Geld'):'Gratis'}${game.owned.includes(id)?' ✓':''}</button>`);
    html+='<p><button id="custom-build">Eigenbau aus Einzelteilen — 5.000 Geld</button></p>';
    const p=panel('🏪 Autohändler',html);
    p.querySelectorAll('[data-car]').forEach(b=>b.onclick=()=>{const id=b.dataset.car,c=CAR_CATALOG[id];if(!game.owned.includes(id)){if(c.currency==='money'&&game.money<c.price||c.currency==='coins'&&game.coins<c.price){toast('Guthaben reicht nicht.');return;}if(c.currency==='money')game.money-=c.price;else game.coins-=c.price;game.owned.push(id);}game.currentCar=id;persist();closePanel();buildCar();});
    p.querySelector('#custom-build').onclick=()=>{if(game.money<5000){toast('Nicht genug Geld.');return;}game.money-=5000;game.tuning.turbo=clamp((game.tuning.turbo||0)+1,0,3);persist();closePanel();toast('Eigenbau-Teile verbaut: Turbo +1');};
  }
  function showTuning(){
    const t=game.tuning,p=panel('🔧 Tuning-Garage',`<p>Lackfarbe <input id="tun-color" type="color" value="${t.color||CAR_CATALOG[game.currentCar].color}"></p><p>Radsturz <input id="tun-camber" type="range" min="-15" max="15" value="${t.camber||0}"><span id="camber-value">${t.camber||0}°</span></p><p>Tieferlegen <input id="tun-height" type="range" min="-15" max="10" value="${t.height||0}"></p><p>Turbo <input id="tun-turbo" type="range" min="0" max="3" value="${t.turbo||0}"></p><p>Auspuff-Sound <input id="tun-exhaust" type="range" min="0" max="3" value="${t.exhaust||0}"></p><button id="apply-tuning">Übernehmen</button>`);
    p.querySelector('#tun-camber').oninput=e=>p.querySelector('#camber-value').textContent=e.target.value+'°';
    p.querySelector('#apply-tuning').onclick=()=>{game.tuning={color:p.querySelector('#tun-color').value,camber:+p.querySelector('#tun-camber').value,height:+p.querySelector('#tun-height').value,turbo:+p.querySelector('#tun-turbo').value,exhaust:+p.querySelector('#tun-exhaust').value};persist();closePanel();buildCar();toast('Tuning übernommen');};
  }
  function showJobs(){const p=panel('🧑‍🚒 Job auswählen','<button data-job="Bürger">Bürger</button><button data-job="Polizei">Polizei</button><button data-job="Feuerwehr">Feuerwehr</button><p>Fahre zu Einsatzorten. Einsätze bringen Geld und XP.</p>');p.querySelectorAll('[data-job]').forEach(b=>b.onclick=()=>{game.job=b.dataset.job;closePanel();addRoofLights();if(game.job!=='Bürger')spawnJob();toast('Rolle: '+game.job);});}
  function addRoofLights(){if(!game.bodyRoot)return;game.scene.getMeshesByName('jobLight').forEach(m=>m.dispose());if(game.job==='Bürger'){stopSiren();return;}const r=new BABYLON.StandardMaterial('policeRed',game.scene),b=new BABYLON.StandardMaterial('policeBlue',game.scene);r.emissiveColor=new BABYLON.Color3(1,0,0);b.emissiveColor=new BABYLON.Color3(0,0,1);r.disableLighting=b.disableLighting=true;const mr=box('jobLight',.36,.18,.3,-.22,1.9,0,r,game.bodyRoot),mb=box('jobLight',.36,.18,.3,.22,1.9,0,b,game.bodyRoot);mr.metadata={blink:true};mb.metadata={blink:true};if(game.job==='Polizei')startSiren();else stopSiren();}
  function startSiren(){stopSiren();if(!game.audio)return;const o=game.audio.ctx.createOscillator(),g=game.audio.ctx.createGain();o.type='sawtooth';g.gain.value=.025;o.frequency.value=620;o.connect(g);g.connect(game.audio.ctx.destination);o.start();game.siren={o,g};}
  function stopSiren(){if(game.siren){try{game.siren.o.stop();}catch(e){}game.siren=null;}}
  function spawnJob(){game.jobTarget={x:(Math.floor(Math.random()*7)-3)*40,z:(Math.floor(Math.random()*7)-3)*40};toast('Einsatz markiert · fahre zum Ziel!');}
  function showRace(){const p=panel('🏁 Straßenrennen','<button id="street-race">Straßenrennen</button><button id="drag-race">Drag-Race</button>');p.querySelector('#street-race').onclick=()=>beginRace('Straßenrennen');p.querySelector('#drag-race').onclick=()=>beginRace('Drag-Race');}
  function beginRace(type){closePanel();game.race={type,started:false,finish:V(game.carRoot.position.x+Math.sin(game.heading)*500,0,game.carRoot.position.z+Math.cos(game.heading)*500)};const p=panel(type,'<h1 id="race-count">3</h1>');let count=3;const timer=setInterval(()=>{if(!p.isConnected){clearInterval(timer);game.race=null;return;}count--;if(count>0)p.querySelector('#race-count').textContent=count;else{p.querySelector('#race-count').textContent='GO!';game.race.started=true;game.race.start=performance.now();setTimeout(()=>{if(p.isConnected)closePanel();},700);}},900);}
  function checkRace(){if(!game.race||!game.race.started)return;const f=game.race.finish,dx=f.x-game.carRoot.position.x,dz=f.z-game.carRoot.position.z;if(dx*dx+dz*dz<100){const seconds=((performance.now()-game.race.start)/1000).toFixed(2);game.race=null;game.money+=5000;game.xp+=150;persist();toast(`Rennen beendet in ${seconds}s · +5.000 Geld`);}}
  function showChest(){
    if(game.chestCount<1){toast('Keine Kiste gefunden.');return;}if(game.chestKeys<1){toast('Du brauchst einen silbernen Schlüssel.');return;}
    game.chestCount--;game.chestKeys--;const p=panel('🎁 Kistenöffnung','<h2 id="loot-animation">✨ Kiste wird geöffnet…</h2><p>Die Belohnung wird ausgelost.</p>');
    setTimeout(()=>{if(!p.isConnected)return;const roll=Math.random()*100;let reward='';
      if(roll<70){const cash=1000+Math.floor(Math.random()*9001);game.money+=cash;reward=`${cash.toLocaleString('de-DE')} Geld (70 %)`;}
      else if(roll<90){game.money+=100000;reward='100.000 Geld (20 %)';}
      else if(roll<97){const r=['1.000 Liter Tank-Gutschein','Sport-Felgen','Auspuff-Sound +2'][Math.floor(Math.random()*3)];if(r.startsWith('1.000'))game.fuel+=1000;if(r.includes('Auspuff'))game.tuning.exhaust=3;reward=r+' (7 %)';}
      else if(roll<98){const r=['Starker Turbo','Starker Motor','Design-Mod','Exklusiv-Skin'][Math.floor(Math.random()*4)];if(r.includes('Turbo')||r.includes('Motor'))game.tuning.turbo=3;reward=r+' (1 %)';}
      else if(roll<98.8){game.chestKeys+=10;reward='+10 Kisten-Schlüssel (0,8 %)';}
      else if(roll<98.9){const cash=500000+Math.floor(Math.random()*500001);game.money+=cash;game.quest={id:'drift',progress:0,target:5000};reward=`${cash.toLocaleString('de-DE')} Geld + Extreme Quest (0,1 %)`;}
      else{game.owned.push('holiday');reward='Legendäres Weihnachts-Spezial-Auto (0,1 %)';}
      game.xp+=20;if(game.quest.id==='chest'&&++game.quest.progress>=game.quest.target)finishQuest();persist();p.querySelector('.aw-content').innerHTML=`<h2>🎉 ${reward}</h2><p>+20 XP</p><button id="loot-ok">Weiter</button>`;p.querySelector('#loot-ok').onclick=closePanel;updateCarHud();
    },1500);
  }
  function finishQuest(){game.xp+=100;game.money+=2500;game.quest=chooseQuest();toast('Quest abgeschlossen · +100 XP · +2.500 Geld');persist();}
  function chooseQuest(){const q=[{id:'drift',progress:0,target:500},{id:'speed',progress:0,target:200},{id:'chest',progress:0,target:1}];return q[Math.floor(Math.random()*q.length)];}
  function questText(){const q=game.quest;return q.id==='drift'?`Drifte ${Math.floor(game.driftMeters)}/${q.target} m`:q.id==='speed'?`Fahre 200 km/h`: `Öffne eine Kiste ${q.progress}/${q.target}`;}
  function panel(title,html){closePanel();const p=document.createElement('div');p.className='aw-panel';p.innerHTML=`<button class="aw-close">✕</button><h2>${title}</h2><div class="aw-content">${html}</div>`;p.querySelector('.aw-close').onclick=closePanel;document.body.appendChild(p);game.panel=p;return p;}
  function closePanel(){if(game.panel){game.panel.remove();game.panel=null;}}
  function createHud(){let style=document.getElementById('aw-style');if(!style){style=document.createElement('style');style.id='aw-style';style.textContent='.aw-panel{position:fixed;z-index:95;left:50%;top:50%;transform:translate(-50%,-50%);width:min(560px,92vw);max-height:82vh;overflow:auto;padding:20px;border:1px solid #71849b;border-radius:16px;background:#0a1220f5;color:#fff;font:14px system-ui;box-shadow:0 20px 60px #000b}.aw-panel button,.aw-panel input{margin:5px;padding:9px;border-radius:8px;background:#1d3047;color:#fff;border:1px solid #647b98;cursor:pointer}.aw-close{float:right}.aw-hud{position:fixed;z-index:24;top:70px;left:14px;padding:9px 12px;background:#08111ddd;color:#fff;border:1px solid #455b75;border-radius:10px;font:13px/1.5 system-ui;pointer-events:none}';document.head.appendChild(style);}let hud=document.getElementById('aw-hud');if(!hud){hud=document.createElement('div');hud.id='aw-hud';hud.className='aw-hud';document.body.appendChild(hud);}game.hud=hud;updateCarHud();}
  function updateCarHud(){if(game.hud)game.hud.innerHTML=`🧰 Kisten ${game.chestCount} · 🗝️ Schlüssel ${game.chestKeys}<br>⭐ XP ${game.xp} · ${questText()}<br>💵 ${Math.floor(game.money).toLocaleString('de-DE')} · ⛽ ${game.fuel.toFixed(1)} L<br>${game.job||'Bürger'} · B Händler · T Tuning · K Kiste · J Job · F Rennen`;updateHudElements();}
  function updateHudElements(){const s=el('car-speed-val');if(s)s.textContent=Math.round(Math.abs(game.speed)*3.6);const r=el('car-rpm-val');if(r)r.textContent=Math.round(game.rpm);const g=el('car-gear-val');if(g)g.textContent=game.gear;const f=el('car-fuel-val');if(f)f.textContent=game.fuel.toFixed(1);const m=el('car-money');if(m)m.textContent=Math.floor(game.money).toLocaleString('de-DE');const c=el('car-coins');if(c)c.textContent=game.coins;const rp=el('car-rpm-fill');if(rp)rp.style.width=clamp((game.rpm-800)/6400*100,0,100)+'%';const fp=el('car-fuel-fill');if(fp)fp.style.width=clamp(game.fuel/50*100,0,100)+'%';}
  function persist(){if(!FM||!FM.state)return;FM.state.money=game.money;FM.state.coins=game.coins;FM.state.fuel=game.fuel;FM.state.currentCar=game.currentCar;FM.state.ownedCars=game.owned.slice();FM.state.tuning=FM.state.tuning||{};FM.state.tuning[game.currentCar]=Object.assign({},game.tuning);if(FM.save)FM.save();if(FM.updateHUD)FM.updateHUD();}
  function refuel(liters){const amount=Math.max(0,Math.min(liters,50-game.fuel,game.money));if(!amount){toast('Tank voll oder Geld reicht nicht.');return;}game.money-=amount;game.fuel+=amount;persist();updateCarHud();}
  function keyDown(e){const k=e.key.toLowerCase();game.keys[k]=true;if(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'].includes(k))startAudio();if(k===' ')e.preventDefault();if(k==='b')showDealer();if(k==='t')showTuning();if(k==='k')showChest();if(k==='j')showJobs();if(k==='f')showRace();if(k==='escape')closePanel();if(k==='r'&&game.carRoot){game.carRoot.position.set(0,0,-30);game.heading=0;game.speed=0;}if(k==='g'){game.gear=game.gear>=5?1:game.gear+1;oneShot(650,.14,.06,'sawtooth',170);}}
  function keyUp(e){delete game.keys[e.key.toLowerCase()];}
  function resize(){if(game.engine)game.engine.resize();}

  function start(){
    if(!window.FM||!FM.state.user){toast('Bitte zuerst einloggen.');return;}if(game.running)return;
    try{game.running=true;game.disposed=false;FM.showGame();FM.activeGame='car';startAudio();createHud();initScene();toast('Auto-Welt gestartet · WASD fahren · B/T/K/J/F · R Reset');}
    catch(error){game.running=false;console.error('Auto-Welt Start fehlgeschlagen:',error);if(FM.canvas)FM.canvas.classList.add('hidden');toast('Auto-Welt-Fehler: '+error.message);}
  }
  function exit(){
    game.running=false;game.disposed=true;game.keys=Object.create(null);closePanel();stopAudio();
    window.removeEventListener('resize',resize);window.removeEventListener('keydown',keyDown);window.removeEventListener('keyup',keyUp);window.removeEventListener('blur',clearKeys);
    if(game.engine){game.engine.stopRenderLoop(frame);game.engine.dispose();game.engine=null;}
    if(game.hud){game.hud.remove();game.hud=null;}game.scene=null;game.carRoot=null;game.bodyRoot=null;game.camera=null;game.cityRoot=null;
    if(FM){FM.currentEngine=null;FM.activeGame=null;FM.state.fuel=game.fuel;if(FM.save)FM.save();FM.showLobby();}
  }
  function begin(){
    syncFromFM();
    window.AutoWelt={start,exit,rebuildCar:()=>{if(game.scene)buildCar();},onModalClose:closePanel};
    const exitButton=el('car-exit');if(exitButton)exitButton.addEventListener('click',exit);
    // Existing index.html control starts the same public API.
  }
  function syncFromFM(){if(!window.FM)return;const s=FM.state||{};game.money=Number.isFinite(s.money)?s.money:10000;game.coins=Number.isFinite(s.coins)?s.coins:0;game.fuel=Number.isFinite(s.fuel)?s.fuel:50;game.currentCar=CAR_CATALOG[s.currentCar]?s.currentCar:'deno';game.owned=Array.isArray(s.ownedCars)&&s.ownedCars.length?s.ownedCars.slice():['deno'];game.tuning=Object.assign({color:CAR_CATALOG[game.currentCar].color,camber:0,height:0,turbo:0,exhaust:0},s.tuning&&s.tuning[game.currentCar]||{});}
  begin();
})();
