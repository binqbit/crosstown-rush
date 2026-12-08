import { fail, readJson, reply, withErrors } from './http.js';

const postKey = 'courier:entry-post';
const title = 'Crosstown Rush • Daily courier puzzle';

async function requireModerator(reddit, context, subredditName) {
  if (!context.userId) throw fail(403, 'Moderator access required.');
  const username = context.username || (await reddit.getUserById(context.userId))?.username;
  if (!username) throw fail(403, 'Moderator access required.');
  const mods = await reddit.getModerators({subredditName, username}).all();
  if (!mods.some(mod => mod.id === context.userId)) {
    throw fail(403, 'Moderator access required.');
  }
}

async function openPost(reddit, redis, context, subredditName) {
  const previous = await redis.get(postKey);
  if (previous) return {navigateTo: 'https://www.reddit.com/comments/' + previous.slice(3)};
  // SDK calls to Reddit and Redis are separate. An expiring lock prevents duplicate
  // posts from simultaneous menu clicks; on a retry first recover any created post.
  const lock = await redis.set(postKey + ':creating', '1', {nx:true, expiration:new Date(Date.now() + 60_000)});
  if (lock !== 'OK') return {showToast:'Post creation is in progress. Open it again in a minute.'};
  const posts = await reddit.getPostsByUser({username:context.appSlug, sort:'new', limit:100}).all();
  const previousPost = posts.find(post => post.subredditName.toLowerCase() === subredditName.toLowerCase()
    && post.title === title && !post.removed && !post.spam && post.authorName !== '[deleted]');
  const post = previousPost ?? await reddit.submitCustomPost({
    subredditName, title, entry:'default', postData:{game:'crosstown-rush'},
    textFallback:{text:'Open this post on reddit.com or in the Reddit app to play today’s courier puzzle. Deliver parcels, buy fuel and compete for the best daily earnings.'}
  });
  await redis.set(postKey, post.id);
  return {navigateTo:'https://www.reddit.com/comments/' + post.id.slice(3)};
}

async function checkAccounts(service, redis, reddit) {
  const cursorKey = 'courier:privacy-cursor';
  const cursor = await redis.get(cursorKey);
  const {userIds, nextCursor} = await service.listAccounts(cursor ?? null, 20);
  for (let i = 0; i < userIds.length; i += 4) {
    const batch = userIds.slice(i, i + 4);
    const users = await Promise.all(batch.map(id => reddit.getUserById(id)));
    for (const [index, id] of batch.entries()) {
      if (!users[index]) {
        const {done} = await service.removeAccount(id, 25);
        if (!done) return; // Repeat this batch until the purge completes.
      }
    }
    // Persist progress between groups so a slow API or interrupted worker can resume.
    if (i + batch.length < userIds.length || nextCursor) await redis.set(cursorKey, batch.at(-1));
  }
  if (!nextCursor) await redis.del(cursorKey);
}

export function createRedditHandler({context, settings, redis, reddit, service}) {
  return withErrors(async (req, res) => {
    const url = new URL(req.url, 'http://devvit.local');
    const path = url.pathname;
    // These jobs maintain installation-local records even if the official
    // community setting changed after those records or posts were created.
    if (req.method === 'POST' && path === '/internal/check-accounts') {
      await service.settleClosedDays(3);
      await checkAccounts(service, redis, reddit);
      return reply(res, 200, {});
    }
    if (req.method === 'POST' && path === '/internal/post-delete') {
      const event = await readJson(req);
      if (event.postId && event.postId === await redis.get(postKey)) await redis.del(postKey);
      return reply(res, 200, {});
    }
    const configured = String(await settings.get('officialSubreddit') ?? '').trim().replace(/^r\//i,'');
    let subredditName = context.subredditName;
    if (configured && !subredditName && context.subredditId) subredditName = (await reddit.getCurrentSubreddit()).name;
    const official = Boolean(configured && subredditName && configured.toLowerCase() === subredditName.toLowerCase());

    if (path.startsWith('/api/')) {
      if (!official) throw fail(403, 'Open Crosstown Rush in its configured official subreddit.');
      const identity = context.userId ? {userId:context.userId, username:context.username} : null;
      const body = await readJson(req);
      return reply(res, 200, await service.handle(req.method, path + url.search, body, identity));
    }
    if (req.method !== 'POST' || !path.startsWith('/internal/')) throw fail(404, 'Route unavailable.');
    if (!official) {
      return reply(res, 200, path.startsWith('/internal/menu/')
        ? {showToast:'Set the app’s officialSubreddit to this community before opening the game.'} : {});
    }
    if (path === '/internal/warm') {
      const {day,open} = await service.handle('GET','/api/today',undefined,null);
      if (!open) console.warn('No qualified daily map for', day);
      return reply(res, 200, {});
    }
    await requireModerator(reddit,context,subredditName);
    if (path === '/internal/menu/create-post') return reply(res, 200, await openPost(reddit,redis,context,subredditName));
    if (path === '/internal/menu/remove-remix') {
      return reply(res, 200, {showForm:{name:'removeRemix',form:{title:'Remove a published remix',acceptLabel:'Remove remix',
        fields:[{name:'day',label:'Original UTC date (YYYY-MM-DD)',type:'string',required:true},
          {name:'id',label:'Remix ID',type:'string',required:true}]}}});
    }
    if (path === '/internal/form/remove-remix') {
      const {day,id} = await readJson(req);
      const {removed} = await service.removeRemix(day,id);
      return reply(res, 200, {showToast:removed ? 'Remix removed from the archive.' : 'No published remix matched that date and ID.'});
    }
    throw fail(404, 'Unknown operation.');
  });
}
