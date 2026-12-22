// Elsewhere — GLSL generation. One fragment shader per chapter: a portal-aware raymarcher.
'use strict';

const MAXP = 12;
const VERT = `#version 300 es
in vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;

const FRAG_HEAD = `#version 300 es
precision highp float;
precision highp int;
out vec4 outCol;
#define MAXP ${MAXP}
#define MAXHOP 7
#define MAXSTEP 300
#define FAR 260.
uniform vec2 uRes;
uniform float uTime;
uniform int uZero;
uniform vec3 uCamPos;
uniform mat3 uCamRot;
uniform vec4 uCam;      // cell, local-units-per-camera-unit, tan(fov/2), level
uniform int uPN;
uniform vec4 uPA[MAXP]; // centre, src cell
uniform vec4 uPB[MAXP]; // normal, dst cell
uniform vec4 uPR[MAXP]; // right, half width
uniform vec4 uPU[MAXP]; // up, half height
uniform mat4 uPM[MAXP]; // affine transform; row 3 = (scale, level delta, enabled, 1)
uniform vec4 uOrb;      // position, radius
uniform vec4 uOrbI;     // cell, level, on, pulse
uniform vec3 uAvP; uniform mat3 uAvR; uniform vec4 uAvI;   // inverse rotation; (scale, cell, on, -)
uniform vec3 uGhP; uniform mat3 uGhR; uniform vec4 uGhI;
uniform vec4 uDoor;
uniform vec4 uFx;       // fade, self-light, flash, exposure
uniform vec3 uFadeC;
const vec3 ORBC = vec3(1.0, 0.74, 0.42);

float hash13(vec3 p){ p = fract(p*.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y)*p.z); }
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y)*p3.z); }
float noise3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3. - 2.*f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z); }
float sdBox(vec3 p, vec3 b){ vec3 q = abs(p) - b; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.); }
float sdCyl(float rad, float ax, float r, float hh){ vec2 d = vec2(rad - r, abs(ax) - hh); return min(max(d.x, d.y), 0.) + length(max(d, 0.)); }
float sdTri(vec2 p, vec2 q){ p.x = abs(p.x); vec2 a = p - q*clamp(dot(p, q)/dot(q, q), 0., 1.); vec2 b = p - q*vec2(clamp(p.x/q.x, 0., 1.), 1.);
  float s = -sign(q.y); vec2 d = min(vec2(dot(a, a), s*(p.x*q.y - p.y*q.x)), vec2(dot(b, b), s*(p.y - q.y))); return -sqrt(d.x)*sign(d.y); }
float sdRoof(vec3 q, float hx, float w, float ht){ float d2 = sdTri(vec2(q.z, ht - q.y), vec2(w, ht)); float dx = abs(q.x) - hx;
  return min(max(d2, dx), 0.) + length(max(vec2(d2, dx), 0.)); }
float sdRoundCone(vec3 p, float r1, float r2, float h){ float b = (r1 - r2)/h; float a = sqrt(1. - b*b); vec2 q = vec2(length(p.xz), p.y);
  float k = dot(q, vec2(-b, a)); if (k < 0.) return length(q) - r1; if (k > a*h) return length(q - vec2(0., h)) - r2; return dot(q, vec2(a, b)) - r1; }
float smin(float a, float b, float k){ float h = clamp(.5 + .5*(b - a)/k, 0., 1.); return mix(b, a, h) - k*h*(1. - h); }

// the wanderer: a hooded figure with a small light in its chest. feet at origin, faces +z.
vec2 sdAvatar(vec3 q){
  float bb = length(vec3(q.x, max(abs(q.y - .9) - .62, 0.), q.z)) - .42;
  if (bb > 2.5) return vec2(bb, 0.);
  float robe = sdRoundCone(q - vec3(0., .3, 0.), .3, .16, 1.06);
  float head = length((q - vec3(0., 1.6, 0.))*vec3(1., .92, 1.)) - .15;
  vec2 r = vec2(smin(robe, head, .06), 50.);
  float heart = length(q - vec3(0., 1.18, .15)) - .045;
  if (heart < r.x) r = vec2(heart, 52.);
  return r;
}

vec3 patTile(vec3 p, vec3 n, vec3 c, vec3 c2, float s){
  vec3 f = abs(fract(p/s) - .5); vec3 w = 1. - abs(n);
  float g = max(max(smoothstep(.465, .49, f.x)*w.x, smoothstep(.465, .49, f.y)*w.y), smoothstep(.465, .49, f.z)*w.z);
  float v = hash13(floor(p/s + n*.5))*.1;
  return mix(c*(.95 + v), c2, g); }
