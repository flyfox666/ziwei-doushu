import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

// All model fixtures run outside the user's data/config directory.
export async function withModelTestDirectory(test: () => Promise<void>) {
  const original = process.cwd();
  const base = resolve(tmpdir());
  const directory = mkdtempSync(join(base, 'ziwei-model-test-'));
  try {
    process.chdir(directory);
    await test();
  } finally {
    process.chdir(original);
    if (dirname(directory) === base) rmSync(directory, { recursive: true, force: true });
  }
}
