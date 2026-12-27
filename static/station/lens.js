// What happens to the picture between the scene and the screen: contact shade, bloom, a soft shoulder, a little sharpening.
import * as THREE from './vendor/three.js';
import { pass, raw, shared, glsl, GLN } from './kit.js';
import { RX, sight } from './main.js';

const target = (o = {}) =>
  new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
    minFilter: THREE.LinearFilter,
    ...o,
  });
// Where a point was on screen in the frame before, and how far away. Only one thing here moves fast enough to need more than
// the camera's own movement: the train. A point inside the space over the rails is taken back by the train's last step.
const WAS = `uniform mat4 cw;uniform vec4 mv;
  vec3 was(vec3 p){if(mv.w>.5){vec3 w=(cw*vec4(p,1.)).xyz;if(abs(w.x-(${RX.toFixed(2)}))<1.62&&w.y>1.27&&w.y<5.9&&w.z>-44.)p-=mv.xyz;}vec4 q=pv*vec4(p,1.);return vec3(q.xy/q.w*.5+.5,p.z);}`;
export class Lens {
  constructor(renderer, ql) {
    this.r = renderer;
    this.ql = ql;
    const depth = new THREE.DepthTexture(4, 4, GLN.UINT_24_8);
    depth.format = GLN.DEPTH_STENCIL;
    this.main = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      samples: ql.msaa,
      stencilBuffer: true,
      // nothing reads it afterwards, and on Windows resolving it goes through the main processor
      resolveStencilBuffer: false,
      depthTexture: depth,
      minFilter: THREE.LinearFilter,
    });
    this.k = 0;
    const U = (this.u = {
      z: { value: depth },
      ip: { value: new THREE.Matrix4() },
      pr: { value: new THREE.Matrix4() },
      px: { value: new THREE.Vector4() },
      h: { value: null },
      k: { value: 0 },
      c: { value: this.main.texture },
      b: { value: null },
      a: { value: null },
      pv: { value: new THREE.Matrix4() },
      cw: { value: new THREE.Matrix4() },
      mv: { value: new THREE.Vector4() },
    });
    this.last = new THREE.Matrix4();
    this.solid = new THREE.MeshBasicMaterial({ colorWrite: false, fog: false });
    if (ql.ao) {
      // the history keeps the shade in r and the distance it was measured at in g
      this.ao = [0, 1].map(() => target({ format: THREE.RGFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
      this.aoFull = target({ format: THREE.RedFormat, type: THREE.UnsignedByteType });
      shared.uAO.value = this.aoFull.texture;
      const POS = `uniform highp sampler2D z;uniform mat4 ip,pv;uniform vec4 px;
        // The middle of a half-size pixel is the corner where four full ones meet, and which of them it gets there is chance:
        // so one is picked, and the point is worked out for the place that one really has. Slanted walls got ribs otherwise.
        vec3 at(vec2 u){vec2 s=vec2(textureSize(z,0));ivec2 i=ivec2(clamp(u*s+.25,vec2(0.),s-1.));float d=texelFetch(z,i,0).r;vec4 p=ip*vec4(vec3((vec2(i)+.5)/s,d)*2.-1.,1.);return p.xyz/p.w;}
        ${WAS}`;
      // Ground-truth ambient occlusion: for a few directions, how high the horizon rises on either side. The view stands
      // still, so a few directions a frame add up to many within a tenth of a second.
      this.mAO = raw(
        `precision highp float;${POS}uniform sampler2D h;uniform float k;uniform mat4 pr;in vec2 u;out vec4 o;
        float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
        void main(){
          vec3 p=at(u);if(p.z<-140.){o=vec4(1.,-p.z,0.,1.);return;}
          vec2 e=px.zw;
          vec3 l=at(u-vec2(e.x,0.)),r=at(u+vec2(e.x,0.)),d=at(u-vec2(0.,e.y)),t=at(u+vec2(0.,e.y));
          vec3 dx=abs(l.z-p.z)<abs(r.z-p.z)?p-l:r-p,dy=abs(d.z-p.z)<abs(t.z-p.z)?p-d:t-p,n=normalize(cross(dx,dy)),v=normalize(-p);
          float R=1.05,rad=min(R*pr[1][1]*.5/-p.z,.16),n1=fract(ign(gl_FragCoord.xy)+k*.61803399),n2=fract(ign(gl_FragCoord.yx+37.)+k*.75487767),s=0.;
          float asp=px.w/px.z;
          for(int i=0;i<2;i++){
            float a=(float(i)+n1)*1.5707963;vec2 dr=vec2(cos(a),sin(a));vec3 D=vec3(dr,0.),O=D-dot(D,v)*v,A=normalize(cross(D,v)),pn=n-A*dot(n,A);
            float pl=length(pn),cn=clamp(dot(pn,v)/max(pl,1e-4),0.,1.),nn=sign(dot(O,pn))*acos(cn);
            float H[2];
            for(int q=0;q<2;q++){
              float sg=q==0?-1.:1.,lo=cos(nn+sg*1.5707963),hz=lo;
              for(int j=0;j<5;j++){
                float f=(float(j)+n2)/5.;f=f*f+.004;vec2 uv=u+dr*sg*f*rad*vec2(1./asp,1.);
                if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.)break;
                vec3 w=at(uv)-p;float len=length(w),fa=clamp(1.-len*len/(R*R),0.,1.);
                // something thin in front of a far wall does not shade it for ever
                hz=max(hz,mix(lo,dot(w,v)/max(len,1e-4),fa));
              }
              H[q]=acos(clamp(hz,-1.,1.));
            }
            float h0=nn+max(-H[0]-nn,-1.5707963),h1=nn+min(H[1]-nn,1.5707963);
            s+=pl*((cn+2.*h0*sin(nn)-cos(2.*h0-nn))+(cn+2.*h1*sin(nn)-cos(2.*h1-nn)))*.25;
          }
          s=clamp(s*.5,0.,1.);
          vec3 w=was(p);vec2 g=textureLod(h,w.xy,0.).rg;float same=step(abs(g.g+w.z),.04-p.z*.012);
          o=vec4(mix(s,g.r,same*(k<1.?0.:k<24.?1.-1./(k+1.):.955)),-p.z,0.,1.);
        }`,
        { z: U.z, ip: U.ip, pr: U.pr, px: U.px, h: U.h, k: U.k, pv: U.pv, cw: U.cw, mv: U.mv },
      );
      // to full size, taking only neighbours that lie at the same distance
      this.mUp = raw(
        `precision highp float;${POS}uniform sampler2D a;in vec2 u;out vec4 o;
        void main(){float d=-at(u).z;vec2 s=vec2(textureSize(a,0)),q=u*s-.5,f=fract(q);ivec2 i=ivec2(floor(q));float w=1e-4,r=1e-4;
          for(int y=-1;y<=2;y++)for(int x=-1;x<=2;x++){vec2 v=texelFetch(a,clamp(i+ivec2(x,y),ivec2(0),ivec2(s)-1),0).rg;vec2 e=vec2(x,y)-f;float g=exp(-dot(e,e)*.8)*exp(-abs(v.g-d)*18./(1.+d*.25));w+=g;r+=g*v.r;}
          float x=r/w;o=vec4(x*x*.35+x*.65);}`,
        { z: U.z, ip: U.ip, px: U.px, a: U.a },
      );
    }
    if (ql.pcss) {
      // the shade of the sun in r, the distance it was gathered at in g
      this.sun = [0, 1].map(() => target({ format: THREE.RGFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
      const sm = {};
      for (const k of ['shA', 'shB', 'szA', 'szB', 'shMA', 'shMB', 'shK']) sm[k] = shared[k];
      this.mSun = raw(
        `precision highp float;precision highp sampler2DShadow;uniform highp sampler2D z,h;uniform mat4 ip,pv;in vec2 u;out vec4 o;
        ${glsl.pcss}${WAS}
        vec3 at(ivec2 i){float d=texelFetch(z,i,0).r;vec4 p=ip*vec4(vec3((vec2(i)+.5)/vec2(textureSize(z,0)),d)*2.-1.,1.);return p.xyz/p.w;}
        void main(){
          ivec2 i=ivec2(gl_FragCoord.xy);vec3 p=at(i);if(p.z<-140.){o=vec4(1.,-p.z,0.,1.);return;}
          vec3 l=at(i-ivec2(1,0)),r=at(i+ivec2(1,0)),d=at(i-ivec2(0,1)),t=at(i+ivec2(0,1));
          vec3 dx=abs(l.z-p.z)<abs(r.z-p.z)?p-l:r-p,dy=abs(d.z-p.z)<abs(t.z-p.z)?p-d:t-p,n=mat3(cw)*normalize(cross(dx,dy));
          float s=sunlit((cw*vec4(p,1.)).xyz,n);
          vec3 q=was(p);vec2 g=textureLod(h,q.xy,0.).rg;float same=step(abs(g.g+q.z),.02-p.z*.008);
          o=vec4(mix(s,g.r,same*(k<1.?0.:k<24.?1.-1./(k+1.):.96)),-p.z,0.,1.);
        }`,
        { z: U.z, ip: U.ip, pv: U.pv, cw: U.cw, mv: U.mv, k: U.k, h: { value: null }, ...sm },
      );
    }
    this.mips = Array.from({ length: 6 }, () => target());
    this.mDown = raw(
      `precision highp float;uniform sampler2D c;uniform float k;in vec2 u;out vec4 o;
      vec3 T(vec2 q){vec3 x=min(textureLod(c,q,0.).rgb,vec3(6.));return x;}
      void main(){vec2 e=1./vec2(textureSize(c,0));vec3 s=T(u)*.125+(T(u+e*vec2(-2,0))+T(u+e*vec2(2,0))+T(u+e*vec2(0,-2))+T(u+e*vec2(0,2)))*.0625+(T(u+e*vec2(-2,-2))+T(u+e*vec2(2,-2))+T(u+e*vec2(-2,2))+T(u+e*vec2(2,2)))*.03125+(T(u+e)+T(u-e)+T(u+e*vec2(1,-1))+T(u+e*vec2(-1,1)))*.125;
        if(k>.5){float l=max(s.r,max(s.g,s.b));s*=smoothstep(1.45,2.6,l);}o=vec4(s,1.);}`,
      { c: { value: null }, k: { value: 0 } },
    );
    this.mBlur = raw(
      `precision highp float;uniform sampler2D c;in vec2 u;out vec4 o;void main(){vec2 e=1.2/vec2(textureSize(c,0));vec3 s=vec3(0.);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++)s+=textureLod(c,u+e*vec2(x,y),0.).rgb*float((2-abs(x))*(2-abs(y)));o=vec4(s/16.*.86,1.);}`,
      { c: { value: null } },
      { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true },
    );
    // out of focus: the whole picture, smaller and smaller and then larger again. One is a little soft, the other very.
    this.far = [1, 1, 2, 3].map(() => target());
    this.mSoft = raw(
      `precision highp float;uniform sampler2D c;in vec2 u;out vec4 o;void main(){vec2 e=1.15/vec2(textureSize(c,0));vec3 s=vec3(0.);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++)s+=textureLod(c,u+e*vec2(x,y),0.).rgb*float((2-abs(x))*(2-abs(y)));o=vec4(s/16.,1.);}`,
      { c: { value: null } },
    );
    this.mEnd = raw(
      `precision highp float;uniform sampler2D c,b,f0,f1;uniform vec2 eye;in vec2 u;out vec4 o;
      // straight up to 0.7, then a shoulder that never quite reaches the top: a white board in the sun keeps its shading
      vec3 T(vec3 x){x=min(x,vec3(64.));vec3 s=.70+.30*(1.-exp((.70-x)/.30));return mix(x,s,step(.70,x));}
      vec3 S(ivec2 i){return T(max(texelFetch(c,clamp(i,ivec2(0),textureSize(c,0)-1),0).rgb,0.)*eye.x);}
      void main(){ivec2 i=ivec2(gl_FragCoord.xy);vec3 B=textureLod(b,u,0.).rgb*.30;
        vec3 m=T((max(texelFetch(c,i,0).rgb,0.)+B)*eye.x),q=(S(i+ivec2(1,0))+S(i-ivec2(1,0))+S(i+ivec2(0,1))+S(i-ivec2(0,1)))*.25,x=S(i);
        vec3 d=x-q;m=max(m+clamp(d*.42,-.05,.05),0.);
        if(eye.y>0.){vec3 a=T(textureLod(f0,u,0.).rgb+B),z=T(textureLod(f1,u,0.).rgb+B);m=eye.y<.5?mix(m,a,eye.y*2.):mix(a,z,eye.y*2.-1.);}
        float l=dot(m,vec3(.2126,.7152,.0722));m=mix(vec3(l),m,1.10);
        m+=vec3(1.,.96,.86)*.030*smoothstep(1.1,.0,distance(u,vec2(.02,1.05)));
        m=clamp(m,0.,1.);m=mix(m*12.92,1.055*pow(m,vec3(1./2.4))-.055,step(.0031308,m));
        float n=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));o=vec4(m+(n-.5)/255.,1.);}`,
      { c: U.c, b: { value: this.mips[0].texture }, f0: { value: this.far[0].texture }, f1: { value: this.far[1].texture }, eye: { value: new THREE.Vector2(1, 0) } },
    );
    // timing by pass, for the bench: ?bench
    const gl = renderer.getContext();
    this.tq = /[?&]bench/.test(location.search) && gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.ms = {};
    this.open = [];
  }
  size(w, h) {
    this.main.setSize(w, h);
    const a = Math.ceil(w / 2),
      b = Math.ceil(h / 2);
    this.u.px.value.set(a, b, 1 / a, 1 / b);
    if (this.ao) {
      this.ao.forEach((t) => t.setSize(a, b));
      this.aoFull.setSize(w, h);
      shared.uAOk.value.set(1 / w, 1 / h, 0, 0);
    }
    this.sun?.forEach((t) => t.setSize(w, h));
    this.mips.forEach((t, i) => t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
    this.far.forEach((t, i) => t.setSize(Math.max(2, w >> [1, 1, 2, 3][i]), Math.max(2, h >> [1, 1, 2, 3][i])));
    this.k = 0;
  }
  time(name, f) {
    if (!this.tq) return f();
    const gl = this.r.getContext(),
      q = gl.createQuery();
    gl.beginQuery(this.tq.TIME_ELAPSED_EXT, q);
    f();
    gl.endQuery(this.tq.TIME_ELAPSED_EXT);
    this.open.push([name, q]);
    while (this.open.length && gl.getQueryParameter(this.open[0][1], gl.QUERY_RESULT_AVAILABLE)) {
      const [n, p] = this.open.shift(),
        v = gl.getQueryParameter(p, gl.QUERY_RESULT) / 1e6;
      (this.ms[n] = this.ms[n] || []).push(v);
      gl.deleteQuery(p);
    }
  }
  // Everything solid, depth only. It saves the big pass from shading what will be hidden, and the two shades below are
  // gathered from it, so they belong to the frame that uses them.
  first(scene, cam) {
    const r = this.r,
      was = scene.overrideMaterial,
      see = cam.layers.mask,
      u = this.u;
    r.setRenderTarget(this.main);
    r.clear();
    if (!this.ao && !this.sun) return;
    scene.overrideMaterial = this.solid;
    cam.layers.set(5);
    this.main.resolveDepthBuffer = true;
    r.render(scene, cam);
    this.main.resolveDepthBuffer = false;
    cam.layers.mask = see;
    scene.overrideMaterial = was;
    r.setRenderTarget(null);
    u.ip.value.copy(cam.projectionMatrixInverse);
    u.pr.value.copy(cam.projectionMatrix);
    u.cw.value.copy(cam.matrixWorld);
    const go = this.moved;
    if (go) u.mv.value.set(go.x, go.y, go.z, 0).applyMatrix4(cam.matrixWorldInverse).setW(1);
    else u.mv.value.w = 0;
    u.k.value = this.k;
    if (!this.k) this.last.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    u.pv.value.multiplyMatrices(this.last, cam.matrixWorld);
    this.last.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.k++;
  }
  shade() {
    if (!this.ao) return;
    const u = this.u;
    u.h.value = this.ao[0].texture;
    pass(this.ao[1], this.mAO);
    this.ao.reverse();
    u.a.value = this.ao[0].texture;
    pass(this.aoFull, this.mUp);
    shared.uAOk.value.z = 1;
  }
  shadow() {
    if (!this.sun) return;
    this.mSun.uniforms.h.value = this.sun[0].texture;
    pass(this.sun[1], this.mSun);
    this.sun.reverse();
    shared.uSM.value = this.sun[0].texture;
    shared.uAOk.value.w = 1;
  }
  finish() {
    const r = this.r,
      m = this.mips,
      auto = r.autoClear;
    r.autoClear = false;
    m.forEach((t, i) => {
      this.mDown.uniforms.c.value = i ? m[i - 1].texture : this.main.texture;
      this.mDown.uniforms.k.value = i ? 0 : 1;
      pass(t, this.mDown);
    });
    for (let i = m.length - 1; i > 0; i--) {
      this.mBlur.uniforms.c.value = m[i].texture;
      pass(m[i - 1], this.mBlur);
    }
    this.mEnd.uniforms.eye.value.set(sight.light, sight.soft);
    if (sight.soft || !this.eased) {
      const [a, z, k, l] = this.far,
        go = (to, m, from) => {
          m.uniforms.c.value = from.texture;
          pass(to, m);
        };
      this.mDown.uniforms.k.value = 0;
      go(a, this.mDown, this.main);
      go(k, this.mDown, a);
      go(l, this.mDown, k);
      go(k, this.mSoft, l);
      go(z, this.mSoft, k);
      this.mSoft.uniforms.c.value = this.mDown.uniforms.c.value = this.main.texture;
      this.eased = true;
    }
    pass(null, this.mEnd);
    r.autoClear = auto;
  }
}
