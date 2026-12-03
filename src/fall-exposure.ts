import * as T from 'three';

// Composite colour samples as they would appear on screen, just like the
// reference film. A single linear target is reused for all shutter positions.
export class FallExposure {
  private readonly target: T.WebGLRenderTarget;
  private readonly scene = new T.Scene();
  private readonly camera = new T.OrthographicCamera(-1,1,1,-1,0,1);
  private readonly material: T.MeshBasicMaterial;
  private readonly size = new T.Vector2();

  constructor(gl: T.WebGLRenderer) {
    const hdr = gl.extensions.has('EXT_color_buffer_float') || gl.extensions.has('EXT_color_buffer_half_float');
    this.target = new T.WebGLRenderTarget(1,1,{type: hdr ? T.HalfFloatType : T.UnsignedByteType,
      minFilter:T.NearestFilter,magFilter:T.NearestFilter});
    this.material = new T.MeshBasicMaterial({map:this.target.texture,transparent:true,
      depthTest:false,depthWrite:false,blending:T.NormalBlending});
    this.scene.add(new T.Mesh(new T.PlaneGeometry(2,2),this.material));
  }

  render(gl: T.WebGLRenderer, count: number, draw: (fraction:number)=>void) {
    gl.getDrawingBufferSize(this.size);
    this.target.setSize(this.size.x,this.size.y);
    const autoClear=gl.autoClear;
    try {
      for(let i=0;i<count;i++) {
        gl.autoClear=true;
        gl.setRenderTarget(this.target);
        draw((i+.5)/count);
        gl.setRenderTarget(null);
        gl.autoClear=false;
        this.material.opacity=1/(i+1);
        gl.render(this.scene,this.camera);
      }
    } finally {
      gl.setRenderTarget(null);
      gl.autoClear=autoClear;
    }
  }
}
