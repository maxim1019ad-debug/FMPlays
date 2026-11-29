/* FMPlays Auto-Welt — standalone Babylon.js scene with resilient rendering. */
(function(){
  'use strict';

  const V = (x,y,z) => new BABYLON.Vector3(x,y,z);
  const cars = {
    deno:{name:'Deno Lio',color:'#101820',price:0,type:'money',speed:58,accel:24},
    bavaria:{name:'Bavaria 3er',color:'#1a3a6a',price:10000,type:'money',speed:64,accel:25},
    emw:{name:'EMW d36',color:'#eeeeee',price:30000,type:'money',speed:68,accel:26},
    skyline:{name:'Nismo Skyline R34',color:'#2457a5',price:100000,type:'money',speed:78,accel:29},
    tesla:{name:'Rainbow Tesla',color:'#ffffff',price:20,type:'coins',speed:82,accel:31}
  };
  const state={engine:null,scene:null,camera:null,carRoot:null,bodyRoot:null,active:false,
    keys:Object.create(null),heading:0,speed:0,rpm:850,gear:1,automatic:true,fuel:50,
    money:10000,coins:0,carId:'deno',owned:['deno'],tuning:{},last:0,ui:null,panel:null,
    muted:true,audio:null,loaderPromise:null,disposed:false};
  const $=id=>document.getElementById(id);
  const say=text=>{if(window.FM&&FM.toast)FM.toast(text,2500);else console.info(text);};

  function syncFromFM(){
    const s=(window.FM&&FM.state)||{};
    state.carId=cars[s.currentCar]?s.currentCar:'deno';
    state.owned=Array.isArray(s.ownedCars)&&s.ownedCars.length?s.ownedCars.slice():['deno'];
    state.money=Number.isFinite(s.money)?s.money:10000;
    state.coins=Number.isFinite(s.coins)?s.coins:0;
    state.fuel=Number.isFinite(s.fuel)?s.fuel:50;
    state.tuning=Object.assign({color:cars[state.carId].color,height:0,turbo:0},s.tuning&&s.tuning[state.carId]||{});
  }
  function save(){
    if(!window.FM||!FM.state)return;
    Object.assign(FM.state,{money:state.money,coins:state.coins,fuel:state.fuel,currentCar:state.carId,ownedCars:state.owned.slice()});
    FM.state.tuning=FM.state.tuning||{};FM.state.tuning[state.carId]=Object.assign({},state.tuning);
    if(FM.save)FM.save();if(FM.updateHUD)FM.updateHUD();
  }
  function showPanel(title,html){closePanel();const p=document.createElement('div');p.className='fm-car-panel';p.innerHTML=`<button class="close">✕</button><h2>${title}</h2>${html}`;p.querySelector('.close').onclick=closePanel;document.body.appendChild(p);state.panel=p;return p;}
  function closePanel(){if(state.panel){state.panel.remove();state.panel=null;}}
  function makeHud(){
    if(!$('fm-car-style')){const style=document.createElement('style');style.id='fm-car-style';style.textContent='.fm-car-panel{position:fixed;z-index:90;top:50%;left:50%;transform:translate(-50%,-50%);background:#0b1422f5;color:#fff;padding:20px;border:1px solid #71849b;border-radius:14px;max-height:80vh;overflow:auto;width:min(520px,92vw);font:14px system-ui}.fm-car-panel button,.fm-car-panel input{padding:9px;margin:5px;border-radius:8px;background:#1a2c43;color:white;border:1px solid #637b97;cursor:pointer}.fm-car-panel .close{float:right}';document.head.appendChild(style);}
    let hud=$('fm-car-extra-hud');if(!hud){hud=document.createElement('div');hud.id='fm-car-extra-hud';hud.style.cssText='position:fixed;z-index:26;left:14px;top:72px;padding:8px 12px;color:#fff;background:#08111ddd;border:1px solid #52677e;border-radius:9px;font:13px system-ui;pointer-events:none';document.body.appendChild(hud);}state.ui=hud;
    let mute=$('fm-car-mute');if(!mute){mute=document.createElement('button');mute.id='fm-car-mute';mute.textContent='🔇 Ton An';mute.style.cssText='position:fixed;z-index:27;right:16px;top:74px;padding:9px 12px;background:#101b2c;color:white;border:1px solid #647a91;border-radius:9px';document.body.appendChild(mute);}mute.onclick=()=>{state.muted=!state.muted;mute.textContent=state.muted?'🔇 Ton An':'🔊 Ton Aus';if(state.muted)stopAudio();};
    updateHud();
  }
  function updateHud(){
    if(state.ui)state.ui.innerHTML=`🚗 ${cars[state.carId].name}<br>🚀 ${Math.round(Math.abs(state.speed)*3.6)} km/h · Gang ${state.gear}${state.automatic?' A':''}<br>💵 ${Math.floor(state.money).toLocaleString('de-DE')} · ⛽ ${state.fuel.toFixed(1)} L<br>W/S fahren · A/D lenken · B Händler · T Tuning · M Ton`;
    const speed=$('car-speed-val'),rpm=$('car-rpm-val'),gear=$('car-gear-val'),fuel=$('car-fuel-val');
    if(speed)speed.textContent=Math.round(Math.abs(state.speed)*3.6);if(rpm)rpm.textContent=Math.round(state.rpm);if(gear)gear.textContent=state.gear;if(fuel)fuel.textContent=state.fuel.toFixed(1);
    const money=$('car-money');if(money)money.textContent=Math.floor(state.money).toLocaleString('de-DE');
    const coins=$('car-coins');if(coins)coins.textContent=state.coins.toLocaleString('de-DE');
    const rp=$('car-rpm-fill');if(rp)rp.style.width=Math.max(0,Math.min(100,(state.rpm-800)/6400*100))+'%';
    const fp=$('car-fuel-fill');if(fp)fp.style.width=Math.max(0,Math.min(100,state.fuel/50*100))+'%';
  }
  function createMat(name,color,roughness,metallic){const m=new BABYLON.StandardMaterial(name,state.scene);m.diffuseColor=BABYLON.Color3.FromHexString(color);m.specularColor=new BABYLON.Color3(.6,.65,.7);m.specularPower=Math.max(8,128*(1-roughness));return m;}
  function addBox(name,w,h,d,x,y,z,material,parent){const m=BABYLON.MeshBuilder.CreateBox(name,{width:w,height:h,depth:d},state.scene);m.position.set(x,y,z);m.material=material;if(parent)m.parent=parent;return m;}

  // Do not wait for models or textures before drawing the first frame.
  function buildSimpleCity(){
    const ground=BABYLON.MeshBuilder.CreateGround('raceGround',{width:600,height:600},state.scene);ground.material=createMat('ground','#38434b',.9,0);
    const asphalt=createMat('asphalt','#171c22',.35,.2),stripe=new BABYLON.StandardMaterial('stripe',state.scene);stripe.emissiveColor=new BABYLON.Color3(.85,.87,.9);stripe.disableLighting=true;
    for(const lane of [-160,-80,0,80,160]){
      const xroad=BABYLON.MeshBuilder.CreateGround('roadX',{width:26,height:600},state.scene);xroad.position.set(lane,.02,0);xroad.material=asphalt;
      const zroad=BABYLON.MeshBuilder.CreateGround('roadZ',{width:600,height:26},state.scene);zroad.position.set(0,.021,lane);zroad.material=asphalt;
      for(let d=-280;d<280;d+=28){addBox('lineX',.18,.03,8,lane,.05,d,stripe);addBox('lineZ',8,.03,.18,d,.051,lane,stripe);}
    }
    const buildings=['#314354','#273b4b','#384351','#3b3547'].map((c,i)=>createMat('glass'+i,c,.25,.25));
    for(let gx=-3;gx<=3;gx++)for(let gz=-3;gz<=3;gz++){
      if(gx===0||gz===0||Math.abs(gx)<=1&&Math.abs(gz)<=1)continue;
      const x=gx*80+Math.sign(gx)*29,z=gz*80+Math.sign(gz)*29,h=28+Math.abs(gx*17+gz*23)%40;
      addBox('tower',16,h,16,x,h/2,z,buildings[Math.abs(gx+gz)%buildings.length]);
    }
    const rail=createMat('rail','#8996a0',.3,.7);
    for(let z=-240;z<=240;z+=40)for(const side of [-1,1])addBox('guardrail',.22,.65,22,side*30,.4,z,rail);
    state.fuelZone={x:48,z:-34};
  }
  function fallbackCar(){
    const paint=createMat('carPaint',state.tuning.color||cars[state.carId].color,.18,.75),glass=createMat('carGlass','#142a3a',.12,.4),rubber=createMat('tire','#0a0a0a',.95,0),rim=createMat('rim','#b9c3cc',.2,.7);
    addBox('chassis',2.55,.72,5.8,0,.7,0,paint,state.bodyRoot);addBox('cabin',1.9,.95,2.55,0,1.35,-.1,glass,state.bodyRoot);addBox('hood',2.3,.22,1.7,0,1,1.9,paint,state.bodyRoot);
    state.wheels=[];
    for(const x of [-1.17,1.17])for(const z of [-1.9,1.9]){const pivot=new BABYLON.TransformNode('wheelPivot',state.scene);pivot.parent=state.bodyRoot;pivot.position.set(x,.45,z);const wheel=BABYLON.MeshBuilder.CreateCylinder('wheel',{diameter:1,height:.42,tessellation:20},state.scene);wheel.rotation.z=Math.PI/2;wheel.parent=pivot;wheel.material=rubber;const hub=BABYLON.MeshBuilder.CreateCylinder('wheelRim',{diameter:.48,height:.44,tessellation:16},state.scene);hub.rotation.z=Math.PI/2;hub.parent=pivot;hub.material=rim;state.wheels.push({pivot,front:z>0});}
  }
  async function loadCarModel(){
    const request=++state.modelRequest;
    try{
      await ensureLoader();if(state.disposed||!state.scene)return;
      const result=await BABYLON.SceneLoader.ImportMeshAsync('', './', 'auto.glb', state.scene);
      if(state.disposed||request!==state.modelRequest){(result.meshes||[]).forEach(m=>{try{m.dispose();}catch(e){}});return;}
      const meshes=(result.meshes||[]).filter(m=>m&&m.getTotalVertices&&m.getTotalVertices()>0);if(!meshes.length)throw new Error('Das GLB enthält keine Geometrie.');
      const wrapper=new BABYLON.TransformNode('carModel',state.scene);(result.meshes||[]).forEach(m=>{if(m&&!m.parent)m.parent=wrapper;});
      const bounds=()=>{const min=V(Infinity,Infinity,Infinity),max=V(-Infinity,-Infinity,-Infinity);meshes.forEach(m=>{m.computeWorldMatrix(true);m.refreshBoundingInfo(true);const b=m.getBoundingInfo().boundingBox;min.minimizeInPlace(b.minimumWorld);max.maximizeInPlace(b.maximumWorld);});return{min,max};};
      let b=bounds();if(b.max.x-b.min.x>b.max.z-b.min.z){wrapper.rotation.y=Math.PI/2;wrapper.computeWorldMatrix(true);b=bounds();}
      const length=Math.max(.001,b.max.z-b.min.z);wrapper.scaling.setAll(9/length);wrapper.computeWorldMatrix(true);b=bounds();wrapper.position.x-=(b.min.x+b.max.x)/2;wrapper.position.z-=(b.min.z+b.max.z)/2;wrapper.position.y-=b.min.y;wrapper.parent=state.bodyRoot;
      meshes.forEach(m=>{m.receiveShadows=true;});
    }catch(error){console.info('auto.glb nicht verfügbar; das eingebaute Sportwagen-Modell bleibt aktiv.',error);}
  }
  function sceneInit(){
    if(!window.FM||!FM.canvas||!window.BABYLON)throw new Error('Babylon.js oder gameCanvas fehlt.');
    if(FM.currentEngine)FM.disposeCurrentEngine();
    state.engine=new BABYLON.Engine(FM.canvas,true,{preserveDrawingBuffer:true,stencil:true,antialias:true});
    const quality=FM.GFX&&FM.state?FM.GFX[FM.state.graphics]:null;state.engine.setHardwareScalingLevel(quality&&quality.hwScale||1);FM.currentEngine=state.engine;
    state.scene=new BABYLON.Scene(state.engine);state.scene.clearColor=new BABYLON.Color4(.36,.55,.78,1);state.scene.activeCamera=null;
    state.scene.fogMode=BABYLON.Scene.FOGMODE_LINEAR;state.scene.fogColor=new BABYLON.Color3(.42,.58,.76);state.scene.fogStart=220;state.scene.fogEnd=520;
    state.camera=new BABYLON.FreeCamera('followCamera',V(0,4.3,-11),state.scene);state.camera.minZ=.1;state.camera.maxZ=1200;state.camera.fov=.85;state.scene.activeCamera=state.camera;
    new BABYLON.HemisphericLight('ambient',V(0,1,0),state.scene).intensity=.9;
    const sun=new BABYLON.DirectionalLight('sun',V(-.5,-1,-.35),state.scene);sun.position=V(35,70,-5);sun.intensity=1.2;
    buildSimpleCity();
    state.carRoot=new BABYLON.TransformNode('carRoot',state.scene);state.carRoot.position.set(0,.5,0);
    state.bodyRoot=new BABYLON.TransformNode('bodyRoot',state.scene);state.bodyRoot.parent=state.carRoot;fallbackCar();
    // GLB is an enhancement only: it is not awaited, so the first frames render immediately.
    loadCarModel();
    state.scene.render();
    state.engine.resize();state.lastTime=performance.now();state.engine.runRenderLoop(frame);
  }
  function updateCamera(dt){
    if(!state.carRoot||!state.camera)return;
    const target=state.heading;let delta=((target-state.cameraHeading+Math.PI*3)%(Math.PI*2))-Math.PI;state.cameraHeading+=delta*Math.min(1,dt*6);
    const radius=11,height=3.8,desired=V(state.carRoot.position.x-Math.sin(state.cameraHeading)*radius,state.carRoot.position.y+height,state.carRoot.position.z-Math.cos(state.cameraHeading)*radius);
    state.camera.position=BABYLON.Vector3.Lerp(state.camera.position,desired,Math.min(1,dt*8));state.camera.setTarget(V(state.carRoot.position.x,state.carRoot.position.y+1.1,state.carRoot.position.z+Math.cos(state.heading)*2));
  }
  function frame(){
    if(!state.running||!state.scene)return;
    try{
      const now=performance.now(),dt=Math.min(.05,Math.max(0,(now-state.lastTime)/1000));state.lastTime=now;
      const k=state.keys,forward=k.w||k.arrowup,back=k.s||k.arrowdown,left=k.a||k.arrowleft,right=k.d||k.arrowright,car=cars[state.carId]||cars.deno;
      const max=(car.speed/3.6)*(1+(state.tuning.turbo||0)*.14);
      if(forward){if(state.speed<-.3)state.speed=Math.min(0,state.speed+car.accel*2*dt);else state.speed+=car.accel*(1+(state.tuning.turbo||0)*.12)*dt;}
      if(back){if(state.speed>.4)state.speed=Math.max(0,state.speed-38*dt);else state.speed-=car.accel*.6*dt;}
      if(!forward&&!back)state.speed*=Math.max(0,1-.48*dt);state.speed=clamp(state.speed,-max*.32,max);
      const turn=(left?1:0)-(right?1:0);state.heading-=turn*clamp(Math.abs(state.speed)/5,0,1)*1.35*dt;
      state.carRoot.position.x+=Math.sin(state.heading)*state.speed*dt;state.carRoot.position.z+=Math.cos(state.heading)*state.speed*dt;state.carRoot.rotation.y=state.heading;
      if(state.wheels)state.wheels.forEach(w=>{if(w.front)w.pivot.rotation.y=-turn*.48;});
      state.rpm=clamp(850+Math.abs(state.speed)/(max||1)*6100+(forward?420:0),850,7200);
      state.fuel=Math.max(0,state.fuel-(Math.abs(state.speed)>1?.0005:.00004)*dt);if(FM.state)FM.state.fuel=state.fuel;
      updateCamera(dt);updateHud();state.scene.render();
    }catch(error){console.error('Auto-Welt render loop:',error);state.running=false;}
  }
  function resize(){if(state.engine){state.engine.resize();if(state.scene)state.scene.render();}}
  function closePanel(){if(state.panel){state.panel.remove();state.panel=null;}}
  function showPanel(title,html){closePanel();const p=document.createElement('div');p.className='fm-car-panel';p.innerHTML=`<button class="close">✕</button><h2>${title}</h2>${html}`;p.querySelector('.close').onclick=closePanel;document.body.appendChild(p);state.panel=p;return p;}
  function openDealer(){let html=`<p>Geld ${Math.floor(state.money).toLocaleString('de-DE')} · FM ${state.coins}</p>`;Object.entries(cars).forEach(([id,c])=>html+=`<button data-car="${id}">${c.name} · ${c.price?c.price.toLocaleString('de-DE')+(c.currency==='coins'?' FM':' Geld'):'Gratis'}</button>`);const p=showPanel('Autohändler',html);p.querySelectorAll('[data-car]').forEach(b=>b.onclick=()=>{const id=b.dataset.car,c=cars[id];if(!state.owned.includes(id)){if(c.currency==='money'&&state.money<c.price||c.currency==='coins'&&state.coins<c.price){say('Guthaben reicht nicht.');return;}if(c.currency==='money')state.money-=c.price;else state.coins-=c.price;state.owned.push(id);}state.carId=id;save();closePanel();});}
  function openTuning(){const p=showPanel('Tuning',`<p>Lack <input id="car-color" type="color" value="${state.tuning.color||cars[state.carId].color}"></p><p>Tieferlegen <input id="car-height" type="range" min="-15" max="10" value="${state.tuning.height||0}"></p><button id="apply-car-tuning">Übernehmen</button>`);p.querySelector('#apply-car-tuning').onclick=()=>{state.tuning.color=p.querySelector('#car-color').value;state.tuning.height=+p.querySelector('#car-height').value;save();closePanel();};}
  function keyDown(e){const key=e.key.toLowerCase();state.keys[key]=true;if(key==='b')openDealer();if(key==='t')openTuning();if(key==='m'){state.muted=!state.muted;const b=$('aw-mute-button');if(b)b.textContent=state.muted?'🔇 Ton An':'🔊 Ton Aus';}if(key==='escape')closePanel();if(key==='r'&&state.carRoot){state.carRoot.position.set(0,.5,0);state.heading=0;state.speed=0;}if(key===' ')e.preventDefault();}
  function keyUp(e){delete state.keys[e.key.toLowerCase()];}
  function start(){
    if(!window.FM||!FM.state.user){say('Bitte zuerst einloggen.');return;}if(state.running)return;
    try{syncFromFM();state.running=true;state.disposed=false;FM.showGame();FM.activeGame='car';
      // Make the Babylon canvas measurable before engine creation (fixes black canvas after being display:none).
      FM.canvas.classList.remove('hidden');FM.canvas.style.display='block';
      sceneInit();makeHud();updateHud();
    }catch(error){state.running=false;console.error('Auto-Welt Startfehler:',error);say('3D-Szene konnte nicht gestartet werden: '+error.message);}
  }
  function makeHud(){
    if(!$('fm-car-fix-style')){const s=document.createElement('style');s.id='fm-car-fix-style';s.textContent='.fm-car-panel{position:fixed;z-index:90;top:50%;left:50%;transform:translate(-50%,-50%);padding:20px;background:#0b1422;color:white;border:1px solid #678;border-radius:14px;font:14px system-ui}.fm-car-panel button,.fm-car-panel input{padding:8px;margin:5px;background:#1b2c43;color:white;border:1px solid #678;border-radius:7px}.fm-car-panel .close{float:right}';document.head.appendChild(s);}
    let hud=$('fm-car-extra-hud');if(!hud){hud=document.createElement('div');hud.id='fm-car-extra-hud';hud.style.cssText='position:fixed;z-index:26;top:72px;left:14px;padding:9px 12px;background:#08111ddd;color:white;border:1px solid #52677e;border-radius:9px;font:13px system-ui;pointer-events:none';document.body.appendChild(hud);}state.ui=hud;
    let mute=$('aw-mute-button');if(!mute){mute=document.createElement('button');mute.id='aw-mute-button';mute.style.cssText='position:fixed;z-index:27;right:16px;top:72px;padding:9px 12px;background:#101b2c;color:#fff;border:1px solid #60748d;border-radius:8px';document.body.appendChild(mute);}mute.onclick=()=>{state.muted=!state.muted;mute.textContent=state.muted?'🔇 Ton An':'🔊 Ton Aus';};
  }
  function exit(){state.running=false;state.disposed=true;state.modelRequest++;state.keys=Object.create(null);closePanel();window.removeEventListener('resize',resize);window.removeEventListener('keydown',keyDown);window.removeEventListener('keyup',keyUp);window.removeEventListener('blur',()=>{});if(state.engine){state.engine.stopRenderLoop(frame);state.engine.dispose();state.engine=null;}if(state.ui){state.ui.remove();state.ui=null;}const mute=$('aw-mute-button');if(mute)mute.remove();state.scene=null;state.carRoot=null;state.bodyRoot=null;state.camera=null;if(window.FM){FM.currentEngine=null;FM.activeGame=null;FM.showLobby();}}
  window.AutoWelt={start,exit,rebuildCar:()=>{if(state.scene)loadCarModel();},onModalClose:closePanel};
  const exitButton=$('car-exit');if(exitButton)exitButton.addEventListener('click',exit);
})();
