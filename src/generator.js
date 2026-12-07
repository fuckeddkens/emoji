import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import opentype from 'opentype.js';
import { findKnownSTVectorText } from './vector-text.js';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const FONT_PATHS = {
  lato: path.resolve(process.cwd(), 'assets/fonts/Lato-Regular.ttf'),
  noto: path.resolve(process.cwd(), 'assets/fonts/NotoSans-Regular.ttf')
};
const fontCache = new Map();

function loadFont(fontName = 'lato') {
  const key = FONT_PATHS[fontName] ? fontName : 'lato';
  if (!fontCache.has(key)) {
    const candidates = [FONT_PATHS[key], path.join(moduleDir, '../assets/fonts', key === 'noto' ? 'NotoSans-Regular.ttf' : 'Lato-Regular.ttf')];
    const fontPath = candidates.find(candidate => fs.existsSync(candidate));
    if (!fontPath) throw new Error('Файл шрифта не найден в сборке. Проверь included_files в netlify.toml.');
    const buffer = fs.readFileSync(fontPath);
    const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    fontCache.set(key, opentype.parse(arrayBuffer));
  }
  return fontCache.get(key);
}

function parseColor(hex) {
  const value = String(hex || '#FFFFFF').trim();
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error('Цвет должен быть в формате #RRGGBB.');
  return [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16) / 255).concat(1);
}

function setFillColor(fill, color) {
  if (!fill?.c || !fill.c.k) return;
  const k = fill.c.k;
  const apply = old => {
    const alpha = Array.isArray(old) && old.length > 3 ? old[3] : 1;
    return [...color.slice(0, 3), alpha];
  };
  if (Array.isArray(k) && typeof k[0] === 'number') fill.c.k = apply(k);
  else if (Array.isArray(k)) {
    for (const frame of k) {
      for (const key of ['s', 'e']) {
        const value = frame[key];
        if (Array.isArray(value) && typeof value[0] === 'number') frame[key] = apply(value);
        else if (Array.isArray(value?.[0]) && typeof value[0][0] === 'number') value[0] = apply(value[0]);
      }
    }
  }
}

function recolorAllFills(lottie, color, excludedFill) {
  const visited = new Set();
  const assets = new Map((lottie.assets || []).filter(a => a.layers).map(a => [a.id, a]));
  function walk(layers) {
    for (const layer of layers || []) {
      if (layer.ty === 4) {
        const shapes = items => {
          for (const item of items || []) {
            if ((item.ty === 'fl' || item.ty === 'gf') && item !== excludedFill) setFillColor(item, color);
            if (item.it) shapes(item.it);
          }
        };
        shapes(layer.shapes);
      }
      if (layer.refId && assets.has(layer.refId) && !visited.has(layer.refId)) {
        visited.add(layer.refId);
        walk(assets.get(layer.refId).layers);
      }
    }
  }
  walk(lottie.layers);
}

function pathCommandsToShapes(commands, target) {
  const contours = [];
  let contour = null;
  let current = null;
  const map = ([x, y]) => [
    target.x + (x - target.sourceX) * target.scale + target.offsetX,
    target.y + (y - target.sourceY) * target.scale + target.offsetY,
  ];
  const addSegment = (end, c1, c2) => {
    if (!contour) return;
    const p0 = current;
    const p1 = end;
    contour.o[contour.o.length - 1] = [c1[0] - p0[0], c1[1] - p0[1]];
    contour.v.push(p1);
    contour.i.push([c2[0] - p1[0], c2[1] - p1[1]]);
    contour.o.push([0, 0]);
    current = p1;
  };

  for (const cmd of commands) {
    if (cmd.type === 'M') {
      if (contour?.v.length) contours.push(contour);
      const p = map([cmd.x, cmd.y]);
      contour = { v: [p], i: [[0, 0]], o: [[0, 0]], c: false };
      current = p;
    } else if (cmd.type === 'L' && contour) {
      const p = map([cmd.x, cmd.y]);
      addSegment(p, current, p);
    } else if (cmd.type === 'C' && contour) {
      const p = map([cmd.x, cmd.y]);
      addSegment(p, map([cmd.x1, cmd.y1]), map([cmd.x2, cmd.y2]));
    } else if (cmd.type === 'Q' && contour) {
      const p = map([cmd.x, cmd.y]);
      const q = map([cmd.x1, cmd.y1]);
      const c1 = [current[0] + (2 / 3) * (q[0] - current[0]), current[1] + (2 / 3) * (q[1] - current[1])];
      const c2 = [p[0] + (2 / 3) * (q[0] - p[0]), p[1] + (2 / 3) * (q[1] - p[1])];
      addSegment(p, c1, c2);
    } else if (cmd.type === 'Z' && contour) {
      contour.c = true;
      if (contour.v.length > 1) {
        contour.o[contour.o.length - 1] = [0, 0];
        contour.i[0] = [0, 0];
      }
      contours.push(contour);
      contour = null;
      current = null;
    }
  }
  if (contour?.v.length) contours.push(contour);
  return contours.filter(c => c.v.length >= 3).map((shape, index) => ({
    ty: 'sh', nm: `nickname-contour-${index}`,
    ks: { a: 0, k: shape, ix: 2 }
  }));
}

