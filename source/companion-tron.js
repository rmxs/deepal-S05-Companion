/* The Tron costume: one WebGL2 canvas over the car's own pictures, no library. companion-costumes.js puts it on and takes it off.
   Lines are traced on the car's picture and carry 3D positions, so one wave of light runs over them in metres.
   It has two views with their own data file: the side view (750x500, a camera) and the top view (750x750, straight from above, car facing up). */
class TronSuit {
  static LINE_V = (top) => `#version 300 es
in vec2 c;in vec4 p;in vec4 a;in vec4 q;uniform float refl;out vec2 v;flat out vec4 e;flat out vec4 g;
void main(){vec4 k=mix(p,q,refl);vec2 d=k.zw-k.xy;float l=max(length(d),.001);d/=l;vec2 n=vec2(-d.y,d.x);float R=mix(30.,34.,refl);
v=mix(k.xy-d*R,k.zw+d*R,c.x)+n*(c.y*2.-1.)*R;e=k;g=a;gl_Position=vec4(v.x/750.-1.,1.-${top ? `v.y/750.` : `v.y/500.`},0,1);}`;
  static LINE_F = `#version 300 es
precision highp float;in vec2 v;flat in vec4 e;flat in vec4 g;uniform float refl,F,dir,smax,rest,lit,px;out vec4 o;
void main(){vec2 d=e.zw-e.xy;float t=clamp(dot(v-e.xy,d)/max(dot(d,d),1e-4),0.,1.);float r=length(v-e.xy-d*t);
float s=mix(g.x,g.y,t);if(dir<0.)s=smax-s;float b=F-s;
float on=lit>.5?1.:smoothstep(-.02,.05,b);
float tail=b>0.?exp(-b/.85):exp(b*b*-900.);float head=exp(-pow(max(abs(b)-.02,0.)/.075,2.));
float i=(rest*on+tail*.95)*g.z+head*.6;
if(refl>.5){float z=g.w;float w=3.+z*13.;o=vec4(0,0,0,i*exp(-r*r/(w*w))*exp(-z*1.15)*(1.-smoothstep(24.,34.,r))*.8);return;}
float w=(1.35+1.*g.z)*clamp(px*.72,1.,1.3)+head*1.4,A=max(.8,px*.75);float core=1.-smoothstep(w-A,w+A,r);
float gl=(exp(-r*r/34.)*.62+exp(-r/8.5)*.36)*(1.-smoothstep(20.,30.,r));
o=vec4(core*clamp(i*1.15,0.,1.),gl*clamp(i,0.,1.),max(core,exp(-r*r/60.))*head,0);}`;
  static MAIN_V = `#version 300 es
in vec2 c;out vec2 u;void main(){u=vec2(c.x,1.-c.y);gl_Position=vec4(c*2.-1.,0,1);}`;
  static MAIN_F = (top) => `#version 300 es
precision highp float;in vec2 u;out vec4 o;
uniform sampler2D mat,nor,dep,lit,lin;${top ? `` : `uniform vec3 C,fw,R,U,cam;`}uniform vec4 L[9];uniform vec3 tint;uniform float F,dir,dress,rest,T,wave,waveI,run;uniform vec2 wc;
float h(float n){return fract(sin(n*91.7+3.1)*437.5);}
float dressAt(float x){return smoothstep(-.12,.5,dress-(.95-x)*1.32);}
vec2 grid(vec2 p,vec2 w,float k){vec2 g=p/.55,a=max(w/.55,vec2(1e-4));vec2 d=abs(fract(g-.5)-.5);vec2 l=(1.-smoothstep(a*k*.4,a*k*1.2,d))*(1.-smoothstep(.16,.5,a*k));return l;}
float packets(vec2 p,vec2 l){vec2 id=floor(p/.55+.5);float s=0.;
 float a=h(id.y);if(a>.5){float q=fract(p.x/7.*(a>.75?1.:-1.)-T*.16+h(id.y+7.));s+=l.y*pow(q,26.);}
 a=h(id.x+40.);if(a>.55){float q=fract(p.y/7.*(a>.78?1.:-1.)-T*.13+h(id.x+3.));s+=l.x*pow(q,26.);}return s;}
void main(){
 ${top ? `vec2 P=u*1500.;vec3 V=vec3(0,0,1);` : `vec2 P=u*vec2(1500,1000);vec3 D=fw+(P.x-cam.x)/cam.z*R-(P.y-cam.y)/cam.z*U;vec3 V=-normalize(D);`}
 vec4 m=texture(mat,u),ln=texture(lin,vec2(u.x,1.-u.y));vec2 E=texture(lit,u).rg;E=E/(1.02-E)*4.;
 vec3 hot=mix(tint,vec3(1),.72);
 /* ---- floor (the top view: 263.6 pixels per metre, quiet where the card writes; no reflections on the body): a disc of dark glass with a grid of light */
 ${top ? `vec3 f=vec3((393.86-P.y)/263.6,(749.-P.x)/263.6,0.);` : `float t=C.z/max(-D.z,1e-3);vec3 f=C+t*D;`}vec2 w=vec2(length(vec2(dFdx(f.x),dFdy(f.x))),length(vec2(dFdx(f.y),dFdy(f.y))));
 ${top ? `vec2 rel=(f.xy-vec2(-1.42,0))/vec2(3.7,2.25);` : `vec2 rel=(f.xy-vec2(-1.45,0))/vec2(4.0,2.7);`}float rr=length(rel);
 ${top ? `float fd=1.-smoothstep(.42,1.,rr);` : `float fd=D.z<-.004?1.-smoothstep(.3,1.,rr):0.;`}vec2 ed=min(u,1.-u);${top ? `fd*=smoothstep(.0,.12,ed.x)*smoothstep(.0,.05,ed.y);
 float quiet=smoothstep(-.75,-.25,f.x)*smoothstep(.95,1.2,abs(f.y));` : `fd*=smoothstep(.0,.17,ed.x)*smoothstep(.0,.1,ed.y);
 fd*=1.-.8*(1.-smoothstep(.36,.5,u.x))*smoothstep(.83,.9,u.y);`}
 float fdr=dressAt(clamp(f.x,-3.7,.95));fd*=fdr;
 vec2 g=grid(f.xy,w,1.),gw=grid(f.xy,w,3.6);float gl=max(g.x,g.y),gs=max(gw.x,gw.y);
 float en=.2*rest/.36,pool=0.;if(fd>.002&&m.r<.997)for(int i=0;i<9;i++){vec3 d=L[i].xyz-f;float r2=dot(d,d);en+=L[i].w*.34/(r2+.12);pool+=L[i].w*max(d.z,0.)/sqrt(r2)/(r2+.15);}
 float wr=min(20.,length((f.xy-wc)*vec2(1.,1.15)));float wv=wave>0.?waveI*(exp(-pow((wr-wave)/.16,2.))+.5*step(wr,wave)*exp(-max(wave-wr,0.)/.7)):0.;
 en+=wv*1.25;float pk=packets(f.xy,g)*run;
 vec3 fc=tint*(gl*en*.8+gs*en*.16)+hot*pk*.8+tint*(pool*.035+E.y*.030*rest)+tint*wv*.035;
 fc+=mix(tint,hot,ln.a*.6)*ln.a*.62*fdr;${top ? `fc*=fd*(1.-.72*quiet);float fa=.66*fd;` : `fc*=fd;float fa=.66*fd;`}
 /* ---- body: a dark suit; passing light opens it and the real paint comes through */
 ${top ? `vec3 p=vec3(f.xy,texture(dep,u).r*2.);` : `float z=texture(dep,u).r;vec3 p=C+z*D;`}vec3 n=normalize(texture(nor,u).xyz*2.-1.);float on=dressAt(p.x);
 float df=0.,sp=0.;if(m.r>.003)for(int i=0;i<9;i++){vec3 d=L[i].xyz-p;float r2=dot(d,d);vec3 l=d/sqrt(r2+1e-5);float a=L[i].w/(r2+.055);
  df+=a*clamp(dot(n,l)*.8+.2,0.,1.);sp+=a*pow(max(dot(n,normalize(l+V)),0.),mix(38.,120.,m.b));}
 float fr=pow(1.-clamp(dot(n,V),0.,1.),3.);
 vec3 r=reflect(-V,n);float gr=0.;float k=p.z/max(-r.z,.03);vec2 q=p.xy+r.xy*k;vec2 qw=max(vec2(length(vec2(dFdx(q.x),dFdy(q.x))),length(vec2(dFdx(q.y),dFdy(q.y)))),vec2(.012));if(m.r>.003&&m.g>.01&&${top ? `r.z<-2.` : `r.z<-.03`}){
  vec2 b=grid(q,min(qw,vec2(.3)),2.2);float e2=.34;for(int i=0;i<9;i++){vec2 d=L[i].xy-q;e2+=L[i].w*.3/(dot(d,d)+.3);}
  float wq=length((q-wc)*vec2(1.,1.15));if(wave>0.)e2+=waveI*1.6*exp(-pow((wq-wave)/.3,2.));
  gr=max(b.x,b.y)*e2*exp(-k*.55)*(.16+fr);}
 float open=(1.-exp(-df*.10))*m.g;
 float ba=mix(.70,mix(.95-.085*smoothstep(.1,1.,n.z)-.05*smoothstep(.3,.9,p.z)*(1.-n.z),.62,m.b),max(m.g,m.b))*on*(1.-open*.86);
 float lift=.5+.5*n.z;
 vec3 bc=tint*(df*.011*mix(.35,1.,m.g)+E.x*E.x*.0032*rest*mix(.4,1.,m.g)+fr*.16*lift+gr*1.5*m.g)+tint*vec3(.012,.013,.017)*(.6+lift)+hot*sp*mix(.010,.03,m.b);bc*=on;
 vec3 c=mix(fc,bc,m.r);float al=mix(fa,ba,m.r);
 vec3 li=tint*ln.g*.95;li=1.-(1.-li)*(1.-mix(tint,vec3(1),.55+.4*ln.b)*ln.r);li=1.-(1.-li)*(1.-mix(hot,vec3(1),.5)*ln.b);
 c=1.-exp(-c*1.15);c=1.-(1.-c)*(1.-li);float mx=max(max(li.r,li.g),li.b);al=1.-(1.-al)*(1.-mx);al=max(al,max(max(c.r,c.g),c.b));
 o=vec4(c,al);}`;
  static TINT = { white: [.5, .9, 1], silver: [.42, .86, 1], grey: [.52, .66, 1], blue: [.22, .55, 1], black: [.10, .82, 1] };
  constructor(canvas, data, top) { this.cv = canvas; this.d = data; this.top = !!top; this.t0 = null; this.on = false; }
  async start() {
    const gl = this.gl = this.cv.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "low-power" }); if (!gl) return false;
    const im = await Promise.all(["mat", "nor", "dep", "lit"].map(async (k) => { const i = new Image(); i.src = this.d.img[k]; await i.decode(); return i; }));
    const prog = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p)); const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i).name; u[a.replace("[0]", "")] = gl.getUniformLocation(p, a); } return { p, u }; };
    this.PL = prog(TronSuit.LINE_V(this.top), TronSuit.LINE_F); this.PM = prog(TronSuit.MAIN_V, TronSuit.MAIN_F(this.top));
    const tex = (i) => { gl.activeTexture(gl.TEXTURE0 + i); const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [a, b] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, a, b); return t; };
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    im.forEach((m, i) => { tex(i); if (i !== 2 || this.top) return gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, m);
      const c = document.createElement("canvas"); c.width = m.width; c.height = m.height; const x = c.getContext("2d", { colorSpace: "srgb" }); x.drawImage(m, 0, 0); const a = x.getImageData(0, 0, c.width, c.height).data, o = new Float32Array(c.width * c.height); for (let k = 0; k < o.length; k++) o[k] = 4 + (a[k * 4] * 256 + a[k * 4 + 1]) / 65535 * 8;
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, c.width, c.height, 0, gl.RED, gl.FLOAT, o); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); });
    this.T4 = tex(4); this.fb = gl.createFramebuffer();
    const q = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, q); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.VM = gl.createVertexArray(); gl.bindVertexArray(this.VM); let l = gl.getAttribLocation(this.PM.p, "c"); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
    this.VL = gl.createVertexArray(); gl.bindVertexArray(this.VL); l = gl.getAttribLocation(this.PL.p, "c"); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.d.seg), gl.STATIC_DRAW); this.n = this.d.seg.length / 12;
    ["p", "a", "q"].forEach((k, i) => { const a = gl.getAttribLocation(this.PL.p, k); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 4, gl.FLOAT, false, 48, i * 16); gl.vertexAttribDivisor(a, 1); });
    const { p, u } = this.PM, c = this.d.cam; gl.useProgram(p); ["mat", "nor", "dep", "lit", "lin"].forEach((k, i) => gl.uniform1i(u[k], i)); if (c) { gl.uniform3fv(u.C, c.C); gl.uniform3fv(u.fw, c.fw); gl.uniform3fv(u.R, c.r); gl.uniform3fv(u.U, c.u); gl.uniform3f(u.cam, c.cx, c.cy, c.f); }
    return true;
  }
  size(w) { const k = Math.min(1500, Math.round(w)), h = this.top ? k : Math.round(k * 2 / 3), gl = this.gl; if (this.cv.width === k && this.w === k) return; this.w = k; this.cv.width = k; this.cv.height = h; gl.activeTexture(gl.TEXTURE4); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, k, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.T4, 0); }
  at(k, s) { const a = this.d.path[k]; if (s < a[0][0] || s > a[a.length - 1][0]) return null; let i = 1; while (i < a.length - 1 && a[i][0] < s) i++; const p = a[i - 1], q = a[i], f = Math.min(1, Math.max(0, (s - p[0]) / (q[0] - p[0] || 1))); return [1, 2, 3].map((j) => p[j] + (q[j] - p[j]) * f); }
  /* the score: the first pass puts the suit on, then a pass to the tail and one back to the nose, each ends in a ring on the floor */
  score(t) {
    const S = this.d.smax, P = 2.9, CY = 6.6, k = Math.floor(t / CY), x = t - k * CY, run = (y) => { const u = y / P; return u * .55 + .45 * u * u * (3 - 2 * u); };
    const dir = k % 2 ? -1 : 1, u = x / P, F = u <= 1 ? run(x) * (S + .3) - .15 : S + .15 + (x - P) * 2.6;
    const wx = x - (dir > 0 ? 2.45 : 2.6), wave = wx > 0 ? .5 + wx * 2.7 : 0, waveI = wx > 0 ? 1.7 * Math.min(1, wx * 5) * Math.exp(-wx * .8) : 0;
    return { F, dir, dress: k > 0 ? 99 : F, lit: k > 0 ? 1 : 0, wave, waveI, wc: dir > 0 ? [-3.35, 0] : [.45, 0], rest: .36 };
  }
  draw(t, still) {
    const gl = this.gl, S = this.d.smax, s = still ? { F: 3.35, dir: 1, dress: 99, lit: 1, wave: 0, waveI: 0, wc: [0, 0], rest: .5 } : this.score(t), L = new Float32Array(36); let n = 0;
    const add = (k, b, i, side) => { const F = s.F - b, q = this.at(k, s.dir > 0 ? F : S - F); if (q && n < 9) { L.set([...q.map((v, j) => side == null ? v + (j === 1 ? .05 * Math.sign(v || 1) : j === 2 ? .03 : 0) : j === 1 ? (v + .05) * side : v + (j === 2 ? .05 : 0)), i], n * 4); } n++; };
    if (this.top) { for (const [k, b, i] of [["U", 0, .7], ["U", .3, .5], ["L", 0, .6], ["L", .35, .42]]) { add(k, b, i, 1); add(k, b, i, -1); } add("V", 0, .55, 0); } /* both sides of the car are seen */
    else { add("U", 0, .8); add("U", .2, .62); add("U", .5, .42); add("V", 0, .55); add("L", 0, .8); add("L", .2, .62); add("L", .5, .42); add("W", 0, .42); add("W", .28, .3); }
    gl.disable(gl.DITHER); gl.viewport(0, 0, this.cv.width, this.cv.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb); gl.colorMask(true, true, true, true); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); gl.useProgram(this.PL.p); gl.bindVertexArray(this.VL); let u = this.PL.u;
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, null);
    gl.uniform1f(u.F, s.F); gl.uniform1f(u.dir, s.dir); gl.uniform1f(u.smax, S); gl.uniform1f(u.rest, s.rest); gl.uniform1f(u.lit, s.lit); gl.uniform1f(u.px, 1500 / this.cv.width);
    for (const r of this.top ? [0] : [0, 1]) { gl.colorMask(!r, !r, !r, !!r); gl.uniform1f(u.refl, r); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.n); }
    gl.colorMask(true, true, true, true); gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, this.T4); gl.useProgram(this.PM.p); gl.bindVertexArray(this.VM); u = this.PM.u;
    gl.uniform4fv(u.L, L); gl.uniform3fv(u.tint, TronSuit.TINT[this.color] || TronSuit.TINT.black); gl.uniform1f(u.F, s.F); gl.uniform1f(u.dress, s.dress); gl.uniform1f(u.rest, s.rest); gl.uniform1f(u.T, t); gl.uniform1f(u.wave, s.wave); gl.uniform1f(u.waveI, s.waveI); gl.uniform2fv(u.wc, s.wc); gl.uniform1f(u.run, still ? 0 : Math.min(1, Math.max(0, t - 2.5)));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
