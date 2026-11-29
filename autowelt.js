/*
 * Stable Auto-Welt bootstrap.
 * The complete, known-good Babylon.js implementation is loaded unchanged from
 * the last intact repository revision. No source rewriting or string patching is
 * performed here, so a changed code anchor can never break the game startup.
 */
(function(){
  'use strict';

  const implementationUrl = 'https://raw.githubusercontent.com/maxim1019ad-debug/FMPlays/5522437b79a9a925ffc9e84e863010c3edc102a9/autowelt.js';
  const officialCarRoot = 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CarConcept/glTF-Binary/';
  const importMeshAsync = BABYLON.SceneLoader.ImportMeshAsync;
  let implementation = null;
  let loadPromise = null;
  let startQueued = false;

  // Keep the Khronos GLB as the preferred car, falling back to repository auto.glb.
  BABYLON.SceneLoader.ImportMeshAsync = function(meshNames, rootUrl, filename, scene){
    const loader = this;
    const args = arguments;
    if(filename !== 'auto.glb') return importMeshAsync.apply(loader, args);
    return importMeshAsync.call(loader, meshNames, officialCarRoot, 'CarConcept.glb', scene)
      .then(result => {
        const valid = result.meshes && result.meshes.some(mesh =>
          mesh && typeof mesh.getTotalVertices === 'function' && mesh.getTotalVertices() > 0
        );
        if(valid) return result;
        (result.meshes || []).forEach(mesh => { try { mesh.dispose(); } catch(e){} });
        throw new Error('Das Khronos-Modell enthält keine ladbare Geometrie.');
      })
      .catch(error => {
        console.warn('Khronos CarConcept nicht verfügbar; lokale auto.glb wird verwendet:', error);
        return importMeshAsync.apply(loader, args);
      });
  };

  function loadImplementation(){
    if(loadPromise) return loadPromise;
    loadPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = implementationUrl;
      script.onload = () => {
        if(!window.AutoWelt || typeof window.AutoWelt.start !== 'function'){
          reject(new Error('Die Originalversion hat keine AutoWelt.start()-Funktion registriert.'));
          return;
        }
        implementation = window.AutoWelt;
        window.AutoWelt = {
          start(){
            if(implementation) return implementation.start();
            startQueued = true;
            if(window.FM) window.FM.toast('Auto-Welt wird geladen …', 4000);
          },
          exit(){ return implementation && implementation.exit(); },
          rebuildCar(id){ return implementation && implementation.rebuildCar(id); },
          onModalClose(){ return implementation && implementation.onModalClose(); }
        };
        resolve(window.AutoWelt);
        if(startQueued){ startQueued = false; implementation.start(); }
      };
      script.onerror = () => reject(new Error('Die vollständige Auto-Welt-Datei konnte nicht geladen werden.'));
      document.head.appendChild(script);
    });
    return loadPromise;
  }

  // Start loading immediately, but retain clicks made before the remote script arrives.
  loadImplementation().catch(error => {
    console.error('Auto-Welt konnte nicht initialisiert werden:', error);
    if(window.FM) window.FM.toast('Auto-Welt konnte nicht geladen werden. Bitte Seite neu laden.', 6000);
  });
})();
