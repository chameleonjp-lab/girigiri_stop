import * as T from 'three';

// The original sleeve is bent at the elbow. Keep its cuff and hand together,
// and turn the upper sleeve back towards a shoulder fixed beside the pillow.
export class WakeSleeve {
  readonly mesh: T.Mesh;
  private readonly rest: T.BufferAttribute;
  private readonly bend: Float32Array;
  private readonly cuff = new T.Vector3(-.197,.105,-.038);
  private readonly elbow = new T.Vector3(-.143,.146,.151);
  private readonly shoulder = new T.Vector3(-.11,.302,.05);
  private readonly pillowShoulder = new T.Vector3(-.17,-.18,.075);
  private readonly restAxis = this.shoulder.clone().sub(this.elbow);
  private readonly pivot = new T.Vector3();
  private readonly axis = new T.Vector3();
  private readonly turn = new T.Quaternion();
  private readonly v = new T.Vector3();
  private readonly upper = new T.Vector3();

  constructor(sleeve: T.Object3D, arm: T.Group) {
    arm.updateWorldMatrix(true,true);
    const source=sleeve.getObjectByProperty('isMesh',true) as T.Mesh;
    const transform=arm.matrixWorld.clone().invert().multiply(source.matrixWorld);
    const geometry = new T.BufferGeometry();
    this.rest = new T.Float32BufferAttribute(new Float32Array(source.geometry.attributes.position.count*3),3);
    this.bend = new Float32Array(this.rest.count);
    for (let i=0;i<this.rest.count;i++) {
      source.getVertexPosition(i,this.v).applyMatrix4(transform);
      this.rest.setXYZ(i,this.v.x,this.v.y,this.v.z);
      // Along the forearm Z rises from the cuff to the elbow. On the upper
      // segment Y rises towards the shoulder. Blend around their common seam.
      const upper=T.MathUtils.smoothstep(this.v.y,.126,.185);
      this.bend[i]=upper*T.MathUtils.smoothstep(this.v.distanceTo(this.cuff),.11,.18);
    }
    geometry.setIndex(source.geometry.index);
    geometry.setAttribute('uv',source.geometry.attributes.uv);
    geometry.setAttribute('position',this.rest.clone().setUsage(T.DynamicDrawUsage));
    this.mesh=new T.Mesh(geometry,source.material);
    this.mesh.frustumCulled=false;
  }

  pose(arm: T.Group) {
    // Work in sleeve coordinates. The wrist anchor already follows the hand.
    this.pivot.copy(this.pillowShoulder).sub(arm.position).applyQuaternion(this.turn.copy(arm.quaternion).invert());
    this.axis.copy(this.pivot).sub(this.elbow);
    const stretch=this.axis.length()/this.restAxis.length();
    this.turn.setFromUnitVectors(this.v.copy(this.restAxis).normalize(),this.axis.normalize());
    const pos=this.mesh.geometry.getAttribute('position') as T.BufferAttribute;
    for(let i=0;i<this.rest.count;i++) {
      this.v.fromBufferAttribute(this.rest,i);
      this.upper.copy(this.v).sub(this.elbow).applyQuaternion(this.turn);
      // Lengthen the sleeve along the upper arm while retaining its thickness.
      this.upper.addScaledVector(this.axis,this.upper.dot(this.axis)*(stretch-1)).add(this.elbow);
      this.v.lerp(this.upper,this.bend[i]);
      pos.setXYZ(i,this.v.x,this.v.y,this.v.z);
    }
    pos.needsUpdate=true;
    this.mesh.geometry.computeVertexNormals();
    this.mesh.position.copy(arm.position);
    this.mesh.quaternion.copy(arm.quaternion);
  }
}
