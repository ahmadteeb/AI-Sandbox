// Deterministic placeholder icons (shared by gen-icons and check-icons).
import { PNG } from 'pngjs';

function inRoundedSquare(x, y, size, r) {
  const cx = Math.min(Math.max(x, r), size - r);
  const cy = Math.min(Math.max(y, r), size - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function inShield(x, y, size) {
  const u = Math.abs(x - size / 2) / size;
  const v = y / size;
  if (v < 0.18 || v > 0.86) return false;
  const top = 0.18 + 0.05 * (1 - (u / 0.3) ** 2); // gentle concave top
  if (v < top && u < 0.3) return false;
  const hw = v < 0.52 ? 0.3 : 0.3 * Math.sqrt(Math.max(0, (0.86 - v) / 0.34));
  return u <= hw;
}

export function placeholderPng() {
  const size = 256;
  const png = new PNG({ width: size, height: size });
  const ss = 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let bg = 0;
      let fg = 0;
      for (let sy = 0; sy < ss; sy++)
        for (let sx = 0; sx < ss; sx++) {
          const px = x + (sx + 0.5) / ss;
          const py = y + (sy + 0.5) / ss;
          if (inRoundedSquare(px, py, size, 48)) {
            bg++;
            if (inShield(px, py, size)) fg++;
          }
        }
      const n = ss * ss;
      const a = bg / n;
      const f = bg ? fg / bg : 0;
      const i = (y * size + x) * 4;
      // dark slate background, green shield
      png.data[i] = Math.round(30 * (1 - f) + 63 * f);
      png.data[i + 1] = Math.round(34 * (1 - f) + 185 * f);
      png.data[i + 2] = Math.round(46 * (1 - f) + 80 * f);
      png.data[i + 3] = Math.round(255 * a);
    }
  }
  return PNG.sync.write(png);
}

export const placeholderSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path fill="currentColor" fill-rule="evenodd" d="M12 1.5 3.5 4.8v6.1c0 5.2 3.6 9.9 8.5 11.6 4.9-1.7 8.5-6.4 8.5-11.6V4.8L12 1.5Zm0 2.1 6.5 2.5v4.8c0 4.2-2.8 8-6.5 9.5-3.7-1.5-6.5-5.3-6.5-9.5V6.1L12 3.6Zm-1.2 11.3 5.4-5.4-1.3-1.3-4.1 4.1-2-2-1.3 1.3 3.3 3.3Z"/></svg>
`;
