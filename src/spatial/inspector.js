import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three'
import { Phase } from '../core/GameState.js'
import { pose } from './space.js'
import { clamp } from './shape.js'
import { worlds } from './catalog.js'
import { band, layerAt } from './layers.js'
import { physicalData } from './qualification.js'

// A separate camera over the generated contact stream. The running level
// stays paused. Studying the opposite phase never moves the actual doors.
const css = `
#world-section {
  position:fixed; margin:0; inset:0; width:100vw; height:100dvh; max-width:none;
  max-height:none; border:0; background:transparent; color:#f4e9cb;
  font:13px/1.5 'Cascadia Mono', 'Courier New', monospace; padding:0;
  box-sizing:border-box; touch-action:none; outline:none;
}
#world-section::backdrop {background:transparent}
#world-section header, #world-section footer {
  position:absolute; display:flex; align-items:center; justify-content:space-between;
  left:0; right:0; gap:12px; padding:18px clamp(12px,3vw,44px);
  background:linear-gradient(#0c1015ec,#0c101592,transparent); flex-wrap:wrap;
}
#world-section header {top:0}
#world-section footer {bottom:0; background:linear-gradient(transparent,#0c1015ec 24%); padding-top:38px}
#world-section .meta {font-size:11px;letter-spacing:.12em;color:#afb5bb}
#world-section h2 {margin:0; font-weight:600;font-size:clamp(17px,2.3vw,27px); letter-spacing:.08em;}
#world-section label {display:grid;gap:5px;font-size:11px;letter-spacing:.12em}
#world-section button,#world-section select {
  font:inherit; color:inherit; background:#192026; border:1px solid #697079; padding:8px 12px;
  cursor:pointer; min-height:36px; border-radius:3px; max-width:100%;
}
#world-section button:hover,#world-section select:hover {border-color:#ebc866}
#world-section :focus-visible {outline:2px solid #fae6a1;outline-offset:3px}
#world-section input {width:clamp(110px,16vw,250px); accent-color:#e3bf6c;}
#world-section output {display:block; color:#f3d589; min-height:1.5em}
#world-section .legend {font-size:11px;color:#c1c6c8}
#world-section .controls {display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;max-width:100%}
#world-section [data-layer] {max-width:202px}
#world-section label {min-width:0}
#world-section .bar {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
#world-section .diagnostics {position:absolute;right:18px;top:25%;background:#100f0cee;
  max-width:85vw;max-height:48%;overflow:auto;padding:15px;border:1px solid #cfb678;z-index:2}
#world-section .diagnostics pre {white-space:pre-wrap;font:12px/1.5 monospace}
@media(max-width:820px),(max-height:530px){
  #world-section header {flex-wrap:wrap}
  #world-section header,#world-section footer {padding:9px 12px;gap:7px}
  #world-section .meta,#world-section .legend{display:none}
  #world-section .controls {gap:6px}
  #world-section [data-layer] {max-width:148px}
  #world-section button,#world-section select {font-size:11px;min-height:30px;padding:5px 8px}
}
`

