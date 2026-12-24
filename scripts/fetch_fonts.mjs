import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const outDir = resolve('src/assets/fonts');
await mkdir(outDir, { recursive: true });

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const targets = [
  {
    family: 'Plus Jakarta Sans',
    css: 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400..800&display=swap',
    file: 'PlusJakartaSans-latin.woff2',
    weight: '400 800',
  },
  {
    family: 'Fraunces',
    css: 'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500..700&display=swap',
    file: 'Fraunces-latin.woff2',
    weight: '500 700',
  },
];

const cssOut = [];
for (const target of targets) {
  const css = await (await fetch(target.css, { headers: { 'User-Agent': UA } })).text();
  const blocks = css.split('/*').map((s) => s.trim());
  const latinBlock = blocks.find((b) => b.startsWith('latin */') && b.includes('@font-face')) || blocks.find((b) => b.includes('U+0000-00FF'));
  if (!latinBlock) throw new Error(`No latin block for ${target.family}`);
  const url = latinBlock.match(/src:\s*url\(([^)]+)\)/)?.[1];
  if (!url) throw new Error(`No font URL for ${target.family}`);
  const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
  await writeFile(resolve(outDir, target.file), buf);
  cssOut.push(`@font-face {
  font-family: '${target.family}';
  src: url('./${target.file}') format('woff2');
  font-style: normal;
  font-weight: ${target.weight};
  font-display: swap;
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD;
}`);
  console.log(`saved ${target.file} ${Math.round(buf.length / 1024)}KB`);
}
await writeFile(resolve('src/assets/fonts/fonts.css'), cssOut.join('\n\n') + '\n');