vec3 patCheck(vec3 p, vec3 n, vec3 c, vec3 c2, float s){ vec3 q = floor(p/s + n*.5); return mix(c, c2, mod(q.x + q.y + q.z, 2.)); }
vec3 patWood(vec3 p, vec3 n, vec3 c, vec3 c2, float s){
  float pl = floor(p.x/s); float h = hash13(vec3(pl, 3., 7.));
  float gr = noise3(vec3(p.x*24., p.y*3., p.z*1.2 + h*20.));
  float gap = smoothstep(.46, .5, abs(fract(p.x/s) - .5))*(1. - abs(n.x));
  return mix(mix(c, c2, gr*.55 + h*.35), c2*.45, gap); }
vec3 patSand(vec3 p, vec3 n, vec3 c, vec3 c2, float s){
  float v = noise3(p*s)*.55 + noise3(p*s*4.1)*.3 + noise3(p*37.)*.15; return mix(c, c2, v); }
vec3 patStripe(vec3 p, vec3 n, vec3 c, vec3 c2, float s){
  float k = smoothstep(.42, .58, abs(fract((p.x + p.z)/s) - .5)*2.); return mix(c, c2, k); }
vec3 patRug(vec3 p, vec3 n, vec3 c, vec3 c2, float s){
  float r = max(abs(p.x), abs(p.z)); float k = step(.5, fract(r*s)); return mix(c, c2, k*.8); }
`;

function matGL(m, i) {
  const c = v3s(m.c), c2 = v3s(m.c2 || m.c), s = fmt(m.s || 1);
  const fn = { tile: 'patTile', check: 'patCheck', wood: 'patWood', sand: 'patSand', stripe: 'patStripe', rug: 'patRug' }[m.p];
  let body;
  if (m.p === 'emit') body = `emi += ${c}*${fmt(m.e || 2)}; return ${c}*.2;`;
  else if (m.p === 'grid') body = `vec2 f = abs(fract(p.xz/${s}) - .5); emi += ${c2}*smoothstep(.482, .5, max(f.x, f.y))*${fmt(m.e || 1)}; return patSand(p, n, ${c}, ${c}*.6, 1.5);`;
  else if (m.p === 'band') body = `emi += ${c2}*smoothstep(.88, .93, fract(p.y/${s}))*smoothstep(1., .93, fract(p.y/${s}))*${fmt(m.e || 2)}; return ${c};`;
  else if (fn) body = `return ${fn}(p, n, ${c}, ${c2}, ${s});`;
  else body = `return ${c};`;
  return `if (mi == ${i}) { ${body} }`;
}

function lightGL(c) {
  const l = c.light;
  if (typeof l === 'string') return l;
  if (l.t === 'sun') return `ld = ${v3s(V.norm(l.d))}; lc = ${v3s(l.c)}; ldist = 80.;`;
  return `{ vec3 lv = ${v3s(l.p)} - p; ldist = length(lv); ld = lv/ldist; lc = ${v3s(l.c)}/(1. + ldist*ldist/${fmt(l.r * l.r)}); ldist = max(ldist - ${fmt((l.lr || 0) + .03)}, .01); }`;
}

function skyGL(c) {
  const s = c.sky;
  if (!s) return `return ${v3s(c.fog.c)};`;
  const sd = V.norm(s.sun);
  return `{ float y = rd.y;
    vec3 col = y > 0. ? mix(${v3s(s.hor)}, ${v3s(s.top)}, pow(y, .45)) : mix(${v3s(s.hor)}, ${v3s(s.bot)}, pow(-y, .35));
    float sd = max(dot(rd, ${v3s(sd)}), 0.);
    col += ${v3s(s.sc)}*(smoothstep(${fmt(s.disk)}, ${fmt(s.disk + 0.00025)}, sd)*5. + pow(sd, 90.)*.55 + pow(sd, 7.)*.18);
    ${s.stars ? `if (y > 0.) { vec3 g = rd*170.; vec3 id = floor(g); float h = hash13(id);
      col += vec3(.85, .9, 1.)*step(.988, h)*smoothstep(.32, 0., length(fract(g) - .5))*(.6 + .4*sin(uTime*2. + h*90.))*smoothstep(0., .25, y); }` : ''}
    return col; }`;
}

function buildFrag(L) {
  const cells = L.cells;
  const mapCells = cells.map((c, i) => `${i ? 'else ' : ''}if (cell == ${i}) {\n${c.prims.map(primGL).join('\n')}\n}`).join('\n');
  const mats = L.mats.map((m, i) => m ? matGL(m, i) : '').join('\n');
  const branch = fn => cells.map((c, i) => `${i ? 'else ' : ''}if (cell == ${i}) { ${fn(c)} }`).join('\n');
  return FRAG_HEAD + `
