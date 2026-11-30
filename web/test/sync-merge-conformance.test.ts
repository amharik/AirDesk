import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mergeWorkspaceSnapshots } from '../src/sync';
import type { WorkspaceSnapshot } from '../src/sync';

interface MergeFixtureCase {
  id: string;
  local: WorkspaceSnapshot;
  remote: WorkspaceSnapshot;
  expectedFields: Record<string, unknown>;
}

const fixture = JSON.parse(
  readFileSync(
    join(process.cwd(), '..', 'protocol', 'fixtures', 'sync', 'merge-snapshots-v1.json'),
    'utf8'
  )
) as { cases: MergeFixtureCase[] };

describe('shared core snapshot merge fixture', () => {
  it('runs every merge-snapshots-v1 case through the native merge', () => {
    expect(fixture.cases.length).toBeGreaterThan(0);

    for (const testCase of fixture.cases) {
      const forward = mergeWorkspaceSnapshots(testCase.local, testCase.remote);
      const reverse = mergeWorkspaceSnapshots(testCase.remote, testCase.local);

      if (forward.status === 'conflict' || forward.status === 'rejected') {
        expect(reverse.status).toBe(forward.status);
      } else {
        expect(['applied', 'unchanged']).toContain(reverse.status);
      }

      expect(forward.snapshot.fields).toEqual(testCase.expectedFields);
    }
  });
});
