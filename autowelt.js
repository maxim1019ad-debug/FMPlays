/* FMPlays Auto-Welt — standalone Babylon.js scene. */
(function(){
  'use strict';

  const V=(x,y,z)=>new BABYLON.Vector3(x,y,z);
  const cars={
    deno:{name:'Deno Lio',color:'#101820',price:0,type:'money',speed:58,accel:24},
    bavaria:{name:'Bavaria 3er',color:'#1a3a6a',price:10000,type:'money',speed:64,accel:25},
    emw:{name:'EMW d36',color:'#eeeeee',price:30000,type:'money',speed:68,accel:26},
    skyline:{name:'Nismo Skyline R34',color:'#2457a5',price:100000,type:'money',speed:78,accel:29},
    tesla:{name:'Rainbow Tesla',color:'#ffffff',price:20,type:'coins',speed:82,accel:31}
  };
  const s={engine:null,scene:null,camera:null,carRoot:null,bodyRoot:null,active:false,
    keys:Object.create(null),heading:0,speed:0,rpm:850,gear:1,automatic:true,fuel:50,
    money:10000,coins:0,carId:'deno',owned:['deno'],tuning:{},last:0,ui:null,panel:null,
    muted:true,audio:null,disposed:false,wheels:[],fuelZone:{x:48,z:-34},fuelPanel:false};
  const $=id=>document.getElementById(id);
  const tell=text=>{if(window.FM&&FM.toast)FM.toast(text,2500);else console.info(text);};
  const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));

  function syncFromFM(){
    const f=(window.FM&&FM.state)||{};
    s.carId=cars[f.currentCar]?f.currentCar:'deno';
    s.owned=Array.isArray(f.ownedCars)&&f.ownedCars.length?f.ownedCars.slice():['deno'];
    s.money=Number.isFinite(f.money)?f.money:10000;s.coins=Number.isFinite(f.coins)?f.coins:0;
    s.fuel=Number.isFinite(f.fuel)?f.fuel:50;
    s.tuning=Object.assign({color:cars[s.carId].color,height:0,turbo:0},f.tuning&&f.tuning[s.carId]||{});
  }
  function persist(){
    if(!window.FM||!FM.state)return;
    Object.assign(FM.state,{money:s.money,coins:s.coins,fuel:s.fuel,currentCar:s.carId,ownedCars:s.owned.slice()});
    FM.state.tuning=FM.state.tuning||{};FM.state.tuning[s.carId]=Object.assign({},s.tuning);
    if(FM.save)FM.save();if(FM.updateHUD)FM.updateHUD();
  }
  function material(name,color,roughness=.45,metallic=.2){
    const m=new BABYLON.PBRMaterial(name,s.scene);m.albedoColor=BABYLON.Color3.FromHexString(color);
    m.roughness=roughness;m.metallic=metallic;return m;
  }
  function addBox(name,w,h,d,x,y,z,mat,parent){
    const mesh=BABYLON.MeshBuilder.CreateBox(name,{width:w,height:h,depth:d},s.scene);
    mesh.position.set(x,y,z);mesh.material=mat;if(parent)mesh.parent=parent;return mesh;
  }
  function setupUI(){
    if(!$('fm-aw-style')){const style=document.createElement('style');style.id='fm-aw-style';style.textContent='.fm-aw-panel{position:fixed;z-index:90;top:50%;left:50%;transform:translate(-50%,-50%);width:min(520px,92vw);max-height:80vh;overflow:auto;padding:20px;background:#0a1422f5;color:#fff;border:1px solid #71849b;border-radius:14px;font:14px system-ui}.fm-aw-panel button,.fm-aw-panel input{padding:9px;margin:5px;background:#1a2c43;color:white;border:1px solid #637b97;border-radius:8px;cursor:pointer}.fm-aw-panel .close{float:right}';document.head.appendChild(style);}
    let hud=$('fm-aw-hud');if(!hud){hud=document.createElement('div');hud.id='fm-aw-hud';hud.style.cssText='position:fixed;z-index:26;left:14px;top:72px;padding:9px 12px;color:#fff;background:#08111ddd;border:1px solid #52677e;border-radius:9px;font:13px/1.5 system-ui;pointer-events:none';document.body.appendChild(hud);}s.ui=hud;
    let mute=$('aw-mute-button');if(!mute){mute=document.createElement('button');mute.id='aw-mute-button';mute.style.cssText='position:fixed;z-index:27;right:16px;top:72px;padding:9px 12px;background:#101b2c;color:white;border:1px solid #647a91;border-radius:8px';document.body.appendChild(mute);}mute.onclick=()=>{s.muted=!s.muted;mute.textContent=s.muted?'🔇 Ton An':'🔊 Ton Aus';if(s.muted)stopAudio();else startAudio();};
    updateUI();
  }
  function updateUI(){
    if(s.ui)s.ui.innerHTML=`🚗 ${cars[s.carId].name}<br>🚀 ${Math.round(Math.abs(s.speed)*3.6)} km/h · Gang ${s.gear}<br>💵 ${Math.floor(s.money).toLocaleString('de-DE')} · ⛽ ${s.fuel.toFixed(1)} L<br>W/S fahren · A/D lenken · B Händler · T Tuning · M Ton`;
    const speed=$('car-speed-val'),rpm=$('car-rpm-val'),gear=$('car-gear-val'),fuel=$('car-fuel-val');
    if(speed)speed.textContent=Math.round(Math.abs(s.speed)*3.6);if(rpm)rpm.textContent=Math.round(s.rpm);if(gear)gear.textContent=s.gear;if(fuel)fuel.textContent=s.fuel.toFixed(1);
    const money=$('car-money');if(money)money.textContent=Math.floor(s.money).toLocaleString('de-DE');
    const coins=$('car-coins');if(coins)coins.textContent=s.coins.toLocaleString('de-DE');
    const rf=$('car-rpm-fill');if(rf)rf.style.width=clamp((s.rpm-800)/6400*100,0,100)+'%';
    const ff=$('car-fuel-fill');if(ff)ff.style.width=clamp(s.fuel/50*100,0,100)+'%';
    const mute=$('aw-mute-button');if(mute)mute.textContent=s.muted?'🔇 Ton An':'🔊 Ton Aus';
  }
  function panel(title,html){closePanel();const p=document.createElement('div');p.className='fm-aw-panel';p.innerHTML=`<button class="close">✕</button><h2>${title}</h2>${html}`;p.querySelector('.close').onclick=closePanel;document.body.appendChild(p);s.panel=p;return p;}
  function closePanel(){if(s.panel){s.panel.remove();s.panel=null;}}

  function buildCity(){
    const ground=BABYLON.MeshBuilder.CreateGround('raceGround',{width:600,height:600},s.scene);ground.material=material('groundMat','#38434b',.9,.05);
    const asphalt=material('asphalt','#171c22',.35,.2),stripe=new BABYLON.StandardMaterial('stripe',s.scene);stripe.emissiveColor=new BABYLON.Color3(.85,.87,.9);stripe.disableLighting=true;
    for(const lane of [-160,-80,0,80,160]){
      const rx=BABYLON.MeshBuilder.CreateGround('roadX',{width:26,height:600},s.scene);rx.position.set(lane,.02,0);rx.material=asphalt;
      const rz=BABYLON.MeshBuilder.CreateGround('roadZ',{width:600,height:26},s.scene);rz.position.set(0,.021,lane);rz.material=asphalt;
      for(let d=-280;d<280;d+=28){addBox('lineX',.18,.03,8,lane,.05,d,stripe);addBox('lineZ',8,.03,.18,d,.051,lane,stripe);}
    }
    const glass=['#314354','#273b4b','#384351','#3b3547'].map((c,i)=>material('tower'+i,c,.25,.25));
    for(let gx=-3;gx<=3;gx++)for(let gz=-3;gz<=3;gz++){
      if(gx===0||gz===0||(Math.abs(gx)<=1&&Math.abs(gz)<=1))continue;
      const x=gx*80+Math.sign(gx)*29,z=gz*80+Math.sign(gz)*29,h=28+Math.abs(gx*17+gz*23)%40;
      addBox('tower',16,h,16,x,h/2,z,glass[Math.abs(gx+gz)%glass.length]);
    }
    const rail=material('rail','#8996a0',.3,.7);
    for(let z=-240;z<=240;z+=40)for(const side of [-1,1])addBox('guardrail',.22,.65,22,side*30,.4,z,rail);
    const glow=new BABYLON.StandardMaterial('lampGlow',s.scene);glow.emissiveColor=new BABYLON.Color3(1,.7,.3);glow.disableLighting=true;
    const poleMat=material('lampPole','#505861',.35,.65);
    for(let lane=-2;lane<=2;lane++)for(let z=-240;z<=240;z+=60)for(const side of [-1,1]){
      const x=lane*80+side*18,p=BABYLON.MeshBuilder.CreateCylinder('streetLamp',{height:6,diameter:.16},s.scene);p.position.set(x,3,z);p.material=poleMat;
      const bulb=BABYLON.MeshBuilder.CreateSphere('lampBulb',{diameter:.35,segments:8},s.scene);bulb.position.set(x,6.1,z);bulb.material=glow;
    }
    s.fuelZone={x:48,z:-34};
  }
  function fallbackCar(){
    const paint=material('fallbackPaint',s.tuning.color||cars[s.carId].color,.18,.8),glass=material('fallbackGlass','#142a3a',.12,.4),rubber=material('rubber','#090a0b',.95,0),rim=material('rim','#bdc8d1',.2,.7);
    addBox('chassis',2.55,.72,5.8,0,.7,0,paint,s.bodyRoot);addBox('cabin',1.9,.95,2.55,0,1.35,-.1,glass,s.bodyRoot);addBox('hood',2.3,.22,1.7,0,1,1.9,paint,s.bodyRoot);
    s.wheels=[];
    for(const x of [-1.17,1.17])for(const z of [-1.9,1.9]){const pivot=new BABYLON.TransformNode('wheelPivot',s.scene);pivot.parent=s.bodyRoot;pivot.position.set(x,.45,z);const wheel=BABYLON.MeshBuilder.CreateCylinder('wheel',{diameter:1,height:.42,tessellation:20},s.scene);wheel.rotation.z=Math.PI/2;wheel.parent=pivot;wheel.material=rubber;const hub=BABYLON.MeshBuilder.CreateCylinder('wheelRim',{diameter:.48,height:.44,tessellation:16},s.scene);hub.rotation.z=Math.PI/2;hub.parent=pivot;hub.material=rim;s.wheels.push({pivot,front:z>0});}
  }
  function ensureLoader(){
    if(BABYLON.SceneLoader&&BABYLON.SceneLoader.IsPluginForExtensionAvailable('.glb'))return Promise.resolve();
    if(s.loaderPromise)return s.loaderPromise;
    s.loaderPromise=new Promise((resolve,reject)=>{
      let script=document.querySelector('script[data-fm-loader]');
      const finish=()=>BABYLON.SceneLoader&&BABYLON.SceneLoader.IsPluginForExtensionAvailable('.glb')?resolve():reject(new Error('GLB-Loader nicht bereit'));
      if(script){script.addEventListener('load',finish,{once:true});script.addEventListener('error',()=>reject(new Error('GLB-Loader nicht geladen')),{once:true});return;}
      script=document.createElement('script');script.dataset.fmLoader='true';script.src='https://cdn.babylonjs.com/loaders/babylonjs.loaders.min.js';script.onload=finish;script.onerror=()=>reject(new Error('GLB-Loader nicht erreichbar'));document.head.appendChild(script);
    });return s.loaderPromise;
  }
  async function loadCarModel(){
    const token=(s.modelToken||0)+1;s.modelToken=token;
    try{
      await ensureLoader();if(s.disposed||!s.scene)return;
      const result=await BABYLON.SceneLoader.ImportMeshAsync('', './', 'auto.glb', s.scene);
      if(s.disposed||token!==s.modelToken){(result.meshes||[]).forEach(m=>{try{m.dispose();}catch(e){}});return;}
      const meshes=(result.meshes||[]).filter(m=>m&&m.getTotalVertices&&m.getTotalVertices()>0);if(!meshes.length)throw new Error('auto.glb ohne Mesh-Geometrie');
      const root=new BABYLON.TransformNode('carModel',s.scene);(result.meshes||[]).forEach(m=>{if(m&&!m.parent)m.parent=root;});
      const bounds=()=>{const min=V(Infinity,Infinity,Infinity),max=V(-Infinity,-Infinity,-Infinity);meshes.forEach(m=>{m.computeWorldMatrix(true);m.refreshBoundingInfo(true);const b=m.getBoundingInfo().boundingBox;min.minimizeInPlace(b.minimumWorld);max.maximizeInPlace(b.maximumWorld);});return{min,max};};
      let b=bounds();if(b.max.x-b.min.x>b.max.z-b.min.z){root.rotation.y=Math.PI/2;root.computeWorldMatrix(true);b=bounds();}
      root.scaling.setAll(9/Math.max(.001,b.max.z-b.min.z));root.computeWorldMatrix(true);b=bounds();root.position.x-=(b.min.x+b.max.x)/2;root.position.z-=(b.min.z+b.max.z)/2;root.position.y-=b.min.y;root.parent=s.bodyRoot;
      meshes.forEach(m=>m.receiveShadows=true);
    }catch(error){console.info('auto.glb nicht verfügbar; eingebautes Auto bleibt aktiv.',error);}
  }
  function initScene(){
    if(!window.FM||!FM.canvas||!window.BABYLON)throw new Error('Babylon.js oder Canvas fehlt.');
    // First unhide the fixed canvas and force layout before Babylon measures it.
    FM.canvas.classList.remove('hidden');FM.canvas.style.display='block';FM.canvas.style.visibility='visible';
    if(FM.currentEngine)FM.disposeCurrentEngine();
    s.engine=new BABYLON.Engine(FM.canvas,true,{preserveDrawingBuffer:true,stencil:true,antialias:true});
    const q=FM.GFX&&FM.state?FM.GFX[FM.state.graphics]:null;s.engine.setHardwareScalingLevel(q&&q.hwScale||1);FM.currentEngine=s.engine;
    s.scene=new BABYLON.Scene(s.engine);s.scene.clearColor=new BABYLON.Color4(.36,.55,.78,1);s.scene.activeCamera=null;
    s.scene.fogMode=BABYLON.Scene.FOGMODE_LINEAR;s.scene.fogColor=new BABYLON.Color3(.42,.58,.76);s.scene.fogStart=220;s.scene.fogEnd=520;
    s.camera=new BABYLON.FreeCamera('followCamera',V(0,4.3,-11),s.scene);s.camera.minZ=.1;s.camera.maxZ=1200;s.camera.fov=.85;s.scene.activeCamera=s.camera;
    new BABYLON.HemisphericLight('ambient',V(0,1,0),s.scene).intensity=.9;
    const sun=new BABYLON.DirectionalLight('sun',V(-.5,-1,-.35),s.scene);sun.position=V(35,70,-5);sun.intensity=1.2;
    buildCity();
    s.carRoot=new BABYLON.TransformNode('carRoot',s.scene);s.carRoot.position.set(0,.5,0);
    s.bodyRoot=new BABYLON.TransformNode('bodyRoot',s.scene);s.bodyRoot.parent=s.carRoot;fallbackCar();
    // Render the visible fallback immediately; model loading is non-blocking.
    s.scene.activeCamera=s.camera;s.engine.resize();s.scene.render();
    s.last=performance.now();s.active=true;s.engine.runRenderLoop(frame);
    requestAnimationFrame(()=>{if(s.engine&&s.scene){s.engine.resize();s.scene.render();}});
    window.addEventListener('resize',resize);window.addEventListener('keydown',keyDown);window.addEventListener('keyup',keyUp);
    loadCarModel().catch(err=>console.info('Optionales Fahrzeugmodell übersprungen:',err));
  }
  function updateCamera(dt){
    if(!s.carRoot||!s.camera)return;
    let delta=((s.heading-s.cameraHeading+Math.PI*3)%(Math.PI*2))-Math.PI;s.cameraHeading+=delta*Math.min(1,dt*6);
    const r=11,h=3.8,desired=V(s.carRoot.position.x-Math.sin(s.cameraHeading)*r,s.carRoot.position.y+h,s.carRoot.position.z-Math.cos(s.cameraHeading)*r);
    s.camera.position=BABYLON.Vector3.Lerp(s.camera.position,desired,Math.min(1,dt*8));s.camera.setTarget(V(s.carRoot.position.x,s.carRoot.position.y+1.1,s.carRoot.position.z));
  }
  function frame(){
    if(!s.active||!s.scene||!s.engine)return;
    try{
      const now=performance.now(),dt=Math.min(.05,Math.max(0,(now-s.last)/1000));s.last=now;
      const k=s.keys,up=k.w||k.arrowup,down=k.s||k.arrowdown,left=k.a||k.arrowleft,right=k.d||k.arrowright,c=cars[s.carId]||cars.deno;
      const max=c.speed/3.6*(1+(s.tuning.turbo||0)*.14);
      if(up){if(s.speed<-.3)s.speed=Math.min(0,s.speed+c.accel*2*dt);else s.speed+=c.accel*(1+(s.tuning.turbo||0)*.12)*dt;}
      if(down){if(s.speed>.4)s.speed=Math.max(0,s.speed-38*dt);else s.speed-=c.accel*.6*dt;}
      if(!up&&!down)s.speed*=Math.max(0,1-.48*dt);s.speed=clamp(s.speed,-max*.32,max);
      const turn=(left?1:0)-(right?1:0);s.heading-=turn*clamp(Math.abs(s.speed)/5,0,1)*1.35*dt;
      s.carRoot.position.x+=Math.sin(s.heading)*s.speed*dt;s.carRoot.position.z+=Math.cos(s.heading)*s.speed*dt;s.carRoot.rotation.y=s.heading;
      if(s.wheels)s.wheels.forEach(w=>{if(w.front)w.pivot.rotation.y=-turn*.48;});
      s.rpm=clamp(850+Math.abs(s.speed)/(max||1)*6100+(up?420:0),850,7200);
      s.fuel=Math.max(0,s.fuel-(Math.abs(s.speed)>1?.0005:.00004)*dt);if(FM.state)FM.state.fuel=s.fuel;
      updateCamera(dt);updateHud();s.scene.render();
    }catch(error){console.error('AutoWelt frame error:',error);s.active=false;}
  }
  function resize(){if(s.engine){s.engine.resize();if(s.scene)s.scene.render();}}
  function closePanel(){if(s.panel){s.panel.remove();s.panel=null;}}
  function panel(title,html){closePanel();const p=document.createElement('div');p.className='fm-car-panel';p.innerHTML=`<button class="close">✕</button><h2>${title}</h2>${html}`;p.querySelector('.close').onclick=closePanel;document.body.appendChild(p);s.panel=p;return p;}
  function openDealer(){let html=`<p>Geld ${Math.floor(s.money).toLocaleString('de-DE')} · FM ${s.coins}</p>`;Object.entries(cars).forEach(([id,c])=>html+=`<button data-car="${id}">${c.name} · ${c.price?c.price.toLocaleString('de-DE')+(c.type==='coins'?' FM':' Geld'):'Gratis'}</button>`);const p=panel('Autohändler',html);p.querySelectorAll('[data-car]').forEach(b=>b.onclick=()=>{const id=b.dataset.car,c=cars[id];if(!s.owned.includes(id)){if(c.type==='money'&&s.money<c.price||c.type==='coins'&&s.coins<c.price){say('Guthaben reicht nicht.');return;}if(c.type==='money')s.money-=c.price;else s.coins-=c.price;s.owned.push(id);}s.carId=id;save();closePanel();});}
  function openTuning(){const p=panel('Tuning',`<p>Lack <input id="car-color" type="color" value="${s.tuning.color||cars[s.carId].color}"></p><p>Tieferlegen <input id="car-height" type="range" min="-15" max="10" value="${s.tuning.height||0}"></p><button id="apply-car-tuning">Übernehmen</button>`);p.querySelector('#apply-car-tuning').onclick=()=>{s.tuning.color=p.querySelector('#car-color').value;s.tuning.height=+p.querySelector('#car-height').value;save();closePanel();};}
  function keyDown(e){const key=e.key.toLowerCase();s.keys[key]=true;if(key==='b')openDealer();if(key==='t')openTuning();if(key==='m'){s.muted=!s.muted;const b=$('aw-mute-button');if(b)b.textContent=s.muted?'🔇 Ton An':'🔊 Ton Aus';}if(key==='escape')closePanel();if(key==='r'&&s.carRoot){s.carRoot.position.set(0,.5,0);s.heading=0;s.speed=0;}if(key===' ')e.preventDefault();}
  function keyUp(e){delete s.keys[e.key.toLowerCase()];}
  function start(){
    if(!window.FM||!FM.state.user){say('Bitte zuerst einloggen.');return;}if(s.active)return;
    try{
      syncFromFM();FM.showGame();FM.activeGame='car';
      // FM.showGame unhides it; force a layout frame before creating Babylon engine.
      FM.canvas.classList.remove('hidden');FM.canvas.style.display='block';FM.canvas.style.visibility='visible';
      requestAnimationFrame(()=>{
        try{initScene();makeHud();updateHud();}
        catch(error){s.active=false;console.error('AutoWelt initialisation error:',error);say('3D-Start fehlgeschlagen: '+error.message);}
      });
    }catch(error){s.active=false;console.error('AutoWelt start error:',error);say('3D-Start fehlgeschlagen: '+error.message);}
  }
  function makeHud(){
    if(!$('fm-car-style')){const style=document.createElement('style');style.id='fm-car-style';style.textContent='.fm-car-panel{position:fixed;z-index:90;top:50%;left:50%;transform:translate(-50%,-50%);background:#0b1422f5;color:#fff;padding:20px;border:1px solid #71849b;border-radius:14px;max-height:80vh;overflow:auto;width:min(520px,92vw);font:14px system-ui}.fm-car-panel button,.fm-car-panel input{padding:9px;margin:5px;border-radius:8px;background:#1a2c43;color:white;border:1px solid #637b97;cursor:pointer}.fm-car-panel .close{float:right}';document.head.appendChild(style);}
    let hud=$('fm-car-extra-hud');if(!hud){hud=document.createElement('div');hud.id='fm-car-extra-hud';hud.style.cssText='position:fixed;z-index:26;left:14px;top:72px;padding:8px 12px;color:#fff;background:#08111ddd;border:1px solid #52677e;border-radius:9px;font:13px system-ui;pointer-events:none';document.body.appendChild(hud);}s.ui=hud;
    let mute=$('aw-mute-button');if(!mute){mute=document.createElement('button');mute.id='aw-mute-button';mute.style.cssText='position:fixed;z-index:27;right:16px;top:72px;padding:9px 12px;background:#101b2c;color:white;border:1px solid #647a91;border-radius:9px';document.body.appendChild(mute);}mute.onclick=()=>{s.muted=!s.muted;mute.textContent=s.muted?'🔇 Ton An':'🔊 Ton Aus';};
  }
  function exit(){
    s.active=false;s.disposed=true;s.keys=Object.create(null);closePanel();
    window.removeEventListener('resize',resize);window.removeEventListener('keydown',keyDown);window.removeEventListener('keyup',keyUp);
    if(s.engine){s.engine.stopRenderLoop(frame);s.engine.dispose();s.engine=null;}
    if(s.ui){s.ui.remove();s.ui=null;}const mute=$('aw-mute-button');if(mute)mute.remove();
    s.scene=null;s.carRoot=null;s.bodyRoot=null;s.camera=null;
    if(window.FM){FM.currentEngine=null;FM.activeGame=null;FM.showLobby();}
  }
  window.AutoWelt={start,exit,rebuildCar:()=>{if(s.scene)loadCarModel();},onModalClose:closePanel};
  const exitButton=$('car-exit');if(exitButton)exitButton.addEventListener('click',exit);
})();
