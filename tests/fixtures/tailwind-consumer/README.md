# Tailwind consumer proof

This fixture is an isolated consumer build. Tailwind is a fixture-only development dependency; it is not a Mux UI runtime or peer dependency.

```sh
pnpm install --ignore-workspace --offline --ignore-scripts --frozen-lockfile
pnpm check
```

`check.mjs` imports the browser-safe Mux adapter, compiles an `@theme inline` layer with the fixture's pinned Tailwind, and checks the generated color, text, radius, font, weight, line-height, tracking, shadow, duration, easing, and consumer override hooks against the actual Mux component stylesheet. It declares the consumer's own layer order first, so Mux's layers rank below Tailwind's `components` and `utilities`, and checks that order in the output.
