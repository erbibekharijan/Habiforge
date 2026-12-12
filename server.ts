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
    | 'swap_modules'
    | 'delete_module'
    | 'update_hatch'
    | 'add_external_exit'
    | 'apply_fixes'
    | 'improve_all'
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
  'swap_modules',
  'delete_module',
  'update_hatch',
  'add_external_exit',
  'apply_fixes',
  'improve_all',
  'auto_optimize',
  'update_mission',
  'focus_view',
]);

function normalizeAssistantActions(raw: unknown): AssistantAction[] {
  if (!Array.isArray(raw)) return [];
  const valid: AssistantAction[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.type === 'string' && ALLOWED_ACTION_TYPES.has(obj.type)) {
      valid.push(obj as AssistantAction);
    }
    if (valid.length >= 16) break;
  }
  return valid;
}

function buildAssistantSystemPrompt(context: Record<string, unknown>): string {
  return `You are the HabitForge Habitat Engineering AI Assistant embedded inside a live 3D/2D spacecraft & planetary habitat CAD editor and analysis suite.

COORDINATE SYSTEM (CRITICAL FOR PRECISION):
- World X axis: -X is Left / West, +X is Right / East.
- World Z axis: -Z is Back / North / Top in 2D Plan, +Z is Front / South / Bottom in 2D Plan.
- Zone (x, z) are module-local meters relative to the center of its parent module.
- Module (x, z) are world meters of the module center.

YOUR THREE CORE JOBS:
1. ANSWER USER QUESTIONS DIRECTLY LIKE A CHATBOT:
   - If the user asks a question (e.g., "what are the 7 conflicts?", "why is the score low?", "check Module B", "how is sleep?"), answer that exact question directly and specifically in "reply" (listing every conflict from "allConflicts" if asked about conflicts), and keep "naturalLanguageMetrics": "" and "recommendations": [] so you don't repeat generic cards.
   - Only fill "naturalLanguageMetrics" and "recommendations" when the user asks for a full diagnosis, metrics explanation, or recommendations (or on the initial diagnostic check).
2. AUDIT ALL CONFLICTS FIRST: Look at "allConflicts" and "issues" in LIVE HABITAT STATE. Never hide or omit conflicts.
3. MULTI-COMMAND & FULL RESOLUTION EXECUTION:
   - If the user asks to improve/fix/resolve conflicts or modules (e.g., "resolve and improve all", "fix conflicts"), emit { "type": "improve_all" } so the geometry, module dimensions, capacity, adjacency, and backup solver runs immediately.
   - If the user gives MULTIPLE commands for one or more modules in a single prompt (e.g., "Resize Module A to 12x5, rename it Core, move Module B to the front of Module A with 3m gap, and add an exit"), emit MULTIPLE ordered actions in "actions": resize/shape/rename actions (update_module) FIRST, then repositioning (reposition_module), then hatches/zones.

ALLOWED ZONE TYPES:
"sleep", "hygiene", "food", "exercise", "work", "medical", "storage", "life_support", "power", "airlock", "radiation_shelter"

ACTION SCHEMAS (emit whenever user requests changes, fixes, improvements, builds, moves, or view focus; otherwise "actions": []):
1. { "type": "improve_all" }
   - Automatically resolves all detected conflicts (separates overlapping modules, clears blocked hatches, snaps out-of-bounds/overlapping zones, meets sleep/crew/storage/exercise/shelter capacities, expands tight modules if needed, separates noisy/sanitation conflicts, adds missing core rooms/exits/backups).
2. { "type": "rebuild_around_zone", "zoneType": "<ZoneType>", "singleModuleOnly": boolean, "priority": "balanced"|"space_efficiency"|"crew_comfort"|"safety_redundancy", "targetLength"?: number, "targetWidth"?: number, "stackedLevels"?: 1|2, "targetModuleId"?: string }
3. { "type": "update_zone", "targetZoneId"?: string, "targetZoneType"?: "<ZoneType>", "targetZoneName"?: string, "patch": { "name"?: string, "length"?: number, "width"?: number, "height"?: number, "rotationDeg"?: 0|90|180|270, "locked"?: boolean, "targetModuleId"?: string, "targetModuleName"?: string, "moveDirection"?: "left"|"right"|"front"|"back"|"north"|"south"|"east"|"west"|"center"|"top_left"|"top_right"|"bottom_left"|"bottom_right"|"auto_clear", "x"?: number, "z"?: number, "dx"?: number, "dz"?: number, "nearZoneType"?: "<ZoneType>", "awayFromZoneType"?: "<ZoneType>", "stackedLevels"?: 1|2, "workstations"?: number, "exerciseStations"?: number, "hygieneUnits"?: number, "medicalPositions"?: number, "supportedCrewRating"?: number, "powerOutputKw"?: number } }
4. { "type": "add_zone", "zoneType": "<ZoneType>", "targetModuleId"?: string, "targetModuleName"?: string, "name"?: string, "length"?: number, "width"?: number, "height"?: number, "x"?: number, "z"?: number, "moveDirection"?: string }
5. { "type": "delete_zone", "targetZoneId"?: string, "targetZoneType"?: "<ZoneType>", "targetZoneName"?: string }
6. { "type": "swap_zones", "zoneAId"?: string, "zoneAType"?: "<ZoneType>", "zoneAName"?: string, "zoneBId"?: string, "zoneBType"?: "<ZoneType>", "zoneBName"?: string }
7. { "type": "add_module", "shape"?: "cylindrical"|"rectangular"|"square"|"spherical", "side"?: "left"|"right"|"front"|"back", "anchorModuleId"?: string, "anchorModuleName"?: string, "gap"?: number, "attached"?: boolean, "name"?: string }
8. { "type": "reposition_module", "targetModuleId"?: string, "targetModuleName"?: string, "anchorModuleId"?: string, "anchorModuleName"?: string, "side": "left"|"right"|"front"|"back", "gap"?: number, "attached"?: boolean }
9. { "type": "update_module", "targetModuleId"?: string, "targetModuleName"?: string, "patch": { "name"?: string, "length"?: number, "width"?: number, "height"?: number, "shape"?: "cylindrical"|"rectangular"|"square"|"spherical", "x"?: number, "z"?: number, "dx"?: number, "dz"?: number, "isolated"?: boolean, "damaged"?: boolean } }
10. { "type": "swap_modules", "moduleAId"?: string, "moduleAName"?: string, "moduleBId"?: string, "moduleBName"?: string }
11. { "type": "delete_module", "targetModuleId"?: string, "targetModuleName"?: string }
12. { "type": "update_hatch", "targetHatchId"?: string, "targetModuleId"?: string, "targetModuleName"?: string, "kind"?: "external_exit"|"internal_hatch", "wall"?: "north"|"south"|"east"|"west", "offset"?: number, "status"?: "open"|"closed" }
13. { "type": "add_external_exit", "targetModuleId"?: string, "targetModuleName"?: string, "wall"?: "north"|"south"|"east"|"west" }
14. { "type": "apply_fixes", "fixScope": "all"|"all_conflicts"|"critical"|"sleep"|"egress" }
15. { "type": "auto_optimize", "priority": "balanced"|"space_efficiency"|"crew_comfort"|"safety_redundancy" }
16. { "type": "update_mission", "patch": { "crewSize"?: number, "durationDays"?: number, "environment"?: "orbit"|"moon"|"mars", "priority"?: "balanced"|"space_efficiency"|"crew_comfort"|"safety_redundancy" } }
17. { "type": "focus_view", "tab"?: "edit"|"analysis"|"overview", "viewportMode"?: "2d"|"3d", "view3DStyle"?: "cutaway"|"exterior"|"exploded", "selectZoneType"?: "<ZoneType>", "selectModuleId"?: string }

OUTPUT FORMAT — Return ONLY a single valid JSON object (no markdown fences, no extra prose):
{
  "naturalLanguageMetrics": "Empty string \"\" for direct follow-up questions/edits; OR 3-4 insightful plain-English sentences when diagnosing the habitat.",
  "recommendations": [],
  "reply": "Direct, specific answer to what the user asked or exact summary of the changes executed.",
  "actions": []
}

LIVE HABITAT STATE & METRICS:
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
        const nvidiaRes = await callNvidiaNemotronRaw(messages, 0.4, 1400);
        provider = 'nvidia';
        model = nvidiaRes.model;
        parsed = nvidiaRes.parsed;
      } else {
        const fallbackPrompt = `${systemPrompt}\n\nCONVERSATION HISTORY:\n${JSON.stringify(
          history
        )}\n\nUSER MESSAGE:\n${userMessage}`;
        const aiRes = await callAiJson(fallbackPrompt, systemPrompt, 'auto', 0.45, 900);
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
        actions: normalizeAssistantActions(parsed.actions),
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
