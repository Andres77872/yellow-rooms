import { BufferAttribute, BufferGeometry, GLSL3, LineSegments, ShaderMaterial } from 'three'
import { RNG } from '../../core/rng.js'
import { overlay } from './lighting/pass.js'

// World-space streaks are depth-tested against the rendered scene. The two
// vertices of a drop use offsets along the same ballistic trajectory. A drop
// crosses its own length in a frame, so it is drawn over the finished frame.
export function droplets(data, common, { depthMap, fade }) {
  const sources = data.effects.filter((e) => e.type === 'drips' || e.type === 'spray' || e.type === 'leak')
  if (!sources.length) return null
  const rng = RNG.fromString(data.seed + '/drops')
  const positions = [],
    velocity = [],
    settings = []
  for (const { type, p, width, height, circuit, angle: heading } of sources) {
    const spray = type === 'spray'
    const leak = type === 'leak'
    const n = leak ? 38 : spray ? 91 : 72
    for (let i = 0; i < n; i++) {
      const angle = rng.range(0, Math.PI * 2),
        phase = rng.next()
      const dist = rng.range(0.19, 1.54),
        x = spray || leak ? 0 : width * rng.range(-0.56, 0.56)
      const z = spray || leak ? 0 : width * rng.range(-0.56, 0.56)
      for (let j = 0; j < 2; j++) {
        positions.push(p[0] + x, p[1], p[2] + z)
        if (leak) {
          velocity.push(
            Math.cos(heading) * (0.79 + dist * 0.21) + Math.cos(angle) * 0.06,
            0.48 + 0.136 * dist,
            Math.sin(heading) * (0.79 + dist * 0.21) + Math.sin(angle) * 0.06,
          )
        } else
          velocity.push(
            spray ? Math.cos(angle) * dist : 0,
            spray ? 1.26 : height,
            spray ? Math.sin(angle) * dist : 0,
          )
        settings.push(phase, j, leak ? 3 : spray ? circuit : 0, angle)
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('velocity', new BufferAttribute(new Float32Array(velocity), 3))
  geometry.setAttribute('settings', new BufferAttribute(new Float32Array(settings), 4))
  const material = new ShaderMaterial({
    glslVersion: GLSL3,
    uniforms: {
      time: common.motionTime, amount: common.amount, hazeDensity: common.hazeDensity, depthMap, fade,
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      in vec3 velocity;
      in vec4 settings;
      uniform float time,amount,hazeDensity;
      out float alpha;
      void main(){
        vec3 p=position;
        bool spray=settings.z>.5;
        float t=fract(settings.x+time*(spray?1.22:.77));
        alpha=(.72+.28*sin(settings.w))*(1.-smoothstep(.76,1.,t))*.45;
        t+=.015*settings.y;
        if(settings.z>2.5){
          float pressure=.39+.62*smoothstep(0.,1.,amount);
          float fall=.723-.255*smoothstep(0.,1.,amount);
          float up=velocity.y*pressure;
          float flight=(up+sqrt(up*up+19.62*fall))/9.81;
          t=fract(settings.x+time/flight)+.039*settings.y;
          p.xz+=velocity.xz*pressure*3.74*flight*t;
          p.y+=flight*t*(up-4.905*flight*t);
          alpha=.64*pressure*(1.-smoothstep(.93,1.05,t));
        }else if(spray){
          float a=time*1.88;
          vec2 jet=mat2(cos(a),-sin(a),sin(a),cos(a))*velocity.xz;
          p.xz+=jet*t*1.61;
          p.y+=4.*velocity.y*t*(1.-t)-t*.26;
          alpha*=settings.z<1.5?1.-amount:amount;
        } else {
          p.y-=velocity.y*t*t;
          p.x+=t*.025;
        }
        // The same air that the finished frame already holds.
        float d=distance(p,cameraPosition)*hazeDensity;
        alpha*=exp(-d*(.23+.34*d));
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      uniform highp sampler2D depthMap;
      uniform float fade;
      in float alpha;
      out vec4 light;
      void main(){
        if(gl_FragCoord.z>=texelFetch(depthMap,ivec2(gl_FragCoord.xy),0).r)discard;
        light=vec4(vec3(.33,.46,.57)*fade,alpha);
      }`,
  })
  const lines = new LineSegments(geometry, material)
  lines.frustumCulled = false
  return {
    enabled: true,
    object: lines,
    draw: (renderer, camera, target) => overlay(renderer, lines, camera, target),
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
