// The workshop: quality steps, surfaces baked on the graphics card, the one material they all share, and the shapes that
// everything on the station is built from.
import * as THREE from './vendor/three.js';
import { open, job, ask, strips, gate } from './prep.js';

export const Q = new URLSearchParams(location.search);
// WebGL's own numbers, for the few constants that vendor/three.js does not export
export const GLN = { DEPTH_STENCIL: 1027, UINT_24_8: 1020, NOTEQUAL: 517, REPLACE: 7681 };

// ---------------------------------------------------------------- how much this machine gets
const PHONE = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
const STEPS = {
  phone: { tex: 512, shadow: 1536, pcss: 0, ao: 0, msaa: 4, mirror: 0.4, wave: 128, blades: 0.22, rays: 0, dpr: 2 },
  mid: { tex: 1024, shadow: 2048, pcss: 0, ao: 1, msaa: 4, mirror: 0.5, wave: 256, blades: 0.5, rays: 0, dpr: 1.5 },
  high: { tex: 1024, shadow: 3072, pcss: 1, ao: 1, msaa: 4, mirror: 0.5, wave: 256, blades: 0.8, rays: 1, dpr: 2 },
  ultra: { tex: 2048, shadow: 4096, pcss: 1, ao: 1, msaa: 4, mirror: 0.5, wave: 256, blades: 1, rays: 1, dpr: 2 },
};
const guess = (gl) => {
  if (PHONE) return 'phone';
  const x = gl.getExtension('WEBGL_debug_renderer_info'),
    n = String((x && gl.getParameter(x.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER));
  if (/SwiftShader|llvmpipe|Basic Render/i.test(n)) return 'phone';
  if (/RTX ?(30[89]0|40[789]0|50[789]0)|RX ?(6[89]\d0|7[89]\d0|90\d0)|Apple M\d+ (Pro|Max|Ultra)/i.test(n)) return 'ultra';
  if (/RTX|RX ?[5-9]\d{3}|GTX ?(10[78]0|16\d0)|Apple M\d|Arc/i.test(n)) return 'high';
  return 'mid';
};
export const quality = (renderer) => {
  const name = STEPS[Q.get('q')] ? Q.get('q') : guess(renderer.getContext());
  return { name, ...STEPS[name] };
};

// ---------------------------------------------------------------- noise that repeats without a seam
export const LIB = `precision highp float;precision highp int;
uint hu(uvec3 p){uint h=p.x*1597334677u^p.y*3812015801u^p.z*2798796415u;h^=h>>15;h*=2246822519u;h^=h>>13;h*=3266489917u;h^=h>>16;return h;}
float hs(vec2 i,vec2 per,int s){i=mod(i,per);return float(hu(uvec3(uint(i.x),uint(i.y),uint(s))))/4294967295.;}
vec2 hs2(vec2 i,vec2 per,int s){return vec2(hs(i,per,s),hs(i,per,s+101));}
float vn(vec2 p,vec2 per,int s){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(hs(i,per,s),hs(i+vec2(1,0),per,s),f.x),mix(hs(i+vec2(0,1),per,s),hs(i+1.,per,s),f.x),f.y);}
float g1(vec2 i,vec2 per,int s,vec2 d){float a=hs(i,per,s)*6.2831853;return dot(vec2(cos(a),sin(a)),d);}
float gn(vec2 p,vec2 per,int s){vec2 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);return 1.5*mix(mix(g1(i,per,s,f),g1(i+vec2(1,0),per,s,f-vec2(1,0)),u.x),mix(g1(i+vec2(0,1),per,s,f-vec2(0,1)),g1(i+1.,per,s,f-1.),u.x),u.y);}
float fb(vec2 u,vec2 n,int s,int o){float a=.5,r=0.;for(int i=0;i<o;i++){r+=a*gn(u*n+float(i)*.37,n,s+i);n*=2.;a*=.5;}return r;}
// nearest and second nearest point of a jittered grid, the number of the nearest one, and the way to it
vec3 wo(vec2 p,vec2 per,int s,out vec2 way){vec2 i=floor(p),f=fract(p);float a=9.,b=9.,id=0.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y),o=g+.08+.84*hs2(i+g,per,s)-f;float d=dot(o,o);if(d<a){b=a;a=d;id=hs(i+g,per,s+57);way=o;}else b=min(b,d);}return vec3(sqrt(a),sqrt(b),id);}
vec3 wo(vec2 p,vec2 per,int s){vec2 w;return wo(p,per,s,w);}
float sat(float x){return clamp(x,0.,1.);}
`;
// Drying cracks along v: n columns and rows of them, `keep` leaves some out, w is half the widest one. They taper to
// both ends and wander with the grain.
const CHECKS = `float checks(vec2 u,vec2 n,int s,float keep,float w){float x=u.x+gn(u*vec2(3.,2.),vec2(3.,2.),5)*.012+gn(u*vec2(9.,14.),vec2(9.,14.),s)*.0022,m=0.;for(int i=-1;i<=1;i++){float c=floor(x*n.x)+float(i),y=u.y*n.y+hs(vec2(c,0.),vec2(n.x,1.),s)*7.,j=floor(y);vec2 q=vec2(c,j),k=hs2(q,n,s+1),l=hs2(q,n,s+5);float t=(fract(y)-.5)/(.22+.27*k.y),p=sqrt(max(0.,1.-t*t))*w*(.35+.65*l.x)*(.75+.5*vn(vec2(u.y*70.,c),vec2(70.,n.x),s+9)),d=abs(x-(c+.15+.7*l.y)/n.x);m=max(m,step(keep,k.x)*step(1e-4,p)*smoothstep(p+.0007,p*.45,d));}return m;}`;
// Each surface: how many metres one tile covers, and two functions of u (0 to 1 over the tile).
// H is its relief in millimetres. C gives colour, roughness and how deep a pit the point lies in (1 = open).
// `pic` names one of the tiles in tex/: pic(u) is its colour, 1 on average, rel(u) its slope and its height; S says how
// much of that slope the surface takes over.
const SURF = {
  concrete: {
    m: 3.2,
    H: `float crack(vec2 u){vec2 q=u+vec2(fb(u,vec2(9.),41,4),fb(u,vec2(9.),47,4))*.045;float r=abs(gn(q*3.,vec2(3.),43));return smoothstep(.010,.001,r)*smoothstep(.66,.80,vn(u*5.,vec2(5.),44));}
     float pore(vec2 u){vec3 a=wo(u*84.,vec2(84.),3),b=wo(u*210.,vec2(210.),5);return max(step(.962,a.z)*smoothstep(.28,.08,a.x),step(.93,b.z)*smoothstep(.36,.12,b.x)*.5);}
     float H(vec2 u){return fb(u,vec2(5.),1,4)*1.6+fb(u,vec2(70.),9,4)*.55-pore(u)*1.1-crack(u)*1.3;}`,
    C: `float b=fb(u,vec2(3.),21,6),f=fb(u,vec2(48.),25,4),k=pore(u),c=crack(u);a=vec3(.55,.525,.50)*(1.+b*.34+f*.16);a=mix(a,a*vec3(.93,.95,1.05),sat(vn(u*4.,vec2(4.),31)*1.6-.6)*.7);vec3 g=wo(u*320.,vec2(320.),33);a*=1.+(g.z-.5)*.09;a*=1.-.36*k;a*=1.-.42*c;a*=mix(vec3(1.),pic(u.yx*2.+.13),.55);r=.86+f*.1;c0=(1.-.7*k)*(1.-.6*c);`,
    pic: 'stone',
    S: 'vec2 S(vec2 u){return rel(u.yx*2.+.13).yx*.45;}',
  },
  // Concrete poured against boards. Their joints stand as thin fins, their grain is printed in the face, every board has
  // left its own shade, and the ties that held them have left round holes in rows, some of them weeping rust.
  cast: {
    m: 2.4,
    H: `float crack(vec2 u){vec2 q=u+vec2(fb(u,vec2(9.),41,4),fb(u,vec2(9.),47,4))*.045;float r=abs(gn(q*3.,vec2(3.),43));return smoothstep(.007,.001,r)*smoothstep(.74,.84,vn(u*5.,vec2(5.),44));}
     float pore(vec2 u){vec3 a=wo(u*64.,vec2(64.),3),b=wo(u*150.,vec2(150.),5);float k=smoothstep(.42,.62,vn(u*vec2(4.,3.),vec2(4.,3.),58));return max(step(.988,a.z)*smoothstep(.20,.08,a.x),step(1.-.055*k,b.z)*smoothstep(.36,.12,b.x)*.5);}
     vec4 bd(vec2 u){float y=u.y*12.+gn(u*vec2(5.,1.),vec2(5.,1.),51)*.05,j=floor(y),f=fract(y),x=u.x+hs(vec2(1.,j),vec2(64.,12.),52),e=min(f,1.-f),q=abs(fract(x)-.5);return vec4(hs(vec2(0.,j),vec2(64.,12.),53+int(step(.5,fract(x)))),max(smoothstep(.050,.012,e),smoothstep(.0032,.001,q)),j,f);}
     float gr(vec2 u){vec4 b=bd(u);return fb(vec2(u.x+b.x*3.,u.y),vec2(3.,96.),55,4);}
     vec2 tie(vec2 u,out float id){vec2 q=u*vec2(2.,3.)-vec2(.25,.5),i=floor(q),d=(q-i-.5)*vec2(1.2,.8);id=hs(i,vec2(2.,3.),66);return d;}
     float H(vec2 u){vec4 b=bd(u);float id;vec2 t=tie(u,id);float d=length(t);return fb(u,vec2(5.),1,4)*1.2+(b.x-.5)*3.0+gr(u)*.95+b.y*2.8+fb(u,vec2(70.),9,3)*.5-pore(u)*2.2-crack(u)*1.8-smoothstep(.027,.019,d)*(id<.42?1.3:9.)+smoothstep(.040,.030,d)*smoothstep(.022,.030,d)*1.6;}`,
    C: `vec4 d=bd(u);float b=fb(u,vec2(3.),21,6),f=fb(u,vec2(48.),25,4),k=pore(u),c=crack(u),g=gr(u),id;vec2 t=tie(u,id);float h0=smoothstep(.027,.020,length(t));a=vec3(.560,.585,.600)*(1.+b*.30+f*.16)*(.90+.18*d.x)*(1.+g*.12);a=mix(a,a*vec3(1.07,.99,.87),sat(vn(u*4.,vec2(4.),31)*1.6-.7));a*=1.-.34*d.y;a*=1.-.5*k;a*=1.-.5*c;float ru=step(.55,id)*smoothstep(.026,.006,abs(t.x+gn(vec2(u.y*9.,id*9.),vec2(9.,64.),67)*.008))*smoothstep(-.42,-.02,t.y)*step(t.y,.0);a=mix(a,a*vec3(.62,.38,.22),ru*.62);a*=mix(vec3(1.),pic(u),.9);a=mix(a,id<.42?vec3(.47,.47,.455)*(1.+f*.2):vec3(.16,.15,.15),h0*.9);r=.86+f*.1;c0=(1.-.6*k)*(1.-.6*c)*(1.-.35*d.y)*(1.-(id<.42?.12:.75)*h0);`,
    pic: 'cast',
    S: 'vec2 S(vec2 u){return rel(u).xy;}',
  },
  granite: {
    m: 1.6,
    H: `float pit(vec2 u){vec3 k=wo(u*60.,vec2(60.),8);return step(.93,k.z)*smoothstep(.3,.1,k.x);}
     float H(vec2 u){vec3 a=wo(u*170.,vec2(170.),2);return fb(u,vec2(6.),1,3)*.8+a.z*.26+fb(u,vec2(120.),7,3)*.5-pit(u)*.8;}`,
    C: `vec3 A=wo(u*170.,vec2(170.),2),B=wo(u*260.+3.,vec2(260.),12);float b=fb(u,vec2(4.),21,5);a=mix(vec3(.60,.575,.56),vec3(.40,.395,.41),step(.55,A.z));a=mix(a,vec3(.70,.60,.55),step(.84,A.z));a=mix(a,vec3(.12,.115,.13),step(.90,B.z)*smoothstep(.55,.25,B.x));a=mix(a,pic(u*2.)*vec3(.52,.50,.49),.88)*(1.+b*.22);r=.60+.2*A.z;c0=1.-pit(u)*.4;`,
    pic: 'granite',
    S: 'vec2 S(vec2 u){return rel(u*2.).xy*.8;}',
  },
  // squared by hand: the face keeps its hollows and the marks of the chisel
  rock: {
    m: 2.6,
    H: `float H(vec2 u){float a=fb(u,vec2(4.),1,6),r=1.-abs(gn(u*9.+vec2(a),vec2(9.),5))*1.6;vec2 q=u*vec2(34.,34.)+a*1.4;float ch=pow(.5+.5*sin((q.x+q.y)*6.2831853),3.)*sat(vn(u*7.,vec2(7.),8)*2.2-1.);return a*13.+r*4.+ch*1.5+fb(u,vec2(64.),15,4)*2.6;}`,
    C: `float b=fb(u,vec2(3.),21,5),f=fb(u,vec2(60.),25,4);a=vec3(.66,.635,.63)*(1.+b*.26+f*.22);vec3 A=wo(u*220.,vec2(220.),2);a*=1.+(A.z-.5)*.2;a=mix(a,a*vec3(1.05,.98,.88),sat(vn(u*5.,vec2(5.),31)*2.-.9)*.8);a=mix(a,pic(u*2.)*vec3(.50,.485,.475)*(1.+b*.3),.9);r=.88;c0=sat(.75+h*.03);`,
    pic: 'stone',
    S: 'vec2 S(vec2 u){return rel(u*2.).xy;}',
  },
  // Sawn boards, grain along v. The rings of one wide log are cut lengthwise: tall arches down the middle, straight
  // lines to the sides. Rings differ in width and strength, each begins pale and ends in a thin dark line with one sharp
  // edge, and all of them give way to a knot.
  plank: {
    m: 1.5,
    H: `${CHECKS}
     vec3 kn(vec2 u,out float side){vec2 w;vec3 k=wo(u*vec2(9.,3.),vec2(9.,3.),71,w);vec2 d=w*vec2(.111,.333);float a=atan(d.y*.7,d.x);side=sign(w.x);return vec3(step(.52,k.z),length(d*vec2(1.,.72))/(.0105+.0105*fract(k.z*37.))*(1.+.10*sin(a*3.+k.z*40.)),k.z);}
     float ring(vec2 u,out float late){float sd;vec3 k=kn(u,sd);float x=fract(u.x-.32+k.x*sd*exp(-k.y*k.y*.10)*.016)-.5,y=u.y*6.2831853,h=.10+.055*sin(y)+.028*sin(2.*y+1.);float R=sqrt(x*x+h*h)+fb(u,vec2(5.,1.),9,3)*.006+vn(u*vec2(60.,5.),vec2(60.,5.),8)*.0016;float t=R*47.+1.5*vn(vec2(R*13.,.5),vec2(64.,1.),61)+.8*vn(vec2(R*37.,.5),vec2(64.,1.),62),j=floor(t),f=t-j;late=pow(f,2.6)*smoothstep(1.,.94,f)*(.30+.70*hs(vec2(j,0.),vec2(64.,1.),63));return f;}
     float fibre(vec2 u){return vn(u*vec2(420.,7.),vec2(420.,7.),13)*.55+vn(u*vec2(170.,3.),vec2(170.,3.),14)*.45;}
     float H(vec2 u){float l,sd;ring(u,l);vec3 k=kn(u,sd);return l*.9+fibre(u)*.8-checks(u,vec2(9.,2.),17,.62,.0030)*3.5+k.x*smoothstep(1.,.4,k.y)*.8;}`,
    C: `float l,sd;ring(u,l);vec3 k=kn(u,sd);float b=fb(u,vec2(5.,1.),23,4),q=fb(u,vec2(26.,1.),24,3),f=fibre(u),c=checks(u,vec2(9.,2.),17,.62,.0030);a=mix(vec3(.50,.375,.262),vec3(.215,.135,.083),sat(l*1.0));a*=(.72+.56*f)*(1.+b*.42+q*.38);a=mix(a,vec3(dot(a,vec3(.35,.45,.2)))*vec3(1.05,1.02,.98),sat(.30+b*1.3));float K=k.x*smoothstep(1.12,.80,k.y);a=mix(a,a*.62,k.x*smoothstep(2.4,1.0,k.y)*.6);a=mix(a,mix(vec3(.075,.040,.024),vec3(.20,.115,.066),sat(k.y*.8+.18*sin(k.y*13.))),K*.94);a*=mix(vec3(1.),pic(u),.8);a=mix(a,vec3(.03,.02,.015),c);r=.50+.26*f-.10*l;c0=1.-.75*c;`,
    pic: 'boards',
    S: 'vec2 S(vec2 u){return rel(u).xy*.8;}',
  },
  // A round post that has stood in the weather for years: silver outside, brown where the rain does not reach, split
  // along its length by drying. One tile goes once round the post and is four times as tall as it is wide (tall).
  timber: {
    m: 1,
    tall: 4,
    H: `${CHECKS}
     vec3 kn(vec2 u){vec2 w;vec3 k=wo(u*vec2(4.,4.),vec2(4.,4.),75,w);vec2 d=vec2(w.x/4.,w.y*.7);float a=atan(d.y,d.x);return vec3(step(.55,k.z),length(d)/(.022+.022*fract(k.z*37.))*(1.+.16*sin(a*3.+k.z*40.)+.10*sin(a*5.+k.z*90.)),k.z);}
     vec2 flow(vec2 u){vec3 k=kn(u);return u+vec2(gn(u*vec2(3.,3.),vec2(3.,3.),5)*.020+k.x*exp(-k.y*k.y*.12)*.022,0.);}
     float fib(vec2 u){vec2 q=flow(u);return fb(q,vec2(30.,2.),9,5)*(.45+1.1*vn(q*vec2(6.,3.),vec2(6.,3.),12))+fb(q,vec2(7.,1.),19,2)*.45;}
     float deep(vec2 u,float w){return checks(u,vec2(5.,1.),31,.30,w);}
     float split(vec2 u){vec2 q=flow(u);return max(max(deep(q,.0170),checks(q,vec2(13.,3.),35,.62,.0075)),checks(q,vec2(27.,8.),37,.62,.0034)*.8);}
     float H(vec2 u){vec3 k=kn(u);return fib(u)*3.2+vn(flow(u)*vec2(170.,9.),vec2(170.,9.),13)*.9-split(u)*11.-k.x*smoothstep(1.25,.4,k.y)*1.6;}`,
    C: `vec2 q=flow(u);float g=fib(u),f=vn(q*vec2(170.,9.),vec2(170.,9.),13),b=fb(u,vec2(3.,4.),23,4),c=split(u),e=deep(q,.040);vec3 k=kn(u);a=mix(vec3(.105,.066,.042),vec3(.43,.345,.265),sat(.50+g*2.1));a=mix(a,vec3(dot(a,vec3(.4,.4,.2)))*vec3(1.04,1.03,1.05),sat(.35+b*1.9)*.75);a*=.72+.50*f;a=mix(a,vec3(.12,.066,.036),e*.6);float K=k.x*smoothstep(1.3,.75,k.y);a=mix(a,mix(vec3(.040,.024,.015),vec3(.12,.07,.042),sat(k.y*.9+.25*sin(k.y*9.))),K*.92);a*=mix(vec3(1.),pic(vec2(u.x,u.y*4.)),.6);a=mix(a,vec3(.012,.008,.006),c);r=.80+.12*f;c0=1.-.88*c;`,
    pic: 'drift',
    S: 'vec2 S(vec2 u){return rel(vec2(u.x,u.y*4.)).xy*.8;}',
  },
  // cherry bark: satin bands round the trunk, dotted with long pores that lie across it
  bark: {
    m: 0.9,
    H: `float len(vec2 u){vec2 w,p=u*vec2(7.,46.);vec3 k=wo(p,vec2(7.,46.),4,w);return step(.42,k.z)*smoothstep(1.,.25,length(w*vec2(1.3/(.25+k.z*.5),3.2)));}
     float H(vec2 u){float b=fb(u,vec2(3.,9.),1,5),f=abs(gn(u*vec2(9.,2.)+b*.8,vec2(9.,2.),6));return b*9.+len(u)*3.2-smoothstep(.10,.0,f)*7.+fb(u,vec2(22.,60.),9,4)*3.;}`,
    C: `float b=fb(u,vec2(3.,9.),1,5),l=len(u),f=abs(gn(u*vec2(9.,2.)+b*.8,vec2(9.,2.),6)),s=fb(u,vec2(16.,70.),19,4);a=mix(vec3(.235,.155,.155),vec3(.46,.345,.335),sat(.45+b*1.3+s*.7));a=mix(a,vec3(.56,.43,.38),l*.6);a*=1.-.62*smoothstep(.12,.0,f);r=.72+s*.2;c0=1.-.7*smoothstep(.14,.0,f);`,
  },
  paint: {
    m: 0.7,
    H: `float H(vec2 u){return fb(u,vec2(9.),1,3)*.10+fb(u,vec2(64.),4,2)*.035;}`,
    C: `float b=fb(u,vec2(4.),21,5);a=vec3(.985)*(1.+b*.035);r=.34+b*.10+.05*vn(u*90.,vec2(90.),5);c0=1.;`,
  },
  // galvanised steel: the zinc sets in flat crystals, each one a little brighter or duller than the next
  zinc: {
    m: 0.6,
    H: `float H(vec2 u){vec2 q=u+vec2(gn(u*30.,vec2(30.),2),gn(u*30.,vec2(30.),3))*.008;return wo(q*58.,vec2(58.),1).z*.04+fb(u,vec2(8.),6,3)*.14;}`,
    C: `vec2 q=u+vec2(gn(u*30.,vec2(30.),2),gn(u*30.,vec2(30.),3))*.008;vec3 k=wo(q*58.,vec2(58.),1);float b=fb(u,vec2(5.),21,5);a=vec3(.62,.645,.68)*(.93+.13*k.z+b*.22);r=.38+.14*k.z+b*.12;c0=1.;`,
  },
  // stones packed in two sizes, for wherever they are too far to be stones of their own
  gravel: {
    m: 1.8,
    H: `float st(vec2 u,float n,int s,out float id){vec2 w;vec3 k=wo(u*n,vec2(n),s,w);id=k.z;float e=k.y-k.x;return smoothstep(.02,.38,e)*(.72+.28*k.z)+dot(w,vec2(fract(k.z*91.)-.5,k.z-.5))*.5;}
     float P(vec2 u,out float id){float a,b,x=st(u,17.,1,a),y=st(u+.3,31.,2,b)*.62;if(x>y){id=a;return x;}id=b;return y;}
     float H(vec2 u){float i;return P(u,i)*24.+fb(u,vec2(70.),7,3)*2.4;}`,
    C: `float i,p=P(u,i);a=mix(vec3(.46,.44,.46),vec3(.74,.70,.67),i);a=mix(a,vec3(.60,.50,.46),step(.8,fract(i*7.3)));a*=1.+fb(u,vec2(60.),25,3)*.3;a*=mix(.34,1.,smoothstep(.10,.55,p));r=.86;c0=smoothstep(.0,.6,p);`,
  },
  // Shingle: two layings of one beach, the second turned round, so that no stone comes back at the same place; sand has
  // filled the low spots.
  pebble: {
    m: 2.4,
    pic: 'shingle',
    H: `float pick(vec2 u){return smoothstep(-.03,.03,gn(u*5.,vec2(5.),61)+gn(u*23.,vec2(23.),62)*.35);}
     vec2 qa(vec2 u){return u*2.;}
     vec2 qb(vec2 u){return vec2(u.y,-u.x)*2.+vec2(.37,.61);}
     float sand(vec2 u,float z){return smoothstep(-.02,.10,fb(u,vec2(3.),63,4)*.55+.04+.10-z*.42);}
     float H(vec2 u){return fb(u,vec2(6.),7,3)*9.+fb(u,vec2(120.),8,2)*.5;}`,
    S: `vec2 S(vec2 u){vec3 a=rel(qa(u)),b=rel(qb(u));b.xy=vec2(-b.y,b.x);vec3 r=mix(a,b,pick(u));return r.xy*1.15*(1.-.92*sand(u,r.z));}`,
    C: `float k=pick(u),z=mix(rel(qa(u)).z,rel(qb(u)).z,k),q=sand(u,z);a=mix(pic(qa(u)),pic(qb(u)),k)*vec3(.40,.385,.37);a*=mix(.42,1.,smoothstep(.08,.42,z));vec3 g=wo(u*300.,vec2(300.),33);vec3 sd=vec3(.50,.435,.345)*(1.+fb(u,vec2(40.),21,4)*.34)*(.84+.32*g.z);a=mix(a,sd,q);r=mix(.66,.92,q);c0=mix(smoothstep(.0,.40,z),.95,q);h=(mix(z,.5,q)-.5)*30.;`,
  },
  // what the sea has rolled round: fine grain, soft veins, no edges
  cobble: {
    m: 1.1,
    pic: 'stone',
    H: `float H(vec2 u){return fb(u,vec2(9.),1,4)*2.+fb(u,vec2(90.),4,3)*.5;}`,
    S: 'vec2 S(vec2 u){return rel(u*2.).xy*.42;}',
    C: `float b=fb(u,vec2(3.),21,5),v=abs(gn(u*vec2(3.,2.)+b*.6,vec2(3.,2.),24));vec3 g=wo(u*190.,vec2(190.),2);a=vec3(.52,.51,.50)*mix(vec3(1.),pic(u*2.),.55)*(1.+b*.24)*(.90+.20*g.z);a=mix(a,vec3(.70,.69,.67),smoothstep(.030,.006,v)*step(.5,vn(u*2.,vec2(2.),29))*.6);r=.62+.12*g.z;c0=1.;`,
  },
  // Loam between the grass: crumbs, small stones, last year's stalks lying across it, moss where it stays damp.
  earth: {
    m: 1.6,
    H: `float stalk(vec2 u,vec2 n,int s,out float id){vec2 q=u*n,i=floor(q),f=fract(q);float m=0.;id=0.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y),c=i+g,o=hs2(c,n,s),d=f-g-o;float a=hs(c,n,s+7)*6.283,l=.35+.55*hs(c,n,s+9);vec2 e=vec2(cos(a),sin(a));float t=clamp(dot(d,e),-l,l);vec2 w=d-e*t+vec2(-e.y,e.x)*(t*t-l*l*.4)*.35;float r=smoothstep(.055,.020,length(w))*step(.30,hs(c,n,s+11));if(r>m){m=r;id=hs(c,n,s+13);}}return m;}
     float stone(vec2 u,out float id){vec3 k=wo(u*30.,vec2(30.),71);id=k.z;return step(.80,k.z)*sqrt(sat(1.-k.x*k.x*9.));}
     float H(vec2 u){float i;return fb(u,vec2(11.),1,6)*20.+vn(u*150.,vec2(150.),9)*4.+stalk(u,vec2(22.),3,i)*2.6+stalk(u+.31,vec2(34.),17,i)*1.8+stone(u,i)*7.;}`,
    C: `float b=fb(u,vec2(6.),21,6),n=vn(u*170.,vec2(170.),9),i,j,l;a=mix(vec3(.058,.038,.024),vec3(.165,.112,.070),sat(.42+b*1.2+(n-.5)*.55));float t=stone(u,l);a=mix(a,mix(vec3(.20,.19,.19),vec3(.38,.35,.32),fract(l*17.)),step(.05,t));a=mix(a,mix(vec3(.050,.085,.018),vec3(.115,.150,.032),n),smoothstep(.50,.72,vn(u*7.,vec2(7.),33)*.7+b*.5)*.85);float p=stalk(u,vec2(22.),3,i),q=stalk(u+.31,vec2(34.),17,j);a=mix(a,mix(vec3(.20,.145,.080),vec3(.42,.335,.200),i),p*.9);a=mix(a,mix(vec3(.14,.105,.060),vec3(.33,.26,.15),j),q*.7);r=.93-.2*p;c0=sat(.45+h*.03+.3*n);`,
  },
  // old steel by the sea
  rust: {
    m: 0.9,
    pic: 'rust',
    H: `float H(vec2 u){return fb(u,vec2(60.),4,3)*.3;}`,
    S: 'vec2 S(vec2 u){return rel(u).xy*.8;}',
    C: `float b=fb(u,vec2(3.),21,5);a=pic(u)*vec3(.185,.150,.140)*(1.+b*.3);r=.80+.1*b;c0=smoothstep(.0,.5,rel(u).z+.15);`,
  },
};
// One photograph-like tile each, taken apart and put together again beforehand (tex/README.md). They are only needed while
// the surfaces are baked. Without them the station still stands, only plainer.
const PICS = {};
{
  const size = PHONE || Q.get('q') === 'phone' ? { resizeWidth: 512, resizeHeight: 512 } : {},
    get = async (f, space) => {
      let t;
      try {
        const r = await fetch(new URL(`./tex/${f}.jpg`, import.meta.url));
        if (!r.ok) throw r.status;
        t = new THREE.Texture(
          await createImageBitmap(await r.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...size }),
        );
        t.flipY = false;
        t.generateMipmaps = true;
        t.minFilter = THREE.LinearMipmapLinearFilter;
      } catch {
        t = new THREE.DataTexture(new Uint8Array(space ? [137, 137, 137, 255] : [128, 128, 128, 255]), 1, 1);
      }
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      if (space) t.colorSpace = space;
      t.needsUpdate = true;
      return t;
    };
  for (const n of ['shingle', 'stone', 'cast', 'granite', 'boards', 'drift', 'rust']) PICS[n] = Promise.all([get(n, THREE.SRGBColorSpace), get(n + '-n')]);
}
// once every surface is baked they can go
export const tidy = async () => {
  for (const n in PICS)
    for (const t of await PICS[n]) {
      t.dispose();
      t.image?.close?.();
    }
  for (const n in relief) relief[n].dispose();
};
const VS = 'in vec3 position;out vec2 u;void main(){u=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}';
let R = null,
  QL = null,
  quad = null;