void mapCells(vec3 p, int cell, inout vec2 res){
${mapCells}
}
vec2 map(vec3 p, int cell, int lev, int fl){
  vec2 res = vec2(1e9, 0.);
  mapCells(p, cell, res);
  if ((fl & 2) != 0 && uOrbI.z > .5 && uFx.y < .5 && cell == int(uOrbI.x + .5) && lev == int(floor(uOrbI.y + .5))) {
    float d = length(p - uOrb.xyz) - uOrb.w; if (d < res.x) res = vec2(d, 53.); }
  if ((fl & 1) != 0 && uAvI.z > .5 && cell == int(uAvI.y + .5)) {
    vec2 a = sdAvatar(uAvR*(p - uAvP)/uAvI.x); a.x *= uAvI.x; if (a.x < res.x) res = a; }
  if (uGhI.z > .5 && cell == int(uGhI.y + .5)) {
    vec2 a = sdAvatar(uGhR*(p - uGhP)/uGhI.x); a.x *= uGhI.x; a.y += 4.; if (a.x < res.x) res = a; }
  return res;
}
vec3 matCol(int mi, vec3 p, vec3 n, inout vec3 emi){
${mats}
  if (mi == 50 || mi == 54) {
    vec3 q = mi == 50 ? uAvR*(p - uAvP)/uAvI.x : uGhR*(p - uGhP)/uGhI.x;
    vec2 fq = q.xy - vec2(0., 1.6);
    if (q.z > .05 && length(fq*vec2(1., .8)) < .1) {
      float eye = min(length(fq - vec2(.042, .02)), length(fq - vec2(-.042, .02)));
      return eye < .017 ? vec3(.02) : vec3(.86, .82, .76); }
    return vec3(.055, .05, .07) + vec3(.03, .02, .05)*noise3(q*30.);
  }
  if (mi == 52 || mi == 56) { emi += ORBC*4.; return vec3(1.); }
  return vec3(.7);
}
void cellLight(int cell, vec3 p, out vec3 ld, out vec3 lc, out float ldist){
  ld = vec3(0., 1., 0.); lc = vec3(0.); ldist = 1.;
${branch(lightGL)}
}
vec3 ambCol(int cell, vec3 n){
${branch(c => `return mix(${v3s(c.amb[1])}, ${v3s(c.amb[0])}, n.y*.5 + .5);`)}
  return vec3(.1);
}
vec3 skyCol(vec3 rd, int cell){
${branch(skyGL)}
  return vec3(0.);
}
vec3 fogC(int cell){
${branch(c => `return ${v3s(c.fog.c)};`)}
  return vec3(0.);
}
float fogD(int cell){
${branch(c => `return ${fmt(c.fog.d)};`)}
  return .01;
}
` + FRAG_TAIL;
}

const FRAG_TAIL = `
vec3 calcNormal(vec3 p, int cell, int lev, int fl, float e){
  vec3 n = vec3(0.);
  for (int i = uZero; i < 4; i++) {
    vec3 k = .5773*(2.*vec3(float(((i + 3) >> 1) & 1), float((i >> 1) & 1), float(i & 1)) - 1.);
    n += k*map(p + e*k, cell, lev, fl).x; }
  return normalize(n);
}
float softShadow(vec3 ro, vec3 rd, float tmin, float tmax, int cell, int lev){
  float res = 1., t = tmin, ph = 1e10;
  for (int i = uZero; i < 40; i++) {
    float h = map(ro + rd*t, cell, lev, 1).x;
    if (h < 0.) return 0.;
    float y = h*h/(2.*ph), d = sqrt(max(h*h - y*y, 0.));
    res = min(res, 8.*d/max(t - y, 1e-4));
    ph = h;
    t += clamp(h, .004, .6);
    if (res < .003 || t > tmax) break; }
  res = clamp(res, 0., 1.); return res*res*(3. - 2.*res);
}
float calcAO(vec3 p, vec3 n, int cell, int lev){
  float occ = 0., sca = 1.;
  for (int i = uZero; i < 5; i++) {
    float h = .015 + .1*float(i);
    occ += (h - map(p + h*n, cell, lev, 1).x)*sca; sca *= .88; }
  return clamp(1. - 2.4*occ, 0., 1.);
}
vec3 orbLight(vec3 p, vec3 n, vec3 alb, int cell, int lev){
  if (uOrbI.z < .5 || cell != int(uOrbI.x + .5) || lev != int(floor(uOrbI.y + .5))) return vec3(0.);
  vec3 ol = uOrb.xyz - p; float od = length(ol);
  float r = uOrb.w*(uFx.y > .5 ? 3.5 : 2.2);
  return alb*ORBC*max(dot(n, ol/od), 0.)*r*r/(od*od + r*r*.15)*(1.6 + .3*uOrbI.w);
}
vec3 shade(vec3 p, vec3 rd, int cell, int lev, float m, float eps, int fl){
  int mi = int(m + .5);
  vec3 n = calcNormal(p, cell, lev, fl, eps);
  if (mi == 53) return ORBC*(2.2 + 2.6*pow(max(dot(-rd, n), 0.), 2.))*(1. + .15*uOrbI.w);
  vec3 emi = vec3(0.);
  vec3 alb = matCol(mi, p, n, emi);
  vec3 ld, lc; float ldist;
  cellLight(cell, p, ld, lc, ldist);
  float dif = max(dot(n, ld), 0.);
  float sh = dif > .001 ? softShadow(p + n*eps*3., ld, eps*6. + .004, ldist*.88, cell, lev) : 0.;
  float ao = calcAO(p, n, cell, lev);
  vec3 h = normalize(ld - rd);
  float spe = pow(max(dot(n, h), 0.), 40.)*.22*dif*sh;
  vec3 col = alb*(lc*dif*sh + ambCol(cell, n)*ao) + lc*spe + emi;
  col += orbLight(p, n, alb, cell, lev)*mix(.35, 1., ao);
  return col;
}
vec3 render(vec3 ro, vec3 rd){
  int cell = int(uCam.x + .5);
  int lev = int(floor(uCam.w + .5));
  float f = uCam.y, tCam = 0., pix = 2.*uCam.z/uRes.y;
  vec3 glow = vec3(0.);
  int steps = 0;
  for (int hop = 0; hop < MAXHOP; hop++) {
    int fl = hop == 0 ? 2 : 3;
    float tp = 1e9; int pi = -1;
    for (int i = 0; i < MAXP; i++) {
      if (i >= uPN) break;
      vec4 A = uPA[i];
      if (int(A.w + .5) != cell || uPM[i][2][3] < .5) continue;
      vec3 nn = uPB[i].xyz;
      float dn = dot(rd, nn);
      if (dn > -1e-6) continue;
      float t = dot(A.xyz - ro, nn)/dn;
      if (t < 0. || t > tp) continue;
      vec3 hh = ro + rd*t - A.xyz;
      if (abs(dot(hh, uPR[i].xyz)) > uPR[i].w || abs(dot(hh, uPU[i].xyz)) > uPU[i].w) continue;
      tp = t; pi = i;
    }
    float tmax = min(tp, max(FAR - tCam, 0.)*f);
    float t = 0.; bool hit = false; vec2 r = vec2(1e9, 0.);
    for (int s = 0; s < 200; s++) {
      r = map(ro + rd*t, cell, lev, fl);
      if (r.x < (tCam*f + t)*pix*.6 + 1e-5*f) { hit = true; break; }
      t += r.x;
      if (t > tmax) break;
      if (++steps > MAXSTEP) break;
    }
    if (uOrbI.z > .5 && uFx.y < .5 && cell == int(uOrbI.x + .5) && lev == int(floor(uOrbI.y + .5))) {
      vec3 oc = uOrb.xyz - ro;
      float tc = dot(oc, rd);
      float tt = clamp(tc, 0., hit ? t : tmax);
      float dd = length(oc - rd*tt), rr = uOrb.w;
      float g = rr*rr/(dd*dd + rr*rr*.03);
      glow += ORBC*(.11*g + .035*sqrt(g))*((hit && tc > t) ? .2 : 1.)*(1. + .2*uOrbI.w);
    }
    if (hit) {
      vec3 p = ro + rd*t;
      float eps = max((tCam*f + t)*pix, 2e-5*f);
      vec3 col = shade(p, rd, cell, lev, r.y, eps, fl);
      float dist = tCam + t/f;
      return mix(fogC(cell), col, exp(-fogD(cell)*dist)) + glow;
    }
    if (pi >= 0 && tp <= tmax) {
      tCam += tp/f;
      mat4 M = uPM[pi];
      ro = (M*vec4(ro + rd*tp, 1.)).xyz;
      rd = normalize(mat3(M)*rd);
      f *= M[0][3];
      lev += int(floor(M[1][3] + .5));
      cell = int(uPB[pi].w + .5);
      continue;
    }
    return skyCol(rd, cell) + glow;
  }
  return fogC(cell) + glow;
}
void main(){
  vec2 uv = (2.*gl_FragCoord.xy - uRes)/uRes.y;
  vec3 rd = normalize(uCamRot*vec3(uv*uCam.z, 1.));
  vec3 col = render(uCamPos, rd)*uFx.w;
  col += vec3(1., .85, .6)*uFx.z;
  col = clamp((col*(2.51*col + .03))/(col*(2.43*col + .59) + .14), 0., 1.);
  col = pow(col, vec3(1./2.2));
  vec2 q = gl_FragCoord.xy/uRes;
  col *= .5 + .5*pow(16.*q.x*q.y*(1. - q.x)*(1. - q.y), .2);
  col += (hash12(gl_FragCoord.xy + fract(uTime*7.)*91.) - .5)*.03;
  col = mix(col, uFadeC, uFx.x);
  outCol = vec4(col, 1.);
}
`;
