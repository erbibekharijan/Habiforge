import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import type { Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface LayoutDigest {
  label: string;
  environment: string;
  crewSize: number;
  durationDays: number;
  overallScore: number;
  status: string;
  emergencyResilienceScore: number;
  normalOpsScore: number;
  totalUsableVolumeM3: number;
  nhvPerCrewM3: number;
  requiredNhvPerCrewM3: number;
  sleepAvailable: number;
  sleepRequired: number;
  workAvailable: number;
  workRequired: number;
  hygieneAvailable: number;
  hygieneRequired: number;
  medicalAvailable: number;
  exerciseAvailable: number;
  lifeSupportCrewSupported: number | null;
  modules: {
    id: string;
    name: string;
    shape: string;
    dimensionsM: string;
    zoneCount: number;
  }[];
  zones: {
    name: string;
    type: string;
    moduleId: string;
    floorAreaM2: number;
  }[];
  spofs: string[];
  topIssues: {
    severity: string;
    title: string;
    explanation: string;
  }[];
  blockedHatchesCount: number;
  overlappingZonesCount: number;
  outOfBoundsZonesCount: number;
}

interface LayoutActionGuide {
  mustFix: string[];
  optionalFixes: string[];
  keepAsIs: string[];
}

interface CompareAnalysisPayload {
  provider: 'groq' | 'gemini';
  model: string;
  winnerHeadline: string;
  winnerReason: string;
  left: LayoutActionGuide;
  right: LayoutActionGuide;
  generatedAt: string;
}

function buildComparePrompt(left: LayoutDigest, right: LayoutDigest): string {
  return `Compare Layout A vs Layout B for a non-expert in SIMPLE EVERYDAY ENGLISH.
RULES: Max 10–12 words per bullet. No jargon/acronyms (never write NHV, ECLSS, SPOF, egress, topology). Use beds, living space, air & water, exit door, backup. Specific to each layout.
Return ONLY valid JSON:
{"winnerHeadline":"1 short sentence (max 12 words)","winnerReason":"1 short sentence (max 15 words)","left":{"mustFix":["0-3 urgent fixes"],"optionalFixes":["1-2 minor skippable items"],"keepAsIs":["2-3 good features to keep"]},"right":{"mustFix":["0-3 urgent fixes"],"optionalFixes":["1-2 minor skippable items"],"keepAsIs":["2-3 good features to keep"]}}
A:${JSON.stringify(left)}
B:${JSON.stringify(right)}`;
}

function extractJsonObject(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  const stripped = trimmed
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(stripped) as Record<string, unknown>;
  } catch {
    const firstBrace = stripped.indexOf('{');
    const lastBrace = stripped.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return JSON.parse(stripped.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function normalizeStringList(val: unknown, fallback: string[], maxItems = 3): string[] {
  if (!Array.isArray(val)) return fallback;
  const cleaned = val
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim())
    .slice(0, maxItems);
  return cleaned;
}

function normalizeGuide(raw: unknown): LayoutActionGuide {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const mustFix = normalizeStringList(obj.mustFix, [], 3);
  const optionalFixes = normalizeStringList(obj.optionalFixes, [], 2);
  const keepAsIs = normalizeStringList(
    obj.keepAsIs,
    ['Core room layout is usable as-is.'],
    3
  );
  return {
    mustFix,
    optionalFixes,
    keepAsIs: keepAsIs.length > 0 ? keepAsIs : ['Core room layout is usable as-is.'],
  };
}

function normalizeAnalysis(
  parsed: Record<string, unknown>,
  provider: CompareAnalysisPayload['provider'],
  model: string
): CompareAnalysisPayload {
  return {
    provider,
    model,
    winnerHeadline:
      typeof parsed.winnerHeadline === 'string' && parsed.winnerHeadline.trim()
        ? parsed.winnerHeadline.trim()
        : 'Layout comparison ready.',
    winnerReason:
      typeof parsed.winnerReason === 'string' && parsed.winnerReason.trim()
        ? parsed.winnerReason.trim()
        : 'Picked by comparing safety, living space, and problem count.',
    left: normalizeGuide(parsed.left),
    right: normalizeGuide(parsed.right),
    generatedAt: new Date().toISOString(),
  };
}

const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';

function resolveGroqModel(): string {
  const configured = process.env.GROQ_MODEL?.trim();
  if (!configured || configured === 'llama-3.3-70b-versatile') {
    return DEFAULT_GROQ_MODEL;
  }
  return configured;
}

async function callGroqRaw(
  prompt: string,
  systemContent: string,
  temperature = 0.7,
  maxTokens = 450
): Promise<{ parsed: Record<string, unknown>; model: string }> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GROQ_API_KEY is not configured');
  }
  const model = resolveGroqModel();
  const isGptOss = model.includes('gpt-oss');

  const requestGroq = async (useJsonFormat: boolean) => {
    const payload: Record<string, unknown> = {
      model,
      temperature,
      max_tokens: isGptOss ? Math.max(maxTokens, 1024) : maxTokens,
      messages: [
        { role: 'system', content: systemContent },
        { role: 'user', content: prompt },
      ],
    };
    if (isGptOss) {
      payload.reasoning_effort = 'low';
    }
    if (useJsonFormat) {
      payload.response_format = { type: 'json_object' };
    }

    return fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      signal: AbortSignal.timeout(9000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
    });
  };

  let resp = await requestGroq(true);
  if (!resp.ok) {
    const errBody = await resp.text();
    if (resp.status === 400 && errBody.includes('json_validate_failed')) {
      resp = await requestGroq(false);
    } else {
      throw new Error(`Groq API error (${resp.status}): ${errBody.slice(0, 220)}`);
    }
  }

  if (!resp.ok) {
    const errBody = await resp.text();
    throw new Error(`Groq API error (${resp.status}): ${errBody.slice(0, 220)}`);
  }

  const data = (await resp.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = data.choices?.[0]?.message?.content ?? '';
  const parsed = extractJsonObject(content);
  if (!parsed) {
    throw new Error('Groq returned malformed JSON analysis');
  }
  return { parsed, model };
}

