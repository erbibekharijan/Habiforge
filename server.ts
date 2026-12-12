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

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT || 3000);

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/ai-status', (_req: Request, res: Response) => {
    res.json({
      hasGroq: Boolean(process.env.GROQ_API_KEY?.trim()),
      groqModel: resolveGroqModel(),
      hasGemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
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
