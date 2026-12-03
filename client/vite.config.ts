import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	// Every page is prerendered except those whose path holds an id, like a challenge's or a game's.
	// For those the server sends 200.html, which boots the app and renders the page in the browser.
	plugins: [sveltekit({ adapter: adapter({ fallback: '200.html' }) })],
	build: {
		// Browsers with light-dark(), which the site's colours are written in (src/app.css). For older
		// ones the CSS minifier would rewrite it to follow only the system's setting, and the viewer's
		// own choice of light or dark (lib/scheme.svelte.ts) would do nothing.
		cssTarget: ['chrome123', 'edge123', 'firefox120', 'safari17.5']
	}
});