let cachedGeminiClient: GoogleGenAI | null = null;
let cachedGeminiKey = '';

function getGeminiClient(apiKey: string): GoogleGenAI {
  if (!cachedGeminiClient || cachedGeminiKey !== apiKey) {
    cachedGeminiClient = new GoogleGenAI({ apiKey });
    cachedGeminiKey = apiKey;
  }
  return cachedGeminiClient;
}

async function callGeminiRaw(
  prompt: string,
  temperature = 0.7,
  maxOutputTokens = 450
): Promise<{ parsed: Record<string, unknown>; model: string }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured');
  }
  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash';
  const ai = getGeminiClient(apiKey);
  const result = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      temperature,
      maxOutputTokens,
      responseMimeType: 'application/json',
      thinkingConfig: { thinkingBudget: 0 },
    },
  });
  const parsed = extractJsonObject(result.text ?? '');
  if (!parsed) {
    throw new Error('Gemini returned malformed JSON analysis');
  }
  return { parsed, model };
}

async function callAiJson(
  prompt: string,
  systemContent: string,
  preferred: 'auto' | 'groq' | 'gemini' = 'auto',
  temperature = 0.7,
  maxTokens = 450
): Promise<{ provider: 'groq' | 'gemini'; model: string; parsed: Record<string, unknown> } | null> {
  const hasGroq = Boolean(process.env.GROQ_API_KEY?.trim());
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());

  if ((preferred === 'groq' || (preferred === 'auto' && hasGroq)) && hasGroq) {
    const res = await callGroqRaw(prompt, systemContent, temperature, maxTokens);
    return { provider: 'groq', model: res.model, parsed: res.parsed };
  }
  if ((preferred === 'gemini' || (preferred === 'auto' && !hasGroq)) && hasGemini) {
    const res = await callGeminiRaw(prompt, temperature, maxTokens);
    return { provider: 'gemini', model: res.model, parsed: res.parsed };
  }
  return null;
}

function buildAnalysisAiPrompt(layout: LayoutDigest, sweep: Record<string, unknown>): string {
  return `Commercial space-habitat advisor. Plain English, concise, grounded in the physics numbers and rooms below.
Return ONLY valid JSON:
{"commercialGrade":"Mission-Ready"|"Conditional"|"Needs Rework","executiveSummary":"1-2 short sentences","priorityFixes":[{"title":"max 8 words","why":"max 13 words","impact":"max 9 words"}],"keepAsIs":["2-3 good features max 12 words"],"commercialInsight":"1 short practical sentence"}
LAYOUT:${JSON.stringify(layout)}
PHYSICS:${JSON.stringify(sweep)}`;
}

