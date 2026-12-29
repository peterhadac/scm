// A self-hosted @fontsource-variable font as CSS that needs no other file.
import fs from 'node:fs';

export function fontCss(name: string): string {
  const dir = `node_modules/@fontsource-variable/${name}/`;
  return fs
    .readFileSync(`${dir}wght.css`, 'utf8')
    .replace(/url\(\.\/(\S+?)\)/g, (_, file) => `url(data:font/woff2;base64,${fs.readFileSync(dir + file, 'base64')})`);
}
