/** One triangle over the whole screen. The pixel shader finds the Earth by itself. */
export const SCREEN = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`;

/**
 * The globe: the Earth, the states, their borders, the light on it and the room it hangs in.
 *
 * Every map here is flat, in longitude and latitude. Distances are in "units",
 * pixels of a world 4096 wide, about ten kilometres at the equator.
 *
 * There are two ways to know who holds a spot. While time moves it is the
 * prepared pictures (near, who, soft) of the two years on either side, mixed by
 * `step`. At rest it is the true borders of the year itself, drawn into the
 * window (ids, edges, water) by exact.ts. `real` goes from the first to the second.
 */
export const GLOBE = `#version 300 es
precision highp float;precision highp int;
uniform vec2 S;uniform vec3 eye,ray0,rayX,rayY;uniform mat3 M;
uniform float step_,real,flash,look,css,pickOn,hovOn,photoOn,fineSea;
uniform ivec2 slot;uniform vec2 pickB,hovB;uniform float pickX,hovX,folkPick,folkHov;
uniform vec4 box;uniform vec2 reach;uniform vec3 T[20];uniform vec4 photoBox;
uniform sampler2D sat,satNow,atl,landT,edges,water,glow,photo;
uniform highp sampler2D ids,pal;
uniform highp sampler2DArray nearA,whoA,softA;
out vec4 o;
const float PI=3.14159265;
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec3 lin(vec3 c){return pow(c,vec3(2.2));}
vec3 colour(vec4 e){int n=int(e.r*255.+.5);return mix(T[n],T[n+10],look);}
float same(float a,float b){return step(abs(a-b),.5);}

// the colour of whoever holds this spot, blended across the edge so that it never shows steps
vec4 hold(vec2 u,int k,float pick,float hov,out vec2 on){
  vec2 z=vec2(textureSize(whoA,0).xy),p=u*z-.5,f=smoothstep(0.,1.,fract(p));vec2 b=floor(p);vec4 c=vec4(0.);on=vec2(0.);
  for(int i=0;i<4;i++){vec2 q=vec2(i&1,i>>1);float w=mix(1.-f.x,f.x,q.x)*mix(1.-f.y,f.y,q.y);
    float id=floor(textureLod(whoA,vec3((b+q+.5)/z,float(k)),0.).r*255.+.5);
    if(id>.5){c+=vec4(colour(texelFetch(pal,ivec2(int(id),k),0)),1.)*w;on+=vec2(same(id,pick),same(id,hov))*w;}}
  return c;
}
float gid(vec2 u,int k){float id=floor(textureLod(whoA,vec3(u,float(k)),0.).r*255.+.5);vec4 e=texelFetch(pal,ivec2(int(id),k),0);return id<.5?0.:floor(e.g*255.+.5)*256.+floor(e.b*255.+.5);}

// closer than the picture was made for its dots would show. This rounds them off
vec3 smoothly(sampler2D t,vec2 u,float lod){
  vec2 z=vec2(textureSize(t,int(lod))),p=u*z-.5,i=floor(p),f=p-i,f2=f*f,f3=f2*f;
  vec2 a=(1.-f)*(1.-f)*(1.-f)/6.,b=(4.-6.*f2+3.*f3)/6.,c=(1.+3.*f+3.*f2-3.*f3)/6.,d=f3/6.,g=a+b,h=c+d,x=(i-.5+b/g)/z,y=(i+1.5+d/h)/z;
  return g.y*(g.x*textureLod(t,x,lod).rgb+h.x*textureLod(t,vec2(y.x,x.y),lod).rgb)+h.y*(g.x*textureLod(t,vec2(x.x,y.y),lod).rgb+h.x*textureLod(t,y,lod).rgb);
}

int XROW;
void spot(vec2 w,float much,inout vec4 c,inout vec2 on,inout vec3 folk){
  vec4 e=floor(textureLod(ids,w,0.)*255.+.5);
  if(e.r>.5){c+=vec4(colour(texelFetch(pal,ivec2(int(e.r),XROW),0)),1.)*much;on+=vec2(same(e.r,pickX),same(e.r,hovX))*much;}
  else{float p=e.g+e.b*256.;if(p>.5)folk+=vec3(1.,same(p,folkPick),same(p,folkHov))*much;}
}

