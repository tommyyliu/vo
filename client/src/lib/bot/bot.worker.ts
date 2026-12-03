// The bot's worker: the page's requests in, the handler's replies out (./handler.ts). Bundled on its
// own, without Svelte's or SvelteKit's plugins, so nothing it reaches may be a .svelte.ts module or
// import from $app.

import { Handler } from "./handler";
import { loadEngine } from "./load";
import type { Reply, Request } from "./wire";

// The worker's own scope, which the site's types, written for pages, don't describe.
const scope = self as unknown as { postMessage(reply: Reply): void };
const handler = new Handler((reply) => scope.postMessage(reply), loadEngine);
addEventListener("message", (event: MessageEvent<Request>) => handler.handle(event.data));
