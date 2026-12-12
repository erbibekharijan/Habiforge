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
  updateGuides: (moduleIdx: number, localScatter: number) => void;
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

function createChamferedRectShape(w: number, h: number, chamfer: number): THREE.Shape {
  const hw = Math.max(0.002, w * 0.5);
  const hh = Math.max(0.002, h * 0.5);
  const c = Math.min(chamfer, hw * 0.45, hh * 0.45);
  const s = new THREE.Shape();
  s.moveTo(-hw + c, -hh);
  s.lineTo(hw - c, -hh);
  s.lineTo(hw, -hh + c);
  s.lineTo(hw, hh - c);
  s.lineTo(hw - c, hh);
  s.lineTo(-hw + c, hh);
  s.lineTo(-hw, hh - c);
  s.lineTo(-hw, -hh + c);
  s.closePath();
  return s;
}

/**
 * Clean, machined beveled rectangular block (zero blunt 90-degree edges).
 */
function createBeveledBoxGeometry(
  w: number,
  h: number,
  d: number,
  bevel = 0.012,
  bevelSegments = 2
): THREE.ExtrudeGeometry {
  const b = Math.min(bevel, w * 0.22, h * 0.22, d * 0.22);
  const coreW = Math.max(0.004, w - b * 2);
  const coreH = Math.max(0.004, h - b * 2);
  const coreD = Math.max(0.004, d - b * 2);

  const shape = createChamferedRectShape(coreW, coreH, b * 0.75);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: coreD,
    bevelEnabled: true,
    bevelSegments,
    steps: 1,
    bevelSize: b,
    bevelThickness: b,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

function prepGeo<T extends THREE.BufferGeometry>(
  g: T,
  track: (geo: THREE.BufferGeometry) => THREE.BufferGeometry
): T {
  track(g);
  if (!g.attributes.normal) {
    g.computeVertexNormals();
  }
  if (g.index && g.attributes.position && g.attributes.normal && g.attributes.uv) {
    g.computeTangents();
  }
  return g;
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
  const flangeGeo = prepGeo(
    new THREE.ExtrudeGeometry(flangeShape, {
      depth: 0.11,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.018,
      bevelThickness: 0.018,
    }),
    trackGeo
  );
  const flange = new THREE.Mesh(flangeGeo, mats.brushedTitanium);
  flange.position.z = -0.055;
  collar.add(flange);

  // Inner beveled mating lip
  const lipShape = createRingShape(16, 0.43, 0.385, 0);
  const lipGeo = prepGeo(
    new THREE.ExtrudeGeometry(lipShape, {
      depth: 0.04,
      bevelEnabled: true,
      bevelSegments: 2,
      bevelSize: 0.008,
      bevelThickness: 0.008,
    }),
    trackGeo
  );
  const lip = new THREE.Mesh(lipGeo, mats.darkTitanium);
  lip.position.z = 0.045;
  collar.add(lip);

  // Quilted gold Kapton + silver MLI thermal collar rings
  const kaptonTrimGeo = prepGeo(new THREE.TorusGeometry(0.495, 0.032, 12, 28), trackGeo);
  const kaptonTrim = new THREE.Mesh(kaptonTrimGeo, mats.goldKapton);
  kaptonTrim.position.z = -0.058;
  collar.add(kaptonTrim);

  const silverGasketGeo = prepGeo(new THREE.TorusGeometry(0.445, 0.018, 10, 28), trackGeo);
  const silverGasket = new THREE.Mesh(silverGasketGeo, mats.silverFoil);
  silverGasket.position.z = 0.035;
  collar.add(silverGasket);

  const innerRingGeo = prepGeo(
    new THREE.CylinderGeometry(0.405, 0.405, 0.14, 24, 1, true),
    trackGeo
  );
  const innerRing = new THREE.Mesh(innerRingGeo, mats.darkTitanium);
  innerRing.rotation.x = Math.PI / 2;
  collar.add(innerRing);

  const bolts = createBoltRing(16, 0.49, boltGeo, mats.fastenerSteel);
  bolts.position.z = 0.072;
  collar.add(bolts);

  return collar;
}

function buildSolarWing(
  sideSign: 1 | -1,
  mats: StationMaterials,
  trackGeo: (g: THREE.BufferGeometry) => THREE.BufferGeometry
): THREE.Group {
  const wing = new THREE.Group();

  // Quilted gold Kapton + silver MLI stepped gimbal root housing
  const gimbalProfile = [
    new THREE.Vector2(0.0, -0.13),
    new THREE.Vector2(0.135, -0.12),
    new THREE.Vector2(0.125, -0.02),
    new THREE.Vector2(0.108, 0.02),
    new THREE.Vector2(0.1, 0.12),
    new THREE.Vector2(0.0, 0.12),
  ];
  const gimbalGeo = prepGeo(new THREE.LatheGeometry(gimbalProfile, 20), trackGeo);
  const gimbal = new THREE.Mesh(gimbalGeo, mats.goldKapton);
  gimbal.rotation.z = -sideSign * (Math.PI / 2);
  gimbal.position.x = sideSign * 0.12;
  wing.add(gimbal);

  const gimbalCollarGeo = prepGeo(new THREE.TorusGeometry(0.105, 0.022, 10, 20), trackGeo);
  const gimbalCollar = new THREE.Mesh(gimbalCollarGeo, mats.silverFoil);
  gimbalCollar.rotation.y = Math.PI / 2;
  gimbalCollar.position.x = sideSign * 0.22;
  wing.add(gimbalCollar);

  // Carbon structural boom (clear of z = ±0.0525 inner panel edges)
  const boomLength = 2.65;
  const boomGeo = prepGeo(new THREE.CylinderGeometry(0.03, 0.03, boomLength, 14), trackGeo);
  const boom = new THREE.Mesh(boomGeo, mats.carbonComposite);
  boom.rotation.z = Math.PI / 2;
  boom.position.x = sideSign * (0.24 + boomLength * 0.5);
  wing.add(boom);

  // 4x2 segmented bifacial photovoltaic panels with beveled frames & non-overlapping layers
  const frameGeo = prepGeo(createBeveledBoxGeometry(0.585, 0.012, 0.735, 0.003, 1), trackGeo);
  const panelGeo = prepGeo(new THREE.BoxGeometry(0.55, 0.008, 0.7), trackGeo);
  const crossStrutGeo = prepGeo(createBeveledBoxGeometry(0.024, 0.024, 1.56, 0.004, 1), trackGeo);
  const hingeClampGeo = prepGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.048, 12), trackGeo);
  const clevisGeo = prepGeo(createBeveledBoxGeometry(0.038, 0.02, 0.044, 0.003, 1), trackGeo);

  for (let seg = 0; seg < 4; seg++) {
    const px = sideSign * (0.58 + seg * 0.62);

    // Hinge spreader struts strictly in the gaps between panel segments
    const hingeX = sideSign * (0.27 + seg * 0.62);
    const strut = new THREE.Mesh(crossStrutGeo, mats.darkTitanium);
    strut.position.set(hingeX, 0, 0);
    wing.add(strut);

    const clamp = new THREE.Mesh(hingeClampGeo, mats.fastenerSteel);
    clamp.rotation.z = Math.PI / 2;
    clamp.position.set(hingeX, 0, 0);
    wing.add(clamp);

    for (const zSign of [-1, 1] as const) {
      const pz = zSign * 0.42;
      const frame = new THREE.Mesh(frameGeo, mats.darkTitanium);
      frame.position.set(px, 0, pz);
      wing.add(frame);

      // Corner clevis bracket connecting frame to spreader bar
      const clevis = new THREE.Mesh(clevisGeo, mats.brushedTitanium);
      clevis.position.set(hingeX, 0, zSign * 0.76);
      wing.add(clevis);

      // Top & bottom blankets cleanly separated around y=0 so faces never z-fight
      const cell = new THREE.Mesh(panelGeo, mats.solarCell);
      cell.position.set(px, 0.007, pz);
      wing.add(cell);

      const cellBottom = new THREE.Mesh(panelGeo, mats.solarCell);
      cellBottom.position.set(px, -0.007, pz);
      wing.add(cellBottom);
    }
  }

  // Beveled tip tension spreader + dual tip navigation sensor pods
  const tipGeo = prepGeo(createBeveledBoxGeometry(0.056, 0.034, 1.62, 0.007, 2), trackGeo);
  const tip = new THREE.Mesh(tipGeo, mats.brushedTitanium);
  tip.position.set(sideSign * 2.9, 0, 0);
  wing.add(tip);

  const tipCapGeo = prepGeo(new THREE.CylinderGeometry(0.022, 0.028, 0.06, 12), trackGeo);
  for (const zSign of [-1, 1] as const) {
    const tipCap = new THREE.Mesh(tipCapGeo, mats.silverFoil);
    tipCap.rotation.x = Math.PI / 2;
    tipCap.position.set(sideSign * 2.9, 0, zSign * 0.82);
    wing.add(tipCap);
  }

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

  const boltGeo = prepGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.028, 6), trackGeo);
  const colliderMat = new THREE.MeshBasicMaterial({ visible: false });
  localMaterials.push(colliderMat);

  const builtModules: BuiltModule[] = [];
  const colliders: THREE.Mesh[] = [];
  const byId = {} as Record<ModuleId, BuiltModule>;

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

    // Lathe machined titanium 6-port central pressure node with stepped chamfer rings
    const corePoints = [
      new THREE.Vector2(0.0, -0.86),
      new THREE.Vector2(0.46, -0.86),
      new THREE.Vector2(0.52, -0.82),
      new THREE.Vector2(0.68, -0.7),
      new THREE.Vector2(0.84, -0.45),
      new THREE.Vector2(0.88, -0.14),
      new THREE.Vector2(0.9, 0.0),
      new THREE.Vector2(0.88, 0.14),
      new THREE.Vector2(0.84, 0.45),
      new THREE.Vector2(0.68, 0.7),
      new THREE.Vector2(0.48, 0.82),
      new THREE.Vector2(0.44, 0.85),
      new THREE.Vector2(0.0, 0.85),
    ];
    const coreGeo = prepGeo(new THREE.LatheGeometry(corePoints, 28), trackGeo);
    const coreBody = new THREE.Mesh(coreGeo, materials.brushedTitanium);
    group.add(coreBody);

    // Octagonal carbon center structural rib
    const octShape = createRingShape(8, 1.0, 0.82, Math.PI / 8);
    const octGeo = prepGeo(
      new THREE.ExtrudeGeometry(octShape, {
        depth: 0.26,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.022,
        bevelThickness: 0.022,
      }),
      trackGeo
    );
    const octRib = new THREE.Mesh(octGeo, materials.carbonComposite);
    octRib.rotation.x = Math.PI / 2;
    octRib.position.y = 0.13;
    group.add(octRib);

    // Quilted silver MLI belly ring collar proudly wrapping lower taper
    const coreWrapGeo = prepGeo(new THREE.TorusGeometry(0.755, 0.045, 12, 28), trackGeo);
    const coreWrap = new THREE.Mesh(coreWrapGeo, materials.silverFoil);
    coreWrap.rotation.x = Math.PI / 2;
    coreWrap.position.y = -0.6;
    group.add(coreWrap);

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

    // Stepped chamfered ventral dark ceramic keel + 4 beveled heat-tinted titanium fins
    const keelProfile = [
      new THREE.Vector2(0.0, -0.12),
      new THREE.Vector2(0.36, -0.12),
      new THREE.Vector2(0.42, -0.08),
      new THREE.Vector2(0.58, 0.06),
      new THREE.Vector2(0.62, 0.12),
      new THREE.Vector2(0.0, 0.12),
    ];
    const keelGeo = prepGeo(new THREE.LatheGeometry(keelProfile, 16), trackGeo);
    const keel = new THREE.Mesh(keelGeo, materials.darkCeramicTiles);
    keel.position.y = -0.94;
    group.add(keel);

    const keelFinGeo = prepGeo(createBeveledBoxGeometry(0.035, 0.1, 0.24, 0.006, 2), trackGeo);
    for (let f = 0; f < 4; f++) {
      const a = (f / 4) * Math.PI * 2;
      const fin = new THREE.Mesh(keelFinGeo, materials.darkTitanium);
      fin.position.set(Math.cos(a) * 0.48, -0.95, Math.sin(a) * 0.48);
      fin.rotation.y = -a + Math.PI / 2;
      group.add(fin);
    }

    // 4 diagonal LatheGeometry oxygen/water recovery tanks + quilted silver & gold MLI + beveled brackets
    const tankProfile = [
      new THREE.Vector2(0.0, -0.34),
      new THREE.Vector2(0.13, -0.32),
      new THREE.Vector2(0.175, -0.24),
      new THREE.Vector2(0.18, 0.22),
      new THREE.Vector2(0.13, 0.32),
      new THREE.Vector2(0.0, 0.34),
    ];
    const tankGeo = prepGeo(new THREE.LatheGeometry(tankProfile, 20), trackGeo);
    const bandGeo = prepGeo(new THREE.TorusGeometry(0.188, 0.017, 10, 22), trackGeo);
    const silverSleeveGeo = prepGeo(new THREE.CylinderGeometry(0.194, 0.194, 0.18, 20), trackGeo);
    const fiberGeo = prepGeo(createBeveledBoxGeometry(0.026, 0.36, 0.026, 0.005, 1), trackGeo);
    const valveCapGeo = prepGeo(new THREE.CylinderGeometry(0.045, 0.06, 0.06, 12), trackGeo);
    const conduitCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.28, 0.16),
      new THREE.Vector3(0.12, -0.1, 0.21),
      new THREE.Vector3(0.12, 0.14, 0.21),
      new THREE.Vector3(0, 0.28, 0.16),
    ]);
    const conduitGeo = prepGeo(new THREE.TubeGeometry(conduitCurve, 16, 0.016, 8, false), trackGeo);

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

      const silverSleeve = new THREE.Mesh(silverSleeveGeo, materials.silverFoil);
      tankGroup.add(silverSleeve);

      const bandTop = new THREE.Mesh(bandGeo, materials.goldKapton);
      bandTop.rotation.x = Math.PI / 2;
      bandTop.position.y = 0.17;
      tankGroup.add(bandTop);

      const bandBot = new THREE.Mesh(bandGeo, materials.goldKapton);
      bandBot.rotation.x = Math.PI / 2;
      bandBot.position.y = -0.17;
      tankGroup.add(bandBot);

      const valveCap = new THREE.Mesh(valveCapGeo, materials.darkTitanium);
      valveCap.position.y = 0.35;
      tankGroup.add(valveCap);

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

    // Chalky porous ceramic-shielded LatheGeometry hull oriented along -X
    const hullProfile = [
      new THREE.Vector2(0.0, -0.98),
      new THREE.Vector2(0.4, -0.95),
      new THREE.Vector2(0.62, -0.78),
      new THREE.Vector2(0.64, 0.72),
      new THREE.Vector2(0.46, 0.92),
      new THREE.Vector2(0.0, 0.92),
    ];
    const hullGeo = prepGeo(new THREE.LatheGeometry(hullProfile, 28), trackGeo);
    const hull = new THREE.Mesh(hullGeo, materials.ceramicShield);
    hull.rotation.z = -Math.PI / 2;
    group.add(hull);

    // Quilted silver MLI thermal collar cleanly proud around cylindrical hull section
    const aftWrapGeo = prepGeo(new THREE.CylinderGeometry(0.668, 0.668, 0.16, 28), trackGeo);
    const aftWrap = new THREE.Mesh(aftWrapGeo, materials.silverFoil);
    aftWrap.rotation.z = -Math.PI / 2;
    aftWrap.position.x = -0.64;
    group.add(aftWrap);

    const collar = buildPortCollar(materials, boltGeo, trackGeo);
    collar.position.set(0.92, 0, 0);
    collar.rotation.y = Math.PI / 2;
    group.add(collar);

    // 3 carbon Whipple ribs (clear of aftWrap [-0.72, -0.56])
    const ribGeo = prepGeo(new THREE.TorusGeometry(0.655, 0.032, 12, 28), trackGeo);
    [-0.44, 0.0, 0.46].forEach((rx) => {
      const rib = new THREE.Mesh(ribGeo, materials.carbonComposite);
      rib.rotation.y = Math.PI / 2;
      rib.position.x = rx;
      group.add(rib);
    });

    // Multi-part beveled dorsal science payload bay (strictly non-overlapping Y layers)
    const rackGeo = prepGeo(createBeveledBoxGeometry(1.16, 0.14, 0.56, 0.02, 2), trackGeo);
    const rack = new THREE.Mesh(rackGeo, materials.darkTitanium);
    rack.position.set(-0.08, 0.63, 0);
    group.add(rack);

    // Left quilted gold Kapton thermal enclosure sitting cleanly on rack top (y=0.70)
    const bayGoldGeo = prepGeo(createBeveledBoxGeometry(0.36, 0.115, 0.48, 0.016, 2), trackGeo);
    const bayGold = new THREE.Mesh(bayGoldGeo, materials.goldKapton);
    bayGold.position.set(-0.42, 0.752, 0);
    group.add(bayGold);

    // Right quilted silver MLI thermal bay sitting cleanly on rack top with 0.12m gap from gold bay
    const bayBlanketGeo = prepGeo(createBeveledBoxGeometry(0.56, 0.13, 0.5, 0.018, 2), trackGeo);
    const bayBlanket = new THREE.Mesh(bayBlanketGeo, materials.silverFoil);
    bayBlanket.position.set(0.16, 0.76, 0);
    group.add(bayBlanket);

    // Machined titanium riser stanchions supporting the upper heat-tinted radiator bridge
    const stanchionGeo = prepGeo(createBeveledBoxGeometry(0.045, 0.15, 0.34, 0.006, 1), trackGeo);
    for (const sx of [-0.18, 0.47]) {
      const stanchion = new THREE.Mesh(stanchionGeo, materials.darkTitanium);
      stanchion.position.set(sx, 0.77, 0);
      group.add(stanchion);
    }

    const bayTrimGeo = prepGeo(createBeveledBoxGeometry(0.98, 0.032, 0.32, 0.008, 2), trackGeo);
    const bayTrim = new THREE.Mesh(bayTrimGeo, materials.brushedTitanium);
    bayTrim.position.set(-0.08, 0.858, 0);
    group.add(bayTrim);

    // Recessed optical spectrometer lens + open beveled housing + gold thermal bezel
    const bezelGeo = prepGeo(new THREE.CylinderGeometry(0.215, 0.245, 0.14, 24, 1, true), trackGeo);
    const bezel = new THREE.Mesh(bezelGeo, materials.darkTitanium);
    bezel.rotation.x = Math.PI / 2;
    bezel.position.set(-0.22, 0.06, 0.62);
    group.add(bezel);

    const specBackGeo = prepGeo(new THREE.CylinderGeometry(0.21, 0.21, 0.04, 20), trackGeo);
    const specBack = new THREE.Mesh(specBackGeo, materials.darkCeramicTiles);
    specBack.rotation.x = Math.PI / 2;
    specBack.position.set(-0.22, 0.06, 0.56);
    group.add(specBack);

    const goldRingGeo = prepGeo(new THREE.TorusGeometry(0.215, 0.016, 10, 24), trackGeo);
    const goldRing = new THREE.Mesh(goldRingGeo, materials.goldKapton);
    goldRing.position.set(-0.22, 0.06, 0.69);
    group.add(goldRing);

    const lensGeo = prepGeo(
      new THREE.SphereGeometry(0.185, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.45),
      trackGeo
    );
    const lens = new THREE.Mesh(lensGeo, materials.tintedGlass);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(-0.22, 0.06, 0.625);
    lens.renderOrder = 2;
    group.add(lens);

    const specCoreGeo = prepGeo(new THREE.CylinderGeometry(0.115, 0.115, 0.04, 16), trackGeo);
    const specCore = new THREE.Mesh(specCoreGeo, materials.cyanFiber);
    specCore.rotation.x = Math.PI / 2;
    specCore.position.set(-0.22, 0.06, 0.605);
    group.add(specCore);

    // Cryogenic TubeGeometry loop + mounting clamps
    const cryoCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.62, -0.35, 0.56),
      new THREE.Vector3(-0.32, -0.58, 0.52),
      new THREE.Vector3(0.28, -0.58, 0.52),
      new THREE.Vector3(0.56, -0.35, 0.56),
    ]);
    const cryoGeo = prepGeo(new THREE.TubeGeometry(cryoCurve, 24, 0.028, 10, false), trackGeo);
    const cryo = new THREE.Mesh(cryoGeo, materials.coolantConduit);
    group.add(cryo);

    // Port deployable 4x2 segmented solar wing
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

    // Heat-tinted titanium hull along +X
    const hullProfile = [
      new THREE.Vector2(0.0, -0.92),
      new THREE.Vector2(0.46, -0.92),
      new THREE.Vector2(0.64, -0.72),
      new THREE.Vector2(0.64, 0.74),
      new THREE.Vector2(0.44, 0.94),
      new THREE.Vector2(0.0, 0.96),
    ];
    const hullGeo = prepGeo(new THREE.LatheGeometry(hullProfile, 28), trackGeo);
    const hull = new THREE.Mesh(hullGeo, materials.brushedTitanium);
    hull.rotation.z = -Math.PI / 2;
    group.add(hull);

    // Berthing collar at -X end
    const collar = buildPortCollar(materials, boltGeo, trackGeo);
    collar.position.set(-0.92, 0, 0);
    collar.rotation.y = -Math.PI / 2;
    group.add(collar);

    // Quilted gold Kapton vibration-isolation damper + silver MLI thermal collar
    const damperGeo = prepGeo(new THREE.CylinderGeometry(0.675, 0.675, 0.24, 24), trackGeo);
    const damper = new THREE.Mesh(damperGeo, materials.goldKapton);
    damper.rotation.z = Math.PI / 2;
    damper.position.x = -0.35;
    group.add(damper);

    const silverCollarGeo = prepGeo(new THREE.CylinderGeometry(0.672, 0.672, 0.16, 28), trackGeo);
    const silverCollar = new THREE.Mesh(silverCollarGeo, materials.silverFoil);
    silverCollar.rotation.z = Math.PI / 2;
    silverCollar.position.x = 0.62;
    group.add(silverCollar);

    // Carbon flywheel exoskeleton rings + machined steel brackets
    const exoGeo = prepGeo(new THREE.TorusGeometry(0.71, 0.042, 12, 28), trackGeo);
    [0.05, 0.45].forEach((ex) => {
      const exo = new THREE.Mesh(exoGeo, materials.carbonComposite);
      exo.rotation.y = Math.PI / 2;
      exo.position.x = ex;
      group.add(exo);
    });

    // Amber flywheel telemetry stripe
    const stripeGeo = prepGeo(new THREE.TorusGeometry(0.66, 0.015, 8, 24), trackGeo);
    const stripe = new THREE.Mesh(stripeGeo, materials.amberIndicator);
    stripe.rotation.y = Math.PI / 2;
    stripe.position.x = 0.25;
    group.add(stripe);

    // 4-louver chalky white beveled thermal radiator fin array + coolant pipes
    const radiatorGroup = new THREE.Group();
    const radBaseY = 0.78;
    radiatorGroup.position.set(0.1, radBaseY, 0);

    const radSpineGeo = prepGeo(createBeveledBoxGeometry(1.16, 0.08, 0.16, 0.012, 2), trackGeo);
    const radSpine = new THREE.Mesh(radSpineGeo, materials.darkTitanium);
    radiatorGroup.add(radSpine);

    const headerPipeGeo = prepGeo(new THREE.CylinderGeometry(0.018, 0.018, 1.12, 10), trackGeo);
    for (const hz of [-0.09, 0.09]) {
      const pipe = new THREE.Mesh(headerPipeGeo, materials.coolantConduit);
      pipe.rotation.z = Math.PI / 2;
      pipe.position.set(0, 0.045, hz);
      radiatorGroup.add(pipe);
    }

    const louverGeo = prepGeo(createBeveledBoxGeometry(0.24, 0.024, 0.92, 0.005, 2), trackGeo);
    for (let i = 0; i < 4; i++) {
      const louver = new THREE.Mesh(louverGeo, materials.radiatorWhite);
      louver.position.set(-0.42 + i * 0.28, 0.12, 0);
      louver.rotation.z = 0.18;
      radiatorGroup.add(louver);
    }
    group.add(radiatorGroup);

    // Starboard 4x2 segmented solar wing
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

    // Elongated chalky porous ceramic hull along -Z
    const hullProfile = [
      new THREE.Vector2(0.0, -1.16),
      new THREE.Vector2(0.45, -1.14),
      new THREE.Vector2(0.68, -0.88),
      new THREE.Vector2(0.68, 0.88),
      new THREE.Vector2(0.48, 1.08),
      new THREE.Vector2(0.0, 1.08),
    ];
    const hullGeo = prepGeo(new THREE.LatheGeometry(hullProfile, 28), trackGeo);
    const hull = new THREE.Mesh(hullGeo, materials.ceramicShield);
    hull.rotation.x = Math.PI / 2;
    group.add(hull);

    // Forward berthing collar (+Z facing core) + quilted silver MLI transition blanket
    const collar = buildPortCollar(materials, boltGeo, trackGeo);
    collar.position.set(0, 0, 1.08);
    group.add(collar);

    const fwdSilverGeo = prepGeo(new THREE.CylinderGeometry(0.708, 0.708, 0.18, 28), trackGeo);
    const fwdSilver = new THREE.Mesh(fwdSilverGeo, materials.silverFoil);
    fwdSilver.rotation.x = Math.PI / 2;
    fwdSilver.position.set(0, 0, 0.76);
    group.add(fwdSilver);

    // Beveled dark ceramic belly shield + twin titanium Whipple bumper rails
    const bellyGeo = prepGeo(createBeveledBoxGeometry(0.84, 0.2, 1.68, 0.025, 2), trackGeo);
    const belly = new THREE.Mesh(bellyGeo, materials.darkCeramicTiles);
    belly.position.set(0, -0.63, -0.05);
    group.add(belly);

    const railGeo = prepGeo(createBeveledBoxGeometry(0.06, 0.07, 1.56, 0.01, 2), trackGeo);
    for (const rx of [-0.42, 0.42]) {
      const rail = new THREE.Mesh(railGeo, materials.darkTitanium);
      rail.position.set(rx, -0.58, -0.05);
      group.add(rail);
    }

    // Port & starboard beveled sleep pod blisters with recessed beveled window bezels
    const podShape = createPolygonShape(6, 0.34, Math.PI / 6);
    const podGeo = prepGeo(
      new THREE.ExtrudeGeometry(podShape, {
        depth: 1.12,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.045,
        bevelThickness: 0.045,
      }),
      trackGeo
    );
    const bezelWinGeo = prepGeo(createBeveledBoxGeometry(0.048, 0.12, 0.8, 0.01, 2), trackGeo);
    const slitGeo = prepGeo(createBeveledBoxGeometry(0.028, 0.062, 0.7, 0.005, 1), trackGeo);

    const buildPod = (side: 1 | -1) => {
      const pod = new THREE.Group();
      const baseX = side * 0.62;
      pod.position.set(baseX, 0.04, -0.08);

      const shell = new THREE.Mesh(podGeo, materials.brushedTitanium);
      shell.position.z = -0.56;
      pod.add(shell);

      const bezel = new THREE.Mesh(bezelWinGeo, materials.darkTitanium);
      bezel.position.set(side * 0.31, 0.05, 0);
      pod.add(bezel);

      const slit = new THREE.Mesh(slitGeo, materials.amberIndicator);
      slit.position.set(side * 0.33, 0.05, 0);
      pod.add(slit);

      group.add(pod);
      return { pod, baseX, side };
    };
    const portPod = buildPod(-1);
    const stbdPod = buildPod(1);

    // Aft quilted gold Kapton thruster shroud
    const shroudProfile = [
      new THREE.Vector2(0.0, -0.18),
      new THREE.Vector2(0.45, -0.18),
      new THREE.Vector2(0.56, 0.0),
      new THREE.Vector2(0.58, 0.17),
      new THREE.Vector2(0.0, 0.17),
    ];
    const shroudGeo = prepGeo(new THREE.LatheGeometry(shroudProfile, 24), trackGeo);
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

    // Heat-tinted dark titanium base ring + quilted silver MLI collar
    const baseGeo = prepGeo(new THREE.CylinderGeometry(0.58, 0.64, 0.24, 16), trackGeo);
    const base = new THREE.Mesh(baseGeo, materials.darkTitanium);
    base.position.y = -0.26;
    group.add(base);

    const baseSilverGeo = prepGeo(new THREE.TorusGeometry(0.605, 0.025, 10, 24), trackGeo);
    const baseSilver = new THREE.Mesh(baseSilverGeo, materials.silverFoil);
    baseSilver.rotation.x = Math.PI / 2;
    baseSilver.position.y = -0.16;
    group.add(baseSilver);

    const collar = buildPortCollar(materials, boltGeo, trackGeo);
    collar.position.set(0, -0.38, 0);
    collar.rotation.x = Math.PI / 2;
    group.add(collar);

    // Internal carbon flight deck console + glowing cyan HUD arc
    const consoleGeo = prepGeo(new THREE.CylinderGeometry(0.34, 0.42, 0.14, 12), trackGeo);
    const consoleMesh = new THREE.Mesh(consoleGeo, materials.carbonComposite);
    consoleMesh.position.y = -0.08;
    group.add(consoleMesh);

    const hudArcGeo = prepGeo(
      new THREE.TorusGeometry(0.28, 0.014, 8, 24, Math.PI * 1.35),
      trackGeo
    );
    const hudArc = new THREE.Mesh(hudArcGeo, materials.cyanFiber);
    hudArc.rotation.x = Math.PI / 2;
    hudArc.rotation.z = Math.PI * 0.8;
    hudArc.position.y = 0.04;
    group.add(hudArc);

    // 7-faceted tintedGlass cupola dome + beveled titanium mullions + crown ring + Kapton skirt
    const domeGroup = new THREE.Group();
    const domeBaseY = 0.02;
    domeGroup.position.y = domeBaseY;

    const skirtGeo = prepGeo(new THREE.CylinderGeometry(0.54, 0.585, 0.11, 16), trackGeo);
    const skirt = new THREE.Mesh(skirtGeo, materials.goldKapton);
    skirt.position.y = -0.1;
    domeGroup.add(skirt);

    const glassDomeGeo = prepGeo(new THREE.CylinderGeometry(0.32, 0.52, 0.38, 7), trackGeo);
    const glassDome = new THREE.Mesh(glassDomeGeo, materials.tintedGlass);
    glassDome.position.y = 0.14;
    glassDome.renderOrder = 3;
    domeGroup.add(glassDome);

    const topWindowGeo = prepGeo(new THREE.CylinderGeometry(0.29, 0.29, 0.03, 7), trackGeo);
    const topWindow = new THREE.Mesh(topWindowGeo, materials.tintedGlass);
    topWindow.position.y = 0.34;
    topWindow.renderOrder = 3;
    domeGroup.add(topWindow);

    // 7 chamfered/beveled brushed titanium mullions
    const mullionGeo = prepGeo(createBeveledBoxGeometry(0.044, 0.44, 0.056, 0.008, 2), trackGeo);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + Math.PI / 7;
      const m = new THREE.Mesh(mullionGeo, materials.brushedTitanium);
      m.position.set(Math.cos(a) * 0.42, 0.14, Math.sin(a) * 0.42);
      m.rotation.y = -a;
      m.rotation.z = 0.48;
      domeGroup.add(m);
    }

    const crownRingShape = createRingShape(7, 0.34, 0.25);
    const crownGeo = prepGeo(
      new THREE.ExtrudeGeometry(crownRingShape, {
        depth: 0.06,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.012,
        bevelThickness: 0.012,
      }),
      trackGeo
    );
    const crown = new THREE.Mesh(crownGeo, materials.brushedTitanium);
    crown.rotation.x = Math.PI / 2;
    crown.position.y = 0.37;
    domeGroup.add(crown);

    group.add(domeGroup);

    // Aft quilted gold-dish comms mast + feed horn + gimbal knuckle
    const mastGeo = prepGeo(new THREE.CylinderGeometry(0.025, 0.032, 0.44, 12), trackGeo);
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
    const dishGeo = prepGeo(new THREE.LatheGeometry(dishProfile, 20), trackGeo);
    const dish = new THREE.Mesh(dishGeo, materials.goldKapton);
    dish.position.set(0, 0.56, -0.58);
    dish.rotation.x = 0.85;
    group.add(dish);

    const feedHornGeo = prepGeo(new THREE.CylinderGeometry(0.012, 0.024, 0.12, 10), trackGeo);
    const feedHorn = new THREE.Mesh(feedHornGeo, materials.silverFoil);
    feedHorn.position.set(0, 0.62, -0.51);
    feedHorn.rotation.x = 0.85;
    group.add(feedHorn);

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

    // Stepped heat-tinted titanium airlock at +Z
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
    const airlockGeo = prepGeo(new THREE.LatheGeometry(airlockProfile, 28), trackGeo);
    const airlockHull = new THREE.Mesh(airlockGeo, materials.brushedTitanium);
    airlockHull.rotation.x = Math.PI / 2;
    group.add(airlockHull);

    // Quilted silver MLI thermal wrap cleanly proud on forward neck
    const neckWrapGeo = prepGeo(new THREE.CylinderGeometry(0.588, 0.588, 0.34, 28), trackGeo);
    const neckWrap = new THREE.Mesh(neckWrapGeo, materials.silverFoil);
    neckWrap.rotation.x = Math.PI / 2;
    neckWrap.position.set(0, 0, 0.32);
    group.add(neckWrap);

    // Aft berthing collar connecting to core
    const aftCollar = buildPortCollar(materials, boltGeo, trackGeo);
    aftCollar.position.set(0, 0, -0.96);
    aftCollar.rotation.y = Math.PI;
    group.add(aftCollar);

    // Beveled chamfered dorsal dark ceramic EVA hatch + recessed titanium coaming + locking wheel
    const hatchCoamingGeo = prepGeo(createBeveledBoxGeometry(0.58, 0.1, 0.62, 0.018, 2), trackGeo);
    const hatchCoaming = new THREE.Mesh(hatchCoamingGeo, materials.darkTitanium);
    hatchCoaming.position.set(0, 0.59, -0.35);
    group.add(hatchCoaming);

    const hatchFrameGeo = prepGeo(createBeveledBoxGeometry(0.48, 0.08, 0.52, 0.016, 2), trackGeo);
    const hatchFrame = new THREE.Mesh(hatchFrameGeo, materials.darkCeramicTiles);
    hatchFrame.position.set(0, 0.64, -0.35);
    group.add(hatchFrame);

    const wheelGeo = prepGeo(new THREE.TorusGeometry(0.075, 0.012, 8, 16), trackGeo);
    const wheel = new THREE.Mesh(wheelGeo, materials.fastenerSteel);
    wheel.rotation.x = Math.PI / 2;
    wheel.position.set(0, 0.69, -0.42);
    group.add(wheel);

    const handleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.16, 0.68, -0.2),
      new THREE.Vector3(-0.16, 0.78, -0.2),
      new THREE.Vector3(0.16, 0.78, -0.2),
      new THREE.Vector3(0.16, 0.68, -0.2),
    ]);
    const handleGeo = prepGeo(new THREE.TubeGeometry(handleCurve, 12, 0.018, 8, false), trackGeo);
    const handle = new THREE.Mesh(handleGeo, materials.goldKapton);
    group.add(handle);

    // Forward active berthing collar with 4 beveled gold Kapton petals + alignment pins + amber beacons
    const berthingGroup = new THREE.Group();
    const berthBaseZ = 0.78;
    berthingGroup.position.set(0, 0, berthBaseZ);

    const fwdCollar = buildPortCollar(materials, boltGeo, trackGeo);
    berthingGroup.add(fwdCollar);

    const petalGeo = prepGeo(createBeveledBoxGeometry(0.22, 0.04, 0.28, 0.008, 2), trackGeo);
    const pinGeo = prepGeo(new THREE.CylinderGeometry(0.01, 0.015, 0.09, 8), trackGeo);
    const beaconGeo = prepGeo(new THREE.SphereGeometry(0.032, 10, 10), trackGeo);

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const petalHolder = new THREE.Group();
      petalHolder.rotation.z = a;

      const petal = new THREE.Mesh(petalGeo, materials.goldKapton);
      petal.position.set(0, 0.45, 0.16);
      petal.rotation.x = -0.45;
      petalHolder.add(petal);

      const pin = new THREE.Mesh(pinGeo, materials.fastenerSteel);
      pin.position.set(0, 0.42, 0.26);
      pin.rotation.x = Math.PI / 2 - 0.45;
      petalHolder.add(pin);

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
