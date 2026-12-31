import { afterAll } from 'vitest';
import { cacheService } from '../src/services/cache.service';

afterAll(async () => {
  await cacheService.disconnect();
});
