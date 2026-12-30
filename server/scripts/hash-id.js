import { hashAccessId } from '../auth.js';

const input = process.argv.slice(2).join(' ').trim();
if (!input) {
  console.error('Usage: npm run hash-id -- "YourStrongAccessID"');
  process.exit(1);
}

console.log(hashAccessId(input));
