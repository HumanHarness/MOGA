export const params = {
  wake: { type: 'number', default: 1, min: 0, max: 1, group: '脸' },
  antenna: { type: 'number', default: 1, min: 0, group: '天线' },
  squash: { type: 'number', default: 0, group: '身体' },
  look: { type: 'number', default: 0, group: '脸' },
  disc: { type: 'number', default: 0, min: 0, group: '底盘' },
  blink: { type: 'boolean', default: true, group: '脸' },
  yaw: { type: 'number', default: 0, group: '身体' },
  pitch: { type: 'number', default: 0, group: '身体' },
  roll: { type: 'number', default: 0, group: '身体' },
  lookY: { type: 'number', default: 0, group: '脸' },
  alive: { type: 'number', default: 1, min: 0, max: 1, group: '动作' },
  stretch: { type: 'number', default: 0, min: 0, group: '身体' },
  stretchAngle: { type: 'number', default: 90, group: '身体' },
  round: { type: 'number', default: 0, min: 0, max: 1, group: '身体' },
  glasses: { type: 'number', default: 0, min: 0, max: 1.3, group: '眼镜' },
  glassesColor: { type: 'color', default: '#3ddc84', group: '眼镜' },
  body: { type: 'number', default: 1, min: 0, max: 1, group: '身体' },
  slotOf: { type: 'layout', group: '排版' },
  slotMix: { type: 'number', default: 1, min: 0, max: 1, group: '排版' },
  slotBase: { type: 'number', default: 0, group: '排版' },
  seed: { type: 'number', default: 1, group: '动作' },
};

