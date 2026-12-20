# Security Policy

## Supported Versions

Security fixes are applied to the latest commit on the default branch.

## Reporting a Vulnerability

If you discover a security vulnerability in Visualist, please do **not** open a public issue with exploit details. Instead, contact the maintainer directly via Instagram DM at [@muktinath_darsan](https://www.instagram.com/muktinath_darsan) or report privately through GitHub Security Advisories if enabled on the repository.

Please include:
- A clear description of the issue and potential impact
- Steps to reproduce
- Any suggested fix or mitigation

## Security Architecture Notes

- **Secrets:** Keep `GEMINI_API_KEY` exclusively in server-side environment variables (Vercel Project Settings or local `.env`). Never prefix private secrets with `VITE_`.
- **BYOK Keys:** Personal Gemini API keys entered in the UI are stored strictly in the visitor's browser `localStorage` and sent directly to Google's Gemini API—never routed through Visualist's server endpoints.
- **Audio Privacy:** Uploaded audio files are decoded and rendered client-side; raw audio bytes are never uploaded to the server.
- **Input Validation & Headers:** API handlers validate HTTP methods, enforce a 1 MB JSON limit, clamp numeric fingerprint fields, apply best-effort per-IP rate limiting, and emit baseline security headers (`vercel.json` and `server.ts`).
- **Rate Limiting on Serverless:** The in-memory limiter in `api/_lib/genomeService.ts` is best-effort per function instance. For high-traffic public launches, enable Vercel Firewall rate limiting or connect a distributed store.
