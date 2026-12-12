import * as THREE from 'three';
import { ModuleId, STATION_MODULES, StationModuleSpec } from '../data/modules';
import { StationMaterials } from './materials';

export interface BuiltModule {
  spec: StationModuleSpec;
  group: THREE.Group;
  collider: THREE.Mesh;
  anchor: THREE.Object3D;
  updateSubScatter: (localScatter: number, elapsed: number) => void;
  setHighlight: (highlighted: boolean) => void;
  guideLine?: THREE.Line;
  guideLineMat?: THREE.LineDashedMaterial;
  portReticle?: THREE.Mesh;
  portReticleMat?: THREE.MeshBasicMaterial;
}

export interface OrbitalStation {
  root: THREE.Group;
  modules: BuiltModule[];
  colliders: THREE.Mesh[];
  byId: Record<ModuleId, BuiltModule>;
  updateGuides: (
    moduleIdx: number,
    localScatter: number
  ) => void;
  dispose: () => void;
}

function createPolygonShape(sides: number, radius: number, rotOffset = 0): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + rotOffset;
    const x = Math.cos(a) * radius;
    const y = Math.sin(a) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function createRingShape(
  sides: number,
  outerRadius: number,
  innerRadius: number,
  rotOffset = 0
): THREE.Shape {
  const shape = createPolygonShape(sides, outerRadius, rotOffset);
  const hole = new THREE.Path();
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + rotOffset;
    const x = Math.cos(a) * innerRadius;
    const y = Math.sin(a) * innerRadius;
    if (i === 0) hole.moveTo(x, y);
    else hole.lineTo(x, y);
  }
  hole.closePath();
  shape.holes.push(hole);
  return shape;
}

function enableShadows(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

function createBoltRing(
  count: number,
  radius: number,
  boltGeo: THREE.BufferGeometry,
  boltMat: THREE.Material
): THREE.InstancedMesh {
  const inst = new THREE.InstancedMesh(boltGeo, boltMat, count);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    dummy.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0);
    dummy.rotation.set(Math.PI / 2, a, 0);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  inst.computeBoundingSphere();
  return inst;
}

function buildPortCollar(
  mats: StationMaterials,
  boltGeo: THREE.BufferGeometry,
  trackGeo: (g: THREE.BufferGeometry) => THREE.BufferGeometry
): THREE.Group {
  const collar = new THREE.Group();

  const flangeShape = createRingShape(12, 0.56, 0.4, Math.PI / 12);
  const flangeGeo = trackGeo(
    new THREE.ExtrudeGeometry(flangeShape, {
      depth: 0.12,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.018,
      bevelThickness: 0.018,
    })
  );
  flangeGeo.computeVertexNormals();
  const flange = new THREE.Mesh(flangeGeo, mats.brushedTitanium);
  flange.position.z = -0.06;
  collar.add(flange);

  const kaptonTrimGeo = trackGeo(new THREE.TorusGeometry(0.49, 0.032, 10, 24));
  const kaptonTrim = new THREE.Mesh(kaptonTrimGeo, mats.goldKapton);
  kaptonTrim.position.z = -0.06;
  collar.add(kaptonTrim);

  const innerRingGeo = trackGeo(new THREE.CylinderGeometry(0.41, 0.41, 0.14, 24, 1, true));
  const innerRing = new THREE.Mesh(innerRingGeo, mats.darkTitanium);
  innerRing.rotation.x = Math.PI / 2;
  collar.add(innerRing);

  const bolts = createBoltRing(16, 0.49, boltGeo, mats.fastenerSteel);
  bolts.position.z = 0.075;
  collar.add(bolts);

  return collar;
}