export const pass = (target, material) => {
  quad = quad || new THREE.FullScreenQuad();
  quad.material = material;
  const was = R.getRenderTarget();
  R.setRenderTarget(target);
  quad.render(R);
  R.setRenderTarget(was);
};
export const raw = (fragmentShader, uniforms = {}, o = {}) =>
  new THREE.RawShaderMaterial({
    glslVersion: '300 es',
    vertexShader: VS,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
    ...o,
  });
// A surface is baked in three steps with one picture each: how high every point lies, then its colour, then which way it
// faces, how rough it is and how deep in a pit. (All at once would be a shader with two outputs, and Windows translates
// those a second time, on the main line, at the moment they are first used: that alone stopped the ride for seconds.)
// The height travels as the bits of a float, in a picture that every card can draw into.
const baked = {},
  relief = {};
const surface = (n, colour, o) => {
  const t = new THREE.WebGLRenderTarget(n, n, { depthBuffer: false, generateMipmaps: true });
  t.texture.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.texture.wrapS = t.texture.wrapT = THREE.RepeatWrapping;
  t.texture.minFilter = THREE.LinearMipmapLinearFilter;
  t.texture.anisotropy = QL.name === 'phone' ? 4 : 16;
  Object.assign(t.texture, o);
  R.initRenderTarget(t);
  return t;
};
export const bake = (name) => {
  if (baked[name]) return baked[name];
  const s = SURF[name],
    n = ['paint', 'zinc', 'bark', 'rust', 'cobble'].includes(name) ? Math.min(1024, QL.tex) : QL.tex,
    [a, b] = [surface(n, true), surface(n, false)],
    h = (relief[n] ||= new THREE.WebGLRenderTarget(n, n, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })),
    U = { hT: { value: h.texture }, tC: { value: null }, tN: { value: null } },
    head = `${LIB}${
      s.pic
        ? `uniform sampler2D tC,tN;vec3 pic(vec2 u){return texture(tC,u).rgb*4.;}
   vec3 rel(vec2 u){vec3 k=texture(tN,u).xyz;vec2 n=k.xy*2.-1.;return vec3(-n/sqrt(max(.05,1.-dot(n,n))),k.z);}`
        : ''
    }${s.H}${s.S || 'vec2 S(vec2 u){return vec2(0.);}'}
   uniform highp sampler2D hT;float up(int x,int y){uvec4 k=uvec4(texelFetch(hT,(ivec2(gl_FragCoord.xy)+ivec2(x,y))%${n},0)*255.+.5);return uintBitsToFloat(k.x|k.y<<8|k.z<<16|k.w<<24);}
   in vec2 u;out vec4 o;`,
    M = [
      raw(`${head}void main(){uint k=floatBitsToUint(H(u));o=vec4(k&255u,(k>>8)&255u,(k>>16)&255u,k>>24)/255.;}`, U),
      raw(`${head}void main(){vec3 a;float r,c0,h=up(0,0);{${s.C}}o=vec4(clamp(a,0.,1.),sat(.5+h*.03));}`, U),
      raw(
        `${head}void main(){float h=up(0,0),k=.001*${n.toFixed(1)}/${s.m.toFixed(2)};vec2 g=vec2(up(1,0)-h,up(0,1)-h)*k;g.y/=${(s.tall || 1).toFixed(1)};g+=S(u);
        vec3 n=normalize(vec3(-g,1.));vec3 a;float r,c0;{${s.C}}o=vec4(n.xy*.5+.5,clamp(r,.03,1.),sat(c0));}`,
        U,
      ),
    ],
    T = [h, a, b];
  M.forEach((m, i) => ask(m, T[i]));
  job(name, async () => {
    if (s.pic) {
      const P = await PICS[s.pic];
      [U.tC.value, U.tN.value] = P;
      for (const t of P) {
        if (R.properties.get(t).__webglTexture) continue;
        R.initTexture(t);
        await gate();
      }
    }
    for (let i = 0; i < 3; i++) await strips(T[i], M[i]);
    M.forEach((m) => m.dispose());
  });
  return (baked[name] = { a: a.texture, b: b.texture, m: s.m });
};
// a picture that is drawn once, while the station is being made ready
const once = (t, fragment) => {
  const m = raw(fragment);
  ask(m, t);
  job('once', async () => {
    await strips(t, m);
    m.dispose();
  });
  return t.texture;
};
// soft noise in four channels for whatever has to vary over metres
const noise = () => {
  const t = surface(256, false, { anisotropy: 1 });
  return once(t, `${LIB}in vec2 u;out vec4 o;void main(){o=.5+.9*vec4(fb(u,vec2(4.),1,5),fb(u,vec2(8.),11,5),fb(u,vec2(5.),21,4),fb(u,vec2(16.),31,3));}`);
};

