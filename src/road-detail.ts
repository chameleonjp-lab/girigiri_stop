import * as T from 'three';
import grainUrl from './paint-grain.png?url';

// The camera can select the two surveyed road meshes alone once its entire
// footprint is inside their 1.4 metre square. They still share all materials.
export const closeRoadLayer = 1;
export const apronHalfWidth = .69;

// The existing 0.5 m survey tile supplies the colour and roughness. One repeat
// of this neutral relief sample covers 8 mm on that tile.
export async function prepareRoadDetail(street: T.Object3D, gap: {value:number}) {
  const grain = await new T.TextureLoader().loadAsync(grainUrl);
  grain.wrapS = grain.wrapT = T.RepeatWrapping;
  let roadMaterial: T.MeshStandardMaterial | undefined;
  street.traverse(node => {
    if (!(node instanceof T.Mesh)) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      if (material.name === 'PBR road / close') roadMaterial = material;
      if (material.name === 'PBR road / close' || material.name === 'PBR road / apron')
        node.layers.enable(closeRoadLayer);
    }
  });
  if (!roadMaterial?.map) throw Error('白線の接写用路面がありません');
  roadMaterial.onBeforeCompile = shader => {
    shader.uniforms.paintGrain = { value: grain };
    shader.uniforms.foreheadGap = gap;
    shader.vertexShader = 'varying vec2 surveyPoint;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nsurveyPoint = (modelMatrix * vec4(transformed, 1.0)).xz;'
    );
    shader.fragmentShader = 'uniform sampler2D paintGrain;\nuniform float foreheadGap;\nvarying vec2 surveyPoint;\n' + shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
       // The same paint is present at every height. Grains smaller than a pixel
       // average away in the mipmaps and resolve as the lens approaches.
       float relief = texture2D(paintGrain, vMapUv * 62.5).r - 0.5;
       float fine = texture2D(paintGrain, vMapUv * 210.0 + vec2(.31,.68)).r - 0.5;
       vec2 pigment = mat2(.8,.6,-.6,.8) * surveyPoint;
       float coarse = texture2D(paintGrain, pigment / .00068 + vec2(.23,.47)).r - .5;
       float finePores = texture2D(paintGrain, surveyPoint / .00019 + vec2(.69,.18)).r - .5;
       float pores = coarse * .86 + finePores * .62;
       float cover = 1.0 - smoothstep(0.0, 0.12, length(surveyPoint));
       float shadow = cover * (1.0 - smoothstep(0.0, 0.20, foreheadGap));
       diffuseColor.rgb *= (1.0 + (relief + .48 * fine) * 1.35 + pores) * (1.0 - .70 * shadow);`
    );
  };
  // Sample unpainted asphalt from the survey photo for the vertical cut under
  // the ruler. Mirrored repeats preserve grain size across the 400 × 250 m face.
  const source=roadMaterial.map.image;
  const patch=document.createElement('canvas');
  patch.width=patch.height=256;
  patch.getContext('2d')!.drawImage(source,source.width*.05,source.height*.27,
    source.width*.32,source.height*.32,0,0,256,256);
  const section=new T.CanvasTexture(patch);
  section.colorSpace=T.SRGBColorSpace;
  section.wrapS=section.wrapT=T.MirroredRepeatWrapping;
  section.repeat.set(400/.16,250/.16);
  return section;
}
