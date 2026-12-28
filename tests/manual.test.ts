import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const dir = path.resolve(import.meta.dirname, '../src/content/manual');
const manual = fs.readFileSync(path.join(dir, 'manual.md'), 'utf8');
const sidebar = fs.readFileSync(
  path.resolve(import.meta.dirname, '../src/components/SidebarNav.tsx'),
  'utf8'
);

test('toda imagem do manual existe', () => {
  const images = [...manual.matchAll(/!\[[^\]]+\]\(([^)]+)\)/g)].map((m) => m[1]);
  assert.ok(images.length > 0);
  images.forEach((name) => assert.ok(fs.existsSync(path.join(dir, name)), name));
});

test('todo botão do manual abre uma tela do menu, com o nome dela', () => {
  const links = [...manual.matchAll(/\[Abrir ([^\]]+)\]\(#tela-([a-z]+)\)/g)];
  assert.ok(links.length > 0);
  links.forEach(([, label, tab]) =>
    assert.match(sidebar, new RegExp(`id: '${tab}',\\s+label: '${label}'`))
  );
});