function buildSolarWing(
  sideSign: 1 | -1,
  mats: StationMaterials,
  trackGeo: (g: THREE.BufferGeometry) => THREE.BufferGeometry
): THREE.Group {
  const wing = new THREE.Group();

  // Gold Kapton gimbal root
  const gimbalGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 0.24, 16));
  const gimbal = new THREE.Mesh(gimbalGeo, mats.goldKapton);
  gimbal.rotation.z = Math.PI / 2;
  gimbal.position.x = sideSign * 0.12;
  wing.add(gimbal);

  // Carbon structural boom
  const boomLength = 2.65;
  const boomGeo = trackGeo(new THREE.CylinderGeometry(0.034, 0.034, boomLength, 12));
  const boom = new THREE.Mesh(boomGeo, mats.carbonComposite);
  boom.rotation.z = Math.PI / 2;
  boom.position.x = sideSign * (0.24 + boomLength * 0.5);
  wing.add(boom);

  // 4x2 segmented bifacial photovoltaic panels
  const panelGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.022, 0.72));
  const frameGeo = trackGeo(new THREE.BoxGeometry(0.59, 0.016, 0.75));
  const crossStrutGeo = trackGeo(new THREE.BoxGeometry(0.03, 0.03, 1.58));

  for (let seg = 0; seg < 4; seg++) {
    const px = sideSign * (0.58 + seg * 0.62);

    const strut = new THREE.Mesh(crossStrutGeo, mats.darkTitanium);
    strut.position.set(px, 0, 0);
    wing.add(strut);

    for (const zSign of [-1, 1] as const) {
      const pz = zSign * 0.42;
      const frame = new THREE.Mesh(frameGeo, mats.darkTitanium);
      frame.position.set(px, 0, pz);
      wing.add(frame);

      const cell = new THREE.Mesh(panelGeo, mats.solarCell);
      cell.position.set(px, 0.004, pz);
      wing.add(cell);

      const cellBottom = new THREE.Mesh(panelGeo, mats.solarCell);
      cellBottom.position.set(px, -0.004, pz);
      wing.add(cellBottom);
    }
  }

  // Tip tension spreader
  const tipGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.04, 1.62));
  const tip = new THREE.Mesh(tipGeo, mats.brushedTitanium);
  tip.position.set(sideSign * 2.9, 0, 0);
  wing.add(tip);

  return wing;
}

