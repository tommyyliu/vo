<script lang="ts">
	// Vo's mark, from voronoi_go's v3 site (client/scripts/logo/logo.py there): four stones in a
	// diamond, two Black and two White, on the land the rules settle for them, cut by a seam where
	// the two sides meet. Its colours follow the scheme the site is in (lib/scheme.svelte.ts), as
	// that site's logo-on-light.svg and logo-on-dark.svg do. static/favicon.svg is the land alone.
</script>

<svg viewBox="-2.12 -2.8521 4.24 5.7041" aria-hidden="true"><defs><clipPath id="vo-mark-b"><polygon points="51.9615,-30.5774 0,-0.5774 0,0.5774 -51.9615,30.5774 -81.9615,-21.3842 21.9615,-82.5389"/></clipPath><clipPath id="vo-mark-w"><polygon points="51.9615,-30.5774 0,-0.5774 0,0.5774 -51.9615,30.5774 -21.9615,82.5389 81.9615,21.3842"/></clipPath><mask id="vo-mark-seam" maskUnits="userSpaceOnUse" x="-90" y="-90" width="180" height="180"><rect x="-90" y="-90" width="180" height="180" fill="#fff"/><polyline points="-51.9615,30.5774 0,0.5774 0,-0.5774 51.9615,-30.5774" fill="none" stroke="#000" stroke-width="0.22"/></mask></defs><g mask="url(#vo-mark-seam)"><g clip-path="url(#vo-mark-b)"><g class="black-land"><circle cx="0" cy="-1.7321" r="1"/><circle cx="-1" cy="0" r="1"/><circle cx="1" cy="0" r="1"/><circle cx="0" cy="1.7321" r="1"/><polygon points="0,-1.7321 -1,0 1,0"/><polygon points="-1,0 1,0 0,1.7321"/><polygon points="-0.5,-0.866 -1,-1.7321 -1,-1.1547 -1.5,-0.866"/><polygon points="0.5,-0.866 1,-1.7321 1,-1.1547 1.5,-0.866"/><polygon points="-0.5,0.866 -1.5,0.866 -1,1.1547 -1,1.7321"/><polygon points="0.5,0.866 1.5,0.866 1,1.1547 1,1.7321"/></g></g><g clip-path="url(#vo-mark-w)"><g class="white-land"><circle cx="0" cy="-1.7321" r="1"/><circle cx="-1" cy="0" r="1"/><circle cx="1" cy="0" r="1"/><circle cx="0" cy="1.7321" r="1"/><polygon points="0,-1.7321 -1,0 1,0"/><polygon points="-1,0 1,0 0,1.7321"/><polygon points="-0.5,-0.866 -1,-1.7321 -1,-1.1547 -1.5,-0.866"/><polygon points="0.5,-0.866 1,-1.7321 1,-1.1547 1.5,-0.866"/><polygon points="-0.5,0.866 -1.5,0.866 -1,1.1547 -1,1.7321"/><polygon points="0.5,0.866 1.5,0.866 1,1.1547 1,1.7321"/></g></g></g><circle cx="0" cy="-1.7321" r="0.565" class="black"/><circle cx="-1" cy="0" r="0.565" class="black"/><circle cx="1" cy="0" r="0.565" class="white"/><circle cx="0" cy="1.7321" r="0.565" class="white"/></svg>

<style>
	svg {
		display: block;
		height: 1.15em;
		width: auto;
		aspect-ratio: 4.24 / 5.7041;
	}

	.black-land {
		fill: light-dark(#7c97c6, #607eaf);
	}

	.white-land {
		fill: light-dark(#dba768, #c2a26e);
	}

	.black,
	.white {
		stroke-width: 0.07;
	}

	.black {
		fill: light-dark(#1f232a, #0b0d11);
		stroke: light-dark(rgb(20 22 28 / 0.7), rgb(255 255 255 / 0.5));
	}

	.white {
		fill: light-dark(#fffdf8, #f6f2e9);
		stroke: light-dark(rgb(20 22 28 / 0.7), rgb(0 0 0 / 0.5));
	}
</style>
