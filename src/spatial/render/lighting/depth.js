import { DoubleSide, InstancedMesh, Mesh, ShaderMaterial } from 'three'

// Long sightlines across storeys produce heavy overdraw when geometry is
// batched by finish. Prime the main depth buffer with the solid envelopes
// before any expensive lighting. Share each geometry and world transform.
// Keep masked grilles, transmissive panes, deforming cloth and props out.
// Only the opaque silvered backing of the maze belongs in this pass.
const occluders = new Set([
  'tiles',
  'concrete',
  'paper',
  'skirt',
  'plaster',
  'silvered',
  'clerestory',
  'wiredGlass',
  'nightGlass',
  'litWindow',
  'landscape',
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
  'blue',
  'lemon',
  'candy',
  'foam',
  'rose',
  'black',
  'brick',
  'moss',
  'stone',
  'asphalt',
  'curtain',
  'plastic',
  'rust',
  'steel',
  'flange',
  'rubber',
  'safety',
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
        vec3 local=position;
        #ifdef USE_INSTANCING
          local=(instanceMatrix*vec4(position,1.)).xyz;
        #endif
        vec3 p=(modelMatrix*vec4(local,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `void main(){gl_FragColor=vec4(0.);}`,
  })
}

export function primeDepth(group, mesh, material) {
  if (!occluders.has(mesh.name) || mesh.material.transparent) return
  const depth = mesh.isInstancedMesh
    ? new InstancedMesh(mesh.geometry, material, 0)
    : new Mesh(mesh.geometry, material)
  if (mesh.isInstancedMesh) {
    depth.instanceMatrix = mesh.instanceMatrix
    depth.count = mesh.count
  }
  depth.layers.set(coverageLayer)
  depth.renderOrder = -1
  group.add(depth)
}
