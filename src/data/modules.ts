export type ModuleId =
  | 'life-support'
  | 'research-science'
  | 'exercise-gym'
  | 'crew-habitation'
  | 'observation-cupola'
  | 'docking-airlock';

export interface StationModuleSpec {
  index: string;
  id: ModuleId;
  title: string;
  description: string;
  assembledPos: [number, number, number];
  scatterOffset: [number, number, number];
  scatterRot: [number, number, number];
  assemblyWindow: [number, number];
  accent: string;
  portWorld: [number, number, number];
  portNormal: [number, number, number];
  hasPortGuide: boolean;
}

export const STATION_MODULES: StationModuleSpec[] = [
  {
    index: '01',
    id: 'life-support',
    title: 'Life Support & Environmental Core',
    description: 'Closed-loop air revitalization and water recovery spine.',
    assembledPos: [0, 0, 0],
    scatterOffset: [0, -0.45, 0],
    scatterRot: [0, 0, 0],
    assemblyWindow: [0.0, 0.34],
    accent: '#93C5FD',
    portWorld: [0, 0, 0],
    portNormal: [0, 1, 0],
    hasPortGuide: false,
  },
  {
    index: '02',
    id: 'research-science',
    title: 'Research & Science Module',
    description: 'Microgravity laboratory racks and instrumentation bay.',
    assembledPos: [-1.88, 0, 0],
    scatterOffset: [-2.25, 0.42, 0.28],
    scatterRot: [0.04, 0.08, 0.04],
    assemblyWindow: [0.22, 0.58],
    accent: '#7DD3FC',
    portWorld: [-0.88, 0, 0],
    portNormal: [-1, 0, 0],
    hasPortGuide: true,
  },
  {
    index: '03',
    id: 'exercise-gym',
    title: 'Exercise & Gym Bay',
    description: 'Microgravity resistance training and cardiovascular conditioning module.',
    assembledPos: [1.88, 0, 0],
    scatterOffset: [2.25, -0.32, -0.28],
    scatterRot: [-0.04, -0.07, -0.04],
    assemblyWindow: [0.28, 0.64],
    accent: '#FBBF24',
    portWorld: [0.88, 0, 0],
    portNormal: [1, 0, 0],
    hasPortGuide: true,
  },
  {
    index: '04',
    id: 'crew-habitation',
    title: 'Crew Habitation Quarters',
    description: 'Acoustic-isolated sleep pods and circadian lighting bay.',
    assembledPos: [0, 0, -2.02],
    scatterOffset: [0.18, 0.36, -2.25],
    scatterRot: [0.05, 0.04, -0.03],
    assemblyWindow: [0.44, 0.8],
    accent: '#E2E8F0',
    portWorld: [0, 0, -0.88],
    portNormal: [0, 0, -1],
    hasPortGuide: true,
  },
  {
    index: '05',
    id: 'observation-cupola',
    title: 'Observation & Command Cupola',
    description: 'Panoramic Earth-facing viewport and station flight deck.',
    assembledPos: [0, 1.24, 0],
    scatterOffset: [0, 1.92, 0.22],
    scatterRot: [0.05, -0.05, 0.03],
    assemblyWindow: [0.54, 0.88],
    accent: '#BAE6FD',
    portWorld: [0, 0.82, 0],
    portNormal: [0, 1, 0],
    hasPortGuide: true,
  },
  {
    index: '06',
    id: 'docking-airlock',
    title: 'Docking & Airlock Node',
    description: 'Pressurized spacecraft berthing collar and EVA hatch.',
    assembledPos: [0, 0, 1.92],
    scatterOffset: [-0.15, -0.22, 2.35],
    scatterRot: [-0.04, 0.06, 0.04],
    assemblyWindow: [0.66, 1.0],
    accent: '#F59E0B',
    portWorld: [0, 0, 0.88],
    portNormal: [0, 0, 1],
    hasPortGuide: true,
  },
];
