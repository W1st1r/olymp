// Revisions and SHA-256 digests refer to the upstream ONNX conversion.
// Replacing any asset requires a fresh integrity and browser inference check.
export const modelId = 'onnx-community/Qwen2.5-0.5B-Instruct';
export const revision = '22942cb7d7ba4cc81bb4673549ca4d4614469b5e';
export const base = 'https://huggingface.co/' + modelId + '/resolve/' + revision + '/';
export const files = [
  ['config.json', 678, '777e01f0fbb3346eb229cb6fb278ed6533c1e4dcb9ebf4bed0f6e94ef17fa1b5'],
  ['generation_config.json', 242, 'f7e7ce458658b2d40d9eb213b91b77a8bf698845ab89360976722d7ac46928a3'],
  ['tokenizer_config.json', 7849, '6a14243f0ae04884e597b3f032c05e15de9f417318fdcac24ab4e2680e691430'],
  ['tokenizer.json', 7031673, 'a8506e7111b80c6d8635951a02eab0f4e1a8e4e5772da83846579e97b16f61bf'],
  ['onnx/model_int8.onnx', 512096557, '41834041ab1b29eff9fc592f1a29a1844133aea35832ea9fa91682be13016100']
];
export const MODEL_INFO = Object.freeze({
  name:'Qwen2.5-0.5B-Instruct', modelId, revision, license:'Apache-2.0',
  host:'huggingface.co', runtime:'Transformers.js 3.8.1 / ONNX Runtime Web / WASM INT8',
  bytes:files.reduce((n,row) => n + row[1], 0) + 888173 + 44484 + 21596019,
  cacheKey:'olymp-rules-model-' + revision
});
