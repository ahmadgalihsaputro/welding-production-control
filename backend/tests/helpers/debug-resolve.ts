import { createRequire } from 'node:module';

const require2 = createRequire(import.meta.url);
console.log('import.meta.url:', import.meta.url);
const generatedPath = require2.resolve('.prisma/client/index.js');
console.log('generatedPath:', generatedPath);