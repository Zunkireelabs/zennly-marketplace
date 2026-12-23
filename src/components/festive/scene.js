// Untyped on purpose: hand-written canvas and WebGL animation, ported as it was from the approved mockup.
// The React side is scenes.tsx; each mount* below returns its own cleanup.
const TAU=Math.PI*2;
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)),mix=(a,b,k)=>a+(b-a)*k,mod=(a,b)=>((a%b)+b)%b;
const ss=(a,b,x)=>{x=clamp((x-a)/(b-a));return x*x*(3-2*x)};
const rand=i=>{const x=Math.sin(i*127.1+11.7)*43758.5453;return x-Math.floor(x)};
const glow=rgb=>{const c=document.createElement('canvas');c.width=c.height=64;const x=c.getContext('2d'),r=x.createRadialGradient(32,32,0,32,32,32);for(let i=0;i<=8;i++)r.addColorStop(i/8,`rgba(${rgb},${(1-i/8)**1.8})`);x.fillStyle=r;x.fillRect(0,0,64,64);return c};
let WHITE, ICE, GOLD, CRYSTAL;
function sprites() {
  if (WHITE) return;
  WHITE=glow('255,255,255');ICE=glow('168,184,205');GOLD=glow('232,178,84');
  /* a fine six-armed snow crystal, for a few of the nearer flakes */
  const crystal=rgb=>{const c=document.createElement('canvas');c.width=c.height=64;const x=c.getContext('2d');x.translate(32,32);x.strokeStyle=`rgb(${rgb})`;x.lineWidth=2.4;x.lineCap='round';for(let i=0;i<6;i++){x.rotate(Math.PI/3);x.beginPath();x.moveTo(0,0);x.lineTo(0,-28);for(const[y,l]of[[-12,6],[-20,7]]){x.moveTo(-l,y-l*.7);x.lineTo(0,y);x.lineTo(l,y-l*.7)}x.stroke()}return c};
  CRYSTAL=new Map([[WHITE,crystal('255,255,255')],[ICE,crystal('150,170,196')]]);
}

const SANTA = "/images/festive/santa.webp", DEER = "/images/festive/reindeer.webp", SLEIGH = "/images/festive/sleigh.webp";

/* one pause switch for every scene */
let paused = false;
const subs = new Set();
export const isPaused = () => paused;
export const subscribePause = (f) => { subs.add(f); return () => subs.delete(f); };
export const togglePause = () => { paused = !paused; subs.forEach((f) => f()); };

/* runs draw(t) only while the node is on screen, playing, and motion is wanted */
function animate(node, draw, { still = 0, start = 0, size, moving = () => true } = {}) {
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let t = start, clock = 0, on = false, raf = 0, last = 0, resizing;
  const paint = () => draw(calm.matches ? still : t, clock);
  const live = () => on && !paused && !calm.matches && !document.hidden;
  const loop = (now) => {
    raf = 0;
    if (!live()) return;
    const dt = clamp((now - last) / 1000, 0, 0.05);
    last = now;
    clock += dt;
    if (moving(t)) t += dt;
    draw(t, clock);
    raf = requestAnimationFrame(loop);
  };
  const kick = () => { if (live() && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); } };
  const refit = () => { size?.(); paint(); };
  const onResize = () => { clearTimeout(resizing); resizing = setTimeout(refit, 120); };
  const onCalm = () => { refit(); kick(); };
  const io = new IntersectionObserver(([e]) => { on = e.isIntersecting; kick(); });
  io.observe(node);
  subs.add(kick);
  addEventListener("resize", onResize);
  document.addEventListener("visibilitychange", kick);
  calm.addEventListener("change", onCalm);
  refit();
  return {
    rewind: (from) => { if (t % PASS > from) t = 0; },
    stop() {
      on = false;
      cancelAnimationFrame(raf);
      clearTimeout(resizing);
      io.disconnect();
      subs.delete(kick);
      removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", kick);
      calm.removeEventListener("change", onCalm);
    },
  };
}

const PAD=60;
function puppet(c,src,aw,ah,res,names,bones){
  const w=aw+PAD*2,h=ah+PAD*2;c.width=w*res;c.height=h*res;
  const gl=c.getContext('webgl',{premultipliedAlpha:true,preserveDrawingBuffer:true});
  const img=new Image(),o={c,w,h,set(){}};img.src=src;
  o.load=img.decode().then(()=>{
    if(!gl){c.getContext('2d').drawImage(img,PAD*res,PAD*res,aw*res,ah*res);return} // no WebGL: the still artwork
    const VS=`attribute vec2 p;varying vec2 uv;uniform float ${names.join(',')};
    vec2 rot(vec2 q,vec2 o,float a){float s=sin(a),c=cos(a);q-=o;return vec2(c*q.x-s*q.y,s*q.x+c*q.y)+o;}
    /* soft oval of influence around a body part, swung about its joint */
    vec2 part(vec2 q,vec2 m,vec2 r,vec2 j,float a){float w=1.-smoothstep(.55,1.,length((p-m)/r));return mix(q,rot(q,j,a),w);}
    void main(){uv=p/vec2(${aw}.,${ah}.);vec2 q=p;${bones}
      q+=${PAD}.;gl_Position=vec4(q.x/${w/2}.-1.,1.-q.y/${h/2}.,0.,1.);}`;
    const FS=`precision mediump float;varying vec2 uv;uniform sampler2D t;
    void main(){vec4 c=texture2D(t,uv);
      /* cool shading just inside the edge, so white fur still reads on a white page */
      float e=clamp(c.a*4.-texture2D(t,uv+vec2(.006,0.)).a-texture2D(t,uv-vec2(.006,0.)).a-texture2D(t,uv+vec2(0.,.006)).a-texture2D(t,uv-vec2(0.,.006)).a,0.,1.);
      vec3 k=mix(c.rgb,vec3(.52,.62,.76)*c.a,e*.2);
      gl_FragColor=vec4(k,c.a);}`;
    const pr=gl.createProgram();
    for(const[ty,x]of[[gl.VERTEX_SHADER,VS],[gl.FRAGMENT_SHADER,FS]]){const h=gl.createShader(ty);gl.shaderSource(h,x);gl.compileShader(h);if(!gl.getShaderParameter(h,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(h));gl.attachShader(pr,h)}
    gl.linkProgram(pr);gl.useProgram(pr);
    const NX=72,NY=72,v=[],ix=[];
    for(let y=0;y<=NY;y++)for(let x=0;x<=NX;x++)v.push(x/NX*aw,y/NY*ah);
    for(let y=0;y<NY;y++)for(let x=0;x<NX;x++){const i=y*(NX+1)+x;ix.push(i,i+1,i+NX+1,i+1,i+NX+2,i+NX+1)}
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(v),gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(ix),gl.STATIC_DRAW);
    const at=gl.getAttribLocation(pr,'p');gl.enableVertexAttribArray(at);gl.vertexAttribPointer(at,2,gl.FLOAT,false,0,0);
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
    for(const[k,x]of[[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,k,x);
    gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.viewport(0,0,c.width,c.height);
    const u=Object.fromEntries(names.map(n=>[n,gl.getUniformLocation(pr,n)]));
    o.set=P=>{for(const n in u)gl.uniform1f(u[n],P[n]||0);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.drawElements(gl.TRIANGLES,ix.length,gl.UNSIGNED_SHORT,0)};
  });
  return o;
}

function layer(c){const g=c.getContext('2d'),o={c,g,W:0,H:0,size(){const k=Math.min(devicePixelRatio||1,2);o.W=c.clientWidth;o.H=c.clientHeight;c.width=o.W*k;c.height=o.H*k;g.setTransform(k,0,0,k,0,0)},
  dot(s,x,y,r,a){if(a<=0)return;g.globalAlpha=Math.min(1,a);g.drawImage(s,x-r,y-r,r*2,r*2);g.globalAlpha=1},
  snow(t,s,n){for(let i=0;i<n;i++){const z=rand(i+.3)**1.6,near=i%5===0,x=mod(rand(i)*o.W+Math.sin(t*.5+i)*18+t*6,o.W+24)-12,y=mod(rand(i+.6)*o.H+t*(14+z*30),o.H+24)-12,a=Math.min(1,y/70,(o.H-y)/60)*(.45+z*.45);
    if(!near)o.dot(s,x,y,1.3+z*2.8,a);else if(a>0){g.save();g.translate(x,y);g.rotate(t*.25*(i%2?1:-1)+i);const r=4+z*4;g.globalAlpha=a*.85;g.drawImage(CRYSTAL.get(s),-r,-r,r*2,r*2);g.restore()}}}};return o}
const PASS=12;
function fly(sky,team,t,flakes=t){
  const{g,W,H,dot}=sky,BANK=innerWidth<=640?34:46,small=W<700,b=mod(t,PASS);g.clearRect(0,0,W,H);sky.snow(flakes,ICE,small?26:70);
  const size=small?175:Math.min(310,W*.3),ground=H-BANK;
  const X=q=>mix(-size*.6,W+size*.75,q/9.2),off=(W/2+size*.6)/(W+size*1.35)*9.2;   // off: the moment he reaches the middle, and only then climbs
  const rise=Math.min(H-BANK-size*.12,(W/2+size)*.6),Y=q=>ground-Math.max(0,(q-off)/(9.4-off))**1.5*rise;
  const u=ss(off,off+1.4,b),x=X(b),y=Y(b),s=size/1536*(1-.3*ss(off+.8,9.5,b)),w=t*1.75*TAU,on=1-u;
  if(b>9.8)return;
  const slope=Math.atan2(Y(b+.1)-Y(b-.1),X(b+.1)-X(b-.1));
  if(on>0){g.save();g.translate(x,ground+3);g.scale(1,.1);dot(ICE,-size*.2,0,size*.34,on);dot(ICE,size*.24,0,size*.3,on);g.restore();
    for(let k=Math.floor(t*7);k>t*7-9;k--){const age=(t*7-k)/9,bx=X(b-age*9/7);for(let i=0;i<5;i++){const a=rand(k*7+i),c=rand(k*3+i+.5);dot(i%2?WHITE:ICE,bx+(k%2?size*.3:-size*.36)-a*16,ground-Math.sin(age*2.6)*(6+c*26),(3+a*6)*(1+age),on*.75*(1-age))}}}
  if(u>0)for(let i=0;i<110;i++){const life=mod(t*.6+rand(i),1),q=b-life*1.7;if(q<off)continue;dot(i%5?GOLD:ICE,X(q)-size*.38+(rand(i+.2)-.5)*18,Y(q)-size*.1+(rand(i+.7)-.5)*(14+life*70)+life*26,(2+rand(i+.4)*5)*(1-life*.5),(1-life)*(.6+.4*Math.sin(t*13+i)))}
  team.set({w,amp:1,head:.045*Math.sin(t*2.8),pom:.2*Math.sin(w-1.2),hands:.07*Math.sin(w-.5),sack:.04*Math.sin(w-1.6)});
  g.save();g.translate(x,y+Math.sin(w*2)*1.4*on);g.rotate(slope+.012*Math.sin(w-.4));g.scale(-s,s);   // mirrored: the artwork faces left
  g.drawImage(team.c,-768-PAD,-900-PAD,team.w,team.h);g.restore();
}
function peek(santa,t){
  const b=mod(t,11),out=ss(.5,1.5,b)-ss(9.4,10.2,b),over=out*Math.sin(clamp((b-1.1)/1.6)*Math.PI)*.07,wave=ss(1.4,2,b)*(1-ss(8.8,9.4,b));
  santa.set({arm:.05+.3*wave*Math.sin(t*6.4),head:.05*Math.sin(t*3.2)+.04*wave,sack:.03*Math.sin(t*3.2-1),back:.12*Math.sin(t*3.2),front:.05*Math.sin(t*1.6)});
  santa.c.style.transform=`translateX(${(-100+(out+over)*68).toFixed(2)}%) rotate(${(-8+out*18+Math.sin(t*1.6)*1.4).toFixed(2)}deg)`;
}
function idle(buddy,t){
  const w=t*2.2,hop=Math.max(0,Math.sin(t*1.1))**8;
  buddy.set({fore:-.05-.16*hop,hind:.03+.12*hop,head:.05*Math.sin(w),sack:.022*Math.sin(w-1),scarf:t*4.5,bell:.3*Math.sin(w*1.5),ear:.16*Math.max(0,Math.sin(t*2.6))**4,tail:.3*Math.sin(t*7)*hop});
  buddy.c.style.transform=`translateY(${(-hop*5).toFixed(2)}%) rotate(${(-hop*2.5).toFixed(2)}deg)`;
}


/* waits for the artwork, then animates; safe to clean up before it has loaded */
function whenLoaded(load, begin) {
  let run, gone = false;
  load.then(() => { if (!gone) run = begin(); }).catch(() => {});
  return () => { gone = true; run?.stop(); };
}

export function mountSanta(canvas) {
  const santa=puppet(canvas,SANTA,1024,1536,.5,['back','front','shin','arm','head','sack'],`
    float hem=(p.x-110.)*-.499+(p.y-960.)*.867;
    float wb=smoothstep(5.,95.,hem)*(1.-smoothstep(290.,380.,p.x))*smoothstep(985.,1050.,p.y);
    float right=smoothstep(290.,380.,p.x);
    float wa=smoothstep(770.,890.,p.x+(p.y-800.)*.25)*(1.-smoothstep(880.,990.,p.y))*smoothstep(560.,620.,p.y);
    float wh=smoothstep(490.,640.,p.x)*(1.-smoothstep(560.,800.,p.y))*(1.-wa);
    float wk=(1.-smoothstep(380.,580.,p.x))*(1.-smoothstep(620.,860.,p.y));
    q=mix(q,rot(q,vec2(500.,1300.),shin),smoothstep(1270.,1370.,p.y)*right);
    q=mix(q,rot(q,vec2(460.,1130.),front),smoothstep(1150.,1270.,p.y)*right);
    q=mix(q,rot(q,vec2(235.,1090.),back),wb);
    q=mix(q,rot(q,vec2(850.,900.),arm),wa);
    q=mix(q,rot(q,vec2(640.,700.),head),wh);
    q=mix(q,rot(q,vec2(480.,720.),sack)+vec2(0.,sack*160.),wk);`);
  return whenLoaded(santa.load, () => animate(canvas.parentElement, (t) => peek(santa, t), { still: 4 }));
}

export function mountReindeer(canvas) {
  const buddy=puppet(canvas,DEER,1536,1024,.5,['fore','hind','head','sack','scarf','bell','ear','tail'],`
    float body=1.-smoothstep(560.,800.,p.x-(p.y-500.)*.2);
    float legF=smoothstep(735.,860.,p.y)*smoothstep(800.,870.,p.x);
    float legR=smoothstep(720.,850.,p.y+(p.x-960.)*.12)*smoothstep(1010.,1080.,p.x);
    float legH=smoothstep(735.,850.,p.y)*(1.-smoothstep(740.,830.,p.x));
    q=mix(q,rot(q,vec2(870.,760.),fore),legF*(1.-legR));
    q=mix(q,rot(q,vec2(1000.,745.),fore*.75),legR);
    q=mix(q,rot(q,vec2(650.,745.),hind),legH);
    q=part(q,vec2(985.,620.),vec2(85.,95.),vec2(980.,560.),bell);
    q=part(q,vec2(625.,590.),vec2(75.,90.),vec2(680.,640.),tail);
    float w=smoothstep(1010.,1260.,p.x)*smoothstep(520.,590.,p.y)*(1.-legR);
    q.y+=w*46.*sin(scarf-p.x*.012);
    float wh=smoothstep(740.,830.,p.x)*(1.-smoothstep(400.,560.,p.y));
    q=part(q,vec2(800.,225.),vec2(75.,85.),vec2(850.,260.),ear);
    q=part(q,vec2(1130.,300.),vec2(70.,75.),vec2(1080.,320.),-ear);
    q=mix(q,rot(q,vec2(930.,520.),head),wh);
    q=mix(q,rot(q,vec2(620.,720.),sack)+vec2(0.,sack*190.),body*(1.-smoothstep(560.,800.,p.y))*(1.-wh));`);
  return whenLoaded(buddy.load, () => animate(canvas.parentElement, (t) => idle(buddy, t)));
}

/* falling snow over the hero or a card */
export function mountSnow(canvas, phone, desktop) {
  sprites();
  const snow = layer(canvas);
  const run = animate(canvas, (t) => { snow.g.clearRect(0, 0, snow.W, snow.H); snow.snow(t, WHITE, snow.W < 700 ? phone : desktop); }, { size: () => snow.size() });
  return () => run.stop();
}

export function mountFlight(canvas, bank) {
  sprites();
  const sky = layer(canvas);
  const team=puppet(document.createElement('canvas'),SLEIGH,1536,1024,.75,['w','amp','head','pom','hands','sack'],`
    float deer=1.-smoothstep(640.,830.,p.x);
    float lag=smoothstep(230.,480.,p.x)*.9,g1=sin(w-lag),up=max(0.,cos(w-lag));
    /* legs reach forward and gather back, one pair after another */
    float low=smoothstep(655.,800.,p.y+max(0.,170.-p.x)*.45);
    float hindB=smoothstep(600.,700.,p.x),mid=smoothstep(190.,270.,p.x);
    float sw=mix(mix(.30*sin(w),-.24*sin(w-.5),mid),-.34*sin(w-.9),hindB)*amp;
    vec2 j=mix(mix(vec2(120.,650.),vec2(345.,660.),mid),vec2(690.,660.),hindB);
    q=mix(q,rot(q,j,sw),low*(1.-smoothstep(800.,900.,p.x+(800.-p.y)*.45)));
    float hd=(1.-smoothstep(430.,560.,p.y))*(1.-smoothstep(600.,700.,p.x));
    q=mix(q,rot(q,mix(vec2(200.,560.),vec2(470.,560.),smoothstep(270.,400.,p.x)),.075*amp*sin(w-.7-lag)),hd);
    q.y+=deer*amp*(-20.*g1-9.*up)+deer*(p.x-420.)*.035*amp*sin(w+.8);
    /* scarves stream behind, reins ripple between the harness and his hands */
    float sc=smoothstep(520.,690.,p.x)*(1.-smoothstep(690.,740.,p.x))*smoothstep(420.,450.,p.y)*(1.-smoothstep(560.,600.,p.y));
    q.y+=sc*20.*sin(w*1.0-p.x*.02);
    float rn=smoothstep(700.,780.,p.x)*(1.-smoothstep(850.,910.,p.x))*(1.-smoothstep(600.,650.,p.y));
    q.y+=rn*7.*amp*sin(w*2.-p.x*.03);
    q=part(q,vec2(985.,445.),vec2(170.,110.),vec2(1130.,470.),hands);
    float sh=smoothstep(985.,1050.,p.x)*(1.-smoothstep(300.,450.,p.y))*(1.-smoothstep(1400.,1440.,p.x))*(1.-smoothstep(210.,270.,p.y)*smoothstep(1225.,1270.,p.x));
    q=part(q,vec2(1350.,205.),vec2(115.,75.),vec2(1240.,180.),pom);
    q=mix(q,rot(q,vec2(1130.,400.),head),sh);
    q=part(q,vec2(1370.,350.),vec2(160.,125.),vec2(1370.,460.),sack);`);
  let seen = false, run;
  // the sleigh sets off when the footer's snow comes into view, not before
  const bankIo = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) run?.rewind(9.8); }, { rootMargin: "0px 0px -40px" });
  const stop = whenLoaded(team.load, () => {
    run = animate(canvas, (t, clock) => fly(sky, team, t, clock), {
      still: 2.9, start: 9.9, size: () => sky.size(), moving: (t) => seen || t % PASS < 9.8,
    });
    bankIo.observe(bank);
    return run;
  });
  return () => { bankIo.disconnect(); stop(); };
}