function getKnownGlyphGroups(layer) {
  const expected = new Map();
  function walk(items, parentArray) {
    for (let i = 0; i < (items || []).length; i++) {
      const item = items[i];
      if (item.ty === 'gr' && Array.isArray(item.it)) {
        const pathItem = item.it.find(child => child.ty === 'sh');
        if (pathItem) {
          const stats = (() => {
            const k = pathItem.ks?.k;
            if (!k || !Array.isArray(k.v)) return null;
            const xs = k.v.map(p => p[0]); const ys = k.v.map(p => p[1]);
            return { vertices: k.v.length, bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
          })();
          if (stats) {
            const close = (a, b) => a.vertices === b.vertices && a.bounds.every((n, j) => Math.abs(n - b.bounds[j]) < 0.02);
            if (close(stats, { vertices: 39, bounds: [-39.656, -48.762, -6.222, 1.125] })) expected.set('S', { group: item, parentArray, index: i });
            if (close(stats, { vertices: 25, bounds: [-0.45, -47.672, 42.37, 0] })) expected.set('T', { group: item, parentArray, index: i });
          }
        }
        walk(item.it, item.it);
      }
    }
  }
  walk(layer.shapes, layer.shapes);
  const s = expected.get('S'); const t = expected.get('T');
  if (!s || !t || s.parentArray !== t.parentArray) return null;
  return { s, t };
}

function makeNicknameShapes(nickname, font, fillColor) {
  for (const char of nickname) {
    if (char.trim() && font.charToGlyph(char).index === 0) {
      throw new Error(`В выбранном шрифте нет символа «${char}». Используй латиницу или кириллицу.`);
    }
  }
  const fontPath = font.getPath(nickname, 0, 0, 100);
  const bounds = fontPath.getBoundingBox();
  const width = Math.max(1, bounds.x2 - bounds.x1);
  const height = Math.max(1, bounds.y2 - bounds.y1);
  const box = { x: -39.656, y: -48.762, width: 82.026, height: 48.762 };
  const scale = Math.min(box.width / width, box.height / height);
  const usedW = width * scale; const usedH = height * scale;
  const offsetX = (box.width - usedW) / 2;
  const offsetY = (box.height - usedH) / 2;
  const shapes = pathCommandsToShapes(fontPath.commands, {
    x: box.x, y: box.y, sourceX: bounds.x1, sourceY: bounds.y1,
    scale, offsetX, offsetY
  });
  if (!shapes.length) throw new Error('Не удалось построить контуры для этой надписи.');
  const fill = { ty: 'fl', c: { a: 0, k: fillColor }, o: { a: 0, k: 100 }, r: 2, nm: 'Nickname fill', mn: 'ADBE Vector Graphic - Fill', ix: 2 };
  return { shapes, fill };
}

/** Replace the known outlined ST wordmark while retaining its animated parent transforms. */
export function replaceKnownSTWithNickname(lottie, nickname, { nicknameColor = '#FFFFFF', mainColor = null, font: fontName = 'lato' } = {}) {
  const copy = structuredClone(lottie);
  const hits = findKnownSTVectorText(copy);
  if (hits.length !== 1) {
    const error = new Error(hits.length ? 'В шаблоне найдено несколько областей ST; требуется настройка шаблона.' : 'В этом шаблоне не найдена проверенная область надписи ST.');
    error.code = 'TEMPLATE_TEXT_SLOT_NOT_FOUND';
    throw error;
  }
  const hit = hits[0];
  const layers = hit.composition === 'root' ? copy.layers : copy.assets.find(a => a.id === hit.composition)?.layers;
  const layer = layers?.[hit.layerIndex];
  if (!layer) throw new Error('Не удалось открыть слой с надписью шаблона.');
  const groups = getKnownGlyphGroups(layer);
  if (!groups) throw new Error('Структура надписи в этом шаблоне отличается от проверенной.');

  const font = loadFont(fontName);
  const textColor = parseColor(nicknameColor);
  const { shapes, fill } = makeNicknameShapes(nickname, font, textColor);
  const originalS = groups.s.group;
  const originalFill = originalS.it.find(x => x.ty === 'fl');
  const transform = originalS.it.find(x => x.ty === 'tr');
  if (!originalFill || !transform) throw new Error('Не удалось сохранить стиль исходной надписи.');
  const newGroup = { ...originalS, nm: 'Generated nickname', it: [...shapes, fill, structuredClone(transform)] };
  const parent = groups.s.parentArray;
  parent[groups.s.index] = newGroup;
  const removeIndex = groups.t.index;
  parent.splice(removeIndex > groups.s.index ? removeIndex : removeIndex, 1);
  // Use the template's original fill object style metadata, but selected nickname color.
  Object.assign(fill, structuredClone(originalFill));
  fill.c = { a: 0, k: textColor };
  if (mainColor) recolorAllFills(copy, parseColor(mainColor), fill);
  return copy;
}

export function toTelegramTgs(lottie) {
  if (lottie.w !== 512 || lottie.h !== 512) {
    throw new Error('TGS: размер должен быть 512×512');
  }

  if (!(lottie.fr >= 30 && lottie.fr <= 60)) {
    throw new Error('TGS: FPS должен быть от 30 до 60');
  }

  if (lottie.op - lottie.ip > lottie.fr * 3 + 0.01) {
    throw new Error('TGS: длительность больше 3 секунд');
  }

  const buffer = gzipSync(
    Buffer.from(JSON.stringify(lottie)),
    { level: 9, mtime: 0 }
  );

  console.log('TGS DEBUG:', {
    width: lottie.w,
    height: lottie.h,
    fps: lottie.fr,
    frames: lottie.op - lottie.ip,
    compressedSize: buffer.length,
    gzipHeader: buffer.subarray(0, 2).toString('hex')
  });

  if (buffer.length > 64 * 1024) {
    throw new Error('TGS: размер превышает 64 КБ');
  }

  return buffer;
}
