// Rank descriptions, not people or verdicts. Each clause has several independently
// searchable passages. Numbers and sanctions are always supplied by the corpus.
import {revision as encoderRevision} from './semantic-files.mjs?v=4821ff98b1e8';

export const dims = 384;
export const indexFormat = 1;
export const encoderKey = 'paraphrase-multilingual-MiniLM-L12-v2/int8/' + encoderRevision;
export function indexFile(revision) {
  if (!/^[a-f0-9]{64}$/.test(revision)) throw new Error('semantic_index');
  return 'ai/semantic/minilm-v' + indexFormat + '-' + revision + '.json';
}

export function quantize(vector) {
  if (vector.length !== dims || !Array.from(vector).every(Number.isFinite)) throw new Error('semantic_vector');
  let peak = 0;
  for (const value of vector) peak = Math.max(peak, Math.abs(value));
  if (!peak) throw new Error('semantic_vector');
  return Int8Array.from(vector, value => Math.round(value * 127 / peak));
}

export function loadIndex(asset, corpus) {
  const valid = new Set(corpus.rules.map(rule => rule.number));
  if (asset.format !== indexFormat || asset.encoder !== encoderKey || asset.revision !== corpus.revision ||
      asset.dims !== dims || !Array.isArray(asset.numbers) || !asset.numbers.length ||
      asset.numbers.length > 2048 || asset.numbers.some(n => !valid.has(n)) ||
      new Set(asset.numbers).size !== valid.size ||
      typeof asset.vectors !== 'string' || asset.vectors.length !== asset.numbers.length * dims * 4/3) {
    throw new Error('semantic_index');
  }
  const vectors = Int8Array.from(atob(asset.vectors), char => char.charCodeAt(0));
  const norms = asset.numbers.map((_,i) => {
    let squared = 0;
    for (let j=i*dims; j<(i+1)*dims; j++) squared += vectors[j]*vectors[j];
    if (!squared) throw new Error('semantic_index');
    return Math.sqrt(squared);
  });
  return {numbers:asset.numbers, vectors, norms};
}

export function rankVector(vector, index, limit = 8) {
  if (vector.length !== dims || !Array.from(vector).every(Number.isFinite)) throw new Error('semantic_vector');
  const norm = Math.hypot(...vector);
  if (!norm) throw new Error('semantic_vector');
  const best = new Map();
  for (let i=0; i<index.numbers.length; i++) {
    let dot = 0;
    for (let j=0; j<dims; j++) dot += vector[j] * index.vectors[i*dims+j];
    const score = dot / (index.norms[i] * norm);
    const number = index.numbers[i];
    if (score > (best.get(number) ?? -Infinity)) best.set(number,score);
  }
  return [...best].map(([number,score]) => ({number,score})).sort((a,b) => b.score-a.score)
    .slice(0, Math.min(20, Math.max(1, Math.floor(limit) || 8)));
}