void main(){
  XROW=textureSize(pal,0).y-1;
  // the ray through this pixel, seen from above the middle of the map, where the Earth is a ball of size 1
  vec2 nd=gl_FragCoord.xy/S*2.-1.;float v=.5-nd.y*.5;vec3 rd=normalize(ray0+rayX*nd.x+rayY*nd.y);
  float tb=-dot(eye,rd);vec3 near=eye+rd*tb;float r=length(near);vec2 q=near.xy;
  vec3 sun=normalize(vec3(-.46,.52,.72));
  // the room it hangs in
  vec3 dk=mix(vec3(.0022,.0034,.0054),vec3(.0060,.0092,.0140),smoothstep(0.,1.1,v));
  vec3 lt=mix(vec3(.945,.960,.972),vec3(.835,.872,.900),smoothstep(0.,1.05,v));
  float off=max(r-1.,0.),face=.55+.45*dot(normalize(q+1e-5),normalize(sun.xy));
  dk+=(vec3(.16,.36,.66)*exp(-off*17.)*.55+vec3(.05,.13,.27)*exp(-off*4.6)*.20)*face;
  lt-=vec3(.19,.16,.135)*exp(-pow(length((q-vec2(.10,-.13))/1.03)-.98,2.)*20.)*.62*step(1.,r);
  vec3 c=mix(dk,lt,look);
  float aa=max(fwidth(r)*1.3,1e-6);
  if(r<1.+aa){
    vec3 n=normalize(near-rd*sqrt(max(1.-r*r,0.))),e=M*n;float facing=abs(dot(n,rd));
    vec2 u=vec2(atan(e.x,e.z)/(2.*PI)+.5,.5-asin(clamp(e.y,-1.,1.))/PI);
    vec2 gx=dFdx(u),gy=dFdy(u);gx.x-=floor(gx.x+.5);gy.x-=floor(gy.x+.5);
    float wide=sin(u.y*PI);
    float px=clamp(max(length(gx*vec2(wide+.15,.5)),length(gy*vec2(wide+.15,.5)))*4096.,.002,9.),ppx=px*css;
    // the window of the true year
    vec2 w=vec2(mod(u.x*360.-180.-box.x,360.)/box.z,(90.-u.y*180.-box.y)/box.w);
    float inWin=step(0.,min(min(w.x,1.-w.x),min(w.y,1.-w.y)));
    vec4 wet=textureLod(water,w,0.)*inWin;

    float coast=(textureLod(landT,u,0.).r-.502)*32.,ln=smoothstep(-.6,.6,coast);
    ln=mix(ln,1.-wet.r,fineSea*inWin);

    vec3 a=vec3(0.),b=vec3(0.);
    if(look<.999){
      a=textureGrad(sat,u,gx,gy).rgb;
      float close=smoothstep(.45,.2,px);if(close>.0)a=mix(a,smoothly(sat,u,px<.12?1.:0.),close);
      vec2 pw=vec2(mod(u.x*360.-180.-photoBox.x,360.)/photoBox.z,(90.-u.y*180.-photoBox.y)/photoBox.w);
      float gone=wet.b*(1.-wet.a);
      if(photoOn>.002&&min(min(pw.x,1.-pw.x),min(pw.y,1.-pw.y))>0.){
        // the same sums as in scripts/app/look.py
        vec4 t=textureLod(photo,pw,0.);vec3 s=t.rgb/max(t.a,.004);float m=(s.r+s.g+s.b)/3.;
        vec3 sea=vec3(.070,.150,.235)*(.55+1.9*clamp(max(s.r,max(s.g,s.b))-.05,0.,.5)),soil=min(pow(m+(s-m)*.86,vec3(.86))*1.04,vec3(1.));
        // a lake is water too, whatever is stirred up in it or growing on it in the photograph
        soil=mix(soil,sea,wet.g*.8);
        float ice=clamp((abs(90.-u.y*180.)-66.)/6.,0.,1.)*clamp((m-.45)*5.,0.,1.);
        a=mix(a,mix(mix(sea,soil,ln),soil,ice),t.a*photoOn*(1.-gone));
      }
      a=mix(a,textureGrad(satNow,u,gx,gy).rgb,wet.b*wet.a*(1.-photoOn));
      a=mix(a,vec3(.045,.105,.165),gone*wet.g*photoOn);
      a=lin(a)*1.25;
    }
    if(look>.001){b=textureGrad(atl,u,gx,gy).rgb;if(px<.45)b=mix(b,smoothly(atl,u,0.),smoothstep(.45,.2,px));b=mix(b,vec3(.735,.815,.885),wet.g);b=lin(b);}
    vec3 base=mix(a,b,look);
    float dry=1.-wet.g*mix(.85,1.,look);

    // the prepared years
    vec4 t=vec4(0.);vec2 on=vec2(0.);float folk=0.,rough=0.,line=0.,gather=0.,lit=0.;
    float shore=max(coast,0.);
    if(real<.999){
      vec2 o0,o1;vec4 t0=hold(u,slot.x,pickB.x,hovB.x,o0),t1=hold(u,slot.y,pickB.y,hovB.y,o1);
      t=mix(t0,t1,step_);on=mix(o0,o1,step_);
      float a0=textureLod(nearA,vec3(u,float(slot.x)),0.).r*31.875,a1=textureLod(nearA,vec3(u,float(slot.y)),0.).r*31.875;
      vec2 s0=textureLod(softA,vec3(u,float(slot.x)),0.).rg,s1=textureLod(softA,vec3(u,float(slot.y)),0.).rg;
      vec2 sf=mix(s0,s1,step_);folk=sf.g*(1.-t.a);
      gather=mix(exp(-min(a0,shore)*.13),exp(-min(a1,shore)*.13),step_);
      float E=max(px*1.1,.45),W=ppx*.14+1.1*.6;
      vec2 WE=mix(vec2(W,E),vec2(W*.8,E+ppx*.35),sf.r);
      line=mix(1.-smoothstep(WE.x,WE.x+WE.y,a0),1.-smoothstep(WE.x,WE.x+WE.y,a1),step_)*mix(1.,.86,sf.r);
      line*=smoothstep(px*.9,px*2.6+1.2,abs(coast));
      lit=flash*step(.5,abs(gid(u,slot.x)-gid(u,slot.y)));
    }
    // the true year
    float inner=0.;vec2 folkOn=vec2(0.);
    if(real>.001){
      vec4 x=vec4(0.);vec2 xo=vec2(0.);vec3 xf=vec3(0.);
      vec4 dd=textureLod(edges,w,0.);float ds=dd.r*reach.x,dr=dd.g*reach.y,di=dd.b*reach.x,df=dd.a*reach.y;
      vec2 z=vec2(textureSize(ids,0)),p=w*z-.5,f=smoothstep(0.,1.,fract(p)),b0=floor(p);
      for(int i=0;i<4;i++){vec2 k=vec2(i&1,i>>1);spot((b0+k+.5)/z,mix(1.-f.x,f.x,k.x)*mix(1.-f.y,f.y,k.y),x,xo,xf);}
      // two rough neighbours melt into each other over the distance in which the border may really have run
      float R=1.7,d=min(dr,df*.6),m=1.-smoothstep(R*.55,R,d);
      if(m>.01&&px*1.5<R){
        vec4 x2=vec4(0.);vec2 o2=vec2(0.);vec3 f2=vec3(0.);float tw=6.2832*h1(gl_FragCoord.xy);
        for(int i=0;i<14;i++){float g=(float(i)+.5)/14.,h=sqrt(g)*R*(360./4096.),an=float(i)*2.39996+tw*.35;
          spot(w+vec2(cos(an)*h/max(wide,.1)/box.z,sin(an)*h/box.w),1./14.,x2,o2,f2);}
        x=mix(x,x2,m);xo=mix(xo,o2,m);xf=mix(xf,f2,m);
      }
      float ga=exp(-min(textureLod(glow,vec2(u.x,1.-u.y),0.).r*32.,mix(shore,32.,smoothstep(.6,.1,px)))*.13);
      float cs=1.-smoothstep(ppx*.12+min(.24,px*.45),ppx*.12+min(.24,px*.45)+max(px*1.05,min(.45,px*1.4)),ds);
      // from afar a rough border is only a little softer than a sharp one, close by it is a broad faint band
      float soft=smoothstep(1.4,.3,px),cr=(1.-smoothstep(ppx*mix(.18,.30,soft),ppx*mix(1.35,2.6,soft),dr))*mix(.86,.62,soft);
      float xl=max(cs,cr);
      inner=(1.-smoothstep(ppx*.1,ppx*.1+px*1.2,di))*smoothstep(1.,.35,px)*real;
      t=mix(t,x,real);on=mix(on,xo,real);folk=mix(folk,xf.x,real);folkOn=xf.yz*real;gather=mix(gather,ga,real);line=mix(line,xl,real);lit*=1.-real;
    }
    float ln2=ln*dry;t*=ln2;on*=ln2;folk*=ln2;folkOn*=ln2;
    vec3 tc=lin(t.rgb/max(t.a,.001));
    float lum=dot(base,vec3(.3,.6,.1));
    // colour gathers along the border and thins out inland, as in a printed atlas
    float fill=mix(.20,.34,look)+gather*mix(.40,.42,look)+on.y*hovOn*.12;fill*=t.a;
    vec3 tinted=mix(base,mix(tc*(.30+1.5*lum),base*tc*1.75,look),clamp(fill,0.,.9));
    // peoples outside any state share one earth colour, much fainter
    vec3 fc=mix(vec3(.55,.40,.24),vec3(.63,.50,.36),look);
    tinted=mix(tinted,mix(fc*(.30+1.5*lum),tinted*fc*1.75,look),folk*mix(.17,.24,look)+folkOn.y*hovOn*.16);
    // what you chose keeps its colour. the rest of the world steps back
    float kept=max(on.x,folkOn.x),back=pickOn*(1.-kept);
    vec3 grey=mix(vec3(lum)*.42,mix(vec3(lum),vec3(.80),.22)*.92,look);
    base=mix(tinted,mix(grey,tinted*mix(.42,.9,look),.42),back*.86);
    base+=mix(vec3(.30,.27,.20),vec3(.10,.07,.02),look)*lit*ln2;
    line*=mix(.62,.72,look)*mix(1.,.45,back)*ln2;
    vec3 ink=mix(vec3(.93,.95,.97),vec3(.10,.15,.20),look);
    base=mix(base,ink,max(line,inner*.2*ln2*mix(1.,.45,back)));
    base=mix(base,mix(vec3(1.),vec3(.03,.06,.09),look),kept*pickOn*line*.6);
    float d=dot(n,sun),day=mix(.30+.86*smoothstep(-.35,.95,d),.80+.25*smoothstep(-.3,.9,d),look);base*=day;
    float gloss=pow(max(dot(reflect(vec3(0.,0.,-1.),n),sun),0.),18.)*(1.-ln)*(1.-look);base+=vec3(.20,.30,.42)*gloss*.16;
    float rim=pow(1.-facing,3.2);base=mix(base,mix(vec3(.24,.47,.80)*(.25+.95*max(d+.25,0.)),vec3(.90,.945,.975),look),rim*mix(.72,.40,look));
    c=mix(c,base,smoothstep(1.+aa*.4,1.-aa,r));
  }
  c=pow(max(c,0.),vec3(1./2.2));o=vec4(c+(h1(gl_FragCoord.xy)-.5)/255.,1.);
}`;

/** Puts a corner into the window. `box` is west, south, width and height in degrees; `turn` brings land from across the date line. */
const PUT = `uniform vec4 box;uniform float turn;vec4 put(vec2 p){return vec4((p.x+turn-box.x)/box.z*2.-1.,(p.y-box.y)/box.w*2.-1.,0.,1.);}`;

/** Triangles that carry a number. */
export const IDS_V = `#version 300 es
in vec3 a;flat out float id;${PUT}void main(){id=a.z;gl_Position=put(a.xy);}`;
export const IDS_F = `#version 300 es
precision highp float;flat in float id;uniform float folk;out vec4 o;
void main(){float n=floor(id+.5);o=folk>.5?vec4(0.,mod(n,256.)/255.,floor(n/256.)/255.,1.):vec4(n/255.,0.,0.,1.);}`;

/**
 * A line piece as a flat box around it, and in it how far each spot is from the line.
 * Kind 0 is a rough border, 1 a sharp one, 2 one inside a state, 3 the edge of a homeland.
 */
export const LINE_V = `#version 300 es
in vec4 a;in float kind;out vec2 p;flat out vec4 l;flat out float k,r;uniform vec2 reach;uniform float unit;${PUT}
void main(){k=floor(kind+.5);r=((k==1.||k==2.)?reach.x:reach.y)*unit;
  float c=max(cos(radians((a.y+a.w)*.5)),.05);vec2 A=vec2(a.x*c,a.y),B=vec2(a.z*c,a.w),d=B-A;float L=length(d);d=L>1e-9?d/L:vec2(1.,0.);vec2 n=vec2(-d.y,d.x);
  int i=gl_VertexID%6;float s=(i==1||i==2||i==4)?1.:0.,t=(i==2||i==4||i==5)?1.:-1.;
  p=mix(A-d*r,B+d*r,s)+n*r*t;l=vec4(A,B);gl_Position=put(vec2(p.x/c,p.y));}`;
export const LINE_F = `#version 300 es
precision highp float;in vec2 p;flat in vec4 l;flat in float k,r;uniform float all;out vec4 o;
void main(){vec2 d=l.zw-l.xy;float t=clamp(dot(p-l.xy,d)/max(dot(d,d),1e-12),0.,1.),v=min(length(p-l.xy-d*t)/r,1.);
  o=all>.5?vec4(v):vec4(k==1.?v:1.,k==0.?v:1.,k==2.?v:1.,k==3.?v:1.);}`;

/**
 * Water. Red is the open sea, green a lake that stands in this year. Blue is ground on which people made
 * or dried up a lake, and alpha says that by this year it already looks as it does in the photograph.
 */
export const WATER_V = `#version 300 es
in vec4 a;out vec4 w;uniform float year,sea;${PUT}
void main(){bool made=a.z>1800.,left=a.w<9000.;float on=(year>=a.z&&year<=a.w)?1.:0.;
  w=sea>.5?vec4(1.,0.,0.,0.):vec4(0.,on,(made||left)?1.:0.,left?(year>a.w?1.:0.):on);gl_Position=put(a.xy);}`;
export const WATER_F = `#version 300 es
precision highp float;in vec4 w;out vec4 o;void main(){o=w;}`;
export const BANK_V = `#version 300 es
in vec4 a;in vec2 span;flat out vec4 w;uniform float year,wide;${PUT}
void main(){bool left=span.y<9000.;w=vec4(0.,0.,1.,left?(year>span.y?1.:0.):(year>=span.x?1.:0.));
  float c=max(cos(radians((a.y+a.w)*.5)),.05);vec2 A=vec2(a.x*c,a.y),B=vec2(a.z*c,a.w),d=B-A;float L=length(d);d=L>1e-9?d/L:vec2(1.,0.);vec2 n=vec2(-d.y,d.x);
  int i=gl_VertexID%6;float s=(i==1||i==2||i==4)?1.:0.,t=(i==2||i==4||i==5)?1.:-1.;vec2 p=mix(A-d*wide,B+d*wide,s)+n*wide*t;gl_Position=put(vec2(p.x/c,p.y));}`;
export const BANK_F = `#version 300 es
precision highp float;flat in vec4 w;out vec4 o;void main(){o=w;}`;

/** One web-map tile, laid out flat in longitude and latitude. */
export const TILE_V = `#version 300 es
uniform vec4 box,tile;uniform float turn;out vec2 p;
void main(){vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1);p=tile.xy+q*tile.zw;gl_Position=vec4((p.x+turn-box.x)/box.z*2.-1.,(p.y-box.y)/box.w*2.-1.,0.,1.);}`;
export const TILE_F = `#version 300 es
precision highp float;in vec2 p;uniform vec3 at;uniform vec4 tile;uniform float alpha;uniform sampler2D pic;out vec4 o;
void main(){float y=(1.-asinh(tan(radians(p.y)))/3.14159265)*.5*at.z-at.y;vec3 c=texture(pic,vec2((p.x-tile.x)/tile.z,y)).rgb;o=vec4(c*alpha,alpha);}`;
