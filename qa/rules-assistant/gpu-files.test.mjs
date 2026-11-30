import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { GPU_FILES, GPU_MODEL_INFO, MODEL_URL, LIB_URL } from '../../gpu-model-files.mjs';

test('WebGPU consent size and pinned resources match the bundled WebLLM build', () => {
  const runtime = readFileSync(new URL('../../docs/rules/gpu-runtime/web-llm-0.2.89.mjs', import.meta.url));
  assert.equal(createHash('sha256').update(runtime).digest('hex'), GPU_MODEL_INFO.runtimeSha256);
  assert.equal(runtime.length, GPU_MODEL_INFO.runtimeBytes);
  assert.equal(GPU_FILES.length, 12);
  assert.equal(GPU_FILES.length, new Set(GPU_FILES.map(r => r.url)).size);
  for (const file of GPU_FILES) {
    assert(file.url === LIB_URL || file.url.startsWith(MODEL_URL));
    assert.match(file.sha256,/^[a-f0-9]{64}$/);
    assert.match(file.url,/\/[0-9a-f]{40}\//);
    assert(Number.isSafeInteger(file.bytes) && file.bytes > 0);
  }
  assert.equal(GPU_MODEL_INFO.bytes, runtime.length + GPU_FILES.reduce((n, f) => n + f.bytes, 0));
});
