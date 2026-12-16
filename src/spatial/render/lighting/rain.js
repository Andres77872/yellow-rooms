import { Vector4 } from 'three'

// One footprint for the falling streaks, their impact rings and the
// low-quality fallback. The garage is open to the sky over its courtyard.
export function rainUniforms(data) {
  const g = data.garage
  const covers = data.effects.filter((effect) => effect.type === 'canopy')
  return {
    court: { value: g?.court ? new Vector4(...g.court) : new Vector4() },
    garage: { value: g ? new Vector4(g.halfWidth, g.minZ, g.maxZ, g.roof) : new Vector4(0, 0, 0, 0) },
    canopy: { value: covers.map((e) => new Vector4(e.p[0], e.p[2], e.width / 2, e.depth / 2)) },
    roofY: { value: covers.map((e) => e.p[1]) },
  }
}

export function underCanopy({ canopy, roofY }, { x, y, z }) {
  return canopy.value.some((c, i) => y < roofY.value[i] && Math.abs(x - c.x) < c.z && Math.abs(z - c.y) < c.w)
}

export const shelterGLSL = /* glsl */ `
uniform vec4 garage,court;
#ifdef ROOFS
uniform vec4 canopy[ROOFS];
uniform float roofY[ROOFS];
#endif
bool covered(vec3 p){
  bool well=p.x>court.x && p.x<court.y && p.z>court.z && p.z<court.w;
  if(!well && abs(p.x)<garage.x && p.z>garage.y && p.z<garage.z && p.y<garage.w-.08)return true;
  #ifdef ROOFS
  for(int i=0;i<ROOFS;i++){
    if(p.y<roofY[i]&&all(lessThan(abs(p.xz-canopy[i].xy),canopy[i].zw)))return true;
  }
  #endif
  return false;
}
`
