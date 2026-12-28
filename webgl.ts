import { paint, rad, type Design, type Pose } from "./rig.ts";
const vertex = `#version 300 es
layout(location=0) in vec4 box;
layout(location=1) in vec4 params;
layout(location=2) in vec4 tint;
layout(location=3) in vec4 surface;
layout(location=4) in vec4 pair0;
layout(location=5) in vec4 pair1;
layout(location=6) in vec4 pair2;
layout(location=7) in vec4 pair3;
layout(location=8) in vec4 pair4;
layout(location=9) in vec4 pair5;
layout(location=10) in vec4 pair6;
layout(location=11) in vec4 pair7;
flat out vec4 contour[8];
flat out vec4 mat;
flat out float facing;
out vec2 p;
flat out vec2 extent;
flat out vec4 color;
flat out float radius;
flat out vec2 light;
void main(){
 vec2 signv=vec2((gl_VertexID&1)*2-1,(gl_VertexID>>1)*2-1);
 mat=surface;facing=sign(params.w);
 contour[0]=pair0;
contour[1]=pair1;
contour[2]=pair2;
contour[3]=pair3;
contour[4]=pair4;
contour[5]=pair5;
contour[6]=pair6;
contour[7]=pair7;
 extent=box.zw;
 p=signv*(extent+vec2(abs(params.w)));
 mat2 rot=mat2(params.x,params.y,-params.y,params.x);
 vec2 q=box.xy+rot*p;
 gl_Position=vec4(q.x,-q.y,0,1);
 color=tint;radius=params.z;
 light=vec2(-.46,-.88)*rot;
}`;
const fragment = `#version 300 es
precision highp float;
flat in vec4 contour[8];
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
 float dist=100.;bool inside=false;
 vec2 last=contour[0].xy;
 for(int i=1;i<=16;i++){
 int j=i==int(mat.w)?0:i;
 vec2 next=j%2==0?contour[j/2].xy:contour[j/2].zw;
 vec2 e=next-last,v=uv-last;
 dist=min(dist,length(v-e*clamp(dot(v,e)/max(dot(e,e),.0000001),0.,1.)));
 if((last.y>uv.y)!=(next.y>uv.y)&&v.x<e.x*v.y/e.y)inside=!inside;
 last=next;if(j==0)break;
 }
 d=inside?-dist:dist;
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
 float dots=grain(floor(gl_FragCoord.xy/max(1.,.006/min(fwidth(p.x),fwidth(p.y)))));
 float shadow=mat.x*rim*smoothstep(-.28,.94,-side+.26);
 rgb=mix(rgb,color.rgb,mat.z);
 rgb+=vec3(mat.y*(step(.0,facing*uv.x-.13*uv.y)-.5));
 rgb*=1.-.19*shadow-.43*step(1.-shadow*.57,dots);
 }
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
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (let i = 0; i < 12; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 192, i * 16);
    gl.vertexAttribDivisor(i, 1);
  }
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  let data = new Float32Array(0);
  return {
    draw(d: Design, p: Pose, face: string) {
      const list = paint(d, p, face);
      if (data.length < list.length * 48)
        data = new Float32Array(list.length * 96);
      let i = 0;
      const scale = 2 / d.span,
        flip = p.side === "left" ? -1 : 1;
      for (const {
        shape: [c, , , w, h, , r = -1, opacity = 1, poly],
        t,
      } of list) {
        const rgb = parseInt(d.colors[c].slice(1), 16),
          a = t.a * rad * flip;
        const material = d.materials?.[c];
        data.set(
          [
            flip * t.x * scale,
            t.y * scale,
            w * scale,
            h * scale,
            Math.cos(a),
            Math.sin(a),
            r < 0 ? r : r * scale,
            (flip * 4) / canvas.width,
            (rgb >> 16) / 255,
            ((rgb >> 8) & 255) / 255,
            (rgb & 255) / 255,
            opacity,
            material?.speckle ?? 0,
            material?.facet ?? 0,
            material?.flat ?? 0,
            poly?.length ?? 0,
          ],
          i,
        );
        if (poly)
          for (const [index, [x, y]] of poly.entries()) {
            data[i + 16 + index * 2] = x * flip;
            data[i + 17 + index * 2] = y;
          }
        i += 48;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW, 0, i);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, list.length);
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}
