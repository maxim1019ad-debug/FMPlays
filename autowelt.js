/*
 * Auto-Welt bootstrap with guarded startup and runtime patches.
 * The original complete game implementation is fetched from the intact revision;
 * if a patch anchor or syntax check fails, the unmodified game is loaded instead.
 */
(function(){
  'use strict';

  const sourceUrl = 'https://raw.githubusercontent.com/maxim1019ad-debug/FMPlays/5522437b79a9a925ffc9e84e863010c3edc102a9/autowelt.js';
  const officialCarRoot = 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CarConcept/glTF-Binary/';
  const originalImportMeshAsync = BABYLON.SceneLoader.ImportMeshAsync;
  let realAutoWelt = null;
  let startRequested = false;
  let resolveReady;
  let rejectReady;
  window.AutoWeltReady = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });

  // The button can be clicked even while the implementation is still loading.
  window.AutoWelt = {
    start(){
      if(realAutoWelt) return realAutoWelt.start();
      startRequested = true;
      if(window.FM) window.FM.toast('Auto-Welt wird geladen …', 5000);
    }
  };

  BABYLON.SceneLoader.ImportMeshAsync = function(meshNames, rootUrl, sceneFilename, scene){
    const args = arguments;
    const loaderThis = this;
    if(sceneFilename !== 'auto.glb') return originalImportMeshAsync.apply(loaderThis, args);

    return originalImportMeshAsync.call(loaderThis, meshNames, officialCarRoot, 'CarConcept.glb', scene)
      .then(result => {
        const valid = result.meshes && result.meshes.some(mesh =>
          mesh && typeof mesh.getTotalVertices === 'function' && mesh.getTotalVertices() > 0
        );
        if(valid) return result;
        (result.meshes || []).forEach(mesh => { try { mesh.dispose(); } catch(e){} });
        throw new Error('Das Khronos-Modell enthält keine ladbare Geometrie.');
      })
      .catch(error => {
        console.warn('Khronos CarConcept nicht erreichbar; verwende lokale auto.glb:', error);
        return originalImportMeshAsync.apply(loaderThis, args);
      });
  };

  function patchSource(source){
    function replace(before, after){
      if(!source.includes(before)) throw new Error('Patch-Anker fehlt: ' + before.slice(0, 60));
      source = source.replace(before, after);
    }

    replace('const targetLength = 4.4;', 'const targetLength = 6.2;');
    replace(
      "for(const hx of [-0.68, 0.68]){\n        const beam = BABYLON.MeshBuilder.CreateCylinder('beam', {\n          diameterTop: 0.22,\n          diameterBottom: 2.8,\n          height: 9.5,\n          tessellation: 14\n        }, scene);\n        beam.rotation.x = Math.PI / 2 + 0.04;\n        beam.position.set(hx, 0.32, 6.2);",
      "for(const hx of [-0.88, 0.88]){\n        const beam = BABYLON.MeshBuilder.CreateCylinder('beam', {\n          diameterTop: 0.28,\n          diameterBottom: 3.6,\n          height: 12.5,\n          tessellation: 16\n        }, scene);\n        beam.rotation.x = Math.PI / 2 + 0.04;\n        beam.position.set(hx, 0.38, 7.6);"
    );
    replace('osc1.frequency.value = 42;', 'osc1.frequency.value = 48;');
    replace('osc2.frequency.value = 43;', 'osc2.frequency.value = 49;');
    replace('osc3.frequency.value = 21;', 'osc3.frequency.value = 24;');
    replace('lp.frequency.value = 200;', 'lp.frequency.value = 260;');
    replace('  let engineAudio = null;\n', '  let engineAudio = null;\n  let previousAudioThrottle = 0;\n');
    replace(
      '    const targetGain = 0.055 + Math.max(0, throttle) * 0.12 + exhaustLevel * 0.02;\n    engineAudio.gain.gain.setTargetAtTime(targetGain, t, 0.08);',
      "    const targetGain = 0.11 + Math.max(0, throttle) * 0.24 + exhaustLevel * 0.035;\n    engineAudio.gain.gain.setTargetAtTime(targetGain, t, 0.08);\n    if(previousAudioThrottle > 0.35 && throttle <= 0.05){\n      const pop = audioCtx.createOscillator();\n      const filter = audioCtx.createBiquadFilter();\n      const popGain = audioCtx.createGain();\n      pop.type = 'triangle';\n      pop.frequency.setValueAtTime(92 + exhaustLevel * 28, t);\n      pop.frequency.exponentialRampToValueAtTime(42, t + 0.17);\n      filter.type = 'lowpass'; filter.frequency.value = 280;\n      popGain.gain.setValueAtTime(0.0001, t);\n      popGain.gain.exponentialRampToValueAtTime(0.12 + exhaustLevel * 0.04, t + 0.012);\n      popGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);\n      pop.connect(filter); filter.connect(popGain); popGain.connect(audioCtx.destination);\n      pop.start(t); pop.stop(t + 0.21);\n    }\n    previousAudioThrottle = throttle;"
    );
    replace(
      '  function onKeyDown(e){\n    const k = e.key.toLowerCase();',
      "  function onKeyDown(e){\n    if(audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});\n    const k = e.key.toLowerCase();"
    );
    replace('    buildCity();\n    buildCar(currentCarId);', '    buildCity();\n    loadOptionalCity(scene);\n    buildCar(currentCarId);');
    replace(
      '  function onResize(){ if(engine) engine.resize(); }',
      `  async function loadOptionalCity(targetScene){
    const backupMeshes = targetScene.meshes.slice();
    for(const filename of ['stadt.glb', 'city.glb', 'city.glb.glb']){
      let result;
      try { result = await BABYLON.SceneLoader.ImportMeshAsync('', './', filename, targetScene); }
      catch(error){ continue; }
      if(targetScene !== scene || !targetScene) return;
      const meshes = (result.meshes || []).filter(m => m && typeof m.getTotalVertices === 'function' && m.getTotalVertices() > 0);
      if(!meshes.length){ (result.meshes || []).forEach(m => { try { m.dispose(); } catch(e){} }); continue; }
      const wrapper = new BABYLON.TransformNode('cityGlbRoot', targetScene);
      [...(result.transformNodes || []), ...(result.meshes || [])].forEach(node => { if(node && !node.parent) node.parent = wrapper; });
      targetScene.collisionsEnabled = true;
      meshes.forEach(mesh => { mesh.checkCollisions = true; mesh.receiveShadows = true; });
      const boundsOf = () => {
        const min = new BABYLON.Vector3(Infinity, Infinity, Infinity), max = new BABYLON.Vector3(-Infinity, -Infinity, -Infinity);
        meshes.forEach(mesh => { mesh.computeWorldMatrix(true); mesh.refreshBoundingInfo(true); const box = mesh.getBoundingInfo().boundingBox; min.minimizeInPlace(box.minimumWorld); max.maximizeInPlace(box.maximumWorld); });
        return { min, max };
      };
      let bounds = boundsOf();
      const span = Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z);
      if(span > 0.001){ wrapper.scaling.setAll(400 / span); wrapper.computeWorldMatrix(true); bounds = boundsOf(); }
      wrapper.position.x -= (bounds.min.x + bounds.max.x) * 0.5;
      wrapper.position.z -= (bounds.min.z + bounds.max.z) * 0.5;
      wrapper.position.y -= bounds.min.y;
      wrapper.computeWorldMatrix(true);
      backupMeshes.forEach(mesh => { if(mesh && !mesh.isDisposed()) mesh.setEnabled(false); });
      buildings = []; circleObstacles = [];
      console.info(filename + ' geladen; Stadt-Kollisionen aktiviert.');
      return;
    }
    console.info('Keine Stadt-GLB gefunden; die prozedurale Backup-Stadt bleibt aktiv.');
  }
\n  function onResize(){ if(engine) engine.resize(); }`
    );
    return source;
  }

  function install(source){
    // Compile-only validation catches syntax errors before they can break page startup.
    new Function(source);
    const script = document.createElement('script');
    script.textContent = source + '\n//# sourceURL=FMPlays-autowelt.js';
    document.head.appendChild(script);
    script.remove();
    if(!window.AutoWelt || typeof window.AutoWelt.start !== 'function'){
      throw new Error('Die Auto-Welt-Implementierung hat keine start()-Funktion registriert.');
    }
    realAutoWelt = window.AutoWelt;
    if(startRequested) realAutoWelt.start();
    resolveReady(realAutoWelt);
  }

  function loadUnpatched(){
    console.warn('Auto-Welt-Patches übersprungen; lade Originalversion.');
    const script = document.createElement('script');
    script.src = sourceUrl;
    script.onload = () => {
      if(window.AutoWelt && typeof window.AutoWelt.start === 'function'){
        realAutoWelt = window.AutoWelt;
        if(startRequested) realAutoWelt.start();
        resolveReady(realAutoWelt);
      } else rejectReady(new Error('Originalversion registrierte keine start()-Funktion.'));
    };
    script.onerror = () => rejectReady(new Error('Originalversion der Auto-Welt konnte nicht geladen werden.'));
    document.head.appendChild(script);
  }

  fetch(sourceUrl)
    .then(response => { if(!response.ok) throw new Error('HTTP ' + response.status); return response.text(); })
    .then(patchSource)
    .then(install)
    .catch(error => { console.error('Auto-Welt-Patch fehlgeschlagen:', error); loadUnpatched(); });
})();
