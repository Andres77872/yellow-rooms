import { DoubleSide, Mesh, ShaderMaterial } from 'three'

// Long sightlines across storeys produce heavy overdraw when geometry is
// batched by finish. Prime the main depth buffer with the solid envelopes
// before any expensive lighting. Share each geometry and world transform.
// Keep masked grilles, glass, the deforming cloth and props out of this set.
const occluders = new Set([
  'tiles',
  'concrete',
  'paper',
  'skirt',
  'plaster',
  'porcelain',
  'mosaic',
  'carpet',
  'veneer',
  'chequer',
  'wood',
  'paint',
  'leather',
  'grass',
  'green',
  'ochre',
  'wallpaper',
  'shingles',
  'marble',
  'ceiling',
  'fabric',
  'rose',
  'black',
  'brick',
  'moss',
  'stone',
  'asphalt',
  'curtain',
  'plastic',
  'rust',
  'bindings',
  'brocade',
])
export const coverageLayer = 5

export function coverageMaterial() {
  return new ShaderMaterial({
    side: DoubleSide,
    colorWrite: false,
    // Keep the real colour fragment in front even on devices which use
    // different fused multiply-add sequences in the two vertex programs.
    polygonOffset: true,
    polygonOffsetFactor: 0,
    polygonOffsetUnits: 3,
    vertexShader: `
      void main(){
        vec3 p=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `void main(){gl_FragColor=vec4(0.);}`,
  })
}

export function primeDepth(group, mesh, material) {
  if (!occluders.has(mesh.name) || mesh.material.transparent || mesh.isInstancedMesh) return
  const depth = new Mesh(mesh.geometry, material)
  depth.layers.set(coverageLayer)
  depth.renderOrder = -1
  group.add(depth)
}
