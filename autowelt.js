/*
 * Auto-Welt fixes layered over the last intact game implementation.
 * This keeps the original game script intact while enlarging the Khronos car,
 * improving engine audio and optionally replacing the procedural city with a
 * repository-root city GLB (stadt.glb, city.glb, or city.glb.glb).
 */
(function(){
  'use strict';

  const sourceUrl = 'https://raw.githubusercontent.com/maxim1019ad-debug/FMPlays/5522437b79a9a925ffc9e84e863010c3edc102a9/autowelt.js';
  const officialCarRoot = 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CarConcept/glTF-Binary/';
  const originalImportMeshAsync = BABYLON.SceneLoader.ImportMeshAsync;

  // Use Khronos' official concept car first; retain the local model as fallback.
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
    const replace = (before, after) => {
      if(!source.includes(before)) throw new Error('Patch-Anker fehlt: ' + before.slice(0, 70));
      source = source.replace(before, after);
    };

    // Increase the model's normalized body length from 4.4m to 6.2m.
    replace('const targetLength = 4.4;', 'const targetLength = 6.2;');

    // Move and widen the GLB headlight beams to match the enlarged car.
    replace(
      "for(const hx of [-0.68, 0.68]){\n        const beam = BABYLON.MeshBuilder.CreateCylinder('beam', {\n          diameterTop: 0.22,\n          diameterBottom: 2.8,\n          height: 9.5,\n          tessellation: 14\n        }, scene);\n        beam.rotation.x = Math.PI / 2 + 0.04;\n        beam.position.set(hx, 0.32, 6.2);",
      "for(const hx of [-0.88, 0.88]){\n        const beam = BABYLON.MeshBuilder.CreateCylinder('beam', {\n          diameterTop: 0.28,\n          diameterBottom: 3.6,\n          height: 12.5,\n          tessellation: 16\n        }, scene);\n        beam.rotation.x = Math.PI / 2 + 0.04;\n        beam.position.set(hx, 0.38, 7.6);"
    );

    // Make the straight-six-like layered oscillator audible, especially on throttle.
    replace("osc1.frequency.value = 42;", "osc1.frequency.value = 48;");
    replace("osc2.frequency.value = 43;", "osc2.frequency.value = 49;");
    replace("osc3.frequency.value = 21;", "osc3.frequency.value = 24;");
    replace("lp.frequency.value = 200;", "lp.frequency.value = 260;");
    replace(
      '  let engineAudio = null;\n',
      '  let engineAudio = null;\n  let previousAudioThrottle = 0;\n'
    );
    replace(
      '    const targetGain = 0.055 + Math.max(0, throttle) * 0.12 + exhaustLevel * 0.02;\n    engineAudio.gain.gain.setTargetAtTime(targetGain, t, 0.08);',
      "    const targetGain = 0.11 + Math.max(0, throttle) * 0.24 + exhaustLevel * 0.035;\n    engineAudio.gain.gain.setTargetAtTime(targetGain, t, 0.08);\n    if(previousAudioThrottle > 0.35 && throttle <= 0.05){\n      const pop = audioCtx.createOscillator();\n      const popFilter = audioCtx.createBiquadFilter();\n      const popGain = audioCtx.createGain();\n      pop.type = 'triangle';\n      pop.frequency.setValueAtTime(92 + exhaustLevel * 28, t);\n      pop.frequency.exponentialRampToValueAtTime(42, t + 0.17);\n      popFilter.type = 'lowpass'; popFilter.frequency.value = 280;\n      popGain.gain.setValueAtTime(0.0001, t);\n      popGain.gain.exponentialRampToValueAtTime(0.12 + exhaustLevel * 0.04, t + 0.012);\n      popGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);\n      pop.connect(popFilter); popFilter.connect(popGain); popGain.connect(audioCtx.destination);\n      pop.start(t); pop.stop(t + 0.21);\n    }\n    previousAudioThrottle = throttle;"
    );

    // Resume suspended audio on the first keyboard interaction (W/A/S/D etc.).
    replace(
      '  function onKeyDown(e){\n    const k = e.key.toLowerCase();',
      "  function onKeyDown(e){\n    if(audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});\n    const k = e.key.toLowerCase();"
    );

    // Keep a reference to the original procedural meshes; hide them only after
    // a valid GLB city has loaded. Missing/invalid city files leave the backup.
    replace(
      '    buildCity();\n    buildCar(currentCarId);',
      '    buildCity();\n    loadOptionalCity(scene);\n    buildCar(currentCarId);'
    );
    replace(
      '  function onResize(){ if(engine) engine.resize(); }',
      `  async function loadOptionalCity(targetScene){
    const backupMeshes = targetScene.meshes.slice();
    const candidates = ['stadt.glb', 'city.glb', 'city.glb.glb'];
    let result = null;
    let loadedName = '';
    for(const filename of candidates){
      try {
        result = await BABYLON.SceneLoader.ImportMeshAsync('', './', filename, targetScene);
        loadedName = filename;
        break;
      } catch(error){
        console.info(filename + ' nicht gefunden/ladebar; prüfe nächste Stadtdatei.');
      }
    }
    if(!result || targetScene !== scene || !targetScene) return;

    const meshes = (result.meshes || []).filter(m => m && typeof m.getTotalVertices === 'function' && m.getTotalVertices() > 0);
    if(!meshes.length){
      (result.meshes || []).forEach(m => { try { m.dispose(); } catch(e){} });
      console.warn(loadedName + ' enthält keine Mesh-Geometrie; prozedurale Stadt bleibt aktiv.');
      return;
    }

    const wrapper = new BABYLON.TransformNode('cityGlbRoot', targetScene);
    const roots = [...(result.transformNodes || []), ...(result.meshes || [])];
    roots.forEach(node => { if(node && !node.parent) node.parent = wrapper; });
    targetScene.collisionsEnabled = true;
    meshes.forEach(mesh => { mesh.checkCollisions = true; mesh.receiveShadows = true; });

    const measure = () => {
      const min = new BABYLON.Vector3(Infinity, Infinity, Infinity);
      const max = new BABYLON.Vector3(-Infinity, -Infinity, -Infinity);
      meshes.forEach(mesh => {
        mesh.computeWorldMatrix(true);
        mesh.refreshBoundingInfo(true);
        const box = mesh.getBoundingInfo().boundingBox;
        min.minimizeInPlace(box.minimumWorld);
        max.maximizeInPlace(box.maximumWorld);
      });
      return { min, max };
    };
    let bounds = measure();
    const horizontalSpan = Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z);
    if(horizontalSpan > 0.001){
      wrapper.scaling.setAll(400 / horizontalSpan);
      wrapper.computeWorldMatrix(true);
      bounds = measure();
    }
    wrapper.position.x -= (bounds.min.x + bounds.max.x) * 0.5;
    wrapper.position.z -= (bounds.min.z + bounds.max.z) * 0.5;
    wrapper.position.y -= bounds.min.y;
    wrapper.computeWorldMatrix(true);

    backupMeshes.forEach(mesh => {
      if(mesh && !mesh.isDisposed() && mesh !== wrapper) mesh.setEnabled(false);
    });
    buildings = [];
    circleObstacles = [];
    console.info(loadedName + ' geladen; Stadt-Meshes haben Kollisionen aktiviert.');
  }
\n  function onResize(){ if(engine) engine.resize(); }`
    );

    return source;
  }

  fetch(sourceUrl)
    .then(response => { if(!response.ok) throw new Error('HTTP ' + response.status); return response.text(); })
    .then(patchSource)
    .then(source => {
      const implementation = document.createElement('script');
      implementation.textContent = source + '\n//# sourceURL=FMPlays-autowelt.js';
      document.head.appendChild(implementation);
      implementation.remove();
    })
    .catch(error => console.error('Auto-Welt konnte nicht initialisiert werden:', error));
})();
