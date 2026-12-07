/**
 * Conservative detector for the outlined "ST" wordmark found in the
 * supplied 222.json and 333.json templates.
 *
 * This intentionally does NOT claim to recognize arbitrary outlined text.
 * It only identifies the known pair of static glyph contours so an admin
 * can bind a template to a verified text slot.
 */
const EXPECTED = {
  S: { vertices: 39, bounds: [-39.656, -48.762, -6.222, 1.125] },
  T: { vertices: 25, bounds: [-0.45, -47.672, 42.37, 0] },
};

function staticPath(shape) {
  if (shape?.ty !== 'sh') return null;
  const k = shape.ks?.k;
  // The known templates store these as static Bezier paths, not keyframes.
  if (!k || Array.isArray(k) || !Array.isArray(k.v)) return null;
  const vertices = k.v;
  if (!vertices.length) return null;
  const xs = vertices.map(p => p[0]);
  const ys = vertices.map(p => p[1]);
  return {
    vertices: vertices.length,
    bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
  };
}

function matches(actual, expected) {
  if (!actual || actual.vertices !== expected.vertices) return false;
  return actual.bounds.every((n, i) => Math.abs(n - expected.bounds[i]) < 0.02);
}

/** Recursively scans nested precompositions and returns verified ST pairs. */
export function findKnownSTVectorText(lottie) {
  const assets = new Map((lottie.assets || []).filter(a => a.layers).map(a => [a.id, a]));
  const found = [];
  const visited = new Set();

  function scanLayers(layers, composition, prefix = 'root') {
    (layers || []).forEach((layer, index) => {
      const layerPath = `${prefix}/layers[${index}]`;
      if (layer.ty === 4) {
        const paths = [];
        function scanShapes(items, shapePath = `${layerPath}/shapes`) {
          (items || []).forEach((item, i) => {
            const itemPath = `${shapePath}[${i}]`;
            if (item.ty === 'sh') {
              const stats = staticPath(item);
              if (stats) paths.push({ item, path: itemPath, stats });
            }
            if (item.it) scanShapes(item.it, `${itemPath}/it`);
          });
        }
        scanShapes(layer.shapes);
        const s = paths.find(p => matches(p.stats, EXPECTED.S));
        const t = paths.find(p => matches(p.stats, EXPECTED.T));
        if (s && t) {
          found.push({
            composition,
            layerIndex: index,
            layerPath,
            glyphs: {
              S: { shapePath: s.path, vertices: s.stats.vertices, bounds: s.stats.bounds },
              T: { shapePath: t.path, vertices: t.stats.vertices, bounds: t.stats.bounds },
            },
            note: 'Verified contour fingerprint for the supplied ST wordmark; not a general OCR result.',
          });
        }
      }
      const ref = layer.refId;
      if (ref && assets.has(ref) && !visited.has(ref)) {
        visited.add(ref);
        scanLayers(assets.get(ref).layers, ref, `assets[${ref}]`);
      }
    });
  }

  scanLayers(lottie.layers, 'root');
  return found;
}