export function buildOrbitalStation(materials: StationMaterials): OrbitalStation {
  const root = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const localMaterials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  const boltGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.028, 6));
  const colliderMat = new THREE.MeshBasicMaterial({ visible: false });
  localMaterials.push(colliderMat);

  const builtModules: BuiltModule[] = [];
  const colliders: THREE.Mesh[] = [];
  const byId = {} as Record<ModuleId, BuiltModule>;

  // Helper to attach raycast collider on layer 1
  const addCollider = (
    group: THREE.Group,
    spec: StationModuleSpec,
    size: [number, number, number],
    offset: [number, number, number] = [0, 0, 0]
  ): THREE.Mesh => {
    const geo = trackGeo(new THREE.BoxGeometry(size[0], size[1], size[2]));
    const mesh = new THREE.Mesh(geo, colliderMat);
    mesh.position.set(offset[0], offset[1], offset[2]);
    mesh.layers.set(1);
    mesh.userData.moduleId = spec.id;
    group.add(mesh);
    colliders.push(mesh);
    return mesh;
  };

  // =========================================================
  // 01: LIFE SUPPORT & ENVIRONMENTAL CORE
  // =========================================================
  {
    const spec = STATION_MODULES[0];
    const group = new THREE.Group();
    group.position.set(...spec.assembledPos);

    // Lathe machined titanium 6-port central pressure node
    const corePoints = [
      new THREE.Vector2(0.0, -0.86),
      new THREE.Vector2(0.48, -0.86),
      new THREE.Vector2(0.68, -0.7),
      new THREE.Vector2(0.84, -0.45),
      new THREE.Vector2(0.88, 0.0),
      new THREE.Vector2(0.84, 0.45),
      new THREE.Vector2(0.68, 0.7),
      new THREE.Vector2(0.46, 0.84),
      new THREE.Vector2(0.0, 0.84),
    ];
    const coreGeo = trackGeo(new THREE.LatheGeometry(corePoints, 24));
    coreGeo.computeTangents();
    const coreBody = new THREE.Mesh(coreGeo, materials.brushedTitanium);
    group.add(coreBody);

    // Octagonal carbon center structural rib
    const octShape = createRingShape(8, 1.0, 0.82, Math.PI / 8);
    const octGeo = trackGeo(
      new THREE.ExtrudeGeometry(octShape, {
        depth: 0.28,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.02,
        bevelThickness: 0.02,
      })
    );
    const octRib = new THREE.Mesh(octGeo, materials.carbonComposite);
    octRib.rotation.x = Math.PI / 2;
    octRib.position.y = 0.14;
    group.add(octRib);

    // 5 beveled 12-sided port collars (-X, +X, -Z, +Z, +Y)
    const portConfigs: Array<{ pos: [number, number, number]; rot: [number, number, number] }> = [
      { pos: [-0.88, 0, 0], rot: [0, -Math.PI / 2, 0] },
      { pos: [0.88, 0, 0], rot: [0, Math.PI / 2, 0] },
      { pos: [0, 0, -0.88], rot: [0, Math.PI, 0] },
      { pos: [0, 0, 0.88], rot: [0, 0, 0] },
      { pos: [0, 0.82, 0], rot: [-Math.PI / 2, 0, 0] },
    ];
    portConfigs.forEach((cfg) => {
      const collar = buildPortCollar(materials, boltGeo, trackGeo);
      collar.position.set(...cfg.pos);
      collar.rotation.set(...cfg.rot);
      group.add(collar);
    });

    // Ventral dark ceramic keel
    const keelGeo = trackGeo(new THREE.CylinderGeometry(0.62, 0.38, 0.24, 12));
    const keel = new THREE.Mesh(keelGeo, materials.darkCeramicTiles);
    keel.position.y = -0.94;
    group.add(keel);

    // 4 diagonal LatheGeometry oxygen/water recovery tanks + coolant conduits + cyan fiber strips
    const tankProfile = [
      new THREE.Vector2(0.0, -0.34),
      new THREE.Vector2(0.14, -0.32),
      new THREE.Vector2(0.18, -0.22),
      new THREE.Vector2(0.18, 0.22),
      new THREE.Vector2(0.14, 0.32),
      new THREE.Vector2(0.0, 0.34),
    ];
    const tankGeo = trackGeo(new THREE.LatheGeometry(tankProfile, 16));
    const bandGeo = trackGeo(new THREE.TorusGeometry(0.185, 0.015, 8, 20));
    const fiberGeo = trackGeo(new THREE.BoxGeometry(0.02, 0.38, 0.02));
    const conduitCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.28, 0.16),
      new THREE.Vector3(0.12, -0.1, 0.21),
      new THREE.Vector3(0.12, 0.14, 0.21),
      new THREE.Vector3(0, 0.28, 0.16),
    ]);
    const conduitGeo = trackGeo(new THREE.TubeGeometry(conduitCurve, 16, 0.016, 8, false));

    const tankAssemblies: Array<{ group: THREE.Group; basePos: THREE.Vector3; dir: THREE.Vector3 }> = [];
    const tankAngles = [
      Math.PI * 0.25,
      Math.PI * 0.75,
      Math.PI * 1.25,
      Math.PI * 1.75,
    ];
    tankAngles.forEach((ang) => {
      const tankGroup = new THREE.Group();
      const dir = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang)).normalize();
      const basePos = dir.clone().multiplyScalar(0.92);
      tankGroup.position.copy(basePos);
      tankGroup.rotation.y = -ang + Math.PI / 2;

      const tankMesh = new THREE.Mesh(tankGeo, materials.ceramicShield);
      tankGroup.add(tankMesh);

      const bandTop = new THREE.Mesh(bandGeo, materials.goldKapton);
      bandTop.rotation.x = Math.PI / 2;
      bandTop.position.y = 0.16;
      tankGroup.add(bandTop);

      const bandBot = new THREE.Mesh(bandGeo, materials.goldKapton);
      bandBot.rotation.x = Math.PI / 2;
      bandBot.position.y = -0.16;
      tankGroup.add(bandBot);

      const conduit = new THREE.Mesh(conduitGeo, materials.coolantConduit);
      tankGroup.add(conduit);

      const fiber = new THREE.Mesh(fiberGeo, materials.cyanFiber);
      fiber.position.set(0, 0, 0.19);
      tankGroup.add(fiber);

      group.add(tankGroup);
      tankAssemblies.push({ group: tankGroup, basePos, dir });
    });

    const anchor = new THREE.Object3D();
    anchor.position.set(0, -0.95, 0.55);
    group.add(anchor);

    const collider = addCollider(group, spec, [1.85, 1.95, 1.85]);
    enableShadows(group);
    root.add(group);

    const mod: BuiltModule = {
      spec,
      group,
      collider,
      anchor,
      updateSubScatter: (localScatter: number) => {
        tankAssemblies.forEach((t) => {
          t.group.position.copy(t.basePos).addScaledVector(t.dir, localScatter * 0.48);
        });
      },
      setHighlight: (highlighted: boolean) => {
        group.scale.setScalar(highlighted ? 1.022 : 1.0);
      },
    };
    builtModules.push(mod);
    byId[spec.id] = mod;
  }

  // =========================================================
  // 02: RESEARCH & SCIENCE MODULE (-X)
  // =========================================================
  {
    const spec = STATION_MODULES[1];
    const group = new THREE.Group();
    group.position.set(...spec.assembledPos);

    // Ceramic-shielded LatheGeometry hull oriented along -X
    const hullProfile = [
      new THREE.Vector2(0.0, -0.98),
      new THREE.Vector2(0.42, -0.95),
      new THREE.Vector2(0.62, -0.78),
      new THREE.Vector2(0.64, 0.72),
      new THREE.Vector2(0.46, 0.92),
      new THREE.Vector2(0.0, 0.92),
    ];
    const hullGeo = trackGeo(new THREE.LatheGeometry(hullProfile, 24));
    hullGeo.computeTangents();
    const hull = new THREE.Mesh(hullGeo, materials.ceramicShield);
    hull.rotation.z = -Math.PI / 2;
    group.add(hull);

    // Aft & fore Titanium adapter rings
    const collar = buildPortCollar(materials, boltGeo, trackGeo);
    collar.position.set(0.92, 0, 0);
    collar.rotation.y = Math.PI / 2;
    group.add(collar);

    // 3 carbon Whipple ribs
    const ribGeo = trackGeo(new THREE.TorusGeometry(0.655, 0.032, 10, 28));
    [-0.48, 0.0, 0.48].forEach((rx) => {
      const rib = new THREE.Mesh(ribGeo, materials.carbonComposite);
      rib.rotation.y = Math.PI / 2;
      rib.position.x = rx;
      group.add(rib);
    });

    // Dorsal dark titanium payload rack
    const rackGeo = trackGeo(new THREE.BoxGeometry(1.18, 0.22, 0.56));
    const rack = new THREE.Mesh(rackGeo, materials.darkTitanium);
    rack.position.set(-0.08, 0.68, 0);
    group.add(rack);

    // Recessed optical spectrometer lens + housing
    const bezelGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.24, 0.14, 20));
    const bezel = new THREE.Mesh(bezelGeo, materials.darkTitanium);
    bezel.rotation.x = Math.PI / 2;
    bezel.position.set(-0.22, 0.06, 0.62);
    group.add(bezel);

    const lensGeo = trackGeo(new THREE.SphereGeometry(0.18, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.45));
    const lens = new THREE.Mesh(lensGeo, materials.tintedGlass);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(-0.22, 0.06, 0.61);
    lens.renderOrder = 2;
    group.add(lens);

    const specCoreGeo = trackGeo(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 16));
    const specCore = new THREE.Mesh(specCoreGeo, materials.cyanFiber);
    specCore.rotation.x = Math.PI / 2;
    specCore.position.set(-0.22, 0.06, 0.54);
    group.add(specCore);

    // Cryogenic TubeGeometry loop
    const cryoCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.62, -0.35, 0.56),
      new THREE.Vector3(-0.32, -0.58, 0.52),
      new THREE.Vector3(0.28, -0.58, 0.52),
      new THREE.Vector3(0.56, -0.35, 0.56),
    ]);
    const cryoGeo = trackGeo(new THREE.TubeGeometry(cryoCurve, 24, 0.028, 10, false));
    const cryo = new THREE.Mesh(cryoGeo, materials.coolantConduit);
    group.add(cryo);

    // Port deployable 4x2 segmented solar wing (telescopes -0.72 along X on scatter)
    const solarWing = buildSolarWing(-1, materials, trackGeo);
    const solarBaseX = -0.96;
    solarWing.position.set(solarBaseX, 0, 0);
    group.add(solarWing);

    const anchor = new THREE.Object3D();
    anchor.position.set(-0.65, 0.72, 0.25);
    group.add(anchor);

    const collider = addCollider(group, spec, [3.8, 1.5, 1.75], [-1.15, 0, 0]);
    enableShadows(group);
    root.add(group);

    const mod: BuiltModule = {
      spec,
      group,
      collider,
      anchor,
      updateSubScatter: (localScatter: number, elapsed: number) => {
        solarWing.position.x = solarBaseX - localScatter * 0.72;
        solarWing.rotation.x = Math.sin(elapsed * 0.22) * 0.08;
      },
      setHighlight: (highlighted: boolean) => {
        group.scale.setScalar(highlighted ? 1.022 : 1.0);
      },
    };
    builtModules.push(mod);
    byId[spec.id] = mod;
  }

  // =========================================================
  // 03: EXERCISE & GYM BAY (+X)
  // =========================================================
  {
    const spec = STATION_MODULES[2];
    const group = new THREE.Group();
    group.position.set(...spec.assembledPos);

    // Brushed titanium hull along +X
    const hullProfile = [
      new THREE.Vector2(0.0, -0.92),
      new THREE.Vector2(0.46, -0.92),
      new THREE.Vector2(0.64, -0.72),
      new THREE.Vector2(0.64, 0.74),
      new THREE.Vector2(0.44, 0.94),
      new THREE.Vector2(0.0, 0.96),
    ];
    const hullGeo = trackGeo(new THREE.LatheGeometry(hullProfile, 24));
    hullGeo.computeTangents();
    const hull = new THREE.Mesh(hullGeo, materials.brushedTitanium);
    hull.rotation.z = -Math.PI / 2;
    group.add(hull);

    // Berthing collar at -X end
    const collar = buildPortCollar(materials, boltGeo, trackGeo);
    collar.position.set(-0.92, 0, 0);
    collar.rotation.y = -Math.PI / 2;
    group.add(collar);

    // Gold Kapton vibration-isolation damper ring
    const damperGeo = trackGeo(new THREE.CylinderGeometry(0.67, 0.67, 0.24, 24));
    const damper = new THREE.Mesh(damperGeo, materials.goldKapton);
    damper.rotation.z = Math.PI / 2;
    damper.position.x = -0.35;
    group.add(damper);

    // Carbon flywheel exoskeleton rings
    const exoGeo = trackGeo(new THREE.TorusGeometry(0.71, 0.042, 12, 28));
    [0.05, 0.45].forEach((ex) => {
      const exo = new THREE.Mesh(exoGeo, materials.carbonComposite);
      exo.rotation.y = Math.PI / 2;
      exo.position.x = ex;
      group.add(exo);
    });

    // Amber flywheel telemetry stripe
    const stripeGeo = trackGeo(new THREE.TorusGeometry(0.66, 0.015, 8, 24));
    const stripe = new THREE.Mesh(stripeGeo, materials.amberIndicator);
    stripe.rotation.y = Math.PI / 2;
    stripe.position.x = 0.25;
    group.add(stripe);

    // 4-louver white thermal radiator fin array (lifts +0.38 on Y on scatter)
    const radiatorGroup = new THREE.Group();
    const radBaseY = 0.78;
    radiatorGroup.position.set(0.1, radBaseY, 0);

    const radSpineGeo = trackGeo(new THREE.BoxGeometry(1.15, 0.08, 0.14));
    const radSpine = new THREE.Mesh(radSpineGeo, materials.darkTitanium);
    radiatorGroup.add(radSpine);

    const louverGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.025, 0.92));
    for (let i = 0; i < 4; i++) {
      const louver = new THREE.Mesh(louverGeo, materials.radiatorWhite);
      louver.position.set(-0.42 + i * 0.28, 0.12, 0);
      louver.rotation.z = 0.18;
      radiatorGroup.add(louver);
    }
    group.add(radiatorGroup);

    // Starboard 4x2 segmented solar wing (telescopes +0.72 along X on scatter)
    const solarWing = buildSolarWing(1, materials, trackGeo);
    const solarBaseX = 0.96;
    solarWing.position.set(solarBaseX, 0, 0);
    group.add(solarWing);

    const anchor = new THREE.Object3D();
    anchor.position.set(0.65, 0.85, 0.25);
    group.add(anchor);

    const collider = addCollider(group, spec, [3.8, 1.5, 1.75], [1.15, 0, 0]);
    enableShadows(group);
    root.add(group);

    const mod: BuiltModule = {
      spec,
      group,
      collider,
      anchor,
      updateSubScatter: (localScatter: number, elapsed: number) => {
        radiatorGroup.position.y = radBaseY + localScatter * 0.38;
        solarWing.position.x = solarBaseX + localScatter * 0.72;
        solarWing.rotation.x = -Math.sin(elapsed * 0.22) * 0.08;
      },
      setHighlight: (highlighted: boolean) => {
        group.scale.setScalar(highlighted ? 1.022 : 1.0);
      },
    };
    builtModules.push(mod);
    byId[spec.id] = mod;
  }

  // =========================================================
  // 04: CREW HABITATION QUARTERS (-Z)
  // =========================================================
  {
    const spec = STATION_MODULES[3];
    const group = new THREE.Group();
    group.position.set(...spec.assembledPos);

    // Elongated ceramic hull along -Z
    const hullProfile = [
      new THREE.Vector2(0.0, -1.16),
      new THREE.Vector2(0.45, -1.14),
      new THREE.Vector2(0.68, -0.88),
      new THREE.Vector2(0.68, 0.88),
      new THREE.Vector2(0.48, 1.08),
      new THREE.Vector2(0.0, 1.08),
    ];
    const hullGeo = trackGeo(new THREE.LatheGeometry(hullProfile, 24));
    hullGeo.computeTangents();
    const hull = new THREE.Mesh(hullGeo, materials.ceramicShield);
    hull.rotation.x = Math.PI / 2;
    group.add(hull);

    // Forward berthing collar (+Z facing core)
    const collar = buildPortCollar(materials, boltGeo, trackGeo);
    collar.position.set(0, 0, 1.08);
    group.add(collar);

    // Dark ceramic belly shield
    const bellyGeo = trackGeo(new THREE.BoxGeometry(0.84, 0.2, 1.72));
    const belly = new THREE.Mesh(bellyGeo, materials.darkCeramicTiles);
    belly.position.set(0, -0.64, -0.05);
    group.add(belly);

    // Port & starboard sleep pod blisters with warm amber circadian slit windows
    const podShape = createPolygonShape(6, 0.34, Math.PI / 6);
    const podGeo = trackGeo(
      new THREE.ExtrudeGeometry(podShape, {
        depth: 1.12,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.04,
        bevelThickness: 0.04,
      })
    );
    const slitGeo = trackGeo(new THREE.BoxGeometry(0.035, 0.07, 0.72));

    const buildPod = (side: 1 | -1) => {
      const pod = new THREE.Group();
      const baseX = side * 0.62;
      pod.position.set(baseX, 0.04, -0.08);

      const shell = new THREE.Mesh(podGeo, materials.brushedTitanium);
      shell.position.z = -0.56;
      pod.add(shell);

      const slit = new THREE.Mesh(slitGeo, materials.amberIndicator);
      slit.position.set(side * 0.31, 0.05, 0);
      pod.add(slit);

      group.add(pod);
      return { pod, baseX, side };
    };
    const portPod = buildPod(-1);
    const stbdPod = buildPod(1);

    // Aft gold Kapton thruster shroud
    const shroudGeo = trackGeo(new THREE.CylinderGeometry(0.46, 0.56, 0.34, 20));
    const shroud = new THREE.Mesh(shroudGeo, materials.goldKapton);
    shroud.rotation.x = Math.PI / 2;
    shroud.position.set(0, 0, -1.24);
    group.add(shroud);

    const anchor = new THREE.Object3D();
    anchor.position.set(0.68, 0.48, -0.75);
    group.add(anchor);

    const collider = addCollider(group, spec, [1.95, 1.55, 2.75], [0, 0, -0.1]);
    enableShadows(group);
    root.add(group);

    const mod: BuiltModule = {
      spec,
      group,
      collider,
      anchor,
      updateSubScatter: (localScatter: number) => {
        portPod.pod.position.x = portPod.baseX - localScatter * 0.36;
        stbdPod.pod.position.x = stbdPod.baseX + localScatter * 0.36;
      },
      setHighlight: (highlighted: boolean) => {
        group.scale.setScalar(highlighted ? 1.022 : 1.0);
      },
    };
    builtModules.push(mod);
    byId[spec.id] = mod;
  }

  // =========================================================
  // 05: OBSERVATION & COMMAND CUPOLA (+Y)
  // =========================================================
  {
    const spec = STATION_MODULES[4];
    const group = new THREE.Group();
    group.position.set(...spec.assembledPos);

    // Dark titanium base ring
    const baseGeo = trackGeo(new THREE.CylinderGeometry(0.58, 0.64, 0.24, 14));
    const base = new THREE.Mesh(baseGeo, materials.darkTitanium);
    base.position.y = -0.26;
    group.add(base);

    const collar = buildPortCollar(materials, boltGeo, trackGeo);
    collar.position.set(0, -0.38, 0);
    collar.rotation.x = Math.PI / 2;
    group.add(collar);

    // Internal carbon flight deck console + glowing cyan HUD arc visible through glass
    const consoleGeo = trackGeo(new THREE.CylinderGeometry(0.34, 0.42, 0.14, 12));
    const consoleMesh = new THREE.Mesh(consoleGeo, materials.carbonComposite);
    consoleMesh.position.y = -0.08;
    group.add(consoleMesh);

    const hudArcGeo = trackGeo(new THREE.TorusGeometry(0.28, 0.014, 8, 24, Math.PI * 1.35));
    const hudArc = new THREE.Mesh(hudArcGeo, materials.cyanFiber);
    hudArc.rotation.x = Math.PI / 2;
    hudArc.rotation.z = Math.PI * 0.8;
    hudArc.position.y = 0.04;
    group.add(hudArc);

    // 7-faceted tintedGlass cupola dome + titanium mullions + crown ring + Kapton skirt (lifts +0.36 on Y)
    const domeGroup = new THREE.Group();
    const domeBaseY = 0.02;
    domeGroup.position.y = domeBaseY;

    const skirtGeo = trackGeo(new THREE.CylinderGeometry(0.54, 0.58, 0.1, 14));
    const skirt = new THREE.Mesh(skirtGeo, materials.goldKapton);
    skirt.position.y = -0.1;
    domeGroup.add(skirt);

    const glassDomeGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.52, 0.38, 7));
    const glassDome = new THREE.Mesh(glassDomeGeo, materials.tintedGlass);
    glassDome.position.y = 0.14;
    glassDome.renderOrder = 3;
    domeGroup.add(glassDome);

    const topWindowGeo = trackGeo(new THREE.CylinderGeometry(0.29, 0.29, 0.03, 7));
    const topWindow = new THREE.Mesh(topWindowGeo, materials.tintedGlass);
    topWindow.position.y = 0.34;
    topWindow.renderOrder = 3;
    domeGroup.add(topWindow);

    // 7 brushed titanium mullions
    const mullionGeo = trackGeo(new THREE.BoxGeometry(0.04, 0.43, 0.05));
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + Math.PI / 7;
      const m = new THREE.Mesh(mullionGeo, materials.brushedTitanium);
      m.position.set(Math.cos(a) * 0.42, 0.14, Math.sin(a) * 0.42);
      m.rotation.y = -a;
      m.rotation.z = 0.48;
      domeGroup.add(m);
    }

    const crownRingShape = createRingShape(7, 0.34, 0.25);
    const crownGeo = trackGeo(
      new THREE.ExtrudeGeometry(crownRingShape, {
        depth: 0.06,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.012,
        bevelThickness: 0.012,
      })
    );
    const crown = new THREE.Mesh(crownGeo, materials.brushedTitanium);
    crown.rotation.x = Math.PI / 2;
    crown.position.y = 0.37;
    domeGroup.add(crown);

    group.add(domeGroup);

    // Aft gold-dish comms mast
    const mastGeo = trackGeo(new THREE.CylinderGeometry(0.025, 0.03, 0.44, 10));
    const mast = new THREE.Mesh(mastGeo, materials.carbonComposite);
    mast.position.set(0, 0.36, -0.52);
    mast.rotation.x = -0.25;
    group.add(mast);

    const dishProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.14, 0.02),
      new THREE.Vector2(0.24, 0.09),
      new THREE.Vector2(0.26, 0.11),
    ];
    const dishGeo = trackGeo(new THREE.LatheGeometry(dishProfile, 18));
    const dish = new THREE.Mesh(dishGeo, materials.goldKapton);
    dish.position.set(0, 0.56, -0.58);
    dish.rotation.x = 0.85;
    group.add(dish);

    const anchor = new THREE.Object3D();
    anchor.position.set(0, 0.52, 0.35);
    group.add(anchor);

    const collider = addCollider(group, spec, [1.45, 1.35, 1.55], [0, 0.1, -0.1]);
    enableShadows(group);
    root.add(group);

    const mod: BuiltModule = {
      spec,
      group,
      collider,
      anchor,
      updateSubScatter: (localScatter: number) => {
        domeGroup.position.y = domeBaseY + localScatter * 0.36;
      },
      setHighlight: (highlighted: boolean) => {
        group.scale.setScalar(highlighted ? 1.022 : 1.0);
      },
    };
    builtModules.push(mod);
    byId[spec.id] = mod;
  }

  // =========================================================
  // 06: DOCKING & AIRLOCK NODE (+Z)
  // =========================================================
  {
    const spec = STATION_MODULES[5];
    const group = new THREE.Group();
    group.position.set(...spec.assembledPos);

    // Stepped titanium airlock at +Z
    const airlockProfile = [
      new THREE.Vector2(0.0, -0.96),
      new THREE.Vector2(0.48, -0.96),
      new THREE.Vector2(0.64, -0.78),
      new THREE.Vector2(0.64, -0.18),
      new THREE.Vector2(0.56, -0.08),
      new THREE.Vector2(0.56, 0.62),
      new THREE.Vector2(0.44, 0.72),
      new THREE.Vector2(0.0, 0.72),
    ];
    const airlockGeo = trackGeo(new THREE.LatheGeometry(airlockProfile, 24));
    airlockGeo.computeTangents();
    const airlockHull = new THREE.Mesh(airlockGeo, materials.brushedTitanium);
    airlockHull.rotation.x = Math.PI / 2;
    group.add(airlockHull);

    // Aft berthing collar connecting to core
    const aftCollar = buildPortCollar(materials, boltGeo, trackGeo);
    aftCollar.position.set(0, 0, -0.96);
    aftCollar.rotation.y = Math.PI;
    group.add(aftCollar);

    // Dorsal dark ceramic EVA hatch with gold Kapton grab handle
    const hatchFrameGeo = trackGeo(new THREE.BoxGeometry(0.54, 0.12, 0.58));
    const hatchFrame = new THREE.Mesh(hatchFrameGeo, materials.darkCeramicTiles);
    hatchFrame.position.set(0, 0.62, -0.35);
    group.add(hatchFrame);

    const handleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.16, 0.68, -0.2),
      new THREE.Vector3(-0.16, 0.78, -0.2),
      new THREE.Vector3(0.16, 0.78, -0.2),
      new THREE.Vector3(0.16, 0.68, -0.2),
    ]);
    const handleGeo = trackGeo(new THREE.TubeGeometry(handleCurve, 12, 0.018, 8, false));
    const handle = new THREE.Mesh(handleGeo, materials.goldKapton);
    group.add(handle);

    // Forward active berthing collar with 4 tilted gold Kapton petals + amber docking beacons (+0.48 Z scatter)
    const berthingGroup = new THREE.Group();
    const berthBaseZ = 0.78;
    berthingGroup.position.set(0, 0, berthBaseZ);

    const fwdCollar = buildPortCollar(materials, boltGeo, trackGeo);
    berthingGroup.add(fwdCollar);

    const petalGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.04, 0.28));
    const beaconGeo = trackGeo(new THREE.SphereGeometry(0.032, 10, 10));

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const petalHolder = new THREE.Group();
      petalHolder.rotation.z = a;

      const petal = new THREE.Mesh(petalGeo, materials.goldKapton);
      petal.position.set(0, 0.45, 0.16);
      petal.rotation.x = -0.45;
      petalHolder.add(petal);

      const beacon = new THREE.Mesh(beaconGeo, materials.amberIndicator);
      beacon.position.set(0, 0.54, 0.08);
      petalHolder.add(beacon);

      berthingGroup.add(petalHolder);
    }

    group.add(berthingGroup);

    const anchor = new THREE.Object3D();
    anchor.position.set(-0.55, 0.55, 0.62);
    group.add(anchor);

    const collider = addCollider(group, spec, [1.55, 1.55, 2.35], [0, 0, 0.1]);
    enableShadows(group);
    root.add(group);

    const mod: BuiltModule = {
      spec,
      group,
      collider,
      anchor,
      updateSubScatter: (localScatter: number) => {
        berthingGroup.position.z = berthBaseZ + localScatter * 0.48;
      },
      setHighlight: (highlighted: boolean) => {
        group.scale.setScalar(highlighted ? 1.022 : 1.0);
      },
    };
    builtModules.push(mod);
    byId[spec.id] = mod;
  }

  // =========================================================
  // LASER-THIN CAD GUIDES & PORT RETICLES
  // =========================================================
  const reticleGeo = trackGeo(new THREE.RingGeometry(0.46, 0.49, 32));
  builtModules.forEach((mod) => {
    if (!mod.spec.hasPortGuide) return;

    const lineGeo = trackGeo(new THREE.BufferGeometry());
    const p0 = new THREE.Vector3(...mod.spec.portWorld);
    const p1 = new THREE.Vector3(...mod.spec.assembledPos);
    lineGeo.setFromPoints([p0, p1]);

    const lineMat = new THREE.LineDashedMaterial({
      color: new THREE.Color(mod.spec.accent),
      dashSize: 0.14,
      gapSize: 0.08,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const line = new THREE.Line(lineGeo, lineMat);
    line.computeLineDistances();
    line.frustumCulled = false;
    root.add(line);
    localMaterials.push(lineMat);

    const retMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(mod.spec.accent),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const reticle = new THREE.Mesh(reticleGeo, retMat);
    reticle.position.set(...mod.spec.portWorld);
    const normal = new THREE.Vector3(...mod.spec.portNormal).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    reticle.quaternion.copy(q);
    root.add(reticle);
    localMaterials.push(retMat);

    mod.guideLine = line;
    mod.guideLineMat = lineMat;
    mod.portReticle = reticle;
    mod.portReticleMat = retMat;
  });

  return {
    root,
    modules: builtModules,
    colliders,
    byId,
    updateGuides: (moduleIdx: number, localScatter: number) => {
      const mod = builtModules[moduleIdx];
      if (!mod.guideLine || !mod.guideLineMat || !mod.portReticle || !mod.portReticleMat) return;
      const visible = localScatter > 0.01;
      mod.guideLine.visible = visible;
      mod.portReticle.visible = visible;
      if (!visible) return;

      const opacity = Math.min(0.75, localScatter * 0.85);
      mod.guideLineMat.opacity = opacity;
      mod.portReticleMat.opacity = opacity * 0.72;

      const posAttr = mod.guideLine.geometry.getAttribute('position') as THREE.BufferAttribute;
      posAttr.setXYZ(1, mod.group.position.x, mod.group.position.y, mod.group.position.z);
      posAttr.needsUpdate = true;
      mod.guideLine.computeLineDistances();
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      localMaterials.forEach((m) => m.dispose());
    },
  };
}
