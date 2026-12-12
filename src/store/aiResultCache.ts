export interface SimulationAiAssessment {
  provider: 'groq' | 'gemini';
  model: string;
  survivalVerdict: string;
  physicalTimeline: string[];
  bestActionAdvice: string;
  longTermFix: string;
  generatedAt: string;
}

export interface LayoutActionGuide {
  mustFix: string[];
  optionalFixes: string[];
  keepAsIs: string[];
}

export interface AiCompareAnalysis {
  provider: 'groq' | 'gemini';
  model: string;
  winnerHeadline: string;
  winnerReason: string;
  left: LayoutActionGuide;
  right: LayoutActionGuide;
  generatedAt: string;
}

export interface AnalysisAiAssessment {
  provider: 'groq' | 'gemini';
  model: string;
  commercialGrade: 'Mission-Ready' | 'Conditional' | 'Needs Rework';
  executiveSummary: string;
  priorityFixes: { title: string; why: string; impact: string }[];
  keepAsIs: string[];
  commercialInsight: string;
  generatedAt: string;
}

const MAX_CACHE_ENTRIES = 60;

function setBounded<T>(cache: Map<string, T>, key: string, value: T): void {
  if (cache.has(key)) {
    cache.delete(key);
  }
  cache.set(key, value);
  if (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
}

const simulationAiCache = new Map<string, SimulationAiAssessment>();
const compareAiCache = new Map<string, AiCompareAnalysis>();
const analysisAiCache = new Map<string, AnalysisAiAssessment>();

export function getCachedSimulationAi(key: string): SimulationAiAssessment | null {
  return simulationAiCache.get(key) ?? null;
}

export function setCachedSimulationAi(key: string, val: SimulationAiAssessment): void {
  setBounded(simulationAiCache, key, val);
}

export function getCachedCompareAi(key: string): AiCompareAnalysis | null {
  return compareAiCache.get(key) ?? null;
}

export function setCachedCompareAi(key: string, val: AiCompareAnalysis): void {
  setBounded(compareAiCache, key, val);
}

export function getCachedAnalysisAi(key: string): AnalysisAiAssessment | null {
  return analysisAiCache.get(key) ?? null;
}

export function setCachedAnalysisAi(key: string, val: AnalysisAiAssessment): void {
  setBounded(analysisAiCache, key, val);
}
