import { Vector4 } from 'three'

// The street has five. A fixed number keeps the text of the shaders, and so
// their programs, the same in every world.
export const MAX_ROOFS = 5
const slots = Array.from({ length: MAX_ROOFS })

// One footprint for the falling streaks, their impact rings and the
// low-quality fallback. The garage is open to the sky over its courtyard.
export function rainUniforms(data) {
  const g = data.garage
  const covers = data.effects.filter((effect) => effect.type === 'canopy')
  return {
    court: { value: g?.court ? new Vector4(...g.court) : new Vector4() },
    garage: { value: g ? new Vector4(g.halfWidth, g.minZ, g.maxZ, g.roof) : new Vector4(0, 0, 0, 0) },
    // The footprint of an unused slot is empty and covers nothing.
    canopy: {
      value: slots.map((_, i) => {
        const e = covers[i]
        return e ? new Vector4(e.p[0], e.p[2], e.width / 2, e.depth / 2) : new Vector4()
      }),
    },
    roofY: { value: slots.map((_, i) => covers[i]?.p[1] ?? 0) },
  }
}

export function underCanopy({ canopy, roofY }, { x, y, z }) {
  return canopy.value.some((c, i) => y < roofY.value[i] && Math.abs(x - c.x) < c.z && Math.abs(z - c.y) < c.w)
}

export const shelterGLSL = /* glsl */ `
uniform vec4 garage,court;
uniform vec4 canopy[${MAX_ROOFS}];
uniform float roofY[${MAX_ROOFS}];
bool covered(vec3 p){
  bool well=p.x>court.x && p.x<court.y && p.z>court.z && p.z<court.w;
  if(!well && abs(p.x)<garage.x && p.z>garage.y && p.z<garage.z && p.y<garage.w-.08)return true;
  for(int i=0;i<${MAX_ROOFS};i++){
    if(p.y<roofY[i]&&all(lessThan(abs(p.xz-canopy[i].xy),canopy[i].zw)))return true;
  }
  return false;
}
`
