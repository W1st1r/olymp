// Multilingual MiniLM, Apache-2.0 by the Sentence Transformers authors. The ONNX mirror
// uses these exact upstream files; byte counts also cover a cold download prompt.
export const modelId = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
export const revision = '2c4055b12046f11709e9df2c122e59ffbdc2f900';
export const base = 'https://huggingface.co/' + modelId + '/resolve/' + revision + '/';
export const files = Object.freeze([
  ['config.json', 673, '05b570bff786faa5c4604152aa16f19f77ed6dfc31e47dd0f3dd987078693ac7'],
  ['tokenizer_config.json', 496, '3f5961b9ac86288cccdb97f32fb848d6187c78e1603958c53f3ea1f296b7d8a2'],
  ['tokenizer.json', 17082913, 'b60b6b43406a48bf3638526314f3d232d97058bc93472ff2de930d43686fa441'],
  ['onnx/model_int8.onnx', 118054609, 'd6ea442ff6a891daefed7c83b2f596fc5dc66bf697e4d006236f64f34bbcf4c8']
]);
const modelBytes = files.reduce((sum, [,size]) => sum + size, 0);
const runtimeBytes = 888173 + 44484 + 21596019; // shared with Qwen/WASM
export const SEMANTIC_INFO = Object.freeze({
  name: 'Multilingual MiniLM-L12-v2', modelId, revision, base, files,
  license: 'Apache-2.0', cacheKey: 'olymp-rules-minilm-' + revision,
  modelBytes, runtimeBytes, bytes: modelBytes + runtimeBytes,
  runtime: 'Transformers.js 3.8.1 · WebAssembly INT8'
});
