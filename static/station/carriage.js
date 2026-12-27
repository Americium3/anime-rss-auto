// The carriage you arrive in, and what goes by outside it. It runs beside the page, in a worker with a canvas of its own,
// so the ride does not stutter while the station is being built on the main thread. A browser that cannot do that runs the
// same code in the page.
//
// The carriage was rendered ahead of time and comes as layers: the room, the two leaves of the door, the straps. Each has
// its light in two parts, everything but the sun and the sun alone, so that the shadows of the trees can run over it.
// Lengths are in units: 900 of them over the height of a wide window, 0 in the middle, the horizon at 390.
{
  const STAND = 1.75; // from where the second set of pictures of the carriage was taken
  const VS = 'in vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  const HEAD = '#version 300 es\nprecision highp float;precision highp sampler2D;';
  // the wall behind the viewer, which nobody sees: the sun comes in through its windows and between the trees
  const LIGHT = `uniform float road,wind,rush;uniform sampler2D near;
float h1(vec2 q){q=fract(q*vec2(123.34,345.45));q+=dot(q,q+34.345);return fract(q.x*q.y);}
float vn(vec2 q){vec2 i=floor(q),f=fract(q);f=f*f*(3.-2.*f);
  return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
float slot(float x,float a,float b,float e){return smoothstep(a-e,a+e,x)*(1.-smoothstep(b-e,b+e,x));}
float gobo(vec2 q){float x=abs(q.x);return slot(q.y,.80,2.02,.03)*(slot(x,.10,.54,.03)+slot(x,1.17,2.55,.03)+slot(x,2.79,4.17,.03));}
// boughs between the sun and the train: big soft masses, and small gaps that a fast train smears together
float sunny(vec2 q){float x=q.x+road;
  float b=smoothstep(.36,.62,vn(vec2(x*.16+3.,q.y*.22))*.72+vn(vec2(x*.47,q.y*.5+7.))*.28);
  vec2 g=vec2(x,q.y)*vec2(3.1,3.4)+vec2(sin(wind*.9+q.y*2.),cos(wind*.7+x*1.3))*.16;
  float f=.42;if(rush<.77)f=mix(smoothstep(.42,.66,vn(g)*.62+vn(g*2.3+5.)*.38),.42,rush*1.3);
  return 1.-b*(1.-f)*.86;}`;
  const ROOM = `${HEAD}${LIGHT}
uniform vec2 size,sway;uniform vec4 fit;uniform vec4 pic;uniform float tilt,dolly,open,horizon,mass,cutx,fade,speed,wake,on,dim;
uniform float ang[18];
uniform sampler2D day,sun,hide,deep,leaf,strap,far,mid,wall,led,day2,sun2,hide2,deep2;uniform float second;uniform vec2 ledpx;out vec4 o;
vec3 lin(vec3 c){return pow(c,vec3(2.2));}
vec3 tone(vec3 c){vec3 s=.72+.28*(1.-exp(-(c-.72)/.28));c=mix(c,s,step(.72,c));return mix(12.92*c,1.055*pow(max(c,vec3(1e-6)),vec3(1./2.4))-.055,step(.0031308,c));}
vec4 lay(vec3 c,float a){return vec4(tone(max(c,0.)/max(a,.02))*a,a);}
float grain;
// The picture is put together from the front to the back, and a point that is covered asks for nothing further. Two thirds
// of the window are carriage, so most of what goes by outside is never worked out.
#define UNDER(T,X) {vec4 x_=X;T+=x_*(1.-T.a);}
#define FULL .996
// a strip of the way outside, drawn out along the way the train goes; at is in the picture's own widths and heights
vec4 strip(sampler2D t,vec2 at,vec2 per,float run){vec2 d=vec2(textureSize(t,0));float px=1./fit.x;
  // as many looks as the smear is long, up to eight
  float b=run*per.x,y=max(px*per.y*d.y,1e-3),n=clamp(ceil(b*d.x*1.5/max(y,1.)),1.,8.),l=max(log2(max(b*d.x/n*1.5,1e-3)),log2(y));vec4 s=vec4(0);
  for(float i=0.;i<n;i++)s+=textureLod(t,at+vec2(b*((i+grain)/n-.5),0),max(l,0.));
  return s/n;}
vec4 lit(vec4 s,float g){vec3 c=s.a>.003?s.rgb/s.a:vec3(0);return vec4(tone(lin(c)*g)*s.a,s.a);}
vec4 outside(vec2 u){float h=horizon-u.y,run=speed/60.*.55,px=1./fit.x;vec4 c=vec4(0);
  // petals drawn along by the train
  for(float i=2.;i>=0.;i--){float d=70.+i*46.;vec2 g=vec2((u.x+road*d*1.1)/(210.-i*40.)+i*3.7,(h+sin(road*.8+i)*9.+wind*(9.+i*4.))/(74.-i*14.)),id=floor(g);
    if(h1(id+5.5)<.5)continue;
    vec2 f=(fract(g)-vec2(.25+.5*h1(id),.2+.6*h1(id+9.1)))*vec2(210.-i*40.,74.-i*14.);float len=run*d*.5,R=2.1+1.5*h1(id+3.3)-i*.35;
    f.x-=clamp(f.x,-len,len);float a=(1.-smoothstep(R*.35,R+px,length(f*vec2(1.,1.5))))*min(1.,2.6*R/(R+len))*(1.-.7*smoothstep(0.,1.,abs(fract(g.x)-.25-.5*h1(id))*(210.-i*40.)/(len+R)));
    UNDER(c,vec4(vec3(1.,.82,.88)*a,a)*.9);}
  // a white guard rail by the line, its posts, and now and then a mast
  float r=0.,t=0.,b=max(run*140.,px),q=mod(u.x+road*140.+900.,6300.)-3150.,m=clamp((min(q+b*.5,19.)-max(q-b*.5,-19.))/b,0.,1.);
  UNDER(c,vec4(vec3(.66,.65,.63)*(.62+.42*smoothstep(-16.,14.,-q)),1)*m);
  for(int i=0;i<2;i++){float y=h+(i==0?66.:100.);float e=slot(y,-3.4,3.4,px*.7);r=max(r,e);t+=e*(.72+.30*smoothstep(-3.,2.5,y));}
  b=max(run*173.,px);q=mod(u.x+road*173.,690.)-345.;m=clamp((min(q+b*.5,5.)-max(q-b*.5,-5.))/b,0.,1.)*step(h,-63.);
  t+=m*(1.-r)*(.70+.2*smoothstep(-5.,5.,-q));r+=m*(1.-r);UNDER(c,vec4(vec3(.97,.985,1.)*t,r));
  if(c.a<FULL)UNDER(c,lit(strip(near,vec2((u.x+road*96.)/2372.5,clamp((250.-h)/420.,.002,.998)),vec2(1./2372.5,1./420.),run*96.),2.1));
  if(c.a<FULL)UNDER(c,lit(strip(mid,vec2((u.x+road*39.)/2560.,clamp((330.-h)/450.,.002,.995)),vec2(1./2560.,1./450.),run*39.),1.85));
  if(c.a>=FULL)return c;
  // sky, clouds and hills, so far off that they hardly move
  float X=u.x+road*2.2;vec3 e=tone(lin(strip(far,vec2(.5+X/3400.,clamp((330.-h*(h>0.?1.5:1.))/333.75,.004,.988)),vec2(1./3400.,1./333.75),run*2.2).rgb)*1.62);
  // the bay
  if(h<1.){float z=4600.*.864/max(.8,-h),wx=u.x*z/864.+road;
    float w=vn(vec2(wx*.22,z*.13+wind*.25))*.6+vn(vec2(wx*.61+4.,z*.33-wind*.4))*.4,k=clamp(z/2400.,0.,1.);
    vec3 a=mix(vec3(.035,.40,.47),vec3(.30,.66,.80),k)+(w-.5)*mix(.22,.05,k);
    a+=vec3(.9,.95,.95)*smoothstep(.70,.86,w)*mix(.55,.12,k);
    e=mix(e,tone(a),(1.-smoothstep(-1.,1.,h)));}
  UNDER(c,vec4(e,1));
  return c;}
// the display in its case over the door: small lamps behind smoked glass
vec4 screen(vec4 a,vec2 q){vec2 e=vec2((q.x+203.9)/407.8,(q.y-96.8)/52.4);
  if(e.x>0.&&e.x<1.&&e.y>0.&&e.y<1.){vec2 t=e*ledpx,f=fract(t)-.5;float dot_=1.-smoothstep(.26,.52,length(f)),px=ledpx.x/407.8/fit.x,z=1.-smoothstep(.36,.62,px);
    vec3 l=textureLod(led,(floor(t)+.5)/ledpx,0.).rgb;vec3 sm=texture(led,e).rgb;a.rgb*=.42;l=mix(lin(sm),lin(l)*dot_*1.75,z);
    a.rgb+=tone(l*1.15*on+vec3(.006,.007,.010)*mix(1.,dot_*2.,z));}
  return a;}
// what stands at one point of the pictures; w: where in them, and how far away. q: the same as seen from the first place
vec4 wall1(vec3 w,vec2 q,float DAY,float SUN,float l){w.y=min(w.y,.998);
  float al=smoothstep(.02,.98,textureLod(hide,w.xy,l).r);vec2 m=vec2(q.x,390.-q.y)*w.z/864.44+vec2(0,1.25)+vec2(-.3488,.3953)*(w.z+.25);
  vec3 d=lin(textureLod(day,w.xy,l).rgb)*DAY;
  // with the doors open the platform's light comes in over the floor
  d*=1.+open/185.*.55*exp(-pow(q.x/260.,2.)-pow((q.y-800.)/210.,2.));
  vec3 k=textureLod(sun,w.xy,l).rgb;if(k.r+k.g+k.b>.02)d+=lin(k)*SUN*sunny(m);
  return screen(lay(d,al),q);}
vec4 wall2(vec3 w,vec2 q,float DAY,float SUN){w.y=min(w.y,.998);
  float al=smoothstep(.02,.98,textureLod(hide2,w.xy,0.).r);vec2 m=vec2(q.x,390.-q.y)*w.z/864.44+vec2(0,1.25)+vec2(-.3488,.3953)*(w.z+.25);
  vec3 d=lin(textureLod(day2,w.xy,0.).rgb)*DAY;
  // with the doors open the platform's light comes in over the floor
  d*=1.+open/185.*.55*exp(-pow(q.x/260.,2.)-pow((q.y-800.)/210.,2.));
  vec3 k=textureLod(sun2,w.xy,0.).rgb;if(k.r+k.g+k.b>.02)d+=lin(k)*SUN*sunny(m);
  return screen(lay(d,al),q);}
// the first thing in the way of a line of sight, looked up in the pictures taken from s metres further on. ok is 0 where
// those pictures could not see it
struct Hit{vec2 w;float D,ok;};
vec2 from(vec2 v,float D,float s){vec2 q=vec2(0,390)+(v-vec2(0,390))*max(0.,(D-dolly)/(D-s));return s>0.?vec2(.5+q.x/2560.,q.y/900.):vec2(.5+q.x/pic.x,(q.y+pic.z)/pic.y);}
Hit seek(sampler2D t,vec2 v,float s){float a=max(dolly+.04,s>0.?s+.3:.5),o=a,b=a;vec2 w;
  for(int i=0;i<=26;i++){b=mix(o,2.98,float(i)/26.);if(textureLod(t,from(v,b,s),0.).r*2.42+.55<b)break;a=b;}
  for(int i=0;i<6;i++){float m=.5*(a+b);if(textureLod(t,from(v,m,s),0.).r*2.42+.55<m)b=m;else a=m;}
  w=from(v,b,s);return Hit(w,b,(1.-smoothstep(.03,.12,b-textureLod(t,w,0.).r*2.42-.55))*step(0.,w.x)*step(w.x,1.)*step(0.,w.y)*step(w.y,1.));}
void main(){
  vec2 s=vec2(gl_FragCoord.x,size.y-gl_FragCoord.y),u=vec2((s.x-size.x*.5)/fit.x,(s.y-fit.y)/fit.x);
  grain=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  vec4 c=vec4(0);
  // the carriage leans and trembles; stepping out of it, everything comes nearer by its own distance
  float n=sin(tilt),k=cos(tilt);vec2 v=u-vec2(0,470);v=vec2(k*v.x+n*v.y,-n*v.x+k*v.y)+vec2(0,470)-sway;
  #define NEAR(D) (vec2(0,390)+(v-vec2(0,390))*max(0.,((D)-dolly)/(D)))
  float DAY=2.*1.2*dim,SUN=4.*dim,sd;
  // the straps, each hanging from its own place on the rail
  vec2 q=NEAR(2.3),w;
  if(q.y>90.&&q.y<252.){float ix=round((abs(q.x)/375.83-1.16)/.36);sd=q.x<0.?-1.:1.;
    for(float i=ix+1.;i>ix-1.5;i--){if(i<0.||i>8.)continue;
    vec2 p=vec2(sd*(1.16+.36*i)*375.83,113.8),r=q-p;float t=ang[int(i)+(sd<0.?9:0)];float sn=sin(t),cs=cos(t);r=vec2(cs*r.x+sn*r.y,-sn*r.x+cs*r.y);
    if(abs(r.x)<30.&&r.y>-15.&&r.y<126.){vec2 z=vec2(.5+(p.x+r.x)/pic.x,(p.y+r.y-85.)/160.);
      float al=texture(strap,vec2(z.x,.5+z.y*.5)).r;UNDER(c,lay(lin(texture(strap,vec2(z.x,z.y*.5)).rgb)*DAY,al));}}}
  // the room
  q=NEAR(2.9);w=vec2(.5+q.x/pic.x,(q.y+pic.z)/pic.y);
  float lod=max(0.,log2(float(textureSize(day,0).x)/pic.x/fit.x));
  // Stepping forward: along the line of sight from near to far, until something stands there. The nearer one gets to the
  // doors, the more is taken from a second set of pictures, seen from ${STAND} m further on, and each set fills in what the
  // other could not see from its own place.
  if(dolly<=.01){if(w.x>0.&&w.x<1.&&w.y<1.03)UNDER(c,wall1(vec3(w,textureLod(deep,w,0.).r*2.42+.55),q,DAY,SUN,lod));}
  else{
    Hit A=Hit(vec2(0),1.,0.),B=A;float two=0.,close=smoothstep(.45,.95,dolly);bool have=second>.5&&dolly>.3;
    // from here on the second set is enough wherever it could see at all
    if(have&&close>=1.){B=seek(deep2,v,${STAND.toFixed(2)});two=B.ok;if(two<1.)A=seek(deep,v,0.);}
    else{A=seek(deep,v,0.);if(have&&(close>0.||A.ok<1.)){B=seek(deep2,v,${STAND.toFixed(2)});two=B.ok*max(close,1.-A.ok);}}
    vec4 a=vec4(0);
    if(two<1.&&A.w.x>0.&&A.w.x<1.&&A.w.y<1.03)a=wall1(vec3(A.w,textureLod(deep,A.w,0.).r*2.42+.55),NEAR(A.D),DAY,SUN,max(0.,lod+log2(max(.02,(A.D-dolly)/A.D))));
    if(two>0.)a=mix(a,wall2(vec3(B.w,textureLod(deep2,B.w,0.).r*2.42+.55),NEAR(B.D),DAY,SUN),two);
    UNDER(c,a);}
  // the leaves of the door
  q=NEAR(2.945);vec2 dx=dFdx(q)/vec2(1230.,580.),dy=dFdy(q)/vec2(1230.,580.);sd=q.x<0.?-1.:1.;q.x-=sd*open;
  if(c.a<FULL&&sd*q.x>0.&&sd*q.x<204.&&q.y>186.&&q.y<764.){
    w=vec2((q.x+205.)/410.,(q.y-185.)/580.);w.x=clamp(w.x,.004,.996);
    vec3 d=lin(textureGrad(leaf,vec2(w.x/3.,w.y),dx,dy).rgb)*DAY,b=lin(textureGrad(leaf,vec2((1.+w.x)/3.,w.y),dx,dy).rgb)*SUN;
    float al=textureGrad(leaf,vec2((2.+w.x)/3.,w.y),dx,dy).r;
    vec2 m=vec2((q.x+sd*open)/293.5-1.1145,1.25-(q.y-390.)/293.5+1.263);
    if(b.r+b.g+b.b>1e-4)d+=b*gobo(m)*sunny(m);
    UNDER(c,lay(d,al));}
  // outside. When the last boughs have gone by, what is behind them is the station itself, on the page's own canvas
  if(c.a<FULL&&abs(u.x-mass)<820.){float h=horizon-u.y;UNDER(c,lit(strip(wall,vec2(.5+(u.x-mass)/1600.,clamp((262.-h)/460.,.002,.998)),vec2(1./1600.,1./460.),speed/60.*110.),2.0));}
  if(c.a<FULL&&cutx>u.x)UNDER(c,outside(u));
  o=c*fade;}`;
  // dust, seen only where the sun comes in
  const MOTE_V = `${HEAD}${LIGHT}
in vec4 p;uniform vec2 size;uniform vec4 fit;uniform float dolly,fade;out float b;out float soft;
void main(){vec3 q=p.xyz;q.x+=sin(wind*.11+p.w*40.)*.22+wind*.012;q.z+=sin(wind*.17+p.w*91.)*.10-wind*.006*p.w;q.x=mod(q.x+3.4,6.8)-3.4;q.z=mod(q.z,2.1)+.02;
  float D=q.y+2.9-dolly;vec2 u=vec2(q.x,q.z-1.25)*864.44/max(D,.2);
  float t=q.y+3.15;vec2 m=vec2(q.x-.3488*t,q.z+.3953*t);b=gobo(m)*sunny(m)*(.35+.65*abs(sin(wind*(.5+p.w)+p.w*50.)))*fade*step(.35,D);
  float r=(.8+1.5*p.w*p.w)*(1.7/max(D,.4)+.2);soft=r*fit.x;b*=min(1.,soft*.7);
  vec2 s=vec2(size.x*.5+u.x*fit.x,fit.y+(390.-u.y)*fit.x);gl_PointSize=max(2.,soft*2.6);gl_Position=vec4(s.x/size.x*2.-1.,1.-s.y/size.y*2.,0.,b>.01?1.:0.);}`;
  const MOTE_F = `${HEAD}in float b,soft;out vec4 o;void main(){float r=length(gl_PointCoord-.5)*2.;float a=(1.-smoothstep(.15,1.,r))*b;o=vec4(vec3(1.,.95,.86)*a*.62,0);}`;

  const V = 15, // metres a second
    clamp = (x) => Math.min(1, Math.max(0, x)),
    io = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const run = (canvas, say, base) => {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl) return null;
    const make = (v, f) => {
      const p = gl.createProgram();
      for (const [t, s] of [
        [gl.VERTEX_SHADER, v],
        [gl.FRAGMENT_SHADER, f],
      ]) {
        const o = gl.createShader(t);
        gl.shaderSource(o, s);
        gl.compileShader(o);
        if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(o));
        gl.attachShader(p, o);
      }
      gl.bindAttribLocation(p, 0, 'p');
      gl.linkProgram(p);
      const u = {};
      for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--; ) {
        const n = gl.getActiveUniform(p, i).name;
        u[n.replace('[0]', '')] = gl.getUniformLocation(p, n);
      }
      return { p, u };
    };
    const room = make('#version 300 es\n' + VS, ROOM),
      mote = make(MOTE_V, MOTE_F),
      buf = (a, n) => {
        const v = gl.createVertexArray();
        gl.bindVertexArray(v);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(a), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, n, gl.FLOAT, false, 0, 0);
        return v;
      };
    const quad = buf([-1, -1, 3, -1, -1, 3], 2),
      dots = [];
    let seed = 9;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 260; i++) dots.push((rnd() - 0.5) * 6.8, -2.1 + rnd() * 1.9, rnd() * 2.1, rnd());
    const dust = buf(dots, 4);
    // ---- the pictures. Until one is there its place is held by a single dark or clear point.
    const NAMES = ['day', 'sun', 'hide', 'deep', 'leaf', 'strap', 'far', 'mid', 'near', 'wall', 'led', 'day2', 'sun2', 'hide2', 'deep2'],
      T = {},
      aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    NAMES.forEach((n, i) => {
      const t = (T[n] = gl.createTexture());
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    });
    const put = (n, img, { one, mips = 1, wrap = gl.CLAMP_TO_EDGE } = {}) => {
      gl.activeTexture(gl.TEXTURE0 + NAMES.indexOf(n));
      if (one) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, img);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      if (mips) gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (mips && aniso && !one) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    };
    let W = 1,
      H = 1,
      F = { s: 1, y: 0, tall: false },
      set = null,
      ready = false,
      near = false,
      dead = false;
    const get = async (n, file, o) => {
        const r = await fetch(`${base}ride-${file}.webp`);
        if (!r.ok) throw new Error(`${file}: ${r.status}`);
        const img = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' });
        if (!dead) put(n, img, o);
        img.close();
        say({ got: file });
      },
      load = async (k) => {
        set = k;
        // the first picture needs these; the sun on the seats and the trees by the line follow a moment later
        await Promise.all([
          get('day', k + '-day'),
          get('hide', k + '-cut', { one: 1 }),
          get('leaf', k + '-leaf'),
          get('strap', k + '-strap'),
          get('far', 'far', { wrap: gl.MIRRORED_REPEAT }),
        ]);
        await Promise.all([
          get('deep', k + '-deep', { one: 1, mips: 0 }),
          get('mid', 'mid', { wrap: gl.REPEAT }),
          get('near', 'near', { wrap: gl.REPEAT }),
          get('wall', 'mass'),
          get('sun', k + '-sun'),
        ]);
        // the same carriage seen from close to the doors, for the way out. An upright window never sees that far to the sides.
        if (k !== 'w') return;
        await Promise.all([get('day2', 'n-day'), get('sun2', 'n-sun'), get('hide2', 'n-cut', { one: 1 }), get('deep2', 'n-deep', { one: 1, mips: 0 })]);
        near = true;
      };

    // ---- the ride itself
    // Once the brake is on (`go`, a moment on the clock that page and worker share) the ride needs nobody: it stops, opens
    // its doors and is walked out of (`way`: how far along the four points of the path) by that clock alone, however busy
    // the page may be.
    const S = { u: -1, d: 0, P: 3.4, D: (V * 3.4) / 2.5, open: 0, step: 4.5, fly: 3.6, way: null, go: null, from: 0, calm: false, still: null, horizon: 390, fade: 1 },
      swing = Array.from({ length: 18 }, (_, i) => ({ a: 0.03 * Math.sin(i * 2.1), v: 0, l: 0.235 + 0.05 * ((i * 0.618) % 1) }));
    let clock = 0,
      road = 0,
      road0 = null,
      last = 0,
      lean = 0,
      leanV = 0,
      slow = 0,
      scale = 1;
    const step = (dt) => {
      clock += dt;
      let v = S.calm ? 0 : V,
        acc = 0;
      if (S.u >= 0) {
        if (road0 === null) road0 = road;
        const k = clamp(S.u / S.P);
        v = V * Math.pow(1 - k, 1.5);
        acc = k < 1 ? ((-1.5 * V) / S.P) * Math.sqrt(1 - k) : 0;
        road = road0 + S.D * (1 - Math.pow(1 - k, 2.5));
      } else road += v * dt;
      // straps and body answer to the brake, and settle when it lets go
      const j = v / V;
      for (let i = 0; i < 18; i++) {
        const s = swing[i],
          shake = j * (Math.sin(clock * 7.3 + i * 1.7) * 0.9 + Math.sin(clock * 11.9 + i * 2.9) * 0.6);
        for (let n = 0; n < 2; n++) {
          s.v += ((-9.8 * Math.sin(s.a) + acc * 0.62 * Math.cos(s.a) + shake) / s.l - s.v * 1.5) * dt * 0.5;
          s.a += s.v * dt * 0.5;
        }
      }
      leanV += (acc * 0.55 - lean * 26 - leanV * 5.2) * dt;
      lean += leanV * dt;
      return v;
    };
    const draw = (v) => {
      const j = v / V,
        j2 = Math.sqrt(j),
        t = clock,
        doors = clamp((S.u - S.open) / 0.32),
        doors2 = clamp((S.u - S.open - 0.42) / 1.0),
        // two steps, as real ones have: the lock lets go and they part a hand's width, then they run
        gap = doors < 1 ? 13 * (1 - Math.pow(1 - doors, 3)) : 13 + 172 * io(doors2) - 5 * Math.sin(Math.min(1, Math.max(0, doors2 * 9 - 8)) * Math.PI),
        sm = S.D * 0.4,
        gone = S.u < 0 ? 0 : S.D * (1 - Math.pow(1 - clamp(S.u / S.P), 2.5)),
        mass = S.u < 0 ? 1e5 : (sm - gone) * 210;
      gl.viewport(0, 0, W, H);
      gl.disable(gl.BLEND);
      gl.useProgram(room.p);
      const U = room.u,
        f = (n, ...a) => U[n] && gl['uniform' + a.length + 'f'](U[n], ...a);
      const both = (o) => {
        const g = (n, ...a) => o.u[n] && gl['uniform' + a.length + 'f'](o.u[n], ...a);
        g('size', W, H);
        g('fit', F.s, F.y, 0, 0);
        g('road', road);
        g('wind', t);
        g('rush', j);
        g('dolly', S.d);
        g('fade', S.fade * clamp((2.78 - S.d) / 0.5));
      };
      both(room);
      f('pic', ...(set === 't' ? [640, 1020, 60, 0] : [2560, 900, 0, 0]));
      f('sway', (Math.sin(t * 5.1) * 0.5 + Math.sin(t * 8.7 + 1) * 0.35) * j2 + lean * 9, (Math.sin(t * 9.7) * 0.8 + Math.sin(t * 15.1 + 2) * 0.45) * j2);
      f('tilt', lean * 0.0085 + Math.sin(t * 2.3) * 0.0007 * j2);
      f('open', gap);
      f('horizon', S.horizon + Math.sin(t * 3.1) * 0.7 * j2);
      f('speed', v);
      f('mass', mass);
      f('cutx', S.u < 0 ? 1e6 : mass);
      f('on', 1);
      f('dim', 1);
      f('second', near ? 1 : 0);
      f('ledpx', 272, 35);
      gl.uniform1fv(U.ang, swing.map((s) => s.a));
      NAMES.forEach((n, i) => U[n] && gl.uniform1i(U[n], i));
      gl.bindVertexArray(quad);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(mote.p);
      both(mote);
      if (mote.u.near) gl.uniform1i(mote.u.near, NAMES.indexOf('near'));
      gl.bindVertexArray(dust);
      gl.drawArrays(gl.POINTS, 0, dots.length / 4);
    };
    const size = (w, h, k, f) => {
      const m = Math.min(k, Math.sqrt(4.6e6 / (w * h))) * scale;
      W = canvas.width = Math.round(w * m);
      H = canvas.height = Math.round(h * m);
      F = { s: f.s * m, y: f.y * m, tall: f.tall };
      S.size = [w, h, k, f];
      const s = F.tall ? 't' : 'w';
      if (s !== set)
        load(s).catch((e) => {
          say({ error: String(e) });
        });
    };
    const raf = self.requestAnimationFrame ? (f) => self.requestAnimationFrame(f) : (f) => setTimeout(() => f(performance.now()), 16);
    const loop = (n) => {
      if (dead) return;
      raf(loop);
      if (!ready || S.still !== null) return;
      const dt = Math.max(0, (n - last) / 1000 || 0);
      last = n;
      if (S.go !== null) {
        // even steps from picture to picture, led back to the clock a little at a time; after a real stumble at once
        const u = S.from + (performance.timeOrigin + performance.now() - S.go) / 1000,
          e = u - S.u - dt;
        S.u = S.u < 0 || Math.abs(e) > 0.12 ? Math.max(0, u) : S.u + dt + e * 0.08;
        if (S.way) {
          const k = io(clamp((S.u - S.step) / S.fly)),
            w = 1 - k;
          S.d = 3 * w * w * k * S.way[1] + 3 * w * k * k * S.way[2] + k * k * k * S.way[3];
          // out of the doors: one empty picture, and that was the ride
          if (S.out) return;
          S.out = S.d > 2.9;
        }
      }
      draw(step(Math.min(0.1, dt)));
      // Fewer pixels only for a machine that cannot even draw twenty-five of these a second for a while, and never so few
      // that the picture goes soft.
      slow = dt > 0.04 ? slow + 1 : Math.max(0, slow - 2);
      if (slow > 24 && scale > 0.6) {
        scale *= 0.8;
        slow = 0;
        size(...S.size);
      }
    };
    const hear = (m) => {
      if (m.size) size(...m.size);
      if (m.led) {
        put('led', m.led, {});
        m.led.close?.();
      }
      for (const k of ['P', 'D', 'open', 'step', 'fly', 'way', 'go', 'from', 'calm', 'horizon', 'fade', 'still']) if (k in m) S[k] = m[k];
      // a bench walks the ride to a moment and looks at it
      if (m.walk) {
        S.still = 1;
        const [a, u, d] = m.walk;
        clock = road = 0;
        road0 = null;
        S.u = -1;
        for (let x = 0; x < a; x += 1 / 60) step(1 / 60);
        for (let x = 0; x < u; x += 1 / 60) {
          S.u = x;
          step(1 / 60);
        }
        if (u >= 0) S.u = u;
        S.d = d || 0;
        draw(step(0));
        canvas.convertToBlob?.().then((blob) => say({ walked: u, blob }));
      }
      if (m.end) {
        dead = true;
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        if (self.close && !self.document) self.close();
      }
    };
    let first = 5;
    const count = say;
    say = (m) => {
      count(m);
      if (m.got && !--first) {
        ready = true;
        last = performance.now();
        if (S.still === null) draw(step(0));
        count({ up: 1 });
      }
    };
    raf(loop);
    return hear;
  };

  if (self.document) self.Carriage = { run };
  else {
    let hear = null;
    self.onmessage = ({ data: m }) => {
      if (m.canvas) hear = run(m.canvas, (o) => self.postMessage(o), m.base);
      if (!hear) return self.postMessage({ none: 1 });
      hear(m);
    };
  }
}