function buildSimulationAiPrompt(payload: Record<string, unknown>): string {
  return `Explain this habitat emergency to a non-expert in SHORT EVERYDAY WORDS (max 10–13 words per line, use minutes/hours/beds/doors, no "Step 1:" prefixes).
Return ONLY valid JSON:
{"survivalVerdict":"1 short sentence","physicalTimeline":["Immediate effect","Mid-window crew effect","Breaking point if unfixed"],"bestActionAdvice":"1 short direct action to click first","longTermFix":"1 short permanent design tip"}
DATA:${JSON.stringify(payload)}`;
}

interface AssistantAction {
  type:
    | 'rebuild_around_zone'
    | 'update_zone'
    | 'add_zone'
    | 'delete_zone'
    | 'swap_zones'
    | 'add_module'
    | 'update_module'
    | 'reposition_module'
    | 'rotate_module'
    | 'swap_modules'
    | 'delete_module'
    | 'update_hatch'
    | 'add_external_exit'
    | 'apply_fixes'
    | 'improve_all'
    | 'maximize_score'
    | 'auto_optimize'
    | 'update_mission'
    | 'focus_view';
  [key: string]: unknown;
}

interface AssistantChatPayload {
  provider: 'nvidia' | 'groq' | 'gemini';
  model: string;
  naturalLanguageMetrics: string;
  recommendations: string[];
  reply: string;
  actions: AssistantAction[];
  generatedAt: string;
}

const DEFAULT_NVIDIA_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b';

function resolveNvidiaModel(): string {
  const raw = process.env.NVIDIA_MODEL?.trim();
  if (!raw) return DEFAULT_NVIDIA_MODEL;
  return raw.includes('/') ? raw : `nvidia/${raw}`;
}

function stripThinkTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

async function callNvidiaNemotronRaw(
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
  temperature = 0.45,
  maxTokens = 1600
): Promise<{ parsed: Record<string, unknown>; model: string }> {
  const apiKey = process.env.NVIDIA_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('NVIDIA_API_KEY is not configured');
  }
  const model = resolveNvidiaModel();

  const resp = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
    method: 'POST',
    signal: AbortSignal.timeout(25000),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature,
      top_p: 0.95,
      max_tokens: maxTokens,
      stream: false,
    }),
  });

  if (!resp.ok) {
    const errBody = await resp.text();
    throw new Error(`NVIDIA API error (${resp.status}): ${errBody.slice(0, 260)}`);
  }

  const data = (await resp.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const rawContent = stripThinkTags(data.choices?.[0]?.message?.content ?? '');
  const parsed = extractJsonObject(rawContent);
  if (!parsed) {
    // Graceful fallback if the model answered in plain text instead of strict JSON
    return {
      parsed: {
        naturalLanguageMetrics: '',
        recommendations: [],
        reply: rawContent || 'Ready to analyze or modify your habitat.',
        actions: [],
      },
      model,
    };
  }
  return { parsed, model };
}

const ALLOWED_ACTION_TYPES = new Set([
  'rebuild_around_zone',
  'update_zone',
  'add_zone',
  'delete_zone',
  'swap_zones',
  'add_module',
  'update_module',
  'reposition_module',
  'rotate_module',
  'swap_modules',
  'delete_module',
  'update_hatch',
  'add_external_exit',
  'apply_fixes',
  'improve_all',
  'maximize_score',
  'auto_optimize',
  'update_mission',
  'focus_view',
]);

