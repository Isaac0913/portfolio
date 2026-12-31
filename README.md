# Isaac Chong, portfolio

One page, one unbroken camera dive beside a giant braid of glass strands, through six worlds of light. Built with Vite, TypeScript, Three.js, GSAP and Lenis.

## Run it

```bash
npm install
npm run dev      # local dev server at http://localhost:5173
npm run build    # production build into dist/
npm run preview  # serve the production build at http://localhost:4173
```

## Fill in your content

- **Projects:** `src/data/projects.ts`. Covers are drawn in code from the title, so there are no images to make. While a title is still `[bracketed]` the page shows "Project one", "Project two" and so on instead.
- **Everything else:** search `index.html` for `class="placeholder"`. Each one is a `[bracketed]` value to replace. Remove the `placeholder` class once the value is real.
- **Email:** change it once, on the `#contact-email` link (both `href` and text). The copy button reads it from there.
- **Skills:** the Stack section in `index.html`. Keep five rows: each one lights its own strand. The list is a starting guess, so check it, then delete the `[Confirm skills]` line.

## Change the look

- World colours: `PALETTES` in `src/world/types.ts`, the matching text colours in `src/styles/tokens.css`, extra hues in `src/world/air/moods.ts`.
- Glass strand colours: `src/world/braid/tints.ts`. Slab colours: `SLAB_COLORS` in `src/world/types.ts`.
- Camera shots per section: `src/world/engine/camera.ts`.

## Deploy

`npm run build` writes plain static files to `dist/`. Upload that folder to any host (Vercel, Netlify, GitHub Pages, cPanel, nginx). Paths are relative, so a subfolder works too.

Before you share the link, replace `https://your-domain.example` in the `og:url` and `og:image` tags of `index.html` with your real address. Chat apps and LinkedIn read the preview picture (`public/og.jpg`) from there.

## Accessibility and fallbacks

- `prefers-reduced-motion` shows one still per section and the projects as a plain list.
- Without WebGL every section paints its own gradient and the page stays fully usable.
- Render resolution adapts to the graphics card; phones get fewer particles and fibres.
- To check the fallbacks on any machine, open the page with `?motion=reduced` or `?webgl=0`.