// ---------------------------------------------------------------- the material everything shares
// Every material of the station reads these same objects; light.js, water.js and frame.js fill them in.
export const shared = {
  uNoise: { value: null },
  uAO: { value: null },
  uAOk: { value: new THREE.Vector4(1, 1, 0, 0) }, // 1/width, 1/height, contact shade is ready, sun shade is ready
  uSM: { value: null },
  uCaus: { value: null },
  uRound: { value: null }, // the finished station all round, a cube that coach.js draws
  uTime: { value: 0 },
  uVeil: { value: 0 }, // the clock of the clouds whose shadows pass over (light.js)
  uGI: { value: null }, // the light between all things, a lattice that bounce.js brings
};
// light.js puts the GLSL of the sun's shadow here before the first material is made
// and bounce.js that of the light from everything else
export const glsl = { sun: '', bounce: '' };
export const setup = (renderer, ql) => {
  R = renderer;
  QL = ql;
  open(R);
  shared.uNoise.value = noise();
};
// how many metres of sea the moving wave texture covers before it repeats
export const WA = 6.4;
// Where a part of a rig stands (rig.js): three rows of its matrix, read from a small table.
export const RIG = `attribute float pi;uniform highp sampler2D rigT;
  mat4 rig(float k){int i=int(k+.5);vec4 a=texelFetch(rigT,ivec2(0,i),0),b=texelFetch(rigT,ivec2(1,i),0),c=texelFetch(rigT,ivec2(2,i),0);
    return mat4(a.x,b.x,c.x,0.,a.y,b.y,c.y,0.,a.z,b.z,c.z,0.,a.w,b.w,c.w,1.);}`;
const VARY = 'varying vec3 vLp;varying vec3 vLn;varying vec3 vWp;varying vec4 vTint;';
const cache = new Map();
/* surf('concrete', { tint, rough, bump, metal, wear, wet, ... })
   Texture comes from the part's own space, along the axis its face looks to: no seams, and no two parts alike.
   wear: how pale the bevels are rubbed. wet: the tide reaches it (algae, a damp band, caustics).
   run: rain has drawn streaks down it from the ledge above. silver: grey where the sun has bleached it.
   room: it may stand under the roof of the shelter, where the sunny platform lights it from below. */
/* `more` as for dress(), with `own` for its uniforms */
export const surf = (name, o = {}, more = {}) => {
  const key = name + (more.id || '') + JSON.stringify(o, (k, v) => (v && v.isTexture ? v.uuid : v));
  if (cache.has(key)) return cache.get(key);
  const {
      tint = '#fff',
      rough = 1,
      bump = 1,
      metal = 0,
      wear = 0,
      wet = 0,
      scale = 1,
      coat = 0,
      coatRough = 0.06,
      env = 1,
      dirt = 0.5,
      run = 0,
      silver = 0,
      room = 0,
      weed = 1,
      ...rest
    } = o,
    t = bake(name),
    P = { color: tint, roughness: rough, metalness: metal, envMapIntensity: env, ...rest },
    m = coat
      ? new THREE.MeshPhysicalMaterial({ ...P, clearcoat: coat, clearcoatRoughness: coatRough })
      : new THREE.MeshStandardMaterial(P);
  if (wet) m.defines = { ...m.defines, WET: '' };
  if (!weed) m.defines = { ...m.defines, CLEAN: '' };
  if (run) m.defines = { ...m.defines, RUN: '' };
  if (silver) m.defines = { ...m.defines, SILVER: '' };
  if (room) m.defines = { ...m.defines, ROOM: '' };
  dress(
    m,
    {
      ...more.own,
      tA: { value: t.a },
      tB: { value: t.b },
      sK: { value: new THREE.Vector4(1 / (t.m * scale), bump, wear, dirt) },
    },
    more,
  );
  cache.set(key, m);
  return m;
};
// Put the station's light on any standard material. `more` adds pieces of GLSL: vars, vhead, vnormal, vert for the vertex
// side, head, map, rough, normal, light, out for the fragment side; give it an `id` so that programs are not mixed up.
export const dress = (m, own = {}, more = {}) => {
  m.customProgramCacheKey = () =>
    'st' + (own.tA ? 't' : 'p') + ['WET', 'RUN', 'SILVER', 'ROOM', 'CLEAN'].filter((k) => m.defines?.[k] === '').join('') + (more.id || '');
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, own, shared);
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        #ifdef PART
        attribute vec3 lp;attribute vec3 ln;attribute vec4 tint;
        #endif
        #ifdef RIG
        ${RIG}
        #endif
        ${VARY}${more.vars || ''}${more.vhead || ''}`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        #ifdef RIG
        mat4 rigM=rig(pi);objectNormal=normalize(mat3(rigM)*(objectNormal/max(vec3(1e-9),vec3(dot(rigM[0],rigM[0]),dot(rigM[1],rigM[1]),dot(rigM[2],rigM[2])))));
        #endif
        ${more.vnormal || ''}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef RIG
        transformed=(rigM*vec4(transformed,1.)).xyz;
        #endif
        ${more.vert || ''}`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {vec4 wq=vec4(transformed,1.);vTint=vec4(1.);
        #ifdef USE_INSTANCING
          wq=instanceMatrix*wq;
          vec3 is=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
          vLp=position*is+fract(instanceMatrix[3].xyz*vec3(17.31,9.77,23.11))*7.;
        #else
          vLp=position;
        #endif
        vLn=objectNormal;
        #ifdef PART
          vLp=lp;vLn=ln;vTint=tint;
        #endif
        #ifdef RIG
          vTint.rgb*=texelFetch(rigT,ivec2(3,int(pi)),0).rgb;
        #endif
        vWp=(modelMatrix*wq).xyz;}`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${VARY}${more.vars || ''}
        uniform sampler2D uNoise,uAO,uCaus;uniform float uTime;
        #define WA ${WA.toFixed(3)}
        ${own.tA ? 'uniform sampler2D tA,tB;uniform vec4 sK;' : ''}
        float gSun=1.,gCav=1.;vec4 gMac;${glsl.sun}${glsl.bounce}
        // a direction of the camera's in the world; a crease without a normal looks up
        vec3 outward(vec3 n){n=inverseTransformDirection(n,viewMatrix);return dot(n,n)>.5?n:vec3(0.,1.,0.);}
        // the net of light under the waves: where two sheets of it agree, a fine line is left
        float net(vec2 x){return min(texture2D(uCaus,x/(WA*.52)).r,texture2D(uCaus,mat2(.8,.6,-.6,.8)*x/(WA*.37)+.37).r);}${more.head || ''}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        gMac=texture2D(uNoise,vWp.xz*.061+vWp.y*vec2(.043,.071));
        ${
          own.tA
            ? `vec3 aLn=abs(vLn),ldx=dFdx(vLp),ldy=dFdy(vLp);vec2 suv,sdx,sdy;
        if(aLn.y>aLn.x&&aLn.y>aLn.z){suv=vLp.xz;sdx=ldx.xz;sdy=ldy.xz;}else if(aLn.x>aLn.z){suv=vLp.zy;sdx=ldx.zy;sdy=ldy.zy;}else{suv=vLp.xy;sdx=ldx.xy;sdy=ldy.xy;}
        suv*=sK.x;sdx*=sK.x;sdy*=sK.x;
        vec4 sA=textureGrad(tA,suv,sdx,sdy),sB=textureGrad(tB,suv,sdx,sdy);gCav=sB.a;
        diffuseColor.rgb*=sA.rgb*vTint.rgb*(.93+.14*gMac.r);
        float edge=smoothstep(.02,.34,1.-max(aLn.x,max(aLn.y,aLn.z)));
        diffuseColor.rgb=mix(diffuseColor.rgb,min(vec3(1.),diffuseColor.rgb*1.5+.06),edge*sK.z*vTint.a*smoothstep(.30,.75,sA.a+gMac.g*.5-.2));
        diffuseColor.rgb*=mix(vec3(1.),mix(vec3(.60,.58,.66),vec3(1.),smoothstep(.18,.62,gMac.b*.7+sA.a*.5)),sK.w);`
            : 'diffuseColor.rgb*=vTint.rgb;'
        }
        #ifdef RUN
        // rain off the ledge above: dark threads that gather in places, now and then a white one of lime
        {float led=vWp.z>-10.6?.89:2.47,h=max(0.,led-vWp.y),sx=(vWp.x+vWp.z)*.9;
        float wh=smoothstep(.42,.66,texture2D(uNoise,vec2(sx*.17,.4)).r),
          s1=smoothstep(.56,.74,texture2D(uNoise,vec2(sx*1.15,vWp.y*.018)).a)*smoothstep(1.7,.2,h/(.4+1.2*texture2D(uNoise,vec2(sx*.7,.7)).b))*(.25+.75*wh),
          s2=smoothstep(.62,.78,texture2D(uNoise,vec2(sx*.8+.5,vWp.y*.012+.2)).a)*smoothstep(.9,.05,h)*(1.-wh),s3=smoothstep(.09,.0,h);
        diffuseColor.rgb*=mix(vec3(1.),vec3(.40,.39,.40),clamp(s1*.9+s3*.55,0.,1.)*(1.-abs(vLn.y)));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80,.80,.78),s2*.5*(1.-abs(vLn.y)));}
        #endif
        #ifdef WET
        // the tide: a dark glossy band, a thin line of weed at the water, green fading out below it
        float tideY=vWp.y+(gMac.g-.5)*.16+(gMac.a-.5)*.05,damp=smoothstep(.17,.10,tideY),weed=smoothstep(.065,.03,tideY)*smoothstep(-.30,-.02,tideY),grow=${own.tA ? '.35+1.3*sA.a' : '1.'};
        #ifdef CLEAN
        weed*=.12;
        #endif
        diffuseColor.rgb*=mix(vec3(1.),vWp.y<-.02?vec3(.90,.98,.96):vec3(.50,.50,.49),damp);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.075,.135,.045)*grow,weed*(vWp.y<0.?.45-.35*vLn.y:.82)*(1.-.75*step(.5,vLn.y)));
        #endif
        #ifdef SILVER
        // the camera never turns, so directions seen from it are the world's
        {float q=smoothstep(-.35,.85,dot(normalize(vNormal),vec3(-.75,.25,.61)));vec3 g=vec3(dot(diffuseColor.rgb,vec3(.35,.45,.2)));diffuseColor.rgb=mix(diffuseColor.rgb*vec3(1.,.93,.86),g*vec3(1.22,1.23,1.27)+.012,q*.85);}
        #endif
        ${more.map || ''}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        ${own.tA ? 'roughnessFactor=clamp(roughnessFactor*sB.b*1.35,.04,1.);' : ''}
        #ifdef WET
        roughnessFactor=mix(roughnessFactor,.14,damp*step(.0,vWp.y)*.9);
        #endif
        ${more.rough || ''}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec3 geoN=normal;
        ${
          own.tA
            ? `{vec2 nm=(sB.xy*2.-1.)*sK.y;vec3 q0=dFdx(-vViewPosition),q1=dFdy(-vViewPosition),q1p=cross(q1,normal),q0p=cross(normal,q0);vec3 T=q1p*sdx.x+q0p*sdy.x,B=q1p*sdx.y+q0p*sdy.y;float dt=max(dot(T,T),dot(B,B));float sc=dt==0.?0.:inversesqrt(dt);normal=normalize(T*(nm.x*sc)+B*(nm.y*sc)+normal*sqrt(max(.05,1.-dot(nm,nm))));}`
            : ''
        }
        ${more.normal || ''}`,
      )
      .replace(
        '#include <lights_fragment_begin>',
        `gSun=sunAt(vWp,inverseTransformDirection(geoN,viewMatrix));
        #ifdef WET
        // under water the sun arrives gathered into lines by the waves above
        if(vWp.y<.02)gSun*=mix(1.,.80+.62*min(2.2,max(0.,net(vWp.xz-vWp.y*vec2(.8,-.5))-.62)),smoothstep(.02,-.09,vWp.y));
        #endif
        ${more.light || ''}\n` +
          THREE.ShaderChunk.lights_fragment_begin.replace(
            'getDirectionalLightInfo( directionalLight, directLight );',
            'getDirectionalLightInfo( directionalLight, directLight );directLight.color*=gSun;',
          ),
      )
      .replace(
        '#include <lights_fragment_maps>',
        // what comes from all round: looked up for this very place, and where the sky is hidden the mirror shows what hides it
        `around(vWp+outward(geoN)*.22);
        ` +
          THREE.ShaderChunk.lights_fragment_maps
            .replace('irradiance += getIBLIrradiance( geometryNormal );', 'irradiance+=PI*falls(outward(geometryNormal));')
            .replace(
              'radiance += iblRadiance;',
              '{vec3 rW=outward(reflect(-geometryViewDir,geometryNormal));radiance+=mix(comes(rW),iblRadiance,open(rW));}',
            )
            .replace(
              'clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );',
              '{vec3 rW=outward(reflect(-geometryViewDir,geometryClearcoatNormal));clearcoatRadiance+=mix(comes(rW),getIBLRadiance(geometryViewDir,geometryClearcoatNormal,material.clearcoatRoughness),open(rW));}',
            ),
      )
      .replace(
        '#include <aomap_fragment>',
        `{float ao=uAOk.z>.5?texture2D(uAO,gl_FragCoord.xy*uAOk.xy).r:1.;
        ${more.rim ? '// at the rim of a thin board the shade belongs to what lies behind it: take the lightest of the neighbours\n        if(uAOk.z>.5)for(int i=0;i<4;i++)ao=max(ao,texture2D(uAO,(gl_FragCoord.xy+vec2(i<2?1.5:-1.5,i%2==0?1.5:-1.5))*uAOk.xy).r);' : ''}
        ao*=mix(1.,gCav,.75);
        // what the sky cannot reach goes violet before it goes dark
        reflectedLight.indirectDiffuse*=pow(vec3(ao),vec3(1.04,1.10,.94));
        float so=clamp(pow(saturate(dot(normal,normalize(vViewPosition)))+ao,exp2(-16.*material.roughness-1.))-1.+ao,0.,1.);reflectedLight.indirectSpecular*=so;
        #ifdef USE_CLEARCOAT
        clearcoatSpecularIndirect*=ao;
        #endif
        #ifdef WET
        // light thrown back up by the waves, moving on whatever stands over them
        if(vWp.y>.0&&vWp.y<1.9){vec3 Nw=inverseTransformDirection(geoN,viewMatrix);float c=net(vec2(vWp.x+vWp.z*.7,vWp.y*1.9)*.85);reflectedLight.directDiffuse+=BRDF_Lambert(diffuseColor.rgb)*vec3(.40,.46,.46)*min(1.3,max(0.,c-.55))*.9*smoothstep(1.9,.1,vWp.y)*(1.-abs(Nw.y))*step(-.2,Nw.z);}
        #endif
        #ifdef ROOM
        {vec3 q=smoothstep(vec3(-2.62,2.5,-18.9),vec3(-2.30,2.6,-18.6),vWp)*smoothstep(vec3(2.82,5.05,-16.1),vec3(2.50,4.9,-16.9),vWp),Nw=inverseTransformDirection(normal,viewMatrix);
        // what the bright slabs in front throw in under the roof, and the sky through the windows on whatever faces them
        vec3 up=vec3(1.55,1.38,1.16)*(.42-.40*Nw.y+.38*Nw.z)*mix(1.,.62,smoothstep(3.6,5.,vWp.y)),wn=vec3(.55,.80,1.)*max(0.,-Nw.z)*1.4;
        reflectedLight.indirectDiffuse+=BRDF_Lambert(diffuseColor.rgb)*(max(up,0.)+wn)*q.x*q.y*q.z*mix(.55,1.,ao)*.7;}
        #endif
        ${more.out || ''}}`,
      );
  };
  return m;
};

