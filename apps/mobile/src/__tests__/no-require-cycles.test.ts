import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

// Metro warns "Require cycle: …" in development when two files import each other at run time;
// a cycle can leave one of them seeing the other's exports before they're set (Plan 102).
// Type-only imports are dropped from the built app, so they don't count.

const SRC = path.resolve(__dirname, '..');
const ROOTS = [SRC, path.resolve(SRC, '../../../packages/globe/src')];

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name !== '__tests__' && name !== 'node_modules') sources(full, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.(test|d)\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

function resolve(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith('@/')) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`])
    if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
}

/** The files a file needs at run time: imports and re-exports that aren't types only. */
function runtimeImports(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const found: string[] = [];
  const re = /(?:import|export)\s+(type\s+)?([^'";]*?)\s*from\s*['"]([^'"]+)['"]/g;
  for (const m of text.matchAll(re)) {
    const [, typeOnly, what, spec] = m;
    if (typeOnly) continue;
    const names = what!.match(/\{([^}]*)\}/)?.[1];
    const hasDefaultOrStar = /^\s*[\w$]+\s*(,|$)|\*/.test(what!.replace(/\{[^}]*\}/, ''));
    if (names && !hasDefaultOrStar) {
      const parts = names
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (parts.length && parts.every((p) => p.startsWith('type '))) continue;
    }
    const target = resolve(file, spec!);
    if (target) found.push(target);
  }
  return found;
}

it('no two files need each other at run time', () => {
  const graph = new Map<string, string[]>();
  for (const root of ROOTS) for (const f of sources(root)) graph.set(f, runtimeImports(f));
  const cycles: string[] = [];
  const state = new Map<string, 'open' | 'done'>();
  const trail: string[] = [];
  const visit = (f: string) => {
    state.set(f, 'open');
    trail.push(f);
    for (const next of graph.get(f) ?? []) {
      if (state.get(next) === 'open') {
        const loop = trail.slice(trail.indexOf(next)).concat(next);
        cycles.push(loop.map((p) => path.relative(SRC, p)).join(' -> '));
      } else if (!state.has(next)) visit(next);
    }
    trail.pop();
    state.set(f, 'done');
  };
  for (const f of graph.keys()) if (!state.has(f)) visit(f);
  expect(cycles).toEqual([]);
});
