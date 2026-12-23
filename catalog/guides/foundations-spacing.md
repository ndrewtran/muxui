---
id: muxui:guide:foundations-spacing
---

# Spacing and dimensions

Reference dimensions provide the shared space and text scales, screen limits, section rhythm, and control metrics. Semantic dimensions give those measurements a job, such as control padding, panel spacing, or minimum target size. Some dimensions include a fluid recipe; the static value is the default and responsive output is explicitly opt-in.

Every dimension of the default theme sits on a 4px grid: spacing, sizes and radii are multiples of 4px, text sizes are even below 24px and multiples of 4px from there, and each text size has a fixed line height that is a multiple of 4px. The spacing scale runs 4, 8, 12, 16, 20, 28, 40, 56, 80, 112 and 160px from `space-4xs` to `space-4xl`, and section spacing 40, 80, 112, 160 and 224px. Only 1px and 2px hairlines, the 9999px pill radius, shadows, transforms, letter spacing and screen limits stay off the grid. Responsive sizes need not sit on the grid between the ends of their range; responsive line heights round to it. In component CSS, round a length that no token describes to the nearest multiple of 4px. The 6px between an `xs` Button's icon and its label is a deliberate exception.

Use the spacing scale to create rhythm, then use a semantic role when one exists. Interactive controls have three shared targets: `semantic.control.size-sm` is 32px, `semantic.control.size-md` is 36px and the default, and `semantic.control.size-lg` is 40px. `semantic.control.size-xs`, 24px, is for Button and IconButton only.

```css
.toolbar {
  gap: var(--muxui-reference-dimension-space-s);
}

button {
  min-block-size: var(--muxui-semantic-control-size-md);
  padding-inline: var(--muxui-semantic-control-padding-inline);
}
```

Contract 4.0.0 removes the unused `semantic.layout.navigation-inset-block` (6px) and `semantic.layout.content-row-min-height` (28px) roles. They have no equivalent replacement. Choose component-owned geometry only after identifying the layout contract that actually consumes it. `semantic.layout.navigation-inset-inline` and the other active geometry, density, and fluid roles remain independent.

The explorer uses rulers and actual control specimens, rather than presenting dimensions as an undifferentiated table. Text-bearing controls may grow with larger text. Textareas, cards, tables, calendars, and other content-driven surfaces do not inherit the control target.

Common mistake: imposing 36px on every rectangle, or replacing a retired geometry role with a similar-looking spacing value. A control target applies to an actionable part, not its surrounding panel, grid, table, or calendar container.
