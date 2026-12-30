import { z } from 'zod';
import { message } from '@playwright-flutter-web/protocol';
console.log(JSON.stringify(z.toJSONSchema(message, { reused: 'ref' }), null, 2));
