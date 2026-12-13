// Joins the preset theme stylesheets into themes.css's body. Each preset's body holds its light blocks, then its dark
// blocks in a dark @scope; the result keeps every light block first and every dark block once in one dark scope.
const darkScopeOpen = "\n\n@scope ([data-muxui-color-scheme='dark']) to ([data-muxui-color-scheme]) {\n";

/** @param {{ preset: { id: string }, stylesheet: { body: string, responsive: string } }[]} compilations */
export function themeCssBodyOf(compilations) {
  const parts = compilations.map(({ preset, stylesheet: { body, responsive } }) => {
    // A preset that scales a typography length has a responsive block beside its body, which this join would drop.
    if (responsive !== '') throw new Error(`MUXUI_REACT_THEME_RESPONSIVE_BLOCK_UNSUPPORTED: ${preset.id}`);
    const at = body.indexOf(darkScopeOpen);
    if (at === -1 || !body.endsWith('\n}')) throw new Error(`MUXUI_REACT_THEME_DARK_SCOPE_MISSING: ${preset.id}`);
    return { light: body.slice(0, at), dark: body.slice(at + darkScopeOpen.length, -'\n}'.length) };
  });
  return `${parts.map(({ light }) => light).join('\n\n')}${darkScopeOpen}${parts.map(({ dark }) => dark).join('\n\n')}\n}`;
}
