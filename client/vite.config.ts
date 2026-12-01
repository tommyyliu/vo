import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	// Every page is prerendered except those whose path holds an id, like a challenge's or a game's.
	// For those the server sends 200.html, which boots the app and renders the page in the browser.
	plugins: [sveltekit({ adapter: adapter({ fallback: '200.html' }) })]
});