function material(color, opacity, cut, bottom) {
  return new ShaderMaterial({
    uniforms: { paint: { value: new Color(color) }, alpha: { value: opacity }, cut, bottom },
    vertexShader: `
      varying vec3 pos, norm;
      void main(){
        norm=normalize(mat3(modelMatrix)*normal);
        vec4 p=modelMatrix*vec4(position,1.);
        pos=p.xyz;
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
    fragmentShader: `
      uniform vec3 paint;
      uniform float cut,bottom,alpha;
      varying vec3 pos,norm;
      void main(){
        if(pos.y>cut||pos.y<bottom) discard;
        float k=.51+.49*abs(dot(normalize(norm),normalize(vec3(.2,1.,.45))));
        float line=smoothstep(.0,.04,abs(fract(pos.y*.5)-.5));
        gl_FragColor=vec4(paint*k*(.75+.25*line),alpha);
        #include <colorspace_fragment>
      }`,
    transparent: opacity < 1,
    depthWrite: opacity >= 1,
    side: DoubleSide,
  })
}

function disposeTree(root) {
  root.traverse((node) => {
    node.geometry?.dispose()
    node.material?.dispose()
  })
  root.clear()
}

export class Inspector {
  constructor(engine, onClose) {
    this.onClose = onClose
    this.data = engine.space.data
    this.renderer = engine.renderer
    this.scene = new Scene()
    this.scene.background = new Color(0x11171e)
    this.camera = new OrthographicCamera()
    this.azimuth = 0.49
    this.tilt = 0.86
    this.zoom = 1
    this.cut = { value: 1000 }
    this.bottom = { value: -1000 }
    this.here = engine.player.pos.clone()
    this.inRun = engine.state.phase === Phase.PAUSED
    if (!this.inRun) this.here.fromArray(this.data.spawn.p)
    if (this.inRun && engine.player.grounded) {
      // Project a passenger to the selected stop in the inspection copy.
      // Never apply the prospective transform to the live player or train.
      const space = engine.space
      const previous = space.supportGroup
      space.support(this.here, 0.05, 0.08)
      const group = space.supportGroup
      space.supportGroup = previous
      if (group > 0 && this.data.motions[group - 1].carry) {
        this.support = group
        this.local = this.here.clone().applyMatrix4(space.inverses[group])
      }
    }
    this.matrices = [null, ...this.data.motions].map(() => new Matrix4())
    this.layers = []
    const bounds = new Box3()
    for (const body of this.data.bodies) {
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new BufferAttribute(body.position, 3))
      geometry.computeVertexNormals()
      geometry.computeBoundingBox()
      const floor = body.kind === 'floor'
      const fluid = body.kind === 'fluid'
      if (floor) bounds.union(geometry.boundingBox)
      const tint = body.group ? 0xe0ac68 : floor ? 0xbccfca : 0x92a5b9
      const mesh = new Mesh(
        geometry,
        material(fluid ? 0x498fd2 : tint, floor ? 1 : fluid ? 0.43 : 0.24, this.cut, this.bottom),
      )
      mesh.matrix = this.matrices[body.group]
      mesh.matrixAutoUpdate = false
      this.layers.push({ mesh, body })
      this.scene.add(mesh)
    }
    this.center = bounds.getCenter(new Vector3())
    this.target = this.center.clone()
    this.extent = bounds.getSize(new Vector3())
    this.radius = Math.max(8, this.extent.length() * 0.54)
    this.route = new Group()
    this.scene.add(this.route)
    this.mount(bounds, engine.space.amount, engine)
    this.refresh()
  }
  mount(bounds, amount, engine) {
    const dialog = (this.dialog = document.createElement('dialog'))
    dialog.id = 'world-section'
    dialog.setAttribute('aria-label', 'World geometry inspector')
    dialog.innerHTML = `<style>${css}</style>
      <header>
        <div><div class="meta">FIELD STUDY / SPATIAL v${this.data.version}</div>
          <h2></h2><div class="meta dimensions"></div></div>
        <div class="bar">
          <button data-top>Plan view</button><button data-reset>Reset view</button>
          <button data-stats aria-expanded="false" aria-controls="inspector-stats">Stats</button>
          <button data-close autofocus>Close · Esc</button>
        </div>
      </header>
      <aside hidden id="inspector-stats" class="diagnostics">
        <pre></pre>
        <button data-export>Export frame + metrics</button><span role="status"></span>
      </aside>
      <footer>
        <div><output aria-live="polite"></output>
          <div class="legend">White A · Cyan B · Orange crawl · Green entry · Red exit · Blue you</div>
          <div class="legend">Drag to orbit · Shift + drag to pan · Scroll to zoom</div>
        </div>
        <div class="controls">
          <label>SECTION<select data-layer><option value="">Entire map</option></select></label>
          <label>STATE<select data-phase></select></label>
          <label>ROUTE<select data-who>
            <option value="player">Player</option><option value="compare">Two routes</option><option value="upright">Standing</option><option value="hunter">Tall hunter</option>
          </select></label>
          <label><span data-readout>HEIGHT</span><input data-cut type="range" step=".05"></label>
          <button data-walls aria-pressed="true">Walls</button>
        </div>
      </footer>`
    document.body.append(dialog)
    const $ = (q) => dialog.querySelector(q)
    $('h2').textContent =
      worlds[this.data.family][0] + '  /  ' + this.data.seed.slice(0, 22) + '  /  L' + this.data.level
    const region = this.data.region
    if (region) $('.legend').textContent += ' · Gold passage'
    $('.dimensions').textContent =
      (region ? 'Sector ' + region.x + ', ' + region.z + '  ·  ' : '') +
      this.extent
        .toArray()
        .map((n) => n.toFixed(1))
        .join(' × ') +
      ' m   ·   ' +
      this.data.storeys.length +
      (this.data.dimensions ? ' floors   ·   ' : ' sections   ·   ') +
      (this.data.variant ?? '')
    this.status = $('output')
    this.phase = $('[data-phase]')
    this.agent = $('[data-who]')
    if (this.inRun) {
      this.agent.add(new Option('From here', 'here'), 0)
      this.agent.value = 'here'
    }
    const cut = $('[data-cut]'),
      readout = $('[data-readout]')
    this.data.cycle.names.forEach((name, i) => this.phase.add(new Option(name, i)))
    this.phase.value = String(Math.round(amount))
    this.phase.onchange = this.agent.onchange = () => this.refresh()
    const layer = $('[data-layer]')
    const { storeys } = this.data
    const current = layerAt(storeys, this.here.y)
    for (const [i, s] of storeys.entries()) {
      const title = s.name + ' · ' + s.y.toFixed(1) + ' m'
      layer.add(new Option((s === current ? '● ' : '') + title, i))
    }
    cut.min = String(bounds.min.y - 0.04)
    cut.max = String(bounds.max.y + 3)
    cut.value = cut.max
    cut.oninput = () => {
      layer.value = ''
      this.bottom.value = -1000
      this.cut.value = Number(cut.value)
      readout.textContent = 'CUT  ' + this.cut.value.toFixed(1) + ' m'
      this.dirty = true
    }
    cut.oninput()
    layer.onchange = () => {
      if (layer.value === '') {
        cut.value = cut.max
        cut.oninput()
        this.target.y = this.center.y
      } else {
        const i = Number(layer.value)
        const { top, bottom } = band(storeys, i)
        this.bottom.value = bottom
        this.cut.value = top
        this.target.y = storeys[i].y
        cut.value = String(Math.min(top, Number(cut.max)))
        readout.textContent = 'CUT  ' + storeys[i].y.toFixed(1) + ' m'
      }
      this.dirty = true
    }
    $('[data-walls]').onclick = (e) => {
      const enabled = e.target.getAttribute('aria-pressed') !== 'true'
      e.target.setAttribute('aria-pressed', String(enabled))
      for (const { mesh, body } of this.layers) mesh.visible = enabled || body.kind === 'floor'
      this.dirty = true
    }
    $('[data-reset]').onclick = () => {
      this.azimuth = 0.49
      this.tilt = 0.86
      this.zoom = 1
      this.target.copy(this.center)
      layer.value = ''
      layer.onchange()
      this.dirty = true
    }
    $('[data-top]').onclick = () => {
      this.azimuth = 0
      this.tilt = 1.5707
      this.dirty = true
    }
    const panel = $('#inspector-stats')
    $('[data-stats]').onclick = () => {
      panel.hidden = !panel.hidden
      $('[data-stats]').setAttribute('aria-expanded', String(!panel.hidden))
      if (panel.hidden) return
      const d = engine.diagnostics()
      const lines = [
        'Live lights  ' + d.lights.active + ' / ' + d.lights.total,
        'Scale  ' + Math.round(100 * d.scale) + '%',
        'Frame p95  ' + (d.intervalMs.p95 ?? '—') + ' ms',
        'GPU p95  ' + (d.gpuMs.p95 ?? '—') + ' ms',
        'Scene buffers  ≈ ' + (d.memory.bytes / 1048576).toFixed(1) + ' MiB',
        'Entry to control  ' + (d.entryMs.firstControl ?? '—') + ' ms',
      ]
      for (const [kind, actor] of Object.entries(d.actors))
        lines.push(kind + '  ' + (actor.failed ? 'planner unavailable' : actor.state) + ' · ' + actor.path + ' nodes')
      panel.querySelector('pre').textContent = lines.join('\n')
    }
    $('[data-export]').onclick = () => {
      const message = panel.querySelector('[role="status"]')
      try {
        const report = { frame: engine.capture(), metrics: engine.diagnostics() }
        const a = document.createElement('a')
        a.download = 'yellow-rooms-' + this.data.family + '-frame.json'
        a.href = URL.createObjectURL(new Blob([JSON.stringify(report)], { type: 'application/json' }))
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 1000)
        message.textContent = ' Frame exported'
      } catch (error) {
        message.textContent = ' ' + error.message
      }
    }
    $('[data-close]').onclick = () => this.close()
    dialog.oncancel = (e) => {
      e.preventDefault()
      this.close()
    }
    dialog.onpointerdown = (e) => {
      if (e.target !== dialog) return
      dialog.setPointerCapture(e.pointerId)
      this.drag = [e.clientX, e.clientY]
    }
    dialog.onpointerup = dialog.onpointercancel = () => {
      this.drag = null
    }
    dialog.onpointermove = (e) => {
      if (!this.drag) return
      const dx = e.clientX - this.drag[0],
        dy = e.clientY - this.drag[1]
      if (e.shiftKey || e.buttons === 2) {
        const scale = (this.radius * 2) / (this.zoom * innerHeight)
        this.target.x -= (dx * Math.cos(this.azimuth) + dy * Math.sin(this.azimuth)) * scale
        this.target.z += (dx * Math.sin(this.azimuth) - dy * Math.cos(this.azimuth)) * scale
      } else {
        this.azimuth -= dx * 0.009
        this.tilt = clamp(this.tilt + dy * 0.007, 0.09, 1.5707)
      }
      this.drag = [e.clientX, e.clientY]
      this.dirty = true
    }
    dialog.onwheel = (e) => {
      e.preventDefault()
      this.zoom = clamp(this.zoom * Math.exp(-e.deltaY * 0.0014), 0.5, 13)
      this.dirty = true
    }
    dialog.oncontextmenu = (e) => e.preventDefault()
    dialog.showModal()
  }
  refresh() {
    const phase = Number(this.phase.value)
    for (const [i, spec] of this.data.motions.entries()) {
      const matrix = pose(this.matrices[i + 1], spec, phase)
      if (spec.parent) matrix.premultiply(this.matrices[spec.parent])
    }
    if (this.local) this.here.copy(this.local).applyMatrix4(this.matrices[this.support])
    for (const { mesh } of this.layers) mesh.matrixWorldNeedsUpdate = true
    this.dirty = true
    disposeTree(this.route)
    this.status.textContent = 'Checking clearance…'
    this.worker?.terminate()
    if (this.agent.value === 'player' && this.data.routes?.[phase]) {
      this.worker = null
      this.showRoute(this.data.routes[phase])
      return
    }
    const worker = (this.worker = new Worker(new URL('./inspectWorker.js', import.meta.url), {
      type: 'module',
    }))
    worker.onmessage = ({ data }) => {
      worker.terminate()
      if (worker === this.worker) this.showRoute(data.path, data.second, data.apart)
    }
    worker.onerror = () => {
      if (worker === this.worker) this.status.textContent = 'Could not calculate the route'
    }
    worker.postMessage({
      world: physicalData(this.data),
      phase,
      agent: this.agent.value,
      here: this.here.toArray(),
    })
  }
  ribbon(path, alternative = false) {
    const positions = [],
      colors = [],
      sides = []
    const normals = path
      .slice(1)
      .map((p, i) => new Vector3(p[2] - path[i][2], 0, path[i][0] - p[0]).normalize())
    const joins = path.map((p, i) => {
      const left = normals[i - 1] ?? normals[0],
        right = normals[i] ?? left
      if (!right) return new Vector3()
      const v = left.clone().add(right).normalize()
      return v.lengthSq() < 0.01 ? left : v.multiplyScalar(1 / Math.max(0.66, v.dot(left)))
    })
    let length = 0,
      low = 0
    for (let i = 1; i < path.length; i++) {
      const a = new Vector3(...path[i - 1]),
        c = new Vector3(...path[i])
      const d = a.distanceTo(c)
      length += d
      if (path[i][3]) low += d
      const tint = path[i][3] ? [1, 0.31, 0.022] : alternative ? [0.02, 0.81, 1] : [0.91, 0.96, 1]
      for (const [p, t] of [
        [a, 1],
        [c, 1],
        [a, -1],
        [a, -1],
        [c, 1],
        [c, -1],
      ]) {
        const u = joins[p === a ? i - 1 : i]
        positions.push(p.x, p.y + 0.11, p.z)
        sides.push(t * u.x, t * u.z, t)
        colors.push(...tint)
      }
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
    geometry.setAttribute('edge', new BufferAttribute(new Float32Array(sides), 3))
    const ribbon = new Mesh(
      geometry,
      new ShaderMaterial({
        uniforms: { cut: this.cut, bottom: this.bottom, width: { value: 0.2 } },
        vertexColors: true,
        vertexShader: `
          varying vec3 paint;
          attribute vec3 edge;
          uniform float width;
          varying float y,across;
          void main(){
            across=edge.z;
            y=position.y-.11;
            paint=color;
            gl_Position=projectionMatrix*modelViewMatrix*vec4(position+vec3(edge.x,0.,edge.y)*width,1.);
          }`,
        fragmentShader: `
          varying vec3 paint;
          varying float y,across;
          uniform float cut,bottom;
          void main(){
            if(y>cut||y<bottom)discard;
            gl_FragColor=vec4(mix(paint,vec3(.012,.026,.035),smoothstep(.51,.74,abs(across))),1.);
            #include <colorspace_fragment>
          }`,
        side: DoubleSide,
        depthTest: false,
        transparent: true,
        depthWrite: false,
      }),
    )
    ribbon.renderOrder = alternative ? 4 : 5
    this.route.add(ribbon)
    return { length, low }
  }
  showRoute(path, second, apart) {
    const { length, low } = this.ribbon(path)
    const other = second ? this.ribbon(second, true) : null
    for (const [point, color] of [
      ...(this.data.passages ?? []).map(gate => [gate, 0xffd16a]),
      [this.data.spawn, 0x53ebb3],
      [this.data.exit, 0xff693d],
      [{ p: this.here.toArray() }, 0x68b8fc],
    ]) {
      const marker = new Mesh(
        new SphereGeometry(0.58),
        new MeshBasicMaterial({ color, depthTest: false, transparent: true, depthWrite: false }),
      )
      marker.position.fromArray(point.p)
      marker.renderOrder = 6
      this.route.add(marker)
    }
    if (!path.length)
      this.status.textContent =
        this.agent.value === 'here'
          ? 'No walk verified from here · try the other state or move clear'
          : 'No verified route in this state'
    else if (this.agent.value === 'compare') {
      this.status.textContent =
        'A  ' +
        length.toFixed(1) +
        ' m  ·  ' +
        (other
          ? 'B  ' + other.length.toFixed(1) + ' m  ·  ' + Math.floor(apart) + ' m of B ≥ 3 m from A'
          : 'No distinct detour found')
    } else
      this.status.textContent =
        (this.agent.value === 'here' ? 'From here' : 'Full route') +
        '  ·  ' +
        length.toFixed(1) +
        ' m · ' +
        low.toFixed(1) +
        ' m crouched'
    this.dirty = true
  }
  draw() {
    if (!this.dirty) return
    for (const marker of this.route.children) {
      if (marker.renderOrder !== 6) continue
      marker.visible = marker.position.y >= this.bottom.value && marker.position.y <= this.cut.value
    }
    const aspect = innerWidth / innerHeight
    const h = this.radius / (this.zoom * Math.min(1, aspect))
    const scale = (2 * h) / innerHeight
    for (const node of this.route.children) {
      if (node.renderOrder === 6) node.scale.setScalar(Math.max(1, scale * 8.8))
      else node.material.uniforms.width.value = Math.max(0.098, scale * 2.11)
    }
    Object.assign(this.camera, {
      left: -h * aspect,
      right: h * aspect,
      bottom: -h,
      top: h,
      near: 0.1,
      far: 800,
    })
    this.camera.updateProjectionMatrix()
    const r = 240 * Math.cos(this.tilt)
    this.camera.position
      .set(r * Math.sin(this.azimuth), 240 * Math.sin(this.tilt), r * Math.cos(this.azimuth))
      .add(this.target)
    this.camera.lookAt(this.target)
    this.renderer.setRenderTarget(null)
    this.renderer.render(this.scene, this.camera)
    this.dirty = false
  }
  close() {
    this.worker?.terminate()
    this.dialog.close()
    this.dialog.remove()
    disposeTree(this.scene)
    this.onClose()
  }
}
