import * as T from 'three';
import grainUrl from './paint-grain.png?url';

// The existing 0.5 m survey tile supplies the colour and roughness. One repeat
// of this neutral relief sample covers 8 mm on that tile.
export async function prepareRoadDetail(street: T.Object3D) {
  const grain = await new T.TextureLoader().loadAsync(grainUrl);
  grain.wrapS = grain.wrapT = T.RepeatWrapping;
  const tile = street.getObjectByName('Road__finish_macro');
  let found = false;
  (tile ?? street).traverse(node => {
    if (!(node instanceof T.Mesh)) return;
    const material = node.material;
    if (!(material instanceof T.MeshStandardMaterial) || material.name !== 'PBR road / close') return;
    found = true;
    material.onBeforeCompile = shader => {
      shader.uniforms.paintGrain = { value: grain };
      shader.fragmentShader = 'uniform sampler2D paintGrain;\n' + shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         float relief = texture2D(paintGrain, vMapUv * 62.5).r - 0.5;
         float closeView = 1.0 - smoothstep(0.035, 0.16, cameraPosition.y);
         diffuseColor.rgb *= 1.0 + relief * closeView * 1.15;`
      );
    };
  });
  if (!found) throw Error('白線の接写用路面がありません');
}
