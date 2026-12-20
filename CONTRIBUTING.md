# Contributing to Visualist

Thanks for contributing to **Visualist**!

## Getting Started

1. Fork the repository and create a branch from `main`.
2. Run `npm install`.
3. Copy `.env.example` to `.env` if you want to test server-side Gemini routes (optional; local fallback works without a key).
4. Start development with `npm run dev`.

## Code Quality Checks

Before opening a pull request, please verify:

```bash
npm run lint
npm test
npm run build
```

## Guidelines

- Keep the render loop (`requestAnimationFrame`) decoupled from React state—prefer mutable refs and pre-allocated typed arrays.
- Put pure audio, color, geometry, or validation helpers in testable modules with `node:test` coverage.
- Never commit API keys, `.env` files, or personal audio tracks.
- Keep commits focused and describe the visual or behavioral change clearly in your PR.

## Reporting Bugs

Please open an issue including:
- Browser & OS (e.g., Chrome 132 on macOS, Safari on iOS)
- Preview/Export quality setting and aspect ratio
- Steps to reproduce and any console errors
