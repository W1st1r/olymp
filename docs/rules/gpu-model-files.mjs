// Verified against the tensor-cache shard byte ranges and Hugging Face LFS hashes.
// The library path is the q4f32_1 record from @mlc-ai/web-llm@0.2.89 (v0_2_87/base ABI).
const modelId = 'Qwen2.5-0.5B-Instruct-q4f32_1-MLC';
const revision = '8e6ec5f417c7d0e1414703ef619b8a24686e3ab0';
const compilerRevision = '5b7251f3bdce957be2a7bf73a6f6c560d9874df4';
export const MODEL_URL = 'https://huggingface.co/mlc-ai/' + modelId + '/resolve/' + revision + '/';
export const LIB_URL = 'https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/' + compilerRevision +
  '/web-llm-models/v0_2_87/base/Qwen2-0.5B-Instruct-q4f32_1_cs1k-webgpu.wasm';
const tensors = [
  ['mlc-chat-config.json', 2041, '6ac10b5805b22c82f1867d9be61530d03755e8741c2b7335f120ffa1c15ae8f1'],
  ['tokenizer.json', 7031645, 'c0382117ea329cdf097041132f6d735924b697924d6f6fc3945713e96ce87539'],
  ['tensor-cache.json', 102431, 'bfb7adf1d3c1b8ea6606e6f126a126c575ce39381a4712ca65da992beb177e98'],
  ['params_shard_0.bin', 68067328, 'cb329fab0c8928aa483b43cf425b8dc19c9b669418c102c0411f45fb0a515b55'],
  ['params_shard_1.bin', 33234176, '08da1b93fd5d427aa7dafb5af8e2ffc68a630698186eb41abb1229f090fdd990'],
  ['params_shard_2.bin', 33505280, '114106e371472c94f39c28834f95a44924eeac8202d9520bbb46d5f7457657c4'],
  ['params_shard_3.bin', 33053696, '2de95c1472f18315d1bf1e26c34a79b2f3645141e221d9a7da825203ea6ee90e'],
  ['params_shard_4.bin', 33020928, '8e6f54644b2cbbb9c041083c1e3a8a3475e3a5b37e5e361140e35cff5f50d9e6'],
  ['params_shard_5.bin', 29211648, 'e78186d6ef6ddc381b5d1846ebb7c3ddc62bf5a1bc9544966fca084f5305f8a3'],
  ['params_shard_6.bin', 33297408, '8d625775408fb8ffc99430e4293a7283cd372683965b982649c73daa856cb41d'],
  ['params_shard_7.bin', 14605824, '5d333f26220b8c084c5019b0e25ff2bebf1cccbc7c1f1a59724f9ba6d4afb5a9'],
];
export const GPU_FILES = Object.freeze([
  ...tensors.map(([name, bytes, sha256]) => Object.freeze({url: MODEL_URL + name, bytes, sha256})),
  Object.freeze({url: LIB_URL, bytes: 5713183, sha256: '6ba8b8f85be2e86f7ca16454d199bfc83e672ec010f4f6e265240c22505f5829'})
]);
const remoteBytes = GPU_FILES.reduce((sum, file) => sum + file.bytes, 0);
const runtimeBytes = 6822309; // Same-origin copy of package/lib/index.js from @mlc-ai/web-llm@0.2.89.
export const GPU_MODEL_INFO = Object.freeze({
  name: 'Qwen2.5-0.5B-Instruct', modelId, revision, compilerRevision,
  host: 'huggingface.co и raw.githubusercontent.com',
  runtime: 'WebLLM 0.2.89 / WebGPU / q4f32_1',
  remoteBytes, runtimeBytes, bytes: remoteBytes + runtimeBytes,
  runtimeSha256: '2655840c7eb90cd8b310a3e3394a91fae30d20012fd8274e9291d688e88325b5',
  cacheKey: 'olymp-rules-webgpu-0.2.89-' + revision + '-' + compilerRevision,
  license: 'Apache-2.0 (веса Qwen и исходники WebLLM)',
  licenseUrl: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct/blob/7ae557604adf67be50417f59c2c2f167def9a775/LICENSE',
  conversionCard: 'https://huggingface.co/mlc-ai/' + modelId + '/blob/' + revision + '/README.md',
  runtimeLicense: 'https://unpkg.com/@mlc-ai/web-llm@0.2.89/LICENSE',
  // The separate upstream binary store lists no license at its pinned root.
  // Keep this as an upstream download; do not redistribute its compiled WASM here.
  operatorSource: 'https://github.com/mlc-ai/binary-mlc-llm-libs/tree/' + compilerRevision
});