// ---------------------------------------------------------------- shapes
const V3 = THREE.Vector3;
export const geo = (P, N, I) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(I);
  return g;
};
// A box with its edges taken off. Each corner is three points that keep the normals of their own faces, so the light
// rolls over the edge as if it were round: 44 triangles.
export const rbox = (w, h, d, r = 0.01) => {
  r = Math.min(r, w * 0.49, h * 0.49, d * 0.49);
  const H = [w / 2, h / 2, d / 2],
    P = [],
    N = [],
    I = [],
    // the point of corner s that belongs to the face across axis a
    at = (s, a) => (((s[0] > 0) << 2) | ((s[1] > 0) << 1) | (s[2] > 0)) * 3 + a;
  for (let k = 0; k < 8; k++) {
    const s = [k & 4 ? 1 : -1, k & 2 ? 1 : -1, k & 1 ? 1 : -1];
    for (let a = 0; a < 3; a++)
      for (let i = 0; i < 3; i++) {
        P.push(s[i] * (H[i] - (i === a ? 0 : r)));
        N.push(i === a ? s[i] : 0);
      }
  }
  const p = (i) => new V3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]),
    // wind a polygon so that it looks along n
    face = (L, n) => {
      const f = p(L[1]).sub(p(L[0])).cross(p(L[2]).sub(p(L[0]))),
        q = f.dot(n) > 0 ? L : [...L].reverse();
      for (let i = 2; i < q.length; i++) I.push(q[0], q[i - 1], q[i]);
    },
    corner = (a, sa, b, sb, c, sc) => {
      const t = [0, 0, 0];
      t[a] = sa;
      t[b] = sb;
      t[c] = sc;
      return t;
    };
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3,
      c = (a + 2) % 3;
    for (const s of [-1, 1]) {
      const n = new V3(...corner(a, s, b, 0, c, 0));
      face(
        [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([u, v]) => at(corner(a, s, b, u, c, v), a)),
        n,
      );
      // the edge this face shares with its neighbour across b
      for (const u of [-1, 1]) {
        const lo = corner(a, s, b, u, c, -1),
          hi = corner(a, s, b, u, c, 1);
        face([at(lo, a), at(hi, a), at(hi, b), at(lo, b)], new V3(...corner(a, s, b, u, c, 0)));
      }
    }
  }
  for (let k = 0; k < 8; k++)
    face([k * 3, k * 3 + 1, k * 3 + 2], new V3(k & 4 ? 1 : -1, k & 2 ? 1 : -1, k & 1 ? 1 : -1));
  return geo(P, N, I);
};
// a closed outline (list of [x, y], anticlockwise) with its outward normals
export const outline = (pts) => {
  const n = pts.length;
  return pts.map(([x, y], i) => {
    const [ax, ay] = pts[(i + n - 1) % n],
      [bx, by] = pts[(i + 1) % n],
      l1 = Math.hypot(x - ax, y - ay) || 1,
      l2 = Math.hypot(bx - x, by - y) || 1,
      nx = (y - ay) / l1 + (by - y) / l2,
      ny = -(x - ax) / l1 - (bx - x) / l2,
      l = Math.hypot(nx, ny) || 1;
    return { x, y, nx: nx / l, ny: ny / l };
  });
};
export const roundRect = (w, h, r, k = 8) => {
  const P = [];
  for (const [cx, cy, a0] of [
    [w / 2 - r, h / 2 - r, 0],
    [-w / 2 + r, h / 2 - r, 1],
    [-w / 2 + r, -h / 2 + r, 2],
    [w / 2 - r, -h / 2 + r, 3],
  ])
    for (let i = 0; i <= k; i++) {
      const a = ((a0 + i / k) * Math.PI) / 2;
      P.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  return P;
};
export const circle = (r, k = 40) =>
  Array.from({ length: k }, (_, i) => [Math.cos((i / k) * 6.28318531) * r, Math.sin((i / k) * 6.28318531) * r]);
// An outline carried through a profile: rows of [how far out, z, and the normal's (out, z)], closed by flat caps.
export const loft = (pts, prof, o = {}) => {
  const L = outline(pts),
    n = L.length,
    P = [],
    N = [],
    I = [];
  prof.forEach(([out, z, no, nz], j) => {
    for (const p of L) {
      P.push(p.x + p.nx * out, p.y + p.ny * out, z);
      N.push(p.nx * no, p.ny * no, nz);
    }
    if (!j) return;
    for (let i = 0; i < n; i++) {
      const a = (j - 1) * n + i,
        b = (j - 1) * n + ((i + 1) % n);
      I.push(a, b, b + n, a, b + n, a + n);
    }
  });
  const cap = (j, s) => {
    const [out, z] = prof[j],
      g = new THREE.ShapeGeometry(
        new THREE.Shape(L.map((p) => new THREE.Vector2(p.x + p.nx * out, p.y + p.ny * out))),
      ),
      q = g.attributes.position,
      f = g.index.array,
      at = P.length / 3;
    for (let i = 0; i < q.count; i++) {
      P.push(q.getX(i), q.getY(i), z);
      N.push(0, 0, s);
    }
    for (let i = 0; i < f.length; i += 3) I.push(at + f[i], at + f[i + (s > 0 ? 1 : 2)], at + f[i + (s > 0 ? 2 : 1)]);
  };
  if (o.back !== false) cap(0, -1);
  if (o.front !== false) cap(prof.length - 1, 1);
  return geo(P, N, I);
};
// a slab with a round edge front and back
export const plaque = (pts, t, r, k = 4, o) => {
  const prof = [];
  for (const s of [-1, 1])
    for (let i = 0; i <= k; i++) {
      const a = ((s < 0 ? i / k - 1 : i / k) * Math.PI) / 2;
      prof.push([-r + Math.cos(a) * r, s * (t / 2 - r) + Math.sin(a) * r, Math.cos(a), Math.sin(a)]);
    }
  return loft(pts, prof, o);
};
// turned on a lathe: rows of [radius, height] from the bottom up; edges sharper than 40 degrees stay sharp
export const lathe = (rows, k = 24) => {
  const P = [],
    N = [],
    I = [],
    n = (a, b) => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
    };
  for (let j = 0; j < rows.length - 1; j++) {
    const [r0, y0] = rows[j],
      [r1, y1] = rows[j + 1],
      m = n(rows[j], rows[j + 1]),
      soft = (q) => {
        if (!q || m[0] * q[0] + m[1] * q[1] < 0.766) return m;
        const l = Math.hypot(m[0] + q[0], m[1] + q[1]);
        return [(m[0] + q[0]) / l, (m[1] + q[1]) / l];
      },
      na = soft(j ? n(rows[j - 1], rows[j]) : null),
      nb = soft(rows[j + 2] ? n(rows[j + 1], rows[j + 2]) : null),
      at = P.length / 3;
    for (let i = 0; i <= k; i++) {
      const a = (i / k) * 6.28318531,
        c = Math.cos(a),
        s = Math.sin(a);
      P.push(r0 * c, y0, r0 * s, r1 * c, y1, r1 * s);
      N.push(na[0] * c, na[1], na[0] * s, nb[0] * c, nb[1], nb[0] * s);
      if (i) {
        const b = at + (i - 1) * 2;
        I.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
      }
    }
  }
  return geo(P, N, I);
};
export const rod = (r, h, k = 16, e = Math.min(0.004, r * 0.3)) =>
  lathe(
    [
      [0, -h / 2],
      [r - e, -h / 2],
      [r, -h / 2 + e],
      [r, h / 2 - e],
      [r - e, h / 2],
      [0, h / 2],
    ],
    k,
  );
