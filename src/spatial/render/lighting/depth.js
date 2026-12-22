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

// A reflected camera also gives the plane that cuts its view. Whatever lies
// behind it must not hide the rest.
export function coverageMaterial(cut = null) {
  return new ShaderMaterial({
    defines: cut ? { CUTOUT: 1 } : {},
    uniforms: cut ? { waterPlane: cut.waterPlane, clipWall: cut.clipWall } : {},
    side: DoubleSide,
    colorWrite: false,
    // Keep the real colour fragment in front even on devices which use
    // different fused multiply-add sequences in the two vertex programs.
    polygonOffset: true,
    polygonOffsetFactor: 0,
    polygonOffsetUnits: 3,
    vertexShader: `
      #ifdef CUTOUT
        varying vec3 vWorld;
      #endif
      void main(){
        vec3 local=position;
        #ifdef USE_INSTANCING
          local=(instanceMatrix*vec4(position,1.)).xyz;
        #endif
        vec3 p=(modelMatrix*vec4(local,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        #ifdef CUTOUT
          vWorld=p;
        #endif
      }`,
    fragmentShader: `
      #ifdef CUTOUT
        varying vec3 vWorld;
        uniform vec4 waterPlane;
        uniform vec2 clipWall;
      #endif
      void main(){
        #ifdef CUTOUT
          if(waterPlane.z>.5&&vWorld.y<waterPlane.x+.003)discard;
          if((vWorld.x-clipWall.x)*clipWall.y<-.012)discard;
        #endif
        gl_FragColor=vec4(0.);
      }`,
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
