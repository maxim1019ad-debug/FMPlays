/*
 * FMPlays Auto-Welt bootstrap.
 * The original game implementation is kept at the pinned revision below; this
 * loader redirects its auto.glb request to Khronos' official binary CarConcept
 * asset, then lets the original code fall back to the repository copy if needed.
 */
(function(){
  'use strict';

  const originalImportMeshAsync = BABYLON.SceneLoader.ImportMeshAsync;
  const officialCarRoot = 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CarConcept/glTF-Binary/';

  BABYLON.SceneLoader.ImportMeshAsync = function(meshNames, rootUrl, sceneFilename, scene){
    const args = arguments;
    const loaderThis = this;
    if(sceneFilename !== 'auto.glb'){
      return originalImportMeshAsync.apply(loaderThis, args);
    }

    return originalImportMeshAsync.call(loaderThis, meshNames, officialCarRoot, 'CarConcept.glb', scene)
      .then(result => {
        const hasGeometry = result.meshes && result.meshes.some(mesh =>
          mesh && typeof mesh.getTotalVertices === 'function' && mesh.getTotalVertices() > 0
        );
        if(hasGeometry) return result;
        (result.meshes || []).forEach(mesh => { try { mesh.dispose(); } catch(e){} });
        throw new Error('Das offizielle Khronos-Auto enthält keine ladbare Geometrie.');
      })
      .catch(remoteError => {
        console.warn('Khronos CarConcept nicht erreichbar; versuche lokale auto.glb:', remoteError);
        return originalImportMeshAsync.apply(loaderThis, args);
      });
  };

  const script = document.createElement('script');
  script.src = 'https://raw.githubusercontent.com/maxim1019ad-debug/FMPlays/5522437b79a9a925ffc9e84e863010c3edc102a9/autowelt.js';
  script.onerror = () => console.error('Die Auto-Welt-Spielimplementierung konnte nicht geladen werden.');
  document.head.appendChild(script);
})();
