import fs from 'node:fs/promises';
import path from 'node:path';
import { findKnownSTVectorText } from '../src/vector-text.js';

const files = process.argv.slice(2);
if (!files.length) {
  console.error('Usage: node scripts/analyze-lottie-templates.mjs <file.json> [...]');
  process.exit(2);
}

for (const file of files) {
  const lottie = JSON.parse(await fs.readFile(file, 'utf8'));
  const candidates = findKnownSTVectorText(lottie);
  console.log(JSON.stringify({
    file: path.basename(file),
    dimensions: `${lottie.w}x${lottie.h}`,
    fps: lottie.fr,
    durationSeconds: (lottie.op - lottie.ip) / lottie.fr,
    rootLayers: lottie.layers?.length ?? 0,
    nestedCompositions: (lottie.assets || []).filter(a => a.layers).length,
    nativeTextLayers: (lottie.layers || []).filter(l => l.ty === 5).length,
    detectedKnownVectorText: candidates,
  }, null, 2));
}
