import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDirectInteractionPayload,
  DIRECT_GEMINI_MODEL,
  DIRECT_INTERACTIONS_ENDPOINT,
  extractInteractionText,
  parseJsonPayload,
  requestGenomeWithPersonalKey,
} from './geminiDirectClient.ts';

test('buildDirectInteractionPayload targets gemini-3.5-flash-lite with Interactions API schema', () => {
  const payload = buildDirectInteractionPayload('Return JSON only.', 'mode=single');
  assert.equal(payload.model, 'gemini-3.5-flash-lite');
  assert.equal(DIRECT_GEMINI_MODEL, 'gemini-3.5-flash-lite');
  assert.equal(DIRECT_INTERACTIONS_ENDPOINT, 'https://generativelanguage.googleapis.com/v1beta/interactions');
  assert.equal(payload.system_instruction, 'Return JSON only.');
  assert.equal(payload.input, 'mode=single');
  assert.equal(payload.store, false);
  assert.deepEqual(payload.generation_config, { thinking_level: 'minimal' });
  assert.deepEqual(payload.response_format, {
    type: 'text',
    mime_type: 'application/json',
  });
  assert.equal('contents' in payload, false);
  assert.equal('generationConfig' in payload, false);
});

test('extractInteractionText supports output_text, trailing model_output steps, and outputs fallback', () => {
  assert.equal(extractInteractionText({ output_text: ' {"ok":true} ' }), '{"ok":true}');

  const fromSteps = extractInteractionText({
    steps: [
      { type: 'user_input', content: [{ type: 'text', text: 'prompt' }] },
      { type: 'model_output', content: [{ type: 'text', text: 'earlier' }] },
      { type: 'thought', content: [{ type: 'text', text: 'internal' }] },
      { type: 'model_output', content: [{ type: 'text', text: '{"hero":' }] },
      { type: 'model_output', content: [{ type: 'text', text: '{} }' }] },
    ],
  });
  assert.equal(fromSteps, '{"hero":{} }');

  const fromOutputs = extractInteractionText({
    outputs: [{ type: 'text', text: '{"palette":{}}' }],
  });
  assert.equal(fromOutputs, '{"palette":{}}');

  assert.equal(extractInteractionText({ steps: [{ type: 'thought', content: [] }] }), null);
  assert.equal(extractInteractionText(null), null);
});

test('parseJsonPayload handles raw JSON, fenced JSON, and rejects malformed or non-object values', () => {
  assert.deepEqual(parseJsonPayload('{"title":"Pulse"}'), { title: 'Pulse' });
  assert.deepEqual(parseJsonPayload('```json\n{"title":"Prism"}\n```'), { title: 'Prism' });
  assert.equal(parseJsonPayload('[1,2,3]'), null);
  assert.equal(parseJsonPayload('{bad json'), null);
});

test('requestGenomeWithPersonalKey calls v1beta/interactions with x-goog-api-key header', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedHeaders: Record<string, string> = {};
  let capturedBody: Record<string, unknown> = {};

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
    capturedBody = JSON.parse(String(init?.body ?? '{}'));
    return new Response(
      JSON.stringify({
        steps: [
          {
            type: 'model_output',
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  hero: { title: 'Solar Drift' },
                  presetManifest: [{ id: 'neon-grid', title: 'Neon Grid' }],
                }),
              },
            ],
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    const result = await requestGenomeWithPersonalKey('test-key-123', {
      mode: 'upload',
      cfp: {
        d: 120,
        bpm: 124,
        b4: [0.6, 0.5, 0.7, 0.4],
        cf: 8.5,
        td: 2.1,
        drops: [32, 64],
        fn: 'track.wav',
      },
      seed: 42,
    });

    assert.equal(capturedUrl, 'https://generativelanguage.googleapis.com/v1beta/interactions');
    assert.equal(capturedUrl.includes('key='), false);
    assert.equal(capturedUrl.includes('gemini-2.5-flash'), false);
    assert.equal(capturedHeaders['x-goog-api-key'], 'test-key-123');
    assert.equal(capturedBody.model, 'gemini-3.5-flash-lite');
    assert.equal(capturedBody.store, false);
    assert.equal(result.ok, true);
    assert.equal(result.status, 200);
    assert.deepEqual(result.data.hero, { title: 'Solar Drift' });
    assert.equal(Array.isArray(result.data.presetManifest), true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
