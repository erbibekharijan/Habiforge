# HabitForge — Complete Master Recreation Prompt & Technical Blueprint

**"Build the complete application exactly as specified in this document."**

> **Important Note on Images & Audio Assets:**  
> This application uses **zero external image, 3D model, or audio files**. Every surface texture (brushed titanium, woven carbon composite, ceramic tiles, gold Kapton foil, solar cells), every distant soft-focus planet & blurred asteroid billboard, every star & meteoroid sprite, and every sound effect is **100% procedurally generated in code** via HTML5 Canvas2D, GLSL shaders, Three.js geometry, and the Web Audio API. This guarantees zero broken links or 404 errors anywhere.

---

## 1. Copy-Paste Master Prompt

Build a single-screen, non-scrolling interactive 3D landing website for **"HabitForge"** by **"TeamTritonX.StarForge.26"**, inspired by the dark, razor-sharp WebGL aesthetic and motion craft of `igloo.inc`.

### Core Stack & Dependencies
- **Framework**: React 19 + TypeScript + Vite
- **Styling**: Tailwind CSS v4 (`@import "tailwindcss";`)
- **3D Engine**: `three` + `@types/three` (`OrbitControls`, `RoomEnvironment`, `RectAreaLightUniformsLib`)
- **Icons**: `lucide-react` (`Volume2`, `VolumeX`, `ArrowUpRight`, `ArrowLeft`)
- **Fonts (Google Fonts in `index.html`)**:
  - Display: `Outfit` (weights 500, 600, 700) — `.font-display`
  - Body: `Manrope` (weights 400, 500, 600) — default body font
  - Monospace/CAD index: `JetBrains Mono` (weights 400, 500) with `font-variant-numeric: tabular-nums` — `.font-mono-cad`

---

## 2. Layout, Typography & Navigation Rules (Single Screen Only)

- **Viewport Lock**: Strictly `100vw × 100vh` (`h-screen w-screen overflow-hidden`) on `html`, `body`, `#root`, and `<main>`. NO scrolling, NO extra sections below the fold, NO navigation bar.
- **Color System**:
  - Deep obsidian space background: `#04060A`
  - Primary crisp text: `#F1F5F9` (`text-slate-50` / `text-slate-100`)
  - Secondary muted text: `#94A3B8` (`text-slate-400`)
  - Callout card background: solid/high-opacity `#06090F` / `#080C14` with hairline `1px` borders (`border-white/16`, `border-white/40` on active). **Never use CSS `backdrop-filter` / `backdrop-blur` over the WebGL canvas.**
  - **Zero UI Slop**: No pill badges, no pulsing status dots (`animate-pulse`), no `//` code-comment headers, no fake telemetry tickers or version strings.
- **Minimal DOM Overlays over Full-Screen WebGL Canvas**:
  1. **Top-Left (`fixed top-0 left-0 px-5 py-5 sm:px-8 sm:py-7`)**:
     - Heading (`h1`): `HabitForge` (`Outfit`, `text-xl sm:text-2xl font-semibold tracking-tight text-slate-50 whitespace-nowrap`)
     - Subtitle (`p`): `TeamTitanX.StarForge.26` (`JetBrains Mono`, `text-[11px] tracking-wide text-slate-400 whitespace-nowrap`)
  2. **Top-Right**: **Empty** (Do NOT render any Scatter / Assemble / Auto Cycle mode buttons—the station must always run in continuous `Auto Cycle` mode).
  3. **Bottom-Left (`fixed bottom-7 left-5 sm:left-8`)**:
     - **Borderless Sound On / Off Toggle Button**: `border-0 bg-transparent px-1 h-10 flex items-center gap-2 text-xs font-medium text-slate-300 hover:text-white focus-visible:outline-none`.
     - Shows `Volume2` (`text-sky-300`) + `"Sound On"` when unmuted, and `VolumeX` (`text-slate-500`) + `"Sound Off"` when muted. **Must have zero border and zero background box in both states.**
  4. **Bottom-Center (`fixed bottom-7 inset-x-0 flex justify-end px-5 sm:justify-center sm:px-6`)**:
     - Right-aligned on narrow mobile (`< 640px`) so it never touches the bottom-left Sound button, centered on `sm:` and larger screens.
     - **Primary CTA Button**: `"Launch HabitForge"` with `ArrowUpRight` icon (`h-11 px-6 bg-[#F1F5F9] text-[#04060A] border border-white/80 text-xs font-semibold tracking-wide hover:bg-white active:scale-[0.98]`).
