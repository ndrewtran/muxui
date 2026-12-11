---
id: muxui:guide:foundations-semantic-tokens
---

# Semantic tokens

Semantic tokens describe interface intent. The canonical source covers content, surfaces, borders, actions, feedback, focus, typography, shape, elevation, and motion. Many roles alias reference values, but the semantic name is the contract used by components and application CSS. Semantic roles with `overridePolicy: theme` are the normal theme customization boundary.

Choose the role that matches the job: `content-default` for ordinary text, `content-strong` for headings and labels, `surface-raised` for content above the canvas, and `border-default` for ordinary control and collection edges.

```css
.field {
  color: var(--muxui-semantic-content-default);
  background: var(--muxui-semantic-surface-background);
  border: 1px solid var(--muxui-semantic-border-default);
}

.field:focus-visible {
  outline: 2px solid var(--muxui-semantic-focus-ring);
}
```

`surface.background` remains the page body background contract. Its default may match `surface.canvas`, but the roles stay independent: canvas is the page backdrop, background is the body surface, and raised is content above the canvas. Preserve those distinctions when customizing a theme.

`surface.body-background` was removed in contract 4.0.0. Use `surface.subtle` only when that surface role is the intended contract; canvas, background, and raised remain independent roles.

Read the [token contract migration guide](/token-migration/) for the complete removal map and for roles that intentionally have no replacement.

Modes are declared by the source: light and dark, standard and more contrast, comfortable and compact density, full and reduced motion, and ltr or rtl direction. The compiler validates a requested combination before emitting CSS.

## Tonal action and selection fills

`semantic.action.neutral-background`, `semantic.action.neutral-background-hover`, and `semantic.action.neutral-background-pressed` name the shared neutral action fills used by buttons and disclosure triggers. Their defaults mix `semantic.surface.strong` with transparency at 8%, 12%, and 16%, respectively. Pair these fills with `semantic.content.strong`.

`semantic.surface.raised`, `semantic.surface.subtle` and `semantic.surface.track` are translucent layers of `semantic.color.neutral-30` (the dark track of `semantic.color.neutral-60`), at the strength that paints their former neutral step on the page colour. On the page they look as before; on canvas, inside a subtle panel or on a strong surface they tint what is under them. Anything that covers other content, such as a popup, a dialog, a pinned element, a loading placeholder that stands in for a popup or a badge over an avatar, paints `semantic.surface.raised-opaque` instead: the colour raised paints on the page colour, as one colour (`background-color: var(--muxui-semantic-surface-raised-opaque)`). It is opaque wherever the page colour is; on a translucent page colour it carries that translucency. It is always derived from raised, its tint at the same strength over `semantic.surface.background`, or raised's solid step where raised is solid, so a theme that changes raised moves it too. Use `raised` where a fill may tint what it sits on and `raised-opaque` where nothing under it may show. `semantic.surface.faint` is quieter than raised: half its tint, so it lands halfway between the page colour and raised. Use it for a panel or region that should sit more quietly than raised. It tints what it sits on as raised does and never covers other content. Its default is raised at 50% over transparency (`color-mix(in srgb, var(--muxui-semantic-surface-raised) 50%, transparent)`), so it follows whatever raised is, and a theme may set it on its own. `background`, `canvas`, `muted`, `disabled`, `emphasis`, `strong` and `contrast` stay opaque, and `raised-opaque` is opaque on an opaque page colour. In dark, `content.on-strong` text on a raised or subtle tint over `surface.strong` reaches about 3:1, so use that pairing for large text and UI only.

`semantic.surface.hover` and `semantic.surface.pressed` are translucent layers too, of the theme's mid neutral: `semantic.color.neutral-50` mixed with transparency at 16% and 30% in light, and 12% and 76% in dark. A theme's neutral palette therefore colours them. They tint the surface behind them, so a hovered row is a step darker on a raised or subtle surface than on the page, and disabled fields that take the hover surface follow it too. A fill that must hide what is behind it layers the token over an opaque surface on the same element.

`semantic.selection.background` provides the subtle selected-content fill used by table rows and tree items. Its default mixes `semantic.selection.track` with transparency at 12% and retains ordinary content colours. `semantic.selection.background-strong` remains the separate strong selected-content role.

These are theme-overridable colour tokens. The web transform retains their `color-mix()` expressions, so changing the source colour updates the derived fill. Override the shared role when its treatment should change across consumers. Component-specific mixes remain owned by the component. Transparency blends with the underlying surface, so compare these fills over the surfaces where they will be used.

Common mistake: using `content-muted` for normal-sized input text or treating canvas and raised as interchangeable. Choose a current semantic role by intent.
