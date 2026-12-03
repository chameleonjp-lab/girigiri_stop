// One looping noise buffer, generated on the first user gesture.
export class Wind {
  private ctx?:AudioContext;
  private gain?:GainNode;
  enabled=true;
  unlock() {
    if(!this.enabled) return;
    try {
      if(!this.ctx) {
        const c=this.ctx=new AudioContext();
        const buf=c.createBuffer(1,c.sampleRate*1.2,c.sampleRate);
        const data=buf.getChannelData(0);
        let previous=0;
        for(let i=0;i<data.length;i++) { previous=(previous+.16*(Math.random()*2-1))/1.12;data[i]=previous; }
        const node=c.createBufferSource();node.buffer=buf;node.loop=true;
        this.gain=c.createGain();this.gain.gain.value=0;
        node.connect(this.gain).connect(c.destination);node.start();
      }
      void this.ctx.resume().catch(()=>{});
    } catch { /* Sound is optional. */ }
  }
  level(value:number) {
    if(this.ctx && this.gain) this.gain.gain.setTargetAtTime(this.enabled?value:0,this.ctx.currentTime,.026);
  }
  silence() {
    if(!this.ctx||!this.gain) return;
    this.gain.gain.cancelScheduledValues(this.ctx.currentTime);
    this.gain.gain.value=0;
  }
  pause() { this.silence(); if(this.ctx) void this.ctx.suspend().catch(()=>{}); }
}