- **Route `/app` & Spatial Iris Transition**:
  - Clicking `"Launch HabitForge"` triggers:
    1. Procedural Web Audio launch swell (`soundEngine.playLaunchSwell()`).
    2. Camera spatial dive toward the station core (`position` lerps toward `(0.15, 0.25, 1.35)` and `fov` widens toward `64°`).
    3. A full-screen `#04060A` iris aperture overlay (`clip-path: circle(0vmax at 50% 50%)` -> `circle(150vmax at 50% 50%)` over `500ms cubic-bezier(0.16, 1, 0.3, 1)`).
    4. At `680ms`, `window.history.pushState({}, '', '/app')`, switch to the `/app` view, and open the iris back to `0vmax` over `520ms`.
  - **`/app` Coming Soon View**:
    - Minimal `100vw × 100vh` `#04060A` centered screen with subtle hairline geometric reticle rings (`opacity-20`: 420px & 640px circles + horizontal/vertical hairlines).
    - Kicker: `HabitForge · TeamTitanX.StarForge.26`
    - Heading: `Coming Soon` (`text-4xl sm:text-5xl font-display font-semibold`)
    - Subtitle: `The HabitForge orbital habitat workspace is currently in final assembly.`
    - Button: `"Back to Home"` with `ArrowLeft` icon (navigates smoothly back to `/` via the iris transition).
    - Sync browser back/forward navigation with `popstate` and initial `window.location.pathname === '/app'`.

---

## 3. Three.js Renderer, Lighting & Camera Specification

- **Renderer**:
  - Detect software WebGL (`SwiftShader|llvmpipe|softpipe|Software|Basic Render` via `WEBGL_debug_renderer_info`, then lose context to free probe).
  - `antialias: !isSoftwareGl`, `powerPreference: 'high-performance'`, `alpha: false`.
  - `setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2))`.
  - `outputColorSpace = THREE.SRGBColorSpace`
  - `toneMapping = THREE.ACESFilmicToneMapping`
  - `toneMappingExposure = 0.98` (restrained exposure—NO bloom or blur post-processing passes that soften edges or wash out metallic highlights).
  - `shadowMap.enabled = !isSoftwareGl`, `shadowMap.type = THREE.PCFSoftShadowMap`.
  - Handle `webglcontextlost` / `webglcontextrestored` events cleanly.
  - On software WebGL, pace animation frames with `afterDraw` (`gl.fenceSync` + `80ms` timeout); on hardware GPU, use `requestAnimationFrame`.
- **Scene & Environment**:
  - `scene.background = new THREE.Color(0x04060a)`
  - **No `scene.fog`** (space vacuum so distant starfield and planets stay crisp).
  - Generate `RoomEnvironment` PMREM (`pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture`) assigned to `scene.environment` on all devices.
- **3-Point Orbital / Studio Lighting Rig**:
  1. **Key Light (Calibrated Warm Orbital Sun)**: `DirectionalLight(0xfff1dc, 2.3)` at `(9.5, 10.5, 8.2)`. Casts shadows (`mapSize: 2048`, ortho bounds `±6.8`, `near: 1`, `far: 32`, `bias: -0.0005`, `normalBias: 0.02`).
  2. **Cool Rim Backlight**: `DirectionalLight(0x7cc4ff, 1.55)` at `(-9.0, -3.5, -8.5)` to carve crisp metallic edges against obsidian space.
  3. **Cool/Dark Fill**: `HemisphereLight(0x88b4e6, 0x090c12, 0.44)`.
  4. **Studio Softbox (`!isSoftwareGl`)**: `RectAreaLightUniformsLib.init()` + `RectAreaLight(0xcbe2ff, 1.45, 7, 2.2)` at `(-4.5, 5.2, 4.5)` looking at `(0, 0, 0)`.