/* its lines, maps and camera (about 230 KB, the top view 155 KB), each file asked for once and shared by every card */
const tronData = new Map();
function companionTronData(url) {
  if (!tronData.has(url)) tronData.set(url, fetch(url).then((r) => { if (!r.ok) throw Error("tron.json " + r.status); return r.json(); }).catch((e) => { tronData.delete(url); throw e; }));
  return tronData.get(url);
}
/* draws only while the car is on the screen; one still picture with reduced motion */
class CompanionTron {
  constructor(data, lost, { top = false } = {}) {
    const c = this.canvas = document.createElement("canvas"); this.suit = new TronSuit(c, data, top); this.t = 0; this.last = 0; this.seen = true; this.ok = false; this.raf = 0;
    this.calm = matchMedia("(prefers-reduced-motion: reduce)"); this.wake = () => this.kick();
    this.calm.addEventListener("change", this.wake); document.addEventListener("visibilitychange", this.wake);
    c.addEventListener("webglcontextlost", (e) => { e.preventDefault(); if (this.dead) return; this.ok = false; lost(); });
    this.io = new IntersectionObserver((e) => { this.seen = e.at(-1).isIntersecting; this.kick(); }); this.io.observe(c);
    this.ro = new ResizeObserver(this.wake); this.ro.observe(c);
  }
  async start() { if (!(await this.suit.start())) throw Error("WebGL2 is not available"); if (this.dead) return; this.ok = true; this.kick(); }
  set color(v) { if (this.suit.color === v) return; this.suit.color = v; this.kick(); }
  live() { return this.ok && !this.calm.matches && !document.hidden && this.seen && this.canvas.isConnected; }
  kick() { if (!this.ok || this.raf || !this.canvas.isConnected || !this.canvas.clientWidth) return; this.last = 0; this.raf = requestAnimationFrame((n) => this.frame(n)); }
  frame(n) {
    this.raf = 0; if (!this.ok) return;
    this.suit.size(this.canvas.clientWidth * 1.08 * Math.min(2, devicePixelRatio));
    if (this.live()) { this.t += this.last ? Math.min(.1, (n - this.last) / 1000) : 0; this.last = n; this.suit.draw(this.t); this.raf = requestAnimationFrame((m) => this.frame(m)); }
    else if (!document.hidden) this.suit.draw(0, true);
  }
  destroy() { this.dead = true; this.ok = false; cancelAnimationFrame(this.raf); this.calm.removeEventListener("change", this.wake); document.removeEventListener("visibilitychange", this.wake); this.io.disconnect(); this.ro.disconnect(); this.suit.gl?.getExtension("WEBGL_lose_context")?.loseContext(); this.canvas.remove(); }
}
