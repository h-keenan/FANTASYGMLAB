import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

/**
 * Guard: a RefreshControl spinner is for a real pull only. Tying `refreshing` to a query's isRefetching / isFetching makes the
 * page jump on every background refetch (focus, invalidation, polling). Use lib/usePullRefresh.ts or a local pull flag.
 */
function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.tsx$/.test(entry.name) && !/\.test\./.test(entry.name)) out.push(path);
  }
  return out;
}

test('RefreshControl never shows a background refetch as a pull', () => {
  const offenders: string[] = [];
  for (const file of walk(join(import.meta.dirname, '..'))) {
    const source = readFileSync(file, 'utf8').replace(/\n\s*/g, ' ');
    for (const match of source.matchAll(/<RefreshControl[^>]*?refreshing=\{([^}]*)\}/g)) {
      if (/isRefetching|isFetching|isLoading/.test(match[1])) offenders.push(`${file}: ${match[1]}`);
    }
  }
  assert.deepEqual(offenders, []);
});
