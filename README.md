# NOMAD GRID — Power that packs flat.

Launch site for NOMAD GRID, a fictional ultralight folding solar fabric. The page is built around a real-time
3D model of the product (Three.js, procedurally generated) that carries the story from the packed 280 × 220 × 38 mm
stack, through the strip and fully deployed 1420 × 680 mm surface, to the output module, the laminate layers and
three field scenarios.

## Running locally

```bash
npm install
npm run dev        # http://127.0.0.1:5173
```

Production build and preview:

```bash
npm run build
npm run preview    # serves dist/
```

Checks:

```bash
npm run check      # typecheck + unit tests + production build
```

## Structure

- `index.html` — all copy, sections, forms and the SVG technical-drawing fallback.
- `src/styles/main.css` — design system (paper / carbon / safety-amber), layout, reduced-motion and responsive rules.
- `src/three/` — WebGL engine: one shared renderer scissored into several page regions (`engine.ts`), damped camera
  and constrained orbit per region (`view.ts`), light presets (`lighting.ts`), and the procedural product model
  (`model/`: fold kinematics, panels, connector module, construction sample, props).
- `src/planner/calc.ts` — energy planner calculations (pure, unit-tested).
- `src/ui/` — hero deployment control, scroll-driven story, planner, engineering tabs and annotations, field
  scenarios, reservation form, FAQ, navigation.

Deployment to GitHub Pages builds `dist/` in `.github/workflows/static.yml`.
