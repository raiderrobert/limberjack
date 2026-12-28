import { drawing, type Design, type Pose, type Expression } from "./drawing.ts";
import { caps, edges } from "./paths.ts";
const vertex = `#version 300 es
layout(location=0) in vec4 box;
layout(location=1) in vec4 params;
layout(location=2) in vec4 tint;
layout(location=3) in vec4 surface;
layout(location=4) in vec4 finish;
layout(location=5) in vec4 geometry;
layout(location=6) in vec4 limits;
uniform vec2 stretch;
flat out vec2 effect;
flat out vec2 ends;
flat out vec4 detail;
flat out vec4 line;
flat out vec4 mat;
flat out float facing;
out vec2 p;
flat out vec2 extent;
flat out vec4 color;
flat out float radius;
flat out vec2 light;
void main(){
 vec2 signv=vec2((gl_VertexID&1)*2-1,(gl_VertexID>>1)*2-1);
 detail=finish;mat=surface;facing=sign(params.w);
 line=geometry;ends=limits.xy;effect=limits.zw;
 extent=box.zw;
 p=signv*(extent+vec2(abs(params.w)));
 mat2 rot=mat2(params.x,params.y,-params.y,params.x);
 vec2 q=box.xy+(rot*p)*stretch;
 gl_Position=vec4(q.x,-q.y,0,1);
 color=tint;radius=params.z;
 light=vec2(-.46,-.88)*rot;
}`;
const fragment = `#version 300 es
precision highp float;
flat in vec2 ends;
flat in vec2 effect;
flat in vec4 detail;
flat in vec4 line;
uniform highp sampler2D segments;
flat in vec4 mat;
flat in float facing;
in vec2 p;
flat in vec2 extent;
flat in vec4 color;
flat in float radius;
flat in vec2 light;
out vec4 pixel;
float grain(vec2 v){
 vec3 a=fract(vec3(v.xyx)*.1031);
 a+=dot(a,a.yzx+33.33);
 return fract((a.x+a.y)*a.z);
}
void main(){
 vec2 uv=p/extent;
 vec2 q=abs(p)-extent+radius;
 float d=length(max(q,0.))+min(max(q.x,q.y),0.)-radius;
 if(radius== -1.)d=length(uv)-1.;
 if(radius== -2.)d=max(abs(uv.x)-.5*(uv.y+1.),uv.y-1.);
 if(mat.w>0.){
 vec2 pos=uv*line.xy;
 float dist=1.e20;
 bool inside=false;
 int count=int(mat.w);
 float startClip=0.,endClip=0.;
 if(line.w>0.){
 int first=int(detail.x),last=first+count-1;
 vec4 a=texelFetch(segments,ivec2(first%256,first/256),0);
 vec4 b=texelFetch(segments,ivec2(last%256,last/256),0);
 startClip=dot(pos-a.xy,normalize(a.xy-a.zw));
 endClip=dot(pos-b.zw,normalize(b.zw-b.xy));
 }
 for(int i=0;i<count;i++){
 int k=int(detail.x)+i;
 vec4 seg=texelFetch(segments,ivec2(k%256,k/256),0);
 vec2 e=seg.zw-seg.xy,v=pos-seg.xy;
 float t=dot(v,e)/max(dot(e,e),1.e-16);
 float delta=length(v-e*clamp(t,0.,1.))-line.z;
 if(line.w>0.){
 if(float(i)<ends.x)delta=max(delta,startClip);
 if(float(i)>ends.y)delta=max(delta,endClip);
 }
 dist=min(dist,delta);
 if((seg.y>pos.y)!=(seg.w>pos.y)&&v.x<e.x*v.y/e.y)inside=!inside;
 }
 d=(inside&&line.z==0.?-dist:dist)/min(line.x,line.y);
 }
 float aa=max(fwidth(d),.000001);
 float alpha=clamp(.5-d/aa,0.,1.)*color.a;
 float noise=grain(gl_FragCoord.xy)-.5;
 float edge=radius== -1.?dot(uv,uv):max(abs(uv.x),abs(uv.y));
 float shade=.055*dot(uv,light)-.048*edge*edge+.023;
 vec3 rgb=color.rgb*(1.+shade)+.066*noise+.015*max(0.,dot(uv,light));
 if(mat.x>0.||mat.y!=0.||mat.z>0.){
 float side=dot(uv,light);
 float rim=mat.w>0.?smoothstep(-.46,0.,d):smoothstep(.49,1.,edge);
 if(detail.z>0.)rim=smoothstep(-detail.z,0.,mat.w>0.||radius<0.?d:d/min(extent.x,extent.y));
 float width=detail.y>0.?detail.y:.006/min(fwidth(p.x),fwidth(p.y));
 float dots=grain(floor(gl_FragCoord.xy/max(1.,width)));
 float shadow=mat.x*rim*smoothstep(-.28,.94,-side+.26);
 rgb=mix(rgb,color.rgb,mat.z);
 float axis=facing*uv.x-.13*uv.y;
 rgb+=vec3(mat.y*((detail.w>0.?smoothstep(-detail.w,detail.w,axis):step(0.,axis))-.5));
 rgb*=1.-.19*shadow-.43*step(1.-shadow*.57,dots)*(detail.y>0.?min(1.,width):1.);
 }
 if(effect.x>0.)alpha*=effect.x*exp(-3.2*dot(uv,uv));
 if(effect.y>0.)alpha*=step(1.-effect.y,noise+.5);
 pixel=vec4(clamp(rgb,0.,1.)*alpha,alpha);
}`;
export function mount(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  if (!gl)
    throw Error(
      "WebGL 2 is required. Enable hardware acceleration and reopen the page.",
    );
  const program = gl.createProgram()!;
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(shader)!);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program)!);
  gl.useProgram(program);
  const stretch = gl.getUniformLocation(program, "stretch");
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (let i = 0; i < 7; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 112, i * 16);
    gl.vertexAttribDivisor(i, 1);
  }
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  let data = new Float32Array(0),
    points = new Float32Array(1024);
  const rows = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  return {
    draw(d: Design, p: Pose, face: string | Expression) {
      const list = drawing(d, p, face);
      const [sx, sy] = p.frame ?? [1, 1];
      gl.uniform2f(stretch, sx, sy);
      if (data.length < list.length * 28)
        data = new Float32Array(list.length * 56);
      let i = 0,
        n = 0;
      const scale = 2 / d.span;
      for (const {
        shape,
        transform: [a, b, c, e, x, y],
        line,
        material,
        color,
        opacity,
      } of list) {
        const [, , , w, h, , r = -1] = shape;
        const [u, v] = shape[9]?.view ?? [w, h];
        const flip = a * e - b * c < 0 ? -1 : 1;
        const rgb = parseInt(d.colors[color].slice(1), 16);
        const segments = edges(shape);
        const legacy = Array.isArray(shape[8]);
        const flat = line?.cap === "flat";
        const [first, last] = caps(segments, flat ? line.width / 2 : 0);
        const count = n + segments.length;
        if (count > 256 * rows)
          throw Error("Path data exceeds graphics memory limits");
        if (count * 4 > points.length) {
          const larger = new Float32Array(Math.ceil(count / 256) * 1024);
          larger.set(points);
          points = larger;
        }
        data.set(
          [
            x * scale,
            y * scale,
            w * scale,
            h * scale,
            (a * flip * u) / (w * sx),
            (b * flip * u) / (w * sy),
            r < 0 ? r : r * scale,
            (flip * 4) / canvas.width,
            (rgb >> 16) / 255,
            ((rgb >> 8) & 255) / 255,
            (rgb & 255) / 255,
            opacity,
            material.speckle ?? 0,
            material.facet ?? 0,
            material.flat ?? 0,
            segments.length,
            n,
            (material.grainSize ?? 0) * canvas.width,
            material.grainReach ?? 0,
            material.softness ?? 0,
            legacy ? 1 : u,
            legacy ? 1 : v,
            (line?.width ?? 0) / 2,
            flat ? 1 : 0,
            first,
            last,
            material.glow ?? 0,
            material.grainOnly ?? 0,
          ],
          i,
        );
        for (const [ax, ay, bx, by] of segments) {
          points[n * 4] = (flip * ax) / (legacy ? w : 1);
          points[n * 4 + 1] = ay / (legacy ? h : 1);
          points[n * 4 + 2] = (flip * bx) / (legacy ? w : 1);
          points[n * 4 + 3] = by / (legacy ? h : 1);
          n++;
        }
        i += 28;
      }
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA32F,
        256,
        Math.max(1, Math.ceil(n / 256)),
        0,
        gl.RGBA,
        gl.FLOAT,
        points,
      );
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW, 0, i);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, list.length);
    },
    dispose() {
      gl.deleteTexture(texture);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}
