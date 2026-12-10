import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../../..');
const check = (shared?: string) => spawnSync(process.execPath, [path.join(ROOT, 'scripts/check-shared.mjs'), ...(shared ? ['--dir', shared] : [])], { encoding: 'utf8' });
const copy = (): string => {
  const dir = mkdtempSync(path.join(tmpdir(), 'atlas-shared-'));
  cpSync(path.join(ROOT, 'packages/atlas-shared'), dir, { recursive: true });
  return dir;
};
const firstStub = (dir: string): string => {
  const source = JSON.parse(readFileSync(path.join(dir, 'SOURCE.json'), 'utf8')) as { stubs: Record<string, string> };
  return path.join(dir, Object.keys(source.stubs)[0]!);
};

describe('check-shared', () => {
  it('passes on the committed tree', () => {
    const run = check();
    expect(run.stdout + run.stderr).toContain('packages/atlas-shared matches Atlas 0.22.0');
    expect(run.status).toBe(0);
  });

  it('fails when a copied file changed by one byte', () => {
    const dir = copy();
    const file = path.join(dir, 'src/app/grid/gridDistance.ts');
    writeFileSync(file, readFileSync(file, 'utf8').replace('Grid distance', 'Grid distancE'));
    const run = check(dir);
    expect(run.status).toBe(1);
    expect(run.stdout + run.stderr).toContain('changed: src/app/grid/gridDistance.ts');
  });

  it('fails when a stub holds code', () => {
    const dir = copy();
    const stub = firstStub(dir);
    expect(statSync(stub).isFile()).toBe(true);
    writeFileSync(stub, `${readFileSync(stub, 'utf8')}\nexport const leaked = 1;\n`);
    const run = check(dir);
    expect(run.status).toBe(1);
    expect(run.stdout + run.stderr).toContain('stub has code');
  });

  it("stands in for Atlas's texts with a generated boundary, listed apart from the copies", () => {
    const source = JSON.parse(readFileSync(path.join(ROOT, 'packages/atlas-shared/SOURCE.json'), 'utf8')) as { files: Record<string, string>; boundaries: Record<string, string> };
    // Atlas's texts, the two measure files `placeAura` imports but never calls (their wall-geometry chain is not copied), and the two files
    // the area effects read one function from (`fnv1a32`, `pointInPolygon`), lifted word for word.
    expect(Object.keys(source.boundaries)).toEqual([
      'src/app/i18n/index.ts', 'src/app/measure/areaOnMap.ts', 'src/app/measure/keptMeasures.ts', 'src/app/utils/hashing.ts', 'src/app/vision/visibility.ts',
    ]);
    expect(source.files).not.toHaveProperty('src/app/i18n/index.ts');
    const text = readFileSync(path.join(ROOT, 'packages/atlas-shared/src/app/i18n/index.ts'), 'utf8');
    expect(text).toContain('Generated boundary stand-in');
    expect(text).toMatch(/export const t = /);
  });

  it('lifts a function from a boundary file as Atlas wrote it, doc comment and all', () => {
    const lifted = readFileSync(path.join(ROOT, 'packages/atlas-shared/src/app/vision/visibility.ts'), 'utf8').replace(/\r\n/g, '\n');
    expect(lifted).toContain('/** Even-odd point-in-polygon test. */\nexport function pointInPolygon(point: Point, polygon: Polygon): boolean {\n  let inside = false;');
    const hash = readFileSync(path.join(ROOT, 'packages/atlas-shared/src/app/utils/hashing.ts'), 'utf8');
    expect(hash).toContain('export function fnv1a32(text: string): number {');
    expect(hash).not.toContain('sha256');
  });

  it('fails when the boundary stand-in was changed, or holds more than the stand-in', () => {
    const dir = copy();
    const file = path.join(dir, 'src/app/i18n/index.ts');
    writeFileSync(file, `${readFileSync(file, 'utf8')}\nexport const leaked = document.title;\n`);
    const run = check(dir);
    expect(run.status).toBe(1);
    expect(run.stdout + run.stderr).toContain('changed: src/app/i18n/index.ts');
  });

  it('copies no file of Atlas\'s texts', () => {
    const app = path.join(ROOT, 'packages/atlas-shared/src/app');
    expect(readdirSync(path.join(app, 'i18n'))).toEqual(['index.ts']);
    expect(readdirSync(app)).toContain('levels');
  });
});