- **Camera & OrbitControls**:
  - `PerspectiveCamera(40, width / height, 0.1, 400)` initially at `(5.8, 3.6, 7.2)`.
  - `OrbitControls`: `enablePan = false`, `enableDamping = !isSoftwareGl`, `dampingFactor = 0.055`, `rotateSpeed = 0.72`, `zoomSpeed = 0.9`, `minDistance = 4.6`, `maxDistance = 24.0`, `target = (0, 0.05, 0)`.
  - **Dynamic Scroll-Zoom FOV**: As camera distance grows from `9.5` to `24.0`, smoothly damp `camera.fov` from `40°` to `54°` so scrolling out reveals wider cosmic surroundings and distant planets.

---

## 4. Deep Space Environment (Focus on Satellite — Soft-Blurred Backdrop + Shiny White Stars)

Create `src/three/spaceEnvironment.ts`. All background planets and asteroids **must be 2D soft-blurred sprites (NOT 3D meshes)** so the foreground 3D orbital station keeps 100% sharp focal dominance:

1. **Shiny White Star Dots (`ShaderMaterial`, `toneMapped: false`, `AdditiveBlending`)**:
   - **2,200 pinpoint white stars** (`r = 105..275`), `aSize` `1.3..4.7` multiplied by `uPixelRatio`, gentle sinusoidal twinkle (`0.78 + 0.22 * sin(uTime * 1.65 + aPhase)`). Fragment shader draws crisp white core `smoothstep(0.46, 0.14, d)` + soft pinpoint glow `exp(-d * 6.0) * 0.55` in `(0.98, 0.99, 1.0)`.
   - **140 hero glint stars** (`r = 115..260`), `aSize` `5.5..10.0 * uPixelRatio`, with subtle 4-point optical diffraction cross flares in pure `(1.0, 1.0, 1.0)`.
2. **Faint Cosmic Dust Arc**:
   - 600 particles along a `0.52 rad` tilted plane (`r = 165..225`), soft radial texture, color `0x3b5075`, `size: 4.8`, `opacity: 0.08`.
3. **3 Soft-Focus Distant Planet Image Billboards (`THREE.Sprite`)**:
   - Painted onto `512×512` Canvas2D (`ctx.filter = 'blur(9px)'` + feathered radial `destination-in` alpha mask) with crescent sun shading, subtle atmospheric bands, and sunlit rim halo:
     1. **Ice-Blue Crescent Planet**: pos `(-92, -22, -125)`, scale `30`, opacity `0.44`, lit `#98bddf`, mid `#3a597a`, shadow `#0e1726`.
     2. **Tilted Ringed Planet** (revealed when scrolling out or orbiting right): pos `(56, 36, -138)`, scale `34`, opacity `0.42`, lit `#c9d2de`, mid `#56647a`, shadow `#111622`, with painted tilted concentric rings + Cassini gap.
     3. **Warm Ochre Exoplanet**: pos `(48, -32, 145)`, scale `22`, opacity `0.36`, lit `#b5947a`, mid `#544038`, shadow `#120e0d`.
4. **38 Soft-Blurred 2D Distant Asteroid Silhouettes (`THREE.Sprite`)**:
   - Generated from 3 irregular 11-vertex polygon Canvas2D shapes shaded with linear gradients and blurred with `ctx.filter = 'blur(5px)'`.
   - Positioned at `r = 88..153`, `y = ±29`, scale `1.6..3.8`, opacity `0.20..0.38`, drifting slowly in orbit and rotating in 2D. **Zero 3D rock meshes.**