// a round post from the ground up, a little uneven; one tile of `timber` goes round it, so the
// grain has no seam
export const log = (r0, r1, h, { k = 40, rows = 24, wob = 0.02, seed = 1 } = {}) => {
  const P = [],
    I = [],
    A = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= k; i++) {
      const v = j / rows,
        a = (i / k) * 6.28318531,
        q = (i % k) / k * 6.28318531,
        b = r0 + (r1 - r0) * v,
        r = b * (1 + wob * (Math.sin(q * 2 + seed + v * 3) * 0.5 + Math.sin(q * 3 - seed * 2 + v * h * 1.7) * 0.4 + Math.sin(q * 7 + seed) * 0.18));
      // it starts at the back, where nobody looks
      P.push(-Math.sin(a) * r, v * h, -Math.cos(a) * r);
      A.push(i / k, (v * h) / (6.28318531 * r0 * 4), 0);
      if (i && j) {
        const c = j * (k + 1) + i,
          d = c - k - 1;
        I.push(c - 1, d, c, c - 1, d - 1, d);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  const N = g.attributes.normal;
  for (let j = 0; j <= rows; j++) {
    const a = j * (k + 1),
      b = a + k,
      v = new V3().fromBufferAttribute(N, a).add(new V3().fromBufferAttribute(N, b)).normalize();
    N.setXYZ(a, v.x, v.y, v.z);
    N.setXYZ(b, v.x, v.y, v.z);
  }
  g.setAttribute('lp', new THREE.Float32BufferAttribute(A, 3));
  g.setAttribute('ln', new THREE.Float32BufferAttribute(A.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  return g;
};
export const ball = (r, k = 16) => new THREE.SphereGeometry(r, k, Math.max(6, k >> 1));
export const pipe = (pts, r, k = 10, n) =>
  new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(
      pts.map((p) => (p.isVector3 ? p : new V3(...p))),
      false,
      'centripetal',
    ),
    n || pts.length * 6,
    r,
    k,
  );

// ---------------------------------------------------------------- parts, merged by material
// Every part keeps its own local position and normal, so that texture and worn edges stay with it after the merge.
const M4 = new THREE.Matrix4(),
  QU = new THREE.Quaternion(),
  EU = new THREE.Euler(),
  COL = new THREE.Color();
let seed = 5;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
// one geometry out of many; with `pi` every vertex also knows which part it came with, and `uv` is moved into the part's
// own corner of a shared picture
export const fuse = (L) => {
  let nv = 0,
    ni = 0;
  for (const { g } of L) {
    nv += g.attributes.position.count;
    ni += g.index ? g.index.count : g.attributes.position.count;
  }
  const P = new Float32Array(nv * 3),
    N = new Float32Array(nv * 3),
    A = new Float32Array(nv * 3),
    B = new Int8Array(nv * 4),
    T = new Uint8Array(nv * 4),
    I = new Uint32Array(ni),
    nm = new THREE.Matrix3(),
    v = new V3(),
    w = new V3(),
    sc = new V3();
  const K = L[0].pi === undefined ? null : new Uint16Array(nv),
    UV = L[0].cell ? new Float32Array(nv * 2) : null;
  let a = 0,
    i = 0;
  for (const { g, m, tint, worn, grain, still, pi, cell } of L) {
    const p = g.attributes.position,
      n = g.attributes.normal,
      lp = g.attributes.lp,
      ln = g.attributes.ln,
      own = g.attributes.tint,
      off = still ? [0, 0, 0] : [rnd() * 9, rnd() * 9, rnd() * 9],
      flip = m.determinant() < 0;
    sc.setFromMatrixScale(m);
    COL.set(tint ?? '#fff');
    const c = [COL.r, COL.g, COL.b].map((q) => Math.round(Math.min(1, q) * 255));
    nm.getNormalMatrix(m);
    for (let k = 0; k < p.count; k++) {
      const j = a + k;
      v.fromBufferAttribute(p, k);
      w.fromBufferAttribute(n, k);
      let q = [v.x * sc.x, v.y * sc.y, v.z * sc.z],
        e = [w.x, w.y, w.z];
      if (grain === 'x') {
        q = [q[1], q[0], q[2]];
        e = [e[1], e[0], e[2]];
      } else if (grain === 'z') {
        q = [q[0], q[2], q[1]];
        e = [e[0], e[2], e[1]];
      }
      if (lp) {
        q = [lp.getX(k), lp.getY(k), lp.getZ(k)];
        e = [ln.getX(k), ln.getY(k), ln.getZ(k)];
      }
      v.applyMatrix4(m).toArray(P, j * 3);
      w.applyMatrix3(nm).normalize().toArray(N, j * 3);
      for (let d = 0; d < 3; d++) {
        A[j * 3 + d] = q[d] + off[d];
        B[j * 4 + d] = e[d] * 127;
        T[j * 4 + d] = own ? c[d] * own.getComponent(k, d) : c[d];
      }
      T[j * 4 + 3] = worn * 255 * (own?.itemSize > 3 ? own.getW(k) : 1);
      if (K) K[j] = pi;
      if (UV) {
        UV[j * 2] = cell.u + g.attributes.uv.getX(k) * cell.du;
        UV[j * 2 + 1] = cell.v + g.attributes.uv.getY(k) * cell.dv;
      }
    }
    const x = g.index?.array,
      nn = x ? x.length : p.count;
    for (let k = 0; k < nn; k += 3) {
      const q = (d) => a + (x ? x[k + d] : k + d);
      I[i++] = q(0);
      I[i++] = q(flip ? 2 : 1);
      I[i++] = q(flip ? 1 : 2);
    }
    a += p.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.setAttribute('lp', new THREE.BufferAttribute(A, 3));
  g.setAttribute('ln', new THREE.BufferAttribute(B, 4, true));
  g.setAttribute('tint', new THREE.BufferAttribute(T, 4, true));
  if (K) g.setAttribute('pi', new THREE.BufferAttribute(K, 1));
  if (UV) g.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
  g.setIndex(new THREE.BufferAttribute(I, 1));
  return g;
};
export class Bag {
  constructor() {
    this.by = new Map();
    this.base = null; // where the thing now being built stands
  }
  /* add(material, geometry, [x, y, z], { r: [rx, ry, rz], s: scale, tint, worn, grain: 'x' | 'z', still }) */
  add(mat, g, p = [0, 0, 0], o = {}) {
    let l = this.by.get(mat);
    if (!l) this.by.set(mat, (l = []));
    const s = o.s ?? 1;
    M4.compose(
      new V3(...p),
      o.q || QU.setFromEuler(EU.set(...(o.r || [0, 0, 0]))),
      Array.isArray(s) ? new V3(...s) : new V3(s, s, s),
    );
    if (this.base) M4.premultiply(this.base);
    l.push({ g, m: M4.clone(), tint: o.tint, worn: o.worn ?? 1, grain: o.grain, still: o.still, pi: o.pi, cell: o.cell });
    return this;
  }
  /* done(parent, { cast, under, small }) */
  done(parent, o = {}) {
    const out = [];
    for (const [mat, L] of this.by) {
      const g = fuse(L);
      const q = new THREE.Mesh(g, part(mat));
      if (o.small) q.layers.set(2);
      if (o.cast !== false) q.layers.enable(3);
      if (o.under) q.layers.enable(4);
      if (!mat.transparent) q.layers.enable(5);
      if (mat === rust) {
        q.renderOrder = 1;
        q.layers.set(2);
      }
      parent.add(q);
      out.push(q);
    }
    this.by.clear();
    return out;
  }
}
// the same material for merged parts: it reads the part's own space from attributes
let rust = null;
const parts = new Map();
export const part = (m) => {
  if (m.defines?.PART === '' || m.isShaderMaterial) return m;
  let p = parts.get(m);
  if (!p) {
    p = m.clone();
    p.defines = { ...m.defines, PART: '' };
    p.onBeforeCompile = m.onBeforeCompile;
    p.customProgramCacheKey = m.customProgramCacheKey;
    parts.set(m, p);
  }
  return p;
};

// Rust that has run down from a bolt or a band: a thin sheet laid over the surface, bent to radius r where that is a
// post. Four streaks are baked side by side; k picks one.
const rusty = () => {
  if (rust) return rust;
  const t = new THREE.WebGLRenderTarget(1024, 512, { depthBuffer: false, generateMipmaps: true });
  t.texture.colorSpace = THREE.SRGBColorSpace;
  t.texture.minFilter = THREE.LinearMipmapLinearFilter;
  t.texture.anisotropy = QL.name === 'phone' ? 4 : 16;
  once(
    t,
    `${LIB}in vec2 u;out vec4 o;void main(){float c=floor(u.x*4.);vec2 q=vec2(fract(u.x*4.),1.-u.y);int s=int(c)*7;
    float x=(q.x-.5)*2.,run=0.;for(int i=0;i<7;i++){float r=hs(vec2(float(i),c),vec2(64.),3),p=(hs(vec2(float(i),c),vec2(64.),4)-.5)*1.1+(vn(vec2(q.y*5.,float(i)),vec2(64.),s+5)-.5)*.10,w=.03+.10*r,l=.25+.75*hs(vec2(float(i),c),vec2(64.),6);run+=smoothstep(w,w*.2,abs(x-p))*smoothstep(l,l*.25,q.y)*(.5+.5*r);}
    run*=.62+.55*vn(vec2(u.x*220.,q.y*7.),vec2(220.,64.),s+9);float a=sat(run*.9)*smoothstep(1.,.8,abs(x))*smoothstep(0.,.02,q.y);
    o=vec4(mix(vec3(.30,.115,.040),vec3(.13,.045,.02),sat(run*.7)),a);}`,
  );
  return (rust = dress(
    new THREE.MeshStandardMaterial({ map: t.texture, roughness: 0.92, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  ));
};
export const stain = (at, q, w, h, { r = 0, k = 0 } = {}) => {
  const g = new THREE.PlaneGeometry(w, h, r ? 10 : 1, 1),
    p = g.attributes.position,
    n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    if (!r) continue;
    const a = p.getX(i) / r;
    p.setXYZ(i, Math.sin(a) * r, p.getY(i), Math.cos(a) * r - r);
    n.setXYZ(i, Math.sin(a), 0, Math.cos(a));
  }
  at.add(rusty(), g, q, { still: 1, cell: { u: (k % 4) / 4, v: 0, du: 0.25, dv: 1 } });
};