// One unit in the reference viewBox is 4 px. Keep space around it for fast travel.
export default function Kiko() {
  const slot = size(slotOf).x;
  const anchor = size(slotOf).w == 0 ? 0 : (slot + slotBase) * clamp(slotMix, 0, 1);
  const tau = 2 * PI;
  const life = clamp(alive, 0, 1);
  const awake = clamp(wake, 0, 1);
  const i0 = floor(t / 1.6);
  const phase = clamp((t / 1.6 - i0) / 0.22, 0, 1);
  const blend = phase * phase * (3 - 2 * phase);
  const fromX = (i0 - 1) % 3 === 2 ? 0 : 2 * hash(seed, 99 + i0) - 1;
  const toX = i0 % 3 === 2 ? 0 : 2 * hash(seed, 100 + i0) - 1;
  const gx = mix(fromX, toX, blend);
  const gy = (mix(hash(seed, 299 + i0), hash(seed, 300 + i0), blend) - 0.5) / 2;
  const sway = 3.2 * sin(tau * (t * 0.19 + hash(seed, 4))) + 1.4 * sin(tau * (t * 0.47 + hash(seed, 5)));
  const nod = 4 * sin(tau * (t * 0.31 + hash(seed, 3))) + 5 * gy;
  const gazeX = look + 0.35 * gx * life * awake;
  const gazeY = lookY + 0.4 * gy * life * awake;
  const ry = (yaw + (9 * gx + 3 * sin(tau * (t * 0.23 + hash(seed, 2)))) * life * awake + 14 * gazeX) * PI / 180;
  const rx = (pitch + nod * life * awake - 8 * gazeY) * PI / 180;
  const rz = (roll + sway * life) * PI / 180;
  const press = squash + 0.015 * sin(tau * (t / 3.1 + hash(seed, 1))) * life;
  const sy = clamp(1 - press * 0.3, 0.35, 1.8);
  const y0 = 40 - 34 * sy + min(0, 1.6 * sin(tau * (t * 0.37 + hash(seed, 6))) * life * awake);
  const k = 1 + max(0, stretch);
  const angle = stretchAngle * PI / 180;
  const g = clamp(glasses, 0, 1.3);
  const lag = t - 0.12;
  const prev = floor(lag / 1.6);
  const q = clamp((lag / 1.6 - prev) / 0.22, 0, 1);
  const oldY = (mix(hash(seed, 299 + prev), hash(seed, 300 + prev), q * q * (3 - 2 * q)) - 0.5) / 2;
  const oldNod = 4 * sin(tau * (lag * 0.31 + hash(seed, 3))) + 5 * oldY;
  const oldSway = 3.2 * sin(tau * (lag * 0.19 + hash(seed, 4))) + 1.4 * sin(tau * (lag * 0.47 + hash(seed, 5)));
  const stemLag = (sway - oldSway) * life;
  const settle = sin(tau * t * 1.7 + hash(seed, 9)) * 0.6 * life;
  const plate = disc > 0.01 ? 496 * clamp(disc, 0, 1) : 0;
  return (
    <Layer id="rig" x={anchor}>
      <Ellipse id="backplate" y={24} w={plate} h={plate} fill="#ffffff" />
      <Shader id="head" w={768} h={768} when={body > 0.5}
        uYaw={ry} uPitch={rx} uRoll={rz} uHeight={sy} uCenter={y0} uStretch={k} uAngle={angle}
        uLook={gazeX} uVertical={gazeY} uWake={awake} uBlink={blink ? 1 : 0} uSeed={seed}
        uRound={round} uGlasses={g} uStem={clamp(antenna,0,1.3)} uPress={press}
        uLag={stemLag} uSettle={settle} uDepth={(nod - oldNod) * 0.8 * life}
        frag={`uniform float uYaw;
uniform float uPitch;
uniform float uRoll;
uniform float uHeight;
uniform float uCenter;
uniform float uStretch;
uniform float uAngle;
uniform float uLook;
uniform float uVertical;
uniform float uWake;
uniform float uBlink;
uniform float uSeed;
uniform float uRound;
uniform float uGlasses;
uniform float uStem;
uniform float uPress;
uniform float uLag;
uniform float uSettle;
uniform float uDepth;
mat2 rot(float a) {
  return mat2(cos(a),sin(a),-sin(a),cos(a));
}
mat3 pose(){
  float x=cos(uPitch), y=cos(uYaw), z=cos(uRoll);
  float a=sin(uPitch), b=sin(uYaw), c=sin(uRoll);
  return mat3(z,c,0., -c,z,0., 0.,0.,1.) *
         mat3(1.,0.,0., 0.,x,a, 0.,-a,x) *
         mat3(y,0.,-b, 0.,1.,0., b,0.,y);
}
mat2 warp(){
  return rot(uAngle)*mat2(uStretch,0.,0.,inversesqrt(uStretch))*rot(-uAngle)*
         mat2(inversesqrt(uHeight),0.,0.,uHeight);
}
vec2 proj(vec3 p) {return warp()*(p.xy*(420./(420.-p.z)));}
float segment(vec2 p, vec2 a, vec2 b){
  vec2 d=b-a;
  return length(p-a-d*clamp(dot(p-a,d)/max(dot(d,d),0.0000001),0.,1.));
}
float strokeCurve(vec2 p,vec2 a,vec2 m,vec2 b){
  vec2 last=a;
  float d=1000.;
  for(int i=1;i<=10;i++){
    float f=float(i)/10.;
    vec2 v=mix(a,b,f)+4.*f*(1.-f)*(m-0.5*(a+b));
    d=min(d,segment(p,last,v)); last=v;
  }
  return d;
}
float ink(float d){return clamp(0.5-d*uRes.x/192.,0.,1.);}
float rnd(uint i){
  uint h=(uint(uSeed)*0x9e3779b1u)^((i+0x632be5abu)*0x85ebca6bu);
  h=(h^(h>>15u))*0x2c1b3c6du;
  h=(h^(h>>12u))*0x297a2d39u;
  return float(h^(h>>15u))/4294967296.;
}
float lids(){
  float at=0.9+rnd(500u)*1.2, openness=1.;
  for(uint j=0u;j<400u;j++){
    float s=uT-at;
    if(s<0.)break;
    if(s<0.07)openness=min(openness,1.-smoothstep(0.,0.07,s));
    else if(s<0.35){
      float v=(s-0.07)/0.28;
      openness=1.-pow(1.-v,3.)*cos(v*4.712389);
    }
    at+=rnd(600u+j)<0.18?0.32:2.2+rnd(700u+j)*2.2;
  }
  return clamp(openness,0.,1.1);
}
float powerSum(vec3 v,float e){
  return dot(pow(abs(v),vec3(e)),vec3(1.));
}
vec3 surface(vec3 v,vec3 radii,float e){
  return v*pow(powerSum(v/radii,e),-1./e);
}
// Minimize the implicit superellipsoid along the perspective ray.
float contour(vec2 q,mat3 R,vec3 radii,float e){
  vec3 a=transpose(R)*vec3(q,0.)/radii;
  vec3 b=transpose(R)*vec3(-q/420.,1.)/radii;
  float z=-dot(a,b)/dot(b,b);
  for(int i=0;i<3;i++){
    vec3 v=a+z*b;
    vec3 w=pow(max(abs(v),vec3(0.00001)),vec3(e-2.));
    z-=dot(w*v,b)/((e-1.)*dot(w*b,b));
  }
  return (pow(powerSum(a+z*b,e),1./e)-1.)*34.;
}
float eye(vec2 p,float side,mat3 R,vec3 radii,float e,float openEye){
  float k=uRound;
  vec2 dir=vec2(side*(0.42-0.17*k),-0.2+0.34*k)+vec2(0.42*uLook,0.3*uVertical)*(1.-0.6*min(uGlasses,1.));
  vec3 at=surface(vec3(dir,1.),radii,e);
  vec3 normal=normalize(sign(at)*pow(abs(at/radii),vec3(e-1.))/radii);
  float vis=smoothstep(0.05,0.30,(R*normal).z);
  vec3 pt=R*at;
  vec2 c=proj(pt);
  mat2 axes=mat2(proj(pt+R[0])-c,c-proj(pt-R[1]));
  vec2 uv=inverse(axes)*(p-c)/vec2(4.6-0.7*k,(9.2-0.6*k)*openEye);
  float f=uv.x*uv.x+pow(abs(uv.y),2.857143)-1.;
  return abs(determinant(axes))<0.00001?0.:vis*clamp(0.5-f/max(fwidth(f),0.00001),0.,1.);
}
void main(){
  vec2 p=(vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uRes-0.5)*192.-vec2(0.,uCenter);
  mat3 R=pose();
  float k=floor(20.*uRound+0.5)/20.;
  vec3 radii=vec3(36.-2.*k,34.,34.);
  float e=2.2-0.2*k;
  float d=contour(inverse(warp())*p,R,radii,e);
  float alpha=clamp(0.5-d/max(fwidth(d),0.001),0.,1.);
  vec2 light=(R*vec3(-0.35,-0.55,0.75)).xy*vec2(0.25,0.30);
  vec2 bounds=vec2(length(transpose(warp())[0]),length(transpose(warp())[1]))*radii.xy;
  float r=length(p/(2.*bounds)-light)/0.9;
  vec3 shade=mix(vec3(42.,44.,48.),vec3(12.,13.,15.),clamp(r/0.55,0.,1.));
  shade=mix(shade,vec3(3.,3.,4.),clamp((r-0.55)/0.45,0.,1.));
  float op=max(0.1,uWake*(uBlink>0.5?lids():1.));
  float eyes=max(eye(p,-1.,R,radii,e,op),eye(p,1.,R,radii,e,op));
  vec3 color=mix(uRound>0.5?vec3(0.):shade/255.,vec3(1.),eyes);
  vec4 pix=vec4(color*alpha,alpha);
  if(uStem>=0.01){
    vec3 top=surface(vec3(0.05,-1.,0.1),radii,e);
    vec3 mid=R*(top+vec3(-0.6*uLag-0.3*uSettle,-7.15*uStem,0.));
    vec3 tip=R*(top+vec3(-1.6*uLag-uSettle,-13.*uStem*(1.+0.2*uPress),uDepth));
    float stalk=strokeCurve(p,proj(R*top),proj(mid),proj(tip))-2.3;
    float bud=length(p-proj(tip))-7.*min(1.,uStem)*420./(420.-tip.z);
    float a=ink(min(stalk,bud));
    vec4 stem=vec4(vec3(15.,157.,99.)/255.,1.)*a;
    pix=tip.z< -2.?pix+stem*(1.-alpha):stem+pix*(1.-a);
  }
  gl_FragColor=pix;
}
`} />
      <Shader id="eyewear" w={768} h={768} when={g >= 0.01}
        uYaw={ry} uPitch={rx} uRoll={rz} uHeight={sy} uCenter={y0} uStretch={k} uAngle={angle}
        uSize={g} uColor={glassesColor} uBody={body}
        frag={`uniform float uYaw;
uniform float uPitch;
uniform float uRoll;
uniform float uHeight;
uniform float uCenter;
uniform float uStretch;
uniform float uAngle;
uniform float uSize;
uniform vec4 uColor;
uniform float uBody;
mat2 rot(float a) {
  return mat2(cos(a),sin(a),-sin(a),cos(a));
}
mat3 pose(){
  float x=cos(uPitch), y=cos(uYaw), z=cos(uRoll);
  float a=sin(uPitch), b=sin(uYaw), c=sin(uRoll);
  return mat3(z,c,0., -c,z,0., 0.,0.,1.) *
         mat3(1.,0.,0., 0.,x,a, 0.,-a,x) *
         mat3(y,0.,-b, 0.,1.,0., b,0.,y);
}
mat2 warp(){
  return rot(uAngle)*mat2(uStretch,0.,0.,inversesqrt(uStretch))*rot(-uAngle)*
         mat2(inversesqrt(uHeight),0.,0.,uHeight);
}
vec2 proj(vec3 p) {return warp()*(p.xy*(420./(420.-p.z)));}
float segment(vec2 p, vec2 a, vec2 b){
  vec2 d=b-a;
  return length(p-a-d*clamp(dot(p-a,d)/max(dot(d,d),0.0000001),0.,1.));
}
float strokeCurve(vec2 p,vec2 a,vec2 m,vec2 b){
  vec2 last=a;
  float d=1000.;
  for(int i=1;i<=10;i++){
    float f=float(i)/10.;
    vec2 v=mix(a,b,f)+4.*f*(1.-f)*(m-0.5*(a+b));
    d=min(d,segment(p,last,v)); last=v;
  }
  return d;
}
float ink(float d){return clamp(0.5-d*uRes.x/192.,0.,1.);}
vec2 rim(mat3 R,vec3 c,vec3 axis,int index){
  float angle=float(index)*0.1745329252;
  vec2 v=vec2(cos(angle),sin(angle));
  v=sign(v)*pow(abs(v),vec2(0.6))*vec2(12.4,12.2)*uSize;
  return proj(c+axis*v.x+R[1]*v.y);
}
float lens(vec2 p,mat3 R,float side,float vis){
  vec3 c=R*vec3(side*13.4,4.6,34.6);
  vec3 axis=R*vec3(cos(0.22),0.,-side*sin(0.22));
  float radius=1.4*uSize;
  float rx=12.4*uSize, ry=12.2*uSize;
  vec2 a=proj(c+axis*side*rx-R[1]*(ry*0.45));
  vec2 b=proj(R*vec3(side*33.6,4.6-ry*0.55,10.));
  vec2 e=proj(R*vec3(side*34.6,4.6-ry*0.60,-14.));
  float facing=R[0].z*side;
  float nearArm=ink(segment(p,a,b)-radius*0.8);
  float farArm=ink(segment(p,b,e)-radius*0.8);
  if(uBody>0.5){
    nearArm*=clamp(0.35+2.*facing,0.,1.);
    farArm*=facing>0.05?clamp(3.*facing,0.,1.):0.;
  }
  float arms=nearArm+farArm*(1.-nearArm);
  if(vis<0.001||length(p-proj(c))>24.*uSize*uStretch*max(uHeight,inversesqrt(uHeight)))return arms;
  vec2 prev=rim(R,c,axis,-1), left=rim(R,c,axis,0), right=rim(R,c,axis,1);
  float dist=1000.;
  for(int j=0;j<36;j++){
    vec2 next=rim(R,c,axis,j+2);
    vec2 mid=(left+right)*0.5625-(prev+next)*0.0625;
    dist=min(dist,min(segment(p,left,mid),segment(p,mid,right)));
    prev=left; left=right; right=next;
  }
  return arms+(1.-arms)*vis*ink(dist-radius);
}
void main(){
  vec2 p=(vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uRes-0.5)*192.-vec2(0.,uCenter);
  mat3 R=pose();
  float vis=uBody>0.5?clamp((R[2].z+0.15)/0.35,0.,1.):1.;
  float l=lens(p,R,-1.,vis),r=lens(p,R,1.,vis);
  float x=13.4-12.4*uSize*0.98;
  float y=4.6-12.2*uSize*0.35;
  vec2 a=proj(R*vec3(-x,y,35.2)),b=proj(R*vec3(x,y,35.2));
  vec2 m=proj(R*vec3(0.,4.6-12.2*uSize*0.62,36.2));
  float bridge=ink(strokeCurve(p,a,m,b)-1.19*uSize)*vis;
  float alpha=(1.-(1.-l)*(1.-r)*(1.-bridge))*uColor.a;
  gl_FragColor=vec4(uColor.rgb*alpha,alpha);
}
`} />
      <Draw id="paint" in={[ref('backplate'),ref('head'),ref('eyewear')]} />
      <Output id="out" in={ref('paint')} />
    </Layer>
  );
}
