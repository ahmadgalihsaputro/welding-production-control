import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require2 = createRequire(import.meta.url);
const envUrl = new URL('../../src/config/env.ts', import.meta.url).href;
console.log('envUrl:', envUrl);

const generatedPath = require2.resolve('.prisma/client/index.js');
const generatedUrl = pathToFileURL(generatedPath).href;
console.log('generatedUrl:', generatedUrl);

console.log('Are they equal?', envUrl === generatedUrl);