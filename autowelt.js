/* FMPlays Auto-Welt — lightweight, self-contained Babylon.js implementation.
 * Procedural drift city only: intentionally does not request any city GLB.
 */
(function(){
  'use strict';

  const WORLD = {
    size: 600,
    roads: [-160, -80, 0, 80, 160],
    roadWidth: 24,
    carLength: 9.0,
    cameraRadius: 11,
    cameraHeight: 3.8
  };
  const CARS = {
    deno: {name:'Deno Lio', color:'#101820', price:0, currency:'money', speed:58, accel:24},
    bavaria: {name:'Bavaria 3er', color:'#1a3a6a', price:10000, currency:'money', speed:64, accel:25},
    emw: {name:'EMW d36', color:'#eeeeee', price:30000, currency:'money', speed:68, accel:26},
    skyline: {name:'Nismo Skyline R34', color:'#2457a5', price:100000, currency:'money', speed:78, accel:29},
    tesla: {name:'Rainbow Tesla', color:'#ffffff', price:20, currency:'coins', speed:82, accel:31}
  };
  const game = {
    engine:null, scene:null, camera:null, carRoot:null, bodyRoot:null, carModel:null,
    running:false, disposed:false, loadingModel:false,
    keys:Object.create(null), heading:0, speed:0, rpm:850, gear:1, automatic:true,
    cameraHeading:0, lastTime:0, money:10000, coins:0, fuel:50,
    carId:'deno', owned:['deno'], tuning:{color:'#101820',height:0,camber:0,turbo:0,exhaust:0},
    audio:null, muted:true, hud:null, panel:null, modelRequest:0
  };
  const v3=(x,y,z)=>new BABYLON.Vector3(x,y,z);
  const byId=id=>document.getElementById(id);
  const notify=text=>{if(window.FM&&FM.toast)FM.toast(text,2500);else console.info(text);};
  const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));

  function syncFromFM(){
    if(!window.FM)return;
    const s=FM.state||{};
    game.money=Number.isFinite(s.money)?s.money:10000;
    game.coins=Number.isFinite(s.coins)?s.coins:0;
    game.fuel=Number.isFinite(s.fuel)?s.fuel:50;
    game.carId=CARS[s.currentCar]?s.currentCar:'deno';
    game.owned=Array.isArray(s.ownedCars)&&s.ownedCars.length?s.ownedCars.slice():['deno'];
    game.tuning=Object.assign({color:CARS[game.carId].color,height:0,camber:0,turbo:0,exhaust:0},s.tuning&&s.tuning[game.carId]||{});
  }
  function persist(){
    if(!window.FM||!FM.state)return;
    FM.state.money=game.money;FM.state.coins=game.coins;FM.state.fuel=game.fuel;
    FM.state.currentCar=game.carId;FM.state.ownedCars=game.owned.slice();
    FM.state.tuning=FM.state.tuning||{};FM.state.tuning[game.carId]=Object.assign({},game.tuning);
    if(FM.save)FM.save();if(FM.updateHUD)FM.updateHUD();
  }
  function mat(name,color,roughness,metallic,emissive){
    const m=new BABYLON.PBRMaterial(name,game.scene);
    m.albedoColor=BABYLON.Color3.FromHexString(color);m.roughness=roughness;m.metallic=metallic;
    if(emissive)m.emissiveColor=BABYLON.Color3.FromHexString(emissive);
    return m;
  }
  function box(name,w,h,d,x,y,z,material,parent){
    const m=BABYLON.MeshBuilder.CreateBox(name,{width:w,height:h,depth:d},game.scene);
    m.position.set(x,y,z);m.material=material;if(parent)m.parent=parent;return m;
  }
  function css(){
    if(byId('fm-aw-style'))return;
    const s=document.createElement('style');s.id='fm-aw-style';s.textContent=`
      .aw-hud{position:fixed;z-index:28;top:72px;left:14px;padding:10px 13px;border:1px solid #53677f;border-radius:11px;background:#07101ddd;color:#fff;font:13px/1.55 system-ui;pointer-events:none}
      .aw-mute{position:fixed;z-index:29;right:18px;top:75px;border:1px solid #60748d;border-radius:10px;padding:9px 13px;background:#101b2c;color:#fff;font:13px system-ui;cursor:pointer}
      .aw-panel{position:fixed;z-index:95;left:50%;top:50%;transform:translate(-50%,-50%);width:min(560px,92vw);max-height:82vh;overflow:auto;padding:20px;border:1px solid #72869f;border-radius:16px;background:#091321f5;color:#f4f7ff;font:14px system-ui;box-shadow:0 20px 70px #000b}
      .aw-panel h2{margin:0 0 12px}.aw-panel button,.aw-panel input{margin:5px;padding:9px;border:1px solid #627a96;border-radius:8px;background:#1a2c43;color:white;cursor:pointer}.aw-close{float:right}
    `;document.head.appendChild(s);
  }
  function createHud(){
    css();
    let hud=byId('aw-car-hud');if(!hud){hud=document.createElement('div');hud.id='aw-car-hud';hud.className='aw-hud';document.body.appendChild(hud);}
    let mute=byId('aw-mute-button');if(!mute){mute=document.createElement('button');mute.id='aw-mute-button';mute.className='aw-mute';mute.type='button';document.body.appendChild(mute);}
    mute.onclick=()=>setMuted(!game.muted);game.hud=hud;updateHud();
  }
  function updateHud(){
    if(game.hud)game.hud.innerHTML=`🚗 ${CARS[game.carId].name}<br>🚀 ${Math.round(Math.abs(game.speed)*3.6)} km/h · Gang ${game.gear}${game.automatic?' A':''}<br>💵 ${Math.floor(game.money).toLocaleString('de-DE')} · ⛽ ${game.fuel.toFixed(1)} L<br>W/S fahren · A/D lenken · B Händler · T Tuning · M Ton`;
    const mute=byId('aw-mute-button');if(mute){mute.textContent=game.muted?'🔇 Ton An':'🔊 Ton Aus';mute.setAttribute('aria-pressed',String(!game.muted));}
    const speed=byId('car-speed-val'),rpm=byId('car-rpm-val'),gear=byId('car-gear-val'),fuel=byId('car-fuel-val');
    if(speed)speed.textContent=Math.round(Math.abs(game.speed)*3.6);if(rpm)rpm.textContent=Math.round(game.rpm);
    if(gear)gear.textContent=game.gear;if(fuel)fuel.textContent=game.fuel.toFixed(1);
    const rf=byId('car-rpm-fill');if(rf)rf.style.width=clamp((game.rpm-800)/6400*100,0,100)+'%';
    const ff=byId('car-fuel-fill');if(ff)ff.style.width=clamp(game.fuel/50*100,0,100)+'%';
    const money=byId('car-money');if(money)money.textContent=Math.floor(game.money).toLocaleString('de-DE');
    const coins=byId('car-coins');if(coins)coins.textContent=game.coins.toLocaleString('de-DE');
  }
  function showPanel(title,html){closePanel();const p=document.createElement('div');p.className='aw-panel';p.innerHTML=`<button class="aw-close" type="button">✕</button><h2>${title}</h2><div class="aw-content">${html}</div>`;p.querySelector('.aw-close').onclick=closePanel;document.body.appendChild(p);game.panel=p;return p;}
  function closePanel(){if(game.panel){game.panel.remove();game.panel=null;}}

  function ensureGltfLoader(){
    if(BABYLON.SceneLoader&&BABYLON.SceneLoader.IsPluginForExtensionAvailable('.glb'))return Promise.resolve();
    if(game.loaderPromise)return game.loaderPromise;
    game.loaderPromise=new Promise((resolve,reject)=>{
      let script=document.querySelector('script[data-fm-car-glb-loader]');
      const finish=()=>BABYLON.SceneLoader&&BABYLON.SceneLoader.IsPluginForExtensionAvailable('.glb')?resolve():reject(new Error('GLB-Loader nicht registriert'));
      if(script){script.addEventListener('load',finish,{once:true});script.addEventListener('error',()=>reject(new Error('GLB-Loader nicht verfügbar')),{once:true});return;}
      script=document.createElement('script');script.dataset.fmCarGlbLoader='true';script.src='https://cdn.babylonjs.com/loaders/babylonjs.loaders.min.js';
      script.onload=finish;script.onerror=()=>reject(new Error('GLB-Loader nicht erreichbar'));document.head.appendChild(script);
    });return game.loaderPromise;
  }

  function buildTrackCity(){
    // Deliberately light procedural scene; broad clear roads are left open for drifting.
    const ground=BABYLON.MeshBuilder.CreateGround('driftGround',{width:WORLD.size,height:WORLD.size},game.scene);
    ground.material=mat('groundMat','#202a32',.88,.08);ground.receiveShadows=true;
    const asphalt=mat('glossyAsphalt','#11171d',.27,.28),lineMat=new BABYLON.StandardMaterial('roadLineMat',game.scene);
    lineMat.emissiveColor=new BABYLON.Color3(.86,.88,.92);lineMat.disableLighting=true;
    for(const lane of WORLD.roads){
      const rx=BABYLON.MeshBuilder.CreateGround('mainRoadX',{width:WORLD.roadWidth,height:WORLD.size},game.scene);rx.position.set(lane,.018,0);rx.material=asphalt;
      const rz=BABYLON.MeshBuilder.CreateGround('mainRoadZ',{width:WORLD.size,height:WORLD.roadWidth},game.scene);rz.position.set(0,.019,lane);rz.material=asphalt;
      for(let d=-WORLD.size/2+8;d<WORLD.size/2;d+=24){
        box('laneStripeX',.16,.025,8,lane,.045,d,lineMat);
        box('laneStripeZ',8,.025,.16,d,.046,lane,lineMat);
      }
    }
    const towerColors=['#223951','#344354','#28434c','#44384b','#344759'];
    const towerMats=towerColors.map((c,i)=>mat('towerGlass'+i,c,.2,.62));
    const windowMats=['#ffd17a','#83d8ff','#b3ffbf'].map((c,i)=>{const m=new BABYLON.StandardMaterial('windowLight'+i,game.scene);m.emissiveColor=BABYLON.Color3.FromHexString(c);m.disableLighting=true;return m;});
    for(let gx=-3;gx<=3;gx++)for(let gz=-3;gz<=3;gz++){
      // Leave the central five streets entirely clear and put towers far from road edges.
      if((Math.abs(gx)<=1&&Math.abs(gz)<=1)||gx===0||gz===0)continue;
      const x=gx*80+(gx<0?-28:28),z=gz*80+(gz<0?-28:28);
      const width=15+(Math.abs(gx*7+gz*3)%8),depth=15+(Math.abs(gx*5-gz*11)%8),height=28+(Math.abs(gx*19+gz*13)%44);
      const tower=box('modernTower',width,height,depth,x,height/2,z,towerMats[Math.abs(gx+gz)%towerMats.length]);
      // Visual city buildings do not participate in physics, preventing the car from sticking.
      tower.checkCollisions=false;
      for(let y=5;y<height-3;y+=7){
        const win=box('towerWindow',width*.7,.7,.07,x,y,z+depth/2+.05,windowMats[Math.abs(gx+gz+y)%windowMats.length]);
        const win2=box('towerWindowSide',.07,.7,depth*.7,x+width/2+.05,y,z,windowMats[Math.abs(gx-gz+y)%windowMats.length]);
        win.checkCollisions=false;win2.checkCollisions=false;
      }
    }
    const railMat=mat('guardrailMat','#8796a2',.3,.8);
    // Rails are only on outside edges; no collision so arcade steering cannot snag.
    for(let z=-240;z<=240;z+=40)for(const side of [-1,1])box('outerGuardrail',.2,.65,22,side*27,.4,z,railMat);
    const poleMat=mat('lampPoleMat','#46515d',.3,.8),lampMat=new BABYLON.StandardMaterial('lampGlowMat',game.scene);
    lampMat.emissiveColor=new BABYLON.Color3(1,.73,.32);lampMat.disableLighting=true;
    for(let road=-2;road<=2;road++)for(let z=-220;z<=220;z+=44)for(const side of [-1,1]){
      const x=road*80+side*17,pole=BABYLON.MeshBuilder.CreateCylinder('streetLamp',{height:6,diameter:.16},game.scene);pole.position.set(x,3,z);pole.material=poleMat;
      const bulb=BABYLON.MeshBuilder.CreateSphere('lampBulb',{diameter:.42,segments:8},game.scene);bulb.position.set(x,6.1,z);bulb.material=lampMat;
    }
    addGasStation();
  }
  function addGasStation(){
    const x=48,z=-34;
    const pad=BABYLON.MeshBuilder.CreateGround('gasStationPad',{width:22,height:20},game.scene);pad.position.set(x,.04,z);pad.material=mat('gasPadMat','#555b61',.8,.1);
    box('gasCanopy',18,.5,13,x,5,z,mat('gasCanopyMat','#a92432',.24,.42));
    for(const dx of [-7,7])for(const dz of [-5,5]){const p=BABYLON.MeshBuilder.CreateCylinder('gasColumn',{height:4.8,diameter:.38},game.scene);p.position.set(x+dx,2.5,z+dz);p.material=mat('gasColumnMat','#e5e9ec',.3,.4);}
    box('fuelPump',1.3,2.1,1.2,x,1.1,z,mat('pumpMat','#e7edf1',.3,.45));
    const texture=new BABYLON.DynamicTexture('gasSignTexture',{width:512,height:120},game.scene,false);texture.drawText('⛽ TANKSTELLE',12,82,'bold 48px Arial','#8dff9d','#13291a',true);
    const signMat=new BABYLON.StandardMaterial('gasSignMat',game.scene);signMat.diffuseTexture=texture;signMat.emissiveColor=new BABYLON.Color3(.5,1,.6);
    const sign=BABYLON.MeshBuilder.CreatePlane('gasSign',{width:9,height:2},game.scene);sign.position.set(x,6,z+6.8);sign.material=signMat;
    game.fuelZone={x,z,r:11};
  }

  function modelBounds(meshes){
    const min=v3(Infinity,Infinity,Infinity),max=v3(-Infinity,-Infinity,-Infinity);let found=false;
    for(const m of meshes){if(!m||!m.getTotalVertices||m.getTotalVertices()===0)continue;m.computeWorldMatrix(true);m.refreshBoundingInfo(true);const b=m.getBoundingInfo().boundingBox;min.minimizeInPlace(b.minimumWorld);max.maximizeInPlace(b.maximumWorld);found=true;}
    return found?{min,max}:{min:v3(-1,0,-2),max:v3(1,1.5,2)};
  }
  function makeFallbackCar(){
    const paint=mat('fallbackMetallicPaint',game.tuning.color||CARS[game.carId].color,.17,.82),glass=mat('fallbackWindows','#142a3a',.1,.55),rubber=mat('fallbackRubber','#101012',.92,0),chrome=mat('fallbackChrome','#bdc8d1',.16,.92);
    box('fallbackChassis',2.45,.72,5.7,0,.68,0,paint,game.bodyRoot);box('fallbackCabin',1.92,.94,2.5,0,1.38,-.15,glass,game.bodyRoot);box('fallbackHood',2.2,.24,1.65,0,1,1.9,paint,game.bodyRoot);
    for(const x of [-1.12,1.12])for(const z of [-1.85,1.85]){
      const wheel=BABYLON.MeshBuilder.CreateCylinder('fallbackWheel',{diameter:1,height:.42,tessellation:24},game.scene);wheel.rotation.z=Math.PI/2;wheel.position.set(x,.45,z);wheel.parent=game.bodyRoot;wheel.material=rubber;game.carWheels.push({mesh:wheel,front:z>0,side:x});
      const rim=BABYLON.MeshBuilder.CreateCylinder('fallbackRim',{diameter:.48,height:.44,tessellation:20},game.scene);rim.rotation.z=Math.PI/2;rim.position.set(x*1.01,.45,z);rim.parent=game.bodyRoot;rim.material=chrome;
    }
  }
  async function buildCar(){
    const request=++game.modelRequest;
    if(game.carRoot)game.carRoot.dispose();game.carWheels=[];
    game.carRoot=new BABYLON.TransformNode('carRoot',game.scene);
    // Initial spawn is on the unobstructed center of the main avenue.
    game.carRoot.position.set(0,.5,0);game.carRoot.rotation.y=game.heading;
    game.bodyRoot=new BABYLON.TransformNode('carBodyRoot',game.scene);game.bodyRoot.parent=game.carRoot;
    game.bodyRoot.position.y=(game.tuning.height||0)*.012;
    try{
      await ensureGltfLoader();if(game.disposed||request!==game.modelRequest)return;
      const candidates=['bmw_e36_m3(1).glb','auto.glb'];let result=null;
      for(const file of candidates){try{result=await BABYLON.SceneLoader.ImportMeshAsync('', './', file, game.scene);if(result)break;}catch(e){console.info(file+' nicht verfügbar; versuche nächstes lokales Modell.');}}
      if(!result)throw new Error('Lokales Fahrzeugmodell nicht gefunden.');
      if(game.disposed||request!==game.modelRequest){(result.meshes||[]).forEach(m=>{try{m.dispose();}catch(e){}});return;}
      const wrapper=new BABYLON.TransformNode('carModelRoot',game.scene);
      (result.meshes||[]).forEach(m=>{if(m&&!m.parent)m.parent=wrapper;});
      let b=modelBounds(result.meshes||[]);
      if(b.max.x-b.min.x>b.max.z-b.min.z){wrapper.rotation.y=Math.PI/2;wrapper.computeWorldMatrix(true);b=modelBounds(result.meshes||[]);}
      const targetLength=9.0,currentLength=Math.max(.001,b.max.z-b.min.z);
      wrapper.scaling.setAll(targetLength/currentLength);wrapper.computeWorldMatrix(true);b=modelBounds(result.meshes||[]);
      wrapper.position.x-=(b.min.x+b.max.x)/2;wrapper.position.z-=(b.min.z+b.max.z)/2;wrapper.position.y-=b.min.y;
      wrapper.parent=game.bodyRoot;
      (result.meshes||[]).forEach(m=>{if(m&&m.getTotalVertices&&m.getTotalVertices()){m.receiveShadows=true;if(game.shadow)game.shadow.addShadowCaster(m,false);}});
      addHeadlightBeams();
    }catch(error){console.warn('GLB-Auto nicht geladen; verwende eingebautes Sportwagen-Modell.',error);if(!game.disposed&&request===game.modelRequest){makeFallbackCar();addHeadlightBeams();}}
  }
  function addHeadlightBeams(){
    const beamMat=new BABYLON.StandardMaterial('headlightBeamMaterial',game.scene);beamMat.emissiveColor=new BABYLON.Color3(1,.94,.72);beamMat.alpha=.08;beamMat.disableLighting=true;beamMat.backFaceCulling=false;
    for(const x of [-1,1]){const beam=BABYLON.MeshBuilder.CreateCylinder('headlightBeam',{diameterTop:.3,diameterBottom:4,height:13,tessellation:16},game.scene);beam.rotation.x=Math.PI/2+.04;beam.position.set(x,.55,8);beam.parent=game.bodyRoot;beam.material=beamMat;beam.isPickable=false;}
  }

  function updateSteering(dt,left,right){
    const input=(left?1:0)-(right?1:0);
    const speedFactor=clamp(Math.abs(game.speed)/5,0,1);
    // Left input rotates heading to the left (negative yaw for +Z forward).
    game.heading-=input*speedFactor*1.35*dt;
    for(const w of game.carWheels){if(w.front)w.mesh.rotation.y=input*.45;}
  }
  function updateCamera(dt){
    if(!game.carRoot||!game.camera)return;
    const targetHeading=game.heading;
    let delta=((targetHeading-game.cameraHeading+Math.PI*3)%(Math.PI*2))-Math.PI;
    game.cameraHeading+=delta*Math.min(1,dt*5);
    const radius=11,heightOffset=3.8;
    const behindX=-Math.sin(game.cameraHeading)*radius,behindZ=-Math.cos(game.cameraHeading)*radius;
    const desired=v3(game.carRoot.position.x+behindX,game.carRoot.position.y+heightOffset,game.carRoot.position.z+behindZ);
    game.camera.position=BABYLON.Vector3.Lerp(game.camera.position,desired,Math.min(1,dt*7));
    game.camera.setTarget(v3(game.carRoot.position.x,game.carRoot.position.y+1.1,game.carRoot.position.z));
  }
  function frame(){
    if(!game.running||!game.scene)return;
    const now=performance.now(),dt=Math.min(.05,Math.max(0,(now-game.lastTime)/1000));game.lastTime=now;
    const k=game.keys,up=!!(k.w||k.arrowup),down=!!(k.s||k.arrowdown),left=!!(k.a||k.arrowleft),right=!!(k.d||k.arrowright);
    const car=CARS[game.carId]||CARS.deno,maxSpeed=(car.speed/3.6)*(1+(game.tuning.turbo||0)*.14);
    if(up){if(game.speed<-.5)game.speed=Math.min(0,game.speed+car.accel*2*dt);else game.speed+=car.accel*(1+(game.tuning.turbo||0)*.12)*dt;}
    if(down){if(game.speed>.5)game.speed=Math.max(0,game.speed-38*dt);else game.speed-=car.accel*.58*dt;}
    if(!up&&!down)game.speed*=Math.max(0,1-.42*dt);
    game.speed=clamp(game.speed,-maxSpeed*.35,maxSpeed);
    updateSteering(dt,left,right);
    if(game.carRoot){
      const forwardX=Math.sin(game.heading),forwardZ=Math.cos(game.heading);
      game.carRoot.position.x+=forwardX*game.speed*dt;game.carRoot.position.z+=forwardZ*game.speed*dt;
      game.carRoot.rotation.y=game.heading;game.bodyRoot.position.y=.5+(game.tuning.height||0)*.012;
    }
    if(game.automatic){if(Math.abs(game.speed)*3.6>game.gear*42&&game.gear<5)game.gear++;else if(Math.abs(game.speed)*3.6<(game.gear-1)*25&&game.gear>1)game.gear--;}
    game.rpm=clamp(850+Math.abs(game.speed)/(maxSpeed||1)*6100+(up?420:0),850,7200);
    game.fuel=Math.max(0,game.fuel-(Math.abs(game.speed)>1?.0006:.00005)*dt);if(FM.state)FM.state.fuel=game.fuel;
    updateCamera(dt);updateAudio(up?1:0,(left||right)&&Math.abs(game.speed)>8);checkFuelZone();updateHud();game.scene.render();
  }
  function checkFuelZone(){if(!game.fuelZone||!game.carRoot)return;const dx=game.carRoot.position.x-game.fuelZone.x,dz=game.carRoot.position.z-game.fuelZone.z;if(dx*dx+dz*dz<90&&!game.fuelPanel){game.fuelPanel=true;const p=showPanel('⛽ Tankstelle','<p>1 Liter = 1 Geld · Tank bis 50 L</p><button id="fuel-10">+10 Liter</button><button id="fuel-full">Volltanken</button>');p.querySelector('#fuel-10').onclick=()=>refuel(10);p.querySelector('#fuel-full').onclick=()=>refuel(50-game.fuel);}if(dx*dx+dz*dz>144)game.fuelPanel=false;}

  function startAudio(){
    if(game.muted)return;
    if(game.audio){if(game.audio.ctx.state==='suspended')game.audio.ctx.resume().catch(()=>{});return;}
    try{const AudioContextClass=window.AudioContext||window.webkitAudioContext;if(!AudioContextClass)return;const ctx=new AudioContextClass(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();filter.type='lowpass';filter.frequency.value=180;gain.gain.value=.0001;filter.connect(gain);gain.connect(ctx.destination);const osc=ctx.createOscillator();osc.type='triangle';osc.frequency.value=40;const g=ctx.createGain();g.gain.value=.1;osc.connect(g);g.connect(filter);osc.start();game.audio={ctx,filter,gain,osc};if(ctx.state==='suspended')ctx.resume().catch(()=>{});}catch(e){console.warn('Audio nicht verfügbar',e);}
  }
  function updateAudio(throttle,drifting){if(game.muted||!game.audio)return;const a=game.audio,now=a.ctx.currentTime;a.osc.frequency.setTargetAtTime(35+game.rpm*.055,now,.08);a.filter.frequency.setTargetAtTime(120+game.rpm*.045,now,.1);a.gain.gain.setTargetAtTime(.018+throttle*.025,now,.1);if(drifting&&Math.random()<.04)a.gain.gain.setTargetAtTime(.035,now,.03);}
  function setMuted(muted){game.muted=muted;if(game.audio){try{game.audio.gain.gain.setTargetAtTime(muted?.0001:.025,game.audio.ctx.currentTime,.04);}catch(e){}}if(!muted)startAudio();updateHud();}
  function stopAudio(){if(!game.audio)return;const a=game.audio;game.audio=null;try{a.gain.gain.setTargetAtTime(.0001,a.ctx.currentTime,.03);setTimeout(()=>{try{a.osc.stop();}catch(e){}a.ctx.close().catch(()=>{});},130);}catch(e){}}

  function openDealer(){
    let html=`<p>Geld: ${Math.floor(game.money).toLocaleString('de-DE')} · FM: ${game.coins}</p>`;
    Object.entries(CARS).forEach(([id,c])=>html+=`<button data-car="${id}">${c.name} — ${c.price?c.price.toLocaleString('de-DE')+(c.currency==='coins'?' FM':' Geld'):'GRATIS'}${game.owned.includes(id)?' ✓':''}</button>`);
    const p=showPanel('🏪 Autohändler',html);p.querySelectorAll('[data-car]').forEach(b=>b.onclick=()=>{const id=b.dataset.car,c=CARS[id];if(!game.owned.includes(id)){if(c.currency==='money'&&game.money<c.price||c.currency==='coins'&&game.coins<c.price){notify('Guthaben reicht nicht.');return;}if(c.currency==='money')game.money-=c.price;else game.coins-=c.price;game.owned.push(id);}game.carId=id;persist();closePanel();buildCar();});
  }
  function openTuning(){const t=game.tuning;const p=showPanel('🔧 Tuning',`<p>Lack <input id="t-color" type="color" value="${t.color||CARS[game.carId].color}"></p><p>Radsturz <input id="t-camber" type="range" min="-15" max="15" value="${t.camber||0}"></p><p>Tieferlegen <input id="t-height" type="range" min="-15" max="10" value="${t.height||0}"></p><p>Turbo <input id="t-turbo" type="range" min="0" max="3" value="${t.turbo||0}"></p><p>Auspuff <input id="t-exhaust" type="range" min="0" max="3" value="${t.exhaust||0}"></p><button id="t-apply">Übernehmen</button>`);p.querySelector('#t-apply').onclick=()=>{game.tuning={color:p.querySelector('#t-color').value,camber:+p.querySelector('#t-camber').value,height:+p.querySelector('#t-height').value,turbo:+p.querySelector('#t-turbo').value,exhaust:+p.querySelector('#t-exhaust').value};persist();closePanel();buildCar();};}

  function initScene(){
    if(!window.FM||!FM.canvas||!window.BABYLON)throw new Error('Babylon.js oder Canvas fehlt.');
    game.disposed=false;if(FM.currentEngine)FM.disposeCurrentEngine();
    game.engine=new BABYLON.Engine(FM.canvas,true,{preserveDrawingBuffer:true,stencil:true,antialias:true});
    const gfx=FM.GFX[FM.state.graphics]||{hwScale:1,shadows:true,shadowMap:1024};game.engine.setHardwareScalingLevel(gfx.hwScale||1);FM.currentEngine=game.engine;
    game.scene=new BABYLON.Scene(game.engine);game.scene.clearColor=new BABYLON.Color4(.36,.55,.78,1);game.scene.collisionsEnabled=false;
    game.scene.fogMode=BABYLON.Scene.FOGMODE_LINEAR;game.scene.fogColor=new BABYLON.Color3(.42,.58,.76);game.scene.fogStart=220;game.scene.fogEnd=520;
    try{game.scene.environmentTexture=BABYLON.CubeTexture.CreateFromPrefilteredData('https://assets.babylonjs.com/environments/environmentSpecular.env',game.scene);}catch(e){}
    game.camera=new BABYLON.FreeCamera('followCamera',v3(0,4.3,-11),game.scene);game.camera.minZ=.1;game.camera.maxZ=1200;game.camera.fov=.85;
    new BABYLON.HemisphericLight('ambient',v3(0,1,0),game.scene).intensity=.9;
    const sun=new BABYLON.DirectionalLight('sun',v3(-.5,-1,-.35),game.scene);sun.position=v3(35,70,-5);sun.intensity=1.2;
    game.shadow=new BABYLON.ShadowGenerator(gfx.shadowMap||1024,sun);game.shadow.useBlurExponentialShadowMap=true;game.shadow.blurKernel=18;
    if(BABYLON.GlowLayer){const glow=new BABYLON.GlowLayer('driftGlow',game.scene,{mainTextureFixedSize:512,blurKernelSize:24});glow.intensity=.45;}
    buildTrackCity();
    game.heading=0;game.speed=0;game.gear=1;game.automatic=true;game.cameraHeading=0;game.fuel=clamp(FM.state.fuel||50,0,50);
    game.lastTime=performance.now();buildCar();
    window.addEventListener('resize',resize);window.addEventListener('keydown',keyDown);window.addEventListener('keyup',keyUp);window.addEventListener('blur',clearKeys);
    const carHud=byId('car-hud');if(carHud)carHud.classList.remove('hidden');
  }
  function updateSteering(dt,left,right){
    const input=(left?1:0)-(right?1:0),factor=clamp(Math.abs(game.speed)/4,0,1);
    // Left is a negative yaw in Babylon's +Z-forward coordinate system.
    game.heading-=input*factor*1.25*dt;
    for(const wheel of game.carWheels||[])if(wheel.front)wheel.pivot.rotation.y=-input*.48;
  }
  function updateCamera(dt){
    if(!game.carRoot||!game.camera)return;
    let delta=((game.heading-game.cameraHeading+Math.PI*3)%(Math.PI*2))-Math.PI;
    game.cameraHeading+=delta*Math.min(1,dt*6);
    const radius=11,heightOffset=3.8;
    const desired=v3(game.carRoot.position.x-Math.sin(game.cameraHeading)*radius,game.carRoot.position.y+heightOffset,game.carRoot.position.z-Math.cos(game.cameraHeading)*radius);
    game.camera.position=BABYLON.Vector3.Lerp(game.camera.position,desired,Math.min(1,dt*8));
    game.camera.setTarget(v3(game.carRoot.position.x,game.carRoot.position.y+1.15,game.carRoot.position.z+Math.cos(game.heading)*2));
  }
  function frame(){
    if(!game.running||!game.scene)return;
    const now=performance.now(),dt=Math.min(.05,Math.max(0,(now-game.lastTime)/1000));game.lastTime=now;
    const k=game.keys,up=!!(k.w||k.arrowup),down=!!(k.s||k.arrowdown),left=!!(k.a||k.arrowleft),right=!!(k.d||k.arrowright),car=CARS[game.carId]||CARS.deno;
    const maxSpeed=car.speed/3.6*(1+(game.tuning.turbo||0)*.15);
    if(up){if(game.speed<-.3)game.speed=Math.min(0,game.speed+car.accel*2*dt);else game.speed+=car.accel*(1+(game.tuning.turbo||0)*.12)*dt;}
    if(down){if(game.speed>.4)game.speed=Math.max(0,game.speed-38*dt);else game.speed-=car.accel*.6*dt;}
    if(!up&&!down)game.speed*=Math.max(0,1-.48*dt);
    game.speed=clamp(game.speed,-maxSpeed*.32,maxSpeed);
    updateSteering(dt,left,right);
    if(game.carRoot){game.carRoot.position.x+=Math.sin(game.heading)*game.speed*dt;game.carRoot.position.z+=Math.cos(game.heading)*game.speed*dt;game.carRoot.rotation.y=game.heading;game.bodyRoot.position.y=.5+(game.tuning.height||0)*.012;}
    if(game.automatic){const kmh=Math.abs(game.speed)*3.6;if(kmh>game.gear*44&&game.gear<5)game.gear++;else if(game.gear>1&&kmh<(game.gear-1)*27)game.gear--;}
    game.rpm=clamp(850+Math.abs(game.speed)/(maxSpeed||1)*6100+(up?420:0),850,7200);
    game.fuel=Math.max(0,game.fuel-(Math.abs(game.speed)>1?.0005:.00004)*dt);if(FM.state)FM.state.fuel=game.fuel;
    updateCamera(dt);updateAudio(up?1:0,(left||right)&&Math.abs(game.speed)>8);checkFuelZone();updateHud();game.scene.render();
  }
  function checkFuelZone(){if(!game.fuelZone||!game.carRoot)return;const dx=game.carRoot.position.x-game.fuelZone.x,dz=game.carRoot.position.z-game.fuelZone.z;if(dx*dx+dz*dz<100&&!game.fuelPanel){game.fuelPanel=true;const p=showPanel('⛽ Tankstelle','<p>1 Liter = 1 Geld · max. 50 Liter</p><button id="fuel-10">+10 Liter</button><button id="fuel-full">Volltanken</button>');p.querySelector('#fuel-10').onclick=()=>refuel(10);p.querySelector('#fuel-full').onclick=()=>refuel(50-game.fuel);}if(dx*dx+dz*dz>144)game.fuelPanel=false;}
  function refuel(liters){const amount=Math.max(0,Math.min(liters,50-game.fuel,game.money));if(!amount){notify('Tank voll oder Geld reicht nicht.');return;}game.money-=amount;game.fuel+=amount;persist();updateHud();}
  function resize(){if(game.engine)game.engine.resize();}
  function clearKeys(){game.keys=Object.create(null);}
  function keyDown(e){const key=e.key.toLowerCase();game.keys[key]=true;if(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'].includes(key))startAudio();if(key===' ')e.preventDefault();if(key==='m')setMuted(!game.muted);if(key==='b')openDealer();if(key==='t')openTuning();if(key==='r'&&game.carRoot){game.carRoot.position.set(0,.5,0);game.heading=0;game.speed=0;}if(key==='g')game.automatic=true;if(key==='escape')closePanel();}
  function keyUp(e){delete game.keys[e.key.toLowerCase()];}
  function setMuted(muted){game.muted=muted;if(game.audio){try{game.audio.gain.gain.setTargetAtTime(muted?.0001:.025,game.audio.ctx.currentTime,.04);}catch(e){}}if(!muted)startAudio();updateHud();}
  function start(){
    if(!window.FM||!FM.state.user){notify('Bitte zuerst einloggen.');return;}if(game.running)return;
    try{syncFromFM();game.running=true;game.disposed=false;FM.showGame();FM.activeGame='car';initScene();createHud();if(!game.muted)startAudio();updateHud();notify('Auto-Welt gestartet · WASD fahren · M Ton an/aus');}
    catch(error){game.running=false;console.error('Auto-Welt konnte nicht gestartet werden:',error);if(FM.canvas)FM.canvas.classList.add('hidden');notify('Startfehler: '+error.message);}
  }
  function exit(){
    game.running=false;game.disposed=true;game.modelRequest++;clearKeys();closePanel();stopAudio();
    window.removeEventListener('resize',resize);window.removeEventListener('keydown',keyDown);window.removeEventListener('keyup',keyUp);window.removeEventListener('blur',clearKeys);
    if(game.engine){game.engine.stopRenderLoop(frame);game.engine.dispose();game.engine=null;}
    if(game.hud){game.hud.remove();game.hud=null;}const mute=byId('aw-mute-button');if(mute)mute.remove();
    game.scene=null;game.carRoot=null;game.bodyRoot=null;game.camera=null;game.cityRoot=null;
    if(window.FM){FM.currentEngine=null;FM.activeGame=null;FM.state.fuel=game.fuel;if(FM.save)FM.save();FM.showLobby();}
  }
  window.AutoWelt={start,exit,rebuildCar:()=>{if(game.scene)buildCar();},onModalClose:closePanel};
  const exitButton=byId('car-exit');if(exitButton)exitButton.addEventListener('click',exit);
})();