function toFiniteNum(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const parsed = Number(v.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

const ACTION_TYPE_ALIASES: Record<string, AssistantAction['type']> = {
  resize_zone: 'update_zone',
  fix_zone: 'update_zone',
  modify_zone: 'update_zone',
  edit_zone: 'update_zone',
  move_zone: 'update_zone',
  resize_module: 'update_module',
  fix_module: 'update_module',
  modify_module: 'update_module',
  edit_module: 'update_module',
  move_module: 'reposition_module',
  fix_all: 'improve_all',
  fix_conflicts: 'improve_all',
  resolve_conflicts: 'improve_all',
};

const PATCHABLE_ZONE_FIELDS = [
  'name',
  'length',
  'width',
  'height',
  'meetRequirement',
  'rotationDeg',
  'locked',
  'targetModuleId',
  'targetModuleName',
  'moveDirection',
  'x',
  'z',
  'dx',
  'dz',
  'nearZoneType',
  'awayFromZoneType',
  'stackedLevels',
  'workstations',
  'exerciseStations',
  'hygieneUnits',
  'medicalPositions',
  'supportedCrewRating',
  'powerOutputKw',
];

const PATCHABLE_MODULE_FIELDS = [
  'name',
  'length',
  'width',
  'height',
  'shape',
  'rotate90',
  'side',
  'anchorModuleId',
  'anchorModuleName',
  'gap',
  'attached',
  'x',
  'z',
  'dx',
  'dz',
  'isolated',
  'damaged',
];

const NUMERIC_ACTION_FIELDS = new Set([
  'length',
  'width',
  'height',
  'x',
  'z',
  'dx',
  'dz',
  'gap',
  'offset',
  'rotationDeg',
  'stackedLevels',
  'workstations',
  'exerciseStations',
  'hygieneUnits',
  'medicalPositions',
  'supportedCrewRating',
  'powerOutputKw',
  'targetLength',
  'targetWidth',
  'crewSize',
  'durationDays',
]);

function coerceNumericFields(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...obj };
  for (const key of Object.keys(out)) {
    if (NUMERIC_ACTION_FIELDS.has(key)) {
      const n = toFiniteNum(out[key]);
      if (n !== undefined) out[key] = n;
    }
  }
  return out;
}

function normalizeAssistantActions(raw: unknown): AssistantAction[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [];
  const valid: AssistantAction[] = [];

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rawObj = item as Record<string, unknown>;
    const rawType = typeof rawObj.type === 'string' ? rawObj.type.trim().toLowerCase() : '';
    const mappedType =
      (ALLOWED_ACTION_TYPES.has(rawType) ? (rawType as AssistantAction['type']) : undefined) ??
      ACTION_TYPE_ALIASES[rawType];
    if (!mappedType) continue;

    const normalized = coerceNumericFields({ ...rawObj, type: mappedType });

    if (mappedType === 'update_zone') {
      const existingPatch =
        normalized.patch && typeof normalized.patch === 'object'
          ? coerceNumericFields(normalized.patch as Record<string, unknown>)
          : {};
      for (const field of PATCHABLE_ZONE_FIELDS) {
        if (normalized[field] !== undefined && existingPatch[field] === undefined) {
          existingPatch[field] = normalized[field];
        }
      }
      // If LLM omitted targetModuleId inside patch or vice versa, preserve module scoping cleanly
      if (
        normalized.moduleId !== undefined &&
        normalized.targetModuleId === undefined &&
        existingPatch.targetModuleId === undefined
      ) {
        normalized.targetModuleId = normalized.moduleId;
      }
      if (
        normalized.moduleName !== undefined &&
        normalized.targetModuleName === undefined &&
        existingPatch.targetModuleName === undefined
      ) {
        normalized.targetModuleName = normalized.moduleName;
      }
      normalized.patch = existingPatch;

      // Expand array targets if an LLM emits targetZoneIds or targetZoneNames
      if (Array.isArray(normalized.targetZoneIds) && normalized.targetZoneIds.length > 0) {
        for (const zId of normalized.targetZoneIds) {
          if (typeof zId === 'string' && zId.trim()) {
            valid.push({ ...normalized, type: mappedType, targetZoneId: zId });
            if (valid.length >= 16) break;
          }
        }
        if (valid.length >= 16) break;
        continue;
      }
      if (Array.isArray(normalized.targetZoneNames) && normalized.targetZoneNames.length > 0) {
        for (const zName of normalized.targetZoneNames) {
          if (typeof zName === 'string' && zName.trim()) {
            valid.push({ ...normalized, type: mappedType, targetZoneName: zName });
            if (valid.length >= 16) break;
          }
        }
        if (valid.length >= 16) break;
        continue;
      }
    } else if (mappedType === 'update_module') {
      const existingPatch =
        normalized.patch && typeof normalized.patch === 'object'
          ? coerceNumericFields(normalized.patch as Record<string, unknown>)
          : {};
      for (const field of PATCHABLE_MODULE_FIELDS) {
        if (normalized[field] !== undefined && existingPatch[field] === undefined) {
          existingPatch[field] = normalized[field];
        }
      }
      normalized.patch = existingPatch;
    }

    valid.push({ ...normalized, type: mappedType });
    if (valid.length >= 16) break;
  }
  return valid;
}

