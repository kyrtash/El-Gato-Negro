/**
 * 64-colour sRGB palette calibrated for Diorama's PixelPost shader (vec3[64])
 * and shared across Pixel, Stroked Toon, and Pixel+Stroke presets for
 * Edgar Allan Poe's "El gato negro".
 */
export const PALETTE_HEX: readonly string[] = [
  // Plaster, parchment, ivory, soot-stained limewash (10)
  '#f5efe4', '#e4dac8', '#cfc2ac', '#b6a78f', '#9c8d76',
  '#847662', '#6d6050', '#564b3e', '#3f362d', '#2b241e',
  // Cellar slate, midnight blue, stone, iron & deep gothic shadow (12)
  '#88939e', '#6f7b87', '#56626e', '#414b56', '#313942',
  '#242a32', '#1a1e25', '#13161c', '#0d1015', '#131724',
  '#1d2436', '#2b2421',
  // Oak, mahogany, tavern barrels & gnarled bark (10)
  '#ad7f53', '#91643c', '#764e2b', '#5d3b20', '#462b16',
  '#321e0f', '#22140a', '#705740', '#53402e', '#3a2c20',
  // Brick, mortar, blood crimson, ember & hearth fire (10)
  '#f4b566', '#e38538', '#c9512b', '#a33324', '#80231d',
  '#5d1714', '#391110', '#8d4b3c', '#6e382d', '#4f2720',
  // Skin tones (6)
  '#eed0b4', '#ddb490', '#ca9974', '#b47d58', '#956141', '#714730',
  // Hair & fur tones (5)
  '#1e1c21', '#322621', '#4d382a', '#7c5b3b', '#b89860',
  // Victorian clothing, damp moss, night foliage & props (6)
  '#2f4254', '#1f2d3c', '#3d4f3e', '#28362a', '#685b47', '#7b3e45',
  // Brass, steel & glass accents (5)
  '#d8b66c', '#ad8840', '#8f9ba3', '#647078', '#414b52',
];

if (PALETTE_HEX.length !== 64) {
  throw new Error(`Diorama PALETTE_HEX must contain exactly 64 colors, got ${PALETTE_HEX.length}`);
}

export const PALETTE_RGB: [number, number, number][] = PALETTE_HEX.map((hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
});