5. **5 Distant Drifting Meteoroid Streaks**:
   - `PlaneGeometry(6.5, 0.34)` with blurred linear-gradient comet tail texture (`toneMapped: false`, `AdditiveBlending`), cycling smoothly across `r = 96..152` and fading with `sin(local * PI) * 0.42`.

---

## 5. Procedural PBR Materials (`src/three/materials.ts`)

Generate all textures on `256×256` or `512×512` HTML5 Canvases (`SRGBColorSpace` for color maps, `NoColorSpace` for bump/roughness maps, `anisotropy = min(maxAniso, 8)`):
- **`brushedTitanium`**: `MeshPhysicalMaterial` — linear anisotropic streak albedo & roughness maps + machined panel grid seams, color `0xcbd4df`, `metalness: 0.92`, `roughness: 0.34`, `anisotropy: 0.85`, `clearcoat: 0.14`, `envMapIntensity: 1.25`.
- **`darkTitanium`**: `0x3b4452`, `metalness: 0.88`, `roughness: 0.38`, `anisotropy: 0.75`.
- **`carbonComposite`**: procedural 2×2 diagonal twill weave albedo + bump map, `metalness: 0.25`, `roughness: 0.56`, `bumpScale: 0.015`, `clearcoat: 0.22`.
- **`ceramicShield` & `darkCeramicTiles`**: staggered running-bond TPS tile grid albedo + bump map (`0xe2e7ee` and `0x2a313c`), `metalness: 0.06..0.1`, `roughness: 0.72..0.76`.
- **`goldKapton`**: crinkled triangular-facet bump map (`bumpScale: 0.032`), color `0xdca029`, `metalness: 0.96`, `roughness: 0.22`, `clearcoat: 0.45`, `envMapIntensity: 1.45`.
- **`tintedGlass`**: `0x0a1624`, `metalness: 0.08`, `roughness: 0.06`, `transmission: isSoftwareGl ? 0 : 0.72`, `transparent: true`, `opacity: isSoftwareGl ? 0.58 : 0.94`, `ior: 1.54`, `thickness: 0.65`, `clearcoat: 1.0`, `depthWrite: false`, `renderOrder: 2..3`.
- **`solarCell`**: procedural 4×8 deep-indigo silicon photovoltaic grid with silver busbars & copper border traces, `metalness: 0.65`, `roughness: 0.16`, `clearcoat: 0.85`.
- **`radiatorWhite`**: `0xd8dfe8`, `metalness: 0.28`, `roughness: 0.42`.
- **`coolantConduit`**: `0x9aa9b8`, `metalness: 0.9`, `roughness: 0.2`.
- **`amberIndicator` / `cyanFiber`**: restrained emissive (`0xf59e0b` / `0x7dd3fc`, `emissiveIntensity: 0.85..0.9`).
- **`fastenerSteel`**: `0xb6c1ce`, `metalness: 0.95`, `roughness: 0.24` (used on `InstancedMesh` hexagonal bolt rings around every berthing flange).

---

## 6. 6-Module Aerospace Orbital Station & Staggered Assembly (`src/data/modules.ts` + `src/three/stationBuilder.ts`)

Build a cruciform/axial orbital habitat rotating gently (`station.root.rotation.y = elapsed * 0.075`, `position.y = sin(elapsed * 0.55) * 0.045`). Each module is a multi-part `THREE.Group` built with `LatheGeometry`, beveled `ExtrudeGeometry`, `TubeGeometry` conduits, `InstancedMesh` fastener bolt rings, and a simplified invisible collision box on raycast `layers.set(1)`:

| Index | ID & Title | Description | Assembled Pos | Scatter Offset | Scatter Rot | Assembly Window (`0..1`) | CAD Accent |
|---|---|---|---|---|---|---|---|
| `01` | `life-support` — **Life Support & Environmental Core** | Closed-loop air revitalization and water recovery spine. | `[0, 0, 0]` | `[0, -0.45, 0]` | `[0, 0, 0]` | `[0.00, 0.34]` (Locks FIRST) | `#93C5FD` |
| `02` | `research-science` — **Research & Science Module** | Microgravity laboratory racks and instrumentation bay. | `[-1.88, 0, 0]` | `[-2.25, 0.42, 0.28]` | `[0.04, 0.08, 0.04]` | `[0.22, 0.58]` | `#7DD3FC` |
| `03` | `exercise-gym` — **Exercise & Gym Bay** | Microgravity resistance training and cardiovascular conditioning module. | `[1.88, 0, 0]` | `[2.25, -0.32, -0.28]` | `[-0.04, -0.07, -0.04]` | `[0.28, 0.64]` | `#FBBF24` |
| `04` | `crew-habitation` — **Crew Habitation Quarters** | Acoustic-isolated sleep pods and circadian lighting bay. | `[0, 0, -2.02]` | `[0.18, 0.36, -2.25]` | `[0.05, 0.04, -0.03]` | `[0.44, 0.80]` | `#E2E8F0` |
| `05` | `observation-cupola` — **Observation & Command Cupola** | Panoramic Earth-facing viewport and station flight deck. | `[0, 1.24, 0]` | `[0, 1.92, 0.22]` | `[0.05, -0.05, 0.03]` | `[0.54, 0.88]` | `#BAE6FD` |
| `06` | `docking-airlock` — **Docking & Airlock Node** | Pressurized spacecraft berthing collar and EVA hatch. | `[0, 0, 1.92]` | `[-0.15, -0.22, 2.35]` | `[-0.04, 0.06, 0.04]` | `[0.66, 1.00]` (Locks LAST) | `#F59E0B` |

### Sub-Assembly Details per Module (with micro-scatter sub-part animation):
1. **Life Support Core**: `LatheGeometry` machined titanium 6-port node, octagonal carbon center rib, 5 beveled 12-sided port collars with gold Kapton rings & 16-bolt `InstancedMesh` rings, ventral dark ceramic keel, and 4 diagonal `LatheGeometry` oxygen/water recovery tanks with `TubeGeometry` coolant conduits & cyan fiber strips (tanks expand radially `0.48` units on scatter and lock first).
2. **Research & Science Module**: Ceramic-shielded `LatheGeometry` hull oriented along `-X`, 3 carbon Whipple ribs, dorsal dark titanium payload rack, recessed optical spectrometer lens (`tintedGlass`), cryogenic `TubeGeometry` loop, and port deployable **4×2 segmented solar wing** (`solarCell` bifacial panels + gold Kapton gimbal + carbon boom) that telescopes outward `-0.72` on scatter.
3. **Exercise & Gym Bay**: Brushed titanium hull along `+X`, gold Kapton vibration-isolation damper ring, carbon flywheel exoskeleton rings, 4-louver white thermal radiator fin array (lifts `+0.38` on scatter), and starboard **4×2 segmented solar wing** (telescopes `+0.72` on scatter).
4. **Crew Habitation Quarters**: Elongated ceramic hull along `-Z`, dark ceramic belly shield, port/starboard sleep pod blisters with warm `amberIndicator` circadian slit windows (expand `±0.36` laterally on scatter), and aft gold Kapton thruster shroud.
5. **Observation & Command Cupola**: Dark titanium base ring at `+Y`, internal carbon flight deck console + glowing cyan HUD arc visible inside, 7-faceted `tintedGlass` cupola dome with brushed titanium mullions, crown ring & Kapton skirt (lifts `+0.36` on scatter), and aft gold-dish comms mast.
6. **Docking & Airlock Node**: Stepped titanium airlock at `+Z`, dorsal dark ceramic EVA hatch with gold Kapton grab handle, and forward active berthing collar with 4 tilted gold Kapton petals + amber docking beacons (translates `+0.48` forward on scatter and locks LAST).

