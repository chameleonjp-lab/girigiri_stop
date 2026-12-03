import * as T from 'three';

const upperLength = .312, foreLength = .296;
const shoulder = new T.Vector3(-.17, -.16, .058);
const start = new T.Vector3(-.024, -.071, -.057);
const end = new T.Vector3(.04, .079, -.45);
const pole = new T.Vector3(-.75, -.85, -.18);
const elbowRadius = .068;
const rings = 48, sides = 32;
// Turn the fabric back inside at the wrist. Even from the pillow the cuff has
// thickness, and the opening follows the wrist when the hand tilts.
const cuffRings = [
  { along: .0018, scale: .98 },
  { along: .0018, scale: .85 },
  { along: -.006, scale: .79 }
];
const lastRing = rings + cuffRings.length;

function basis(across: T.Vector3, forward: T.Vector3) {
  const normal = new T.Vector3().crossVectors(across, forward).normalize();
  const right = new T.Vector3().crossVectors(forward, normal);
  return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(right, forward, normal));
}

export class WakeSleeve {
  readonly mesh: T.Mesh;
  readonly elbow = new T.Vector3();
  readonly wrist = new T.Vector3();
  private readonly handBasis: T.Quaternion;
  private readonly handAnchor: T.Vector3;
  private readonly upper = new T.Vector3();
  private readonly fore = new T.Vector3();
  private readonly axis = new T.Vector3();
  private readonly bend = new T.Vector3();
  private readonly center = new T.Vector3();
  private readonly tangent = new T.Vector3();
  private readonly across = new T.Vector3();
  private readonly normal = new T.Vector3();
  private readonly positions = new T.Float32BufferAttribute((lastRing+1)*(sides+1)*3, 3).setUsage(T.DynamicDrawUsage);

  constructor(sleeve: T.Object3D, arm: T.Group, hand: T.Group) {
    const joint = (name: string) =>
      arm.worldToLocal(hand.getObjectByName(name)!.getWorldPosition(new T.Vector3()));
    this.handAnchor = joint('wrist');
    this.handBasis = basis(joint('index_MCP').sub(joint('little_MCP')),
      joint('middle_MCP').sub(this.handAnchor).normalize()).invert();

    const source = sleeve.getObjectByProperty('isMesh',true) as T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>;
    const map = source.material.map!;
    const uv: number[] = [], faces: number[] = [];
    for (let i=0;i<=lastRing;i++) {
      for (let j=0;j<=sides;j++) {
        uv.push((j/sides - map.offset.x)/map.repeat.x, (2*i/rings - map.offset.y)/map.repeat.y);
        if (i===lastRing || j===sides) continue;
        const a = i*(sides+1)+j, b = a+sides+1;
        faces.push(a, a+1, b, a+1, b+1, b);
      }
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', this.positions);
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uv,2));
    geometry.setIndex(faces);
    this.mesh = new T.Mesh(geometry, source.material);
    this.mesh.frustumCulled = false;
  }

  pose(arm: T.Group, progress: number) {
    const t = T.MathUtils.smootherstep(progress,0,1);
    this.wrist.lerpVectors(start,end,t);
    this.axis.subVectors(this.wrist,shoulder);
    const span = this.axis.length();
    this.axis.divideScalar(span);
    this.bend.copy(pole).addScaledVector(this.axis,-pole.dot(this.axis)).normalize();
    const along = (upperLength**2 - foreLength**2 + span**2)/(2*span);
    this.elbow.copy(shoulder).addScaledVector(this.axis,along)
      .addScaledVector(this.bend,Math.sqrt(Math.max(0,upperLength**2-along**2)));
    this.upper.subVectors(this.elbow,shoulder).normalize();
    this.fore.subVectors(this.wrist,this.elbow).normalize();

    // Keep the hand in line with the forearm, with the thumb on the inside.
    this.across.set(1,0,0);
    // Slight wrist extension presents the back of the open hand to the pillow.
    this.tangent.copy(this.fore).lerp(this.center.set(.10,.96,-.27),.29+.32*t).normalize();
    arm.quaternion.copy(basis(this.across,this.tangent)).multiply(this.handBasis);
    arm.position.copy(this.handAnchor).applyQuaternion(arm.quaternion).negate().add(this.wrist);

    const total = upperLength + foreLength;
    for (let i=0;i<=lastRing;i++) {
      const u = Math.min(i,rings)/rings, s = total*u;
      const corner = T.MathUtils.clamp((s-upperLength+elbowRadius)/(2*elbowRadius),0,1);
      if (s < upperLength-elbowRadius) this.center.copy(shoulder).addScaledVector(this.upper,s);
      else if (s > upperLength+elbowRadius) this.center.copy(this.wrist).addScaledVector(this.fore,s-total);
      else this.center.copy(this.elbow).addScaledVector(this.upper,-elbowRadius*(1-corner)**2)
        .addScaledVector(this.fore,elbowRadius*corner**2);
      this.tangent.lerpVectors(this.upper,this.fore,corner).normalize();
      const lip = cuffRings[i-rings-1];
      if (lip) this.center.addScaledVector(this.tangent,lip.along);
      this.normal.set(1,0,0).cross(this.tangent).normalize().negate();
      this.across.crossVectors(this.normal,this.tangent).normalize();
      // Rounded upper arm, fuller forearm near the elbow, fitted ribbed cuff.
      const radius = .064-.037*u + .012*Math.exp(-Math.pow((u-.65)/.16,2))
        + .002*Math.cos(14*Math.PI*u)*Math.exp(-Math.pow((u-.50)/.14,2))
        + (u>.90 ? .0012*Math.cos(120*u) : 0);
      for (let j=0;j<=sides;j++) {
        const angle = j/sides*2*Math.PI;
        const cuffRadius = radius*(lip?.scale ?? 1);
        const x = cuffRadius*Math.cos(angle);
        const y = cuffRadius*(.91-.21*u)*Math.sin(angle);
        this.positions.setXYZ(i*(sides+1)+j,
          this.center.x+x*this.across.x+y*this.normal.x,
          this.center.y+x*this.across.y+y*this.normal.y,
          this.center.z+x*this.across.z+y*this.normal.z);
      }
    }
    this.positions.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
    const normals = this.mesh.geometry.getAttribute('normal');
    for (let i=0;i<=lastRing;i++) {
      const a = i*(sides+1), b = a+sides;
      this.normal.fromBufferAttribute(normals,a).add(this.across.fromBufferAttribute(normals,b)).normalize();
      normals.setXYZ(a,this.normal.x,this.normal.y,this.normal.z);
      normals.setXYZ(b,this.normal.x,this.normal.y,this.normal.z);
    }
  }
}
