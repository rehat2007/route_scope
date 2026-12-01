import { parseFile } from '../src/parser.js';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/inspect-parser.js <file>');
  process.exit(1);
}

const parsed = await parseFile(file, { cwd: process.cwd() });
console.log(JSON.stringify(parsed, null, 2));