### Auto-Cycle State Machine & Laser-Thin CAD Guides:
- Continuously cycles automatically:
  - `'assembled'` (`assemblyT = 1`, dwell `2.8s`) → `'scattering'` (`assemblyT: 1 → 0` at `0.44/s`, fires `soundEngine.playScatterSweep()` at start) → `'scattered'` (`assemblyT = 0`, dwell `5.2s`) → `'assembling'` (`assemblyT: 0 → 1` at `0.36/s`) → repeat.
- Each module computes `rawLocalAssembly = clamp01((assemblyT - winStart) / (winEnd - winStart))` with `cubicInOut` easing. Whenever `rawLocalAssembly >= 0.985` during `'assembling'`, fire `soundEngine.playMechanicalLatch(idx)` once.
- **Laser-thin CAD Guides**: `LineDashedMaterial` (`dashSize: 0.14, gapSize: 0.08`) connecting each module's `portWorld` on the core to its live `group.position`, plus a `RingGeometry(0.46, 0.49, 32)` port reticle. Opacity scales with `localScatter`.

---

## 7. Projected CAD Leader Lines, Callouts & Hover Rules

- Project each module's 3D `anchorObject` world position and the station center to screen pixels every frame, updating SVG `<polyline>` elbow leader lines, `6×6` anchor squares, and DOM `<button>` card `translate3d(...)` transforms imperatively via refs (60fps, zero React re-renders per frame).
- Run a 3-pass vertical collision-separation pass between left/right callout clusters clamped within `top: 98px..height-118px` and `left/right: 24px` margins.
- Callouts are visible whenever `overallScatter > 0.22`, OR whenever a module is hovered/selected while assembled.
- **Critical Hover Sound Rule (Zero Sound While Orbiting POV)**:
  - Track `userInteracting` (`OrbitControls` `'start'`/`'end'`), `pointerDown`, and a `180ms` `dragCooldownUntil` after releasing drag.
  - Inside `onPointerMove`: if `userInteracting || pointerDown || e.buttons !== 0 || performance.now() < dragCooldownUntil`, **skip raycasting**, clear `hoveredId`, and **never play `soundEngine.playTick(false)`**.
  - On DOM callout `onMouseEnter(e)`: if `e.buttons !== 0`, return immediately without playing a tick.
  - Tap tick sound plays **only** when casually hovering with no mouse buttons pressed, or on deliberate non-drag click (`dist <= 6px`).

---

## 8. Procedural Web Audio Synthesizer (`src/audio/soundEngine.ts`)

- Unlocks on first `pointerdown` / `keydown` unless muted; master gain `0.72` (fades smoothly to `0` when muted).
- Pre-generates a 2-second filtered pink/brown noise buffer for pneumatic air & latch transients.
- **5 Synthesized Sounds**:
  1. **Deep-Space Ambient Hum**: `48 Hz` sine + `72 Hz` low-passed triangle (`140 Hz` cutoff modulated by `0.08 Hz` LFO) + `260 Hz` bandpass air circulation noise, gently faded in to `0.045` gain.
  2. **Mechanical Latch Click (`playMechanicalLatch(moduleIndex)`)**: Short `210→115 Hz` triangle servo whirr (`55ms`) scaled by module pitch offset + `135→52 Hz` sine body thud + `1850 Hz` high-Q bandpass noise snap at `+32ms`.
  3. **Pneumatic Scatter Sweep (`playScatterSweep()`)**: Bandpass noise sweep (`520 → 1950 → 420 Hz` over `650ms`) + soft `110 Hz` & `165 Hz` sine harmonic shimmer rising `1.18×`.
  4. **Hover / Select Tick (`playTick(isSelect)`)**: Ultra-short `18ms` sine drop (`2100→1280 Hz` at `0.028` gain for hover; `1480→760 Hz` at `0.055` gain for select).
  5. **Launch Swell (`playLaunchSwell()`)**: Rising `55 / 82.5 / 110 Hz` chord (`1.5×` over `780ms`) through opening `180→1400 Hz` low-pass filter + `300→2400 Hz` bandpass airlock whoosh over `880ms`.
