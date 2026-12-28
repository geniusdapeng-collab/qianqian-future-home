import * as T from 'three'

// Screen-space contact occlusion for the orthographic cutaway. World-space
// sample radius keeps the penumbra in proportion across levels and zooms.
export function shade(renderer){
  const target=new T.WebGLRenderTarget(2,2,{samples:4,depthBuffer:true,depthTexture:new T.DepthTexture(2,2)})
  target.texture.colorSpace=T.SRGBColorSpace
  const quad=new T.PlaneGeometry(2,2)
  const camera=new T.OrthographicCamera(-1,1,1,-1,0,2)
  const stage=new T.Scene()
  const size=new T.Vector2(),view=new T.Vector2()
  const material=new T.ShaderMaterial({
    uniforms:{
      image:{value:target.texture},depth:{value:target.depthTexture},size:{value:size},view:{value:view},
      farRange:{value:1500},nearZ:{value:0}
    },
    depthTest:false,depthWrite:false,
    vertexShader:`varying vec2 coord;
      void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:`varying vec2 coord;
      uniform sampler2D image,depth;
      uniform vec2 size,view;
      uniform float farRange,nearZ;
      float z(vec2 uv){
        float raw=texture2D(depth,uv).r;
        if(nearZ==0.)return -raw*farRange;
        return -(nearZ*farRange)/(farRange-raw*(farRange-nearZ));
      }
      void main(){
        vec4 color=texture2D(image,coord);
        float center=z(coord);
        if(color.a>0.01&&center>-farRange+.01){
          vec2 d=1./size;
          vec2 extent=view*(nearZ>0.?-center:1.);
          vec2 tile=extent*d;
          float l=center-z(coord-vec2(d.x,0)),r=z(coord+vec2(d.x,0))-center;
          float b=center-z(coord-vec2(0,d.y)),t=z(coord+vec2(0,d.y))-center;
          vec2 slope=vec2(abs(l)<abs(r)?l:r,abs(b)<abs(t)?b:t)/tile;
          vec3 normal=normalize(vec3(-slope,1.));
          float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
          float phi=noise*6.28318;
          vec2 direction=vec2(cos(phi),sin(phi));
          float occ=0.;
          for(int i=0;i<36;i++){
            float a=(float(i)+noise)/36.;
            vec2 offset=direction*(.009+a*a*.72+tile.x);
            float delta=z(coord+offset/extent)-center;
            vec3 v=vec3(offset,delta);
            float lengthV=length(v);
            float facing=max(0.,dot(v,normal)-.004-tile.x*.35)/lengthV;
            occ+=facing*(1.-smoothstep(.025,1.03,lengthV));
            direction=mat2(-.73737,.67549,-.67549,-.73737)*direction;
          }
          color.rgb*=exp(-occ*vec3(.11,.122,.136));
          color.rgb=mix(vec3(dot(color.rgb,vec3(.2126,.7152,.0722))),color.rgb,.92);
        }
        gl_FragColor=color;
        #include <colorspace_fragment>
      }`
  })
  stage.add(new T.Mesh(quad,material))
  return {
    render(scene,cam){
      renderer.getDrawingBufferSize(size)
      target.setSize(size.x,size.y)
      if(cam.isPerspectiveCamera){
        const h=2*Math.tan(cam.fov*Math.PI/360)
        view.set(h*cam.aspect,h)
      }else view.set(cam.right-cam.left,cam.top-cam.bottom)
      material.uniforms.nearZ.value=cam.isPerspectiveCamera?cam.near:0
      material.uniforms.farRange.value=cam.isPerspectiveCamera?cam.far:cam.far-cam.near
      renderer.setRenderTarget(target)
      renderer.render(scene,cam)
      renderer.setRenderTarget(null)
      renderer.render(stage,camera)
    },
    dispose(){target.dispose();material.dispose();quad.dispose()}
  }
}
