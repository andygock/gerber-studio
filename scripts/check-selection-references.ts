import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const directory = resolve('tests/fixtures/selection');
const review = JSON.parse(readFileSync(resolve(directory, 'review.json'), 'utf8')) as {
  status: string;
  reviewer: string;
  files: Record<string, string>;
};
// Approved selection references are frozen by their review receipt; changing an input or expected file
// requires independent re-review and a new recorded hash.
if (review.status !== 'approved' || !review.reviewer)
  throw new Error('Selection reference approval pending.');
for (const [file, expected] of Object.entries(review.files)) {
  if (!/^[a-z0-9.-]+$/.test(file)) throw new Error('Unsafe reference path.');
  const actual = createHash('sha256')
    .update(readFileSync(resolve(directory, file)))
    .digest('hex');
  if (actual !== expected) throw new Error(`Selection reference hash mismatch: ${file}`);
}
console.log(
  `PASS independent F045/F046 approval and ${Object.keys(review.files).length} frozen reference hashes.`,
);
