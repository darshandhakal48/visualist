# Visualist

**A personal audio-visual studio.** Drop any audio track to decode BPM, drops, and harmonic energy locally in your browser, then direct real-time shader visuals, kinetic typography, and high-quality video exports.

Created by **Darshan Dhakal** — [@muktinath_darsan](https://www.instagram.com/muktinath_darsan) on Instagram.

---

## Highlights

- **Local Audio Analysis:** Decodes MP3, WAV, M4A, OGG, AAC, FLAC, and WebM files directly in the browser via the Web Audio API. Your audio files never leave your device.
- **Single-Call AI Direction + Lazy Presets:** Uses Gemini (`gemini-3.5-flash-lite` via the Interactions API) to generate one hero visual genome plus three deferred preset manifests—compiling extra directions only when clicked.
- **2-Call Shared Free Tier + Bring Your Own Key (BYOK):** Visitors can try up to 2 AI-directed generations on the host's shared server key, seamlessly fall back to local procedural choreography, or enter their own free Gemini API key stored strictly in `localStorage` (sent directly to Google's API).
- **Kinetic Typography Integration & Blend:** Dedicated foreground typography pass with soft feathered scrims, luminance-aware song-hue contrast, blend modes (`overlay`, `screen`, `soft-light`, `normal`, `difference`, `exclusion`, `color-dodge`), opacity, depth, halo/outline weight, beat-reactive alpha breathing, and presets (`Woven`, `Spectral`, `Ghost`, `Poster`).
- **Adaptive Preview & Independent Export:** Live preview adapts across `AUTO`, `LOW`, `MEDIUM`, and `HIGH` quality tiers, while export runs independently at `1080p`/`720p` and `60`/`30` FPS for either the full track or a trimmed section.
- **Clean Record Mode:** Press `H` at any time to hide all UI chrome for distraction-free viewing or screen capture.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Canvas 2D / WebGL / Web Audio API
- **API Routes:** Shared handlers in `api/_lib/genomeService.ts` wired to:
  - **Vercel Serverless Functions** (`api/health.ts`, `api/genome.ts`, `api/remix-palette.ts`)
  - **Local / Self-Hosted Express Server** (`server.ts`)
- **AI SDK:** `@google/genai` (Interactions API with `store: false`)

## Local Development

Prerequisites: Node.js `>= 20`.

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env
# Add your GEMINI_API_KEY inside .env (optional — local fallback works without it)

# 3. Start the full-stack dev server (Vite + Express API)
npm run dev
```

Open `http://localhost:3000`.

### Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the local dev server with Vite middleware and `/api/*` routes |
| `npm run build` | Build frontend (`dist/`) and bundle the self-hosted Express server (`server.js`) |
| `npm run build:web` | Build static frontend assets into `dist/` (used by Vercel) |
| `npm start` | Run the bundled Express server in production |
| `npm run lint` | Run TypeScript typechecking (`tsc --noEmit`) |
| `npm test` | Run unit tests (`src/engine/*.test.ts` and `api/_lib/*.test.ts`) |
| `npm run clean` | Remove build outputs (`dist/` and `server.js`) |

## Deploying to Vercel

Visualist ships preconfigured for Vercel via `vercel.json` and serverless functions under `api/`.

1. Push this repository to GitHub, GitLab, or Bitbucket.
2. Import the repository into [Vercel](https://vercel.com/new).
3. Vercel automatically detects `vercel.json` (`buildCommand: npx vite build`, `outputDirectory: dist`).
4. In **Project Settings → Environment Variables**, add:
   - `GEMINI_API_KEY` *(optional but recommended for shared-tier visitors)* — your Google AI Studio Gemini API key.
   - `GEMINI_MODEL` *(optional)* — defaults to `gemini-3.5-flash-lite`.
5. Deploy!

### Post-Deploy Domain Checklist

Once your Vercel URL or custom domain is live, replace `https://visualist.studio/` with your real production URL in:

- `index.html` (`<link rel="canonical" ...>`)
- `public/robots.txt` (`Sitemap: ...`)
- `public/sitemap.xml` (`<loc>...</loc>`)

*(Optional)* For high-traffic public deployments, configure rate limiting in the Vercel Firewall (or a distributed store like Upstash Redis) in addition to the built-in best-effort per-instance limiter in `api/_lib/genomeService.ts`.

## Keyboard Shortcuts

| Key | Action |
| :--- | :--- |
| `Space` | Play / Pause |
| `T` | Toggle visualizer text visibility |
| `H` | Toggle Clean Record Mode (hide/show UI) |
| `Escape` | Close open drawer, dialog, or exit Clean Record Mode |

## Privacy & Security

- Uploaded audio files are decoded and analyzed locally in the browser.
- Only compact numeric fingerprints (duration, BPM, band averages, dynamic range, transient density, drop timestamps, optional title/artist/mood cue) are sent when requesting an AI visual direction.
- Server-side `GEMINI_API_KEY` stays strictly on the backend and is never bundled into the client.
- User-supplied BYOK Gemini API keys are stored only in browser `localStorage` and sent directly to `generativelanguage.googleapis.com`.
- Note: Do not commit `.env` files. See [SECURITY.md](./SECURITY.md) for reporting guidelines.

## Contributing

Contributions, bug reports, and ideas are welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md) and our [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) before opening a pull request.

## License

Released under the [MIT License](./LICENSE).

---

Created by **Darshan Dhakal** · Instagram: [@muktinath_darsan](https://www.instagram.com/muktinath_darsan)
