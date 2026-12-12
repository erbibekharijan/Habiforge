# HabiForge

Interactive 3D orbital habitat landing experience and precision CAD layout designer for space missions in Low Earth Orbit, Lunar Surface, and Martian Surface environments, created by **TeamTritonX.StarForge.26**.

## Features

- **Interactive 3D Orbital Landing Viewport:** Real-time Three.js orbital station visualization with auto-scattering module inspection, callout leader lines, optical depth-blurred space backdrop, and Web Audio sound synthesis.
- **2D & 3D Habitat CAD Editor:** Design cylindrical, rectangular, square, and spherical habitat modules with drag-and-drop functional zones, multi-module pressurized tunnels, cutaway/exterior/exploded views, interior walkthrough navigation, and ruler measurements.
- **Deterministic Engineering Rules Engine:** Evaluates crew capacity, net habitable volume (NHV), geometry containment, hatch clearances, dual-egress routes, adjacency/contamination buffers, and single-point-of-failure (SPOF) resilience.
- **Monte Carlo Mission Simulation:** Stress-tests layouts across 2,500 simulated emergency trials (depressurization, solar storms, power loss, ECLSS degradation) with real-time mitigation actions.
- **Layout Comparison & AI Engineering Advisors:** Side-by-side 2D/3D layout comparison, saved snapshots, and optional server-backed AI chat & engineering review endpoints.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Zustand, Three.js, Lucide Icons, Motion
- **Backend / API:** Express 4 (Node.js server + Vercel catch-all serverless function)
- **AI Providers (Optional):** NVIDIA NIM, Groq, or Google Gemini via server-side `/api/*` proxy routes

## Local Development

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment variables (optional, required only for AI features)**

   Create a `.env` file in the project root (see `.env.example`):

   ```env
   NVIDIA_API_KEY=your_nvidia_api_key
   NVIDIA_MODEL=nvidia/nemotron-3.5-super-vl-120b-a12b
   GROQ_API_KEY=your_groq_api_key
   GROQ_MODEL=openai/gpt-oss-120b
   GEMINI_API_KEY=your_gemini_api_key
   GEMINI_MODEL=gemini-2.5-flash
   ```

3. **Start the development server**

   ```bash
   npm run dev
   ```

   The app runs at `http://localhost:3000`.

4. **Type-check & build for production**

   ```bash
   npm run lint
   npm run build
   ```

## Deploying to Vercel

This repository is preconfigured for Vercel via `vercel.json` and `api/[...route].ts`:

- **Framework Preset:** Vite (or Other; `vercel.json` specifies `npm run build` and `dist`)
- **SPA Routing:** Non-API routes (such as `/app`) rewrite cleanly to `/index.html`
- **API Routes:** `/api/ai-status`, `/api/assistant-chat`, `/api/compare-analyze`, `/api/analysis-ai`, and `/api/simulation-ai` execute through `api/[...route].ts`

### Vercel Setup Steps

1. Import this repository into Vercel.
2. In **Project Settings → Environment Variables**, add whichever AI provider keys you plan to use (`NVIDIA_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`, plus optional model overrides).
3. Deploy — no extra build overrides are required.

## License

Built by TeamTritonX.StarForge.26.
