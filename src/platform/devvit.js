import { context, createServer, getServerPort, reddit, redis, settings } from '@devvit/web/server';
import { createService } from '../authority/service.js';
import { createRedisStore } from '../authority/redis.js';
import { createRedditHandler } from './reddit.js';

const service = createService(createRedisStore(redis));
createServer(createRedditHandler({context, reddit, redis, settings, service})).listen(getServerPort());
