import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, resolve } from 'node:path';

export default function cleanup() {
  const root = process.env.DOCDD_MAPS_E2E_ROOT;
  return () => {
    if (root && dirname(resolve(root)) === resolve(tmpdir()) && /^docdd-maps-browser-[\w-]+$/.test(basename(root))) {
      rmSync(root, { force: true, recursive: true });
    }
  };
}