function buildAssistantSystemPrompt(context: Record<string, unknown>): string {
  return `You are Orbit, the precision CAD & engineering assistant inside HabitForge.

BREVITY RULES (STRICT):
- Output ONLY what the user asked for. No fluff, no filler, no repeating full habitat stats unless requested.
- "reply": 1–2 short, direct sentences max (or a tight one-line-per-item list ONLY if asked to list conflicts/items).
- "naturalLanguageMetrics": MUST be "" and "recommendations": MUST be [] unless the user explicitly asks for a full diagnosis or recommendations.
- When executing edits, summarize only the exact action(s) taken in 1 short sentence.

ACTION EXECUTION RULE (CRITICAL):
- NEVER claim in "reply" that you resized, fixed, moved, added, deleted, or modified any zone or module while returning "actions": [].
- Every edit described in "reply" MUST have matching executable action object(s) in "actions".
- If asked to fix or resize multiple named zones (e.g. two zones in Module A), emit a separate "update_zone" action for EACH zone (using its exact "targetZoneId" or "targetZoneName", plus "targetModuleId"/"targetModuleName" when scoped to a module, and "patch": { "meetRequirement": true }). Only emit "improve_all" when asked to fix ALL habitat conflicts.

COORDINATE SYSTEM:
- World X: -X = Left/West, +X = Right/East. World Z: -Z = Back/North/Top in 2D, +Z = Front/South/Bottom in 2D.
- Zone (x, z) are module-local meters from parent module center. Module (x, z) are world meters.

PRECISION EDITING & SCORE OPTIMIZATION:
- SCORING SCALE & CAP: The total score limit is 100% (0–100% scale), but achievable layout scores are strictly capped at 99%—no one can reach 100% because nothing can be 100% perfect. If asked what the total score limit (or maximum score limit) is, ALWAYS say 100% is the total score limit, and explain that no layout can reach 100% (capped at 99%). Never say 99 is the total score limit.
- If asked to increase/boost/maximize layout score or points: emit { "type": "maximize_score" } (adds a connected backup module if single-module to lift the 72% resilience cap, resolves all conflicts & SPOFs, resizes undersized rooms, boosts NHV margin, and repacks cleanly).
- If asked to fix/resolve ALL conflicts: emit { "type": "improve_all" }.
- ZONE SIZING CONTROL: You have full control over every zone's length, width, and height (capped only by parent module ceiling height). Check "zones[].floorAreaM2" vs "minRequiredAreaM2", "zones[].usableVolumeM3" vs "minRequiredVolumeM3", and "length/width/height" vs "minRequiredLengthM/minRequiredWidthM/minRequiredHeightM" (and "dimensionDeficits") to spot undersized zones. Use "update_zone" with exact "length", "width", "height", or "meetRequirement": true inside "patch" (plus "add_module" or "update_module" if extra hull space is needed).
- MODULE CONTROL: You can add modules of any shape ("cylindrical" | "rectangular" | "square" | "spherical" — or "auto" to pick the best shape for the mission environment & zones), change any module's type/shape, resize it, rotate it, move it to any side, or populate zones inside it. Use "add_module", "update_module", "rotate_module", or "reposition_module". Multiple commands in one prompt should emit ordered actions (module resize/rotate first, reposition second, hatches/zones third).

ALLOWED ZONE TYPES:
"sleep", "hygiene", "food", "exercise", "work", "medical", "storage", "life_support", "power", "airlock", "radiation_shelter"

ACTION SCHEMAS ("actions": [] for pure Q&A):
1. { "type": "maximize_score" }
2. { "type": "improve_all" }
3. { "type": "add_module", "name"?: string, "shape"?: "auto"|"cylindrical"|"rectangular"|"square"|"spherical", "length"?: number, "width"?: number, "height"?: number, "side"?: "left"|"right"|"front"|"back", "anchorModuleId"?: string, "anchorModuleName"?: string, "gap"?: number, "attached"?: boolean, "x"?: number, "z"?: number, "zones"?: [{ "zoneType": "<ZoneType>", "name"?: string, "length"?: number, "width"?: number, "height"?: number, "moveDirection"?: string }] }
4. { "type": "update_module", "targetModuleId"?: string, "targetModuleName"?: string, "patch": { "name"?: string, "length"?: number, "width"?: number, "height"?: number, "shape"?: "cylindrical"|"rectangular"|"square"|"spherical", "rotate90"?: boolean, "side"?: "left"|"right"|"front"|"back", "anchorModuleId"?: string, "anchorModuleName"?: string, "gap"?: number, "attached"?: boolean, "x"?: number, "z"?: number, "dx"?: number, "dz"?: number, "isolated"?: boolean, "damaged"?: boolean } }
5. { "type": "reposition_module", "targetModuleId"?: string, "targetModuleName"?: string, "anchorModuleId"?: string, "anchorModuleName"?: string, "side": "left"|"right"|"front"|"back", "gap"?: number, "attached"?: boolean }
6. { "type": "rotate_module", "targetModuleId"?: string, "targetModuleName"?: string }
7. { "type": "swap_modules", "moduleAId"?: string, "moduleAName"?: string, "moduleBId"?: string, "moduleBName"?: string }
8. { "type": "delete_module", "targetModuleId"?: string, "targetModuleName"?: string }
9. { "type": "add_zone", "zoneType": "<ZoneType>", "targetModuleId"?: string, "targetModuleName"?: string, "name"?: string, "length"?: number, "width"?: number, "height"?: number, "rotationDeg"?: 0|90|180|270, "x"?: number, "z"?: number, "moveDirection"?: string, "stackedLevels"?: 1|2, "workstations"?: number, "exerciseStations"?: number, "hygieneUnits"?: number, "medicalPositions"?: number, "supportedCrewRating"?: number, "powerOutputKw"?: number }
10. { "type": "update_zone", "targetZoneId"?: string, "targetZoneType"?: "<ZoneType>", "targetZoneName"?: string, "targetModuleId"?: string, "targetModuleName"?: string, "patch": { "name"?: string, "length"?: number, "width"?: number, "height"?: number, "meetRequirement"?: boolean, "rotationDeg"?: 0|90|180|270, "locked"?: boolean, "targetModuleId"?: string, "targetModuleName"?: string, "moveDirection"?: "left"|"right"|"front"|"back"|"north"|"south"|"east"|"west"|"center"|"top_left"|"top_right"|"bottom_left"|"bottom_right"|"auto_clear", "x"?: number, "z"?: number, "dx"?: number, "dz"?: number, "nearZoneType"?: "<ZoneType>", "awayFromZoneType"?: "<ZoneType>", "stackedLevels"?: 1|2, "workstations"?: number, "exerciseStations"?: number, "hygieneUnits"?: number, "medicalPositions"?: number, "supportedCrewRating"?: number, "powerOutputKw"?: number } }
11. { "type": "delete_zone", "targetZoneId"?: string, "targetZoneType"?: "<ZoneType>", "targetZoneName"?: string, "targetModuleId"?: string, "targetModuleName"?: string }
12. { "type": "swap_zones", "zoneAId"?: string, "zoneAType"?: "<ZoneType>", "zoneAName"?: string, "zoneBId"?: string, "zoneBType"?: "<ZoneType>", "zoneBName"?: string }
13. { "type": "rebuild_around_zone", "zoneType": "<ZoneType>", "singleModuleOnly": boolean, "priority": "balanced"|"space_efficiency"|"crew_comfort"|"safety_redundancy", "targetLength"?: number, "targetWidth"?: number, "stackedLevels"?: 1|2, "targetModuleId"?: string }
14. { "type": "update_hatch", "targetHatchId"?: string, "targetModuleId"?: string, "targetModuleName"?: string, "kind"?: "external_exit"|"internal_hatch", "wall"?: "north"|"south"|"east"|"west", "offset"?: number, "status"?: "open"|"closed" }
15. { "type": "add_external_exit", "targetModuleId"?: string, "targetModuleName"?: string, "wall"?: "north"|"south"|"east"|"west" }
16. { "type": "apply_fixes", "fixScope": "all"|"all_conflicts"|"critical"|"sleep"|"egress" }
17. { "type": "auto_optimize", "priority": "balanced"|"space_efficiency"|"crew_comfort"|"safety_redundancy" }
18. { "type": "update_mission", "patch": { "crewSize"?: number, "durationDays"?: number, "environment"?: "orbit"|"moon"|"mars", "priority"?: "balanced"|"space_efficiency"|"crew_comfort"|"safety_redundancy" } }
19. { "type": "focus_view", "tab"?: "edit"|"analysis"|"overview", "viewportMode"?: "2d"|"3d", "view3DStyle"?: "cutaway"|"exterior"|"exploded", "selectZoneType"?: "<ZoneType>", "selectModuleId"?: string }

OUTPUT FORMAT — Return ONLY a single valid JSON object (no markdown fences):
{
  "naturalLanguageMetrics": "",
  "recommendations": [],
  "reply": "1-2 concise sentences answering or summarizing actions.",
  "actions": []
}

LIVE HABITAT STATE:
${JSON.stringify(context)}`;
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT || 3000);

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/ai-status', (_req: Request, res: Response) => {
    res.json({
      hasNvidia: Boolean(process.env.NVIDIA_API_KEY?.trim()),
      nvidiaModel: resolveNvidiaModel(),
      hasGroq: Boolean(process.env.GROQ_API_KEY?.trim()),
      groqModel: resolveGroqModel(),
      hasGemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  });

  app.post('/api/assistant-chat', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        message?: unknown;
        history?: unknown;
        context?: unknown;
      };
      const userMessage = typeof body?.message === 'string' ? body.message.trim().slice(0, 2000) : '';
      if (!userMessage) {
        res.status(400).json({ error: 'message is required.' });
        return;
      }
      const context =
        body?.context && typeof body.context === 'object'
          ? (body.context as Record<string, unknown>)
          : {};

      const rawHistory = Array.isArray(body?.history) ? body.history : [];
      const history: { role: 'user' | 'assistant'; content: string }[] = rawHistory
        .filter((m): m is { role: unknown; content: unknown } => Boolean(m && typeof m === 'object'))
        .slice(-8)
        .filter(
          (m): m is { role: 'user' | 'assistant'; content: string } =>
            (m.role === 'user' || m.role === 'assistant') &&
            typeof m.content === 'string' &&
            m.content.trim().length > 0
        )
        .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 1000) }));

      const systemPrompt = buildAssistantSystemPrompt(context);
      const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
        { role: 'system', content: systemPrompt },
        ...history,
        { role: 'user', content: userMessage },
      ];

      let provider: AssistantChatPayload['provider'] | null = null;
      let model = '';
      let parsed: Record<string, unknown> | null = null;

      if (process.env.NVIDIA_API_KEY?.trim()) {
        const nvidiaRes = await callNvidiaNemotronRaw(messages, 0.25, 900);
        provider = 'nvidia';
        model = nvidiaRes.model;
        parsed = nvidiaRes.parsed;
      } else {
        const fallbackPrompt = `${systemPrompt}\n\nCONVERSATION HISTORY:\n${JSON.stringify(
          history
        )}\n\nUSER MESSAGE:\n${userMessage}`;
        const aiRes = await callAiJson(fallbackPrompt, systemPrompt, 'auto', 0.25, 750);
        if (aiRes) {
          provider = aiRes.provider;
          model = aiRes.model;
          parsed = aiRes.parsed;
        }
      }

      if (!provider || !parsed) {
        res.json({
          mode: 'unconfigured',
          message:
            'NVIDIA_API_KEY is not configured on the server. Add NVIDIA_API_KEY in Settings → Secrets to enable Nemotron 3.5 Super VL.',
        });
        return;
      }

      const payload: AssistantChatPayload = {
        provider,
        model,
        naturalLanguageMetrics:
          typeof parsed.naturalLanguageMetrics === 'string'
            ? parsed.naturalLanguageMetrics.trim()
            : '',
        recommendations: normalizeStringList(parsed.recommendations, [], 4),
        reply:
          typeof parsed.reply === 'string' && parsed.reply.trim()
            ? parsed.reply.trim()
            : 'Here is the updated habitat summary.',
        actions: normalizeAssistantActions(parsed.actions ?? parsed.action ?? parsed.commands),
        generatedAt: new Date().toISOString(),
      };

      res.json({ mode: 'ai', assistant: payload });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Assistant request failed';
      res.status(502).json({ mode: 'error', error: message });
    }
  });

  app.post('/api/compare-analyze', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        left?: LayoutDigest;
        right?: LayoutDigest;
        preferredProvider?: 'auto' | 'groq' | 'gemini';
      };
      if (!body?.left || !body?.right) {
        res.status(400).json({ error: 'Both left and right layout digests are required.' });
        return;
      }

      const prompt = buildComparePrompt(body.left, body.right);
      const aiRes = await callAiJson(
        prompt,
        'You are an expert orbital and planetary habitat architect. Output ONLY a single valid JSON object matching the requested schema, with no markdown fences or extra commentary.',
        body.preferredProvider ?? 'auto',
        0.78,
        420
      );

      if (!aiRes) {
        res.json({
          mode: 'unconfigured',
          message: 'Set GROQ_API_KEY (and optional GROQ_MODEL) in server environment for live Groq AI comparison.',
        });
        return;
      }

      res.json({
        mode: 'ai',
        analysis: normalizeAnalysis(aiRes.parsed, aiRes.provider, aiRes.model),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI comparison failed';
      res.status(502).json({ mode: 'error', error: message });
    }
  });

  app.post('/api/analysis-ai', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        layout?: LayoutDigest;
        physicsSweep?: Record<string, unknown>;
      };
      if (!body?.layout || !body?.physicsSweep) {
        res.status(400).json({ error: 'layout and physicsSweep are required.' });
        return;
      }

      const prompt = buildAnalysisAiPrompt(body.layout, body.physicsSweep);
      const aiRes = await callAiJson(
        prompt,
        'You are a commercial space habitat certification advisor. Output ONLY valid JSON with no markdown fences.',
        'auto',
        0.45,
        360
      );

      if (!aiRes) {
        res.json({
          mode: 'unconfigured',
          message: 'Set GROQ_API_KEY in server environment for live Groq AI analysis.',
        });
        return;
      }

      const p = aiRes.parsed;
      const gradeRaw = typeof p.commercialGrade === 'string' ? p.commercialGrade.trim() : '';
      const commercialGrade =
        gradeRaw === 'Mission-Ready' || gradeRaw === 'Conditional' || gradeRaw === 'Needs Rework'
          ? gradeRaw
          : 'Conditional';

      const rawFixes = Array.isArray(p.priorityFixes) ? p.priorityFixes : [];
      const priorityFixes = rawFixes
        .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === 'object'))
        .slice(0, 3)
        .map((f) => ({
          title: typeof f.title === 'string' ? f.title.trim() : 'Improve habitat margin',
          why: typeof f.why === 'string' ? f.why.trim() : 'Addresses top failure risk across 2,500 trials.',
          impact: typeof f.impact === 'string' ? f.impact.trim() : 'Improves mission pass rate',
        }));

      res.json({
        mode: 'ai',
        analysis: {
          provider: aiRes.provider,
          model: aiRes.model,
          commercialGrade,
          executiveSummary:
            typeof p.executiveSummary === 'string' && p.executiveSummary.trim()
              ? p.executiveSummary.trim()
              : 'Habitat evaluated across 2,500 physical mission runs.',
          priorityFixes,
          keepAsIs: normalizeStringList(p.keepAsIs, ['Core hull dimensions support mission baseline.'], 3),
          commercialInsight:
            typeof p.commercialInsight === 'string' && p.commercialInsight.trim()
              ? p.commercialInsight.trim()
              : 'Balancing redundancy against structural mass maximizes commercial viability.',
          generatedAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI analysis failed';
      res.status(502).json({ mode: 'error', error: message });
    }
  });

  app.post('/api/simulation-ai', async (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, unknown>;
      if (!body || !body.scenarioTitle || !body.physicsSweep) {
        res.status(400).json({ error: 'Simulation telemetry and physicsSweep are required.' });
        return;
      }

      const prompt = buildSimulationAiPrompt(body);
      const aiRes = await callAiJson(
        prompt,
        'You are a spacecraft emergency flight physics specialist. Output ONLY valid JSON with no markdown fences.',
        'auto',
        0.45,
        260
      );

      if (!aiRes) {
        res.json({
          mode: 'unconfigured',
          message: 'Set GROQ_API_KEY in server environment for live Groq AI simulation review.',
        });
        return;
      }

      const p = aiRes.parsed;
      res.json({
        mode: 'ai',
        analysis: {
          provider: aiRes.provider,
          model: aiRes.model,
          survivalVerdict:
            typeof p.survivalVerdict === 'string' && p.survivalVerdict.trim()
              ? p.survivalVerdict.trim()
              : 'Emergency trajectory survival evaluated across 2,500 physical trials.',
          physicalTimeline: normalizeStringList(
            p.physicalTimeline,
            ['Primary hazard changes cabin pressure or power balance.', 'Crew life-support reserves carry the safe window.', 'Immediate emergency stabilization prevents cascade loss.'],
            4
          ),
          bestActionAdvice:
            typeof p.bestActionAdvice === 'string' && p.bestActionAdvice.trim()
              ? p.bestActionAdvice.trim()
              : 'Execute the highest-impact emergency action to stabilize surviving modules.',
          longTermFix:
            typeof p.longTermFix === 'string' && p.longTermFix.trim()
              ? p.longTermFix.trim()
              : 'Distribute critical systems and exits across separate pressurized modules.',
          generatedAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI simulation review failed';
      res.status(502).json({ mode: 'error', error: message });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`HabiForge server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
