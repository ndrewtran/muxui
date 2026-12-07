/**
 * Runs in the browser. Audits authored paint values, not antialiased pixels.
 *
 * `tokens` is the canonical token graph of the page's colour scheme. `schemeTokens` (`{ light, dark }`, each a token graph)
 * lets an element inside a nested `data-muxui-color-scheme` scope, such as a Popover with colorScheme, be read against the
 * graph of its own scheme, because a token alias such as neutral-default-100 resolves to another colour there. An element
 * outside any nested scope is read against `tokens`, as before.
 */
export function collectStorybookPaints({ tokens, scope = 'manager', canvasPaints = [], schemeTokens }) {
  const probe = document.createElement('span');
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none';
  document.body.append(probe);
  const problems = [];
  const paints = new Map();
  const media = new Set();
  // These exact Mux parts paint user-selected colors. Only their listed paint
  // properties may be dynamic; descendants and ordinary component chrome stay audited.
  const dynamicColorParts = [
    ['.muxui-color-area[data-muxui-color-paint="area"]', ['background-color', 'background-image']],
    ['.muxui-color-area__thumb[data-muxui-color-paint="sample"]', ['background-color']],
    ['.muxui-color-slider__track[data-muxui-color-paint="track"]', ['background-image']],
    ['.muxui-color-slider__thumb-face[data-muxui-color-paint="sample"]', ['background-color']],
    ['.muxui-color-wheel__track[data-muxui-color-paint="track"]', ['background-image']],
    ['.muxui-color-wheel__thumb-face[data-muxui-color-paint="sample"]', ['background-color']],
    ['.muxui-color-swatch[data-muxui-color-paint="sample"]', ['background-color', 'background-image']],
    // A theme swatch paints the preset's own action background, which the preset carries inline.
    ['.muxui-theme-picker__swatch[data-muxui-color-paint="sample"]', ['background-color']],
  ];

  function ownsDynamicColorPaint(element, pseudo, property) {
    return !pseudo && dynamicColorParts.some(([selector, properties]) => (
      properties.includes(property) && element.matches(selector)
    ));
  }

  function ownsColorAreaBlend(element, pseudo, value) {
    return !pseudo
      && element.matches('.muxui-color-area[data-muxui-color-paint="area"]')
      && value.split(',').every((mode) => mode.trim() === 'screen');
  }

  function normalize(value) {
    if (!CSS.supports('color', value)) throw new Error(`Invalid colour: ${value}`);
    probe.style.setProperty('color', value, 'important');
    let computed = getComputedStyle(probe).color;
    if (!/^rgba?\(/u.test(computed) && !/^color\(srgb /u.test(computed)) {
      probe.style.setProperty('color', `rgb(from ${value} r g b / alpha)`, 'important');
      computed = getComputedStyle(probe).color;
    }
    const rgb = computed.match(/^rgba?\(([^)]+)\)$/u);
    const srgb = computed.match(/^color\(srgb ([^)]+)\)$/u);
    if (!rgb && !srgb) throw new Error(`Unsupported computed colour: ${computed}`);
    const channels = (rgb ?? srgb)[1].split(/[\s,/]+/u).filter(Boolean).map(Number);
    if (channels.some((channel) => !Number.isFinite(channel))) throw new Error(`Invalid colour channels: ${computed}`);
    const [r, g, b, alpha = 1] = channels;
    return [r, g, b].map((channel) => Math.round(channel * (srgb ? 255 : 1) * 10000) / 10000)
      .concat(Math.round(alpha * 10000) / 10000).join(',');
  }

  function tokenColorExpression(token, tokensById, seen = new Set()) {
    if (!token.mix) return token.value;
    if (seen.has(token.id)) throw new Error(`Cyclic token colour mix: ${token.id}`);
    const source = tokensById.get(token.mix.token);
    if (!source) throw new Error(`Missing token colour mix source: ${token.mix.token}`);
    const next = new Set(seen).add(token.id);
    // The second colour is a hex literal or another token's id.
    const other = token.mix.color.startsWith('#') ? token.mix.color : tokensById.get(token.mix.color);
    if (!other) throw new Error(`Missing token colour mix source: ${token.mix.color}`);
    const otherExpression = typeof other === 'string' ? other : tokenColorExpression(other, tokensById, next);
    return `color-mix(in ${token.mix.space}, ${tokenColorExpression(source, tokensById, next)} ${token.mix.weight * 100}%, ${otherExpression})`;
  }

  function applyAlpha(key, alpha) {
    if (alpha === 1) return key;
    const channels = key.split(',').map(Number);
    const combinedAlpha = channels[3] * alpha;
    // Match CSSOM's computed-color serialization, including its alpha quantization.
    return normalize(`rgba(${channels.slice(0, 3).join(' ')} / ${combinedAlpha})`);
  }

  // The canonical colours and shadow effects one token graph allows.
  function canonicalSetsOf(graph, name) {
    const canonical = new Map();
    const effects = new Map();
    const tokensById = new Map(Object.values(graph).map((token) => [token.id, token]));
    for (const token of Object.values(graph)) {
      if (token.type === 'color') {
        // The 30% neutral focus halo is a canonical shadow effect, not a palette colour: it is accepted on shadows only.
        const colours = token.id === 'semantic.focus.neutral-halo' ? effects : canonical;
        colours.set(normalize(token.value), token.id);
        // The token CSS generator emits mix tokens as color-mix(), which keeps
        // fractional channels that the compiled hex token value rounds away.
        if (token.mix) colours.set(normalize(tokenColorExpression(token, tokensById)), token.id);
      }
      if (token.type === 'effect' && token.value?.kind === 'shadow') {
        for (const layer of token.value.layers) {
          effects.set(applyAlpha(normalize(layer.color.value), layer.color.alpha ?? 1), token.id);
        }
      }
    }

    // Authored exception until the inline Banner's edge moves onto tokens (#542): banner.css draws it as the tone's icon
    // colour at 20%, which no token holds. Keyed by tone, so only that tone's own edge is accepted (see bannerEdgeToken).
    const bannerEdges = new Map();
    for (const [tone, tokenId] of bannerEdgeIconTokens) {
      const token = graph[tokenId];
      if (token?.type === 'color') {
        bannerEdges.set(tone, { key: normalize(`color-mix(in srgb, ${tokenColorExpression(token, tokensById)} 20%, transparent)`), tokenId: token.id });
      }
    }
    return { name, canonical, effects, bannerEdges };
  }

  // The icon token each tone's --muxui-banner-icon names in banner.css. Neutral is the base rule's default.
  const bannerEdgeIconTokens = [
    ['neutral', 'semantic.content.secondary'],
    ['brand', 'component.taggroup.brand-foreground'],
    ['success', 'component.taggroup.success-foreground'],
    ['warning', 'component.taggroup.warning-foreground'],
    ['danger', 'component.taggroup.error-foreground'],
  ];

  // The token behind an inline Banner's own border colour, when the colour is its tone's edge mix. Anything else is undefined.
  function bannerEdgeToken(element, pseudo, property, key, sets) {
    if (pseudo || !/^border-(?:top|right|bottom|left)-color$/u.test(property)) return undefined;
    if (!element.matches('.muxui-banner[data-muxui-placement="inline"]')) return undefined;
    // Banner always writes its tone, neutral included, so an element without one is not a Banner's edge.
    const edge = sets.bannerEdges.get(element.getAttribute('data-muxui-tone'));
    return edge?.key === key ? edge.tokenId : undefined;
  }

  // An Avatar's disc is its own text colour at 5% (supplemental/styles.css). When the disc is that mix of a token-backed text
  // colour, this is the text colour's token. Anything else is undefined.
  function avatarDiscToken(element, pseudo, property, key, sets) {
    if (pseudo || property !== 'background-color' || !element.matches('.muxui-avatar')) return undefined;
    const { color } = getComputedStyle(element);
    const token = sets.canonical.get(normalize(color));
    return token && normalize(`color-mix(in srgb, ${color} 5%, transparent)`) === key ? token : undefined;
  }

  const pageSets = canonicalSetsOf(tokens, 'page');
  const { canonical } = pageSets;
  const nestedSets = new Map(Object.entries(schemeTokens ?? {}).map(([scheme, graph]) => [scheme, canonicalSetsOf(graph, scheme)]));

  // The sets an element is read against: its own scheme's inside a nested colour scheme scope, else the page's.
  function setsFor(element) {
    const owner = element.closest('[data-muxui-color-scheme]');
    if (!owner || owner === document.documentElement) return pageSets;
    return nestedSets.get(owner.getAttribute('data-muxui-color-scheme')) ?? pageSets;
  }

  function describe(element, pseudo) {
    const owner = element.parentElement?.closest('[aria-label],[data-testid],[role], [id]');
    return `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''}`
      + `${element.localName === 'use' ? `[href="${element.getAttribute('href') ?? element.getAttribute('xlink:href')}"]` : ''}`
      + `${element.getAttribute('data-testid') ? `[data-testid="${element.getAttribute('data-testid')}"]` : ''}`
      + `${element.getAttribute('aria-label') ? `[aria-label="${element.getAttribute('aria-label')}"]` : ''}`
      + `${pseudo} ${element.textContent?.trim().replace(/\s+/gu, ' ').slice(0,60) ?? ''}`
      + `${owner ? ` (in ${owner.tagName.toLowerCase()}#${owner.id} ${owner.getAttribute('aria-label') ?? owner.getAttribute('role') ?? owner.getAttribute('data-testid') ?? ''})` : ''}`;
  }

  function add(element, pseudo, property, value, alpha = 1) {
    if (value === 'none' || value === 'auto') return;
    if (ownsDynamicColorPaint(element, pseudo, property)) return;
    let key;
    try {
      key = applyAlpha(normalize(value), alpha);
    }
    catch (error) {
      problems.push({ element: describe(element, pseudo), property, value, reason: error.message });
      return;
    }
    if (key.endsWith(',0')) return;
    const sets = setsFor(element);
    const owned = sets.canonical.get(key) ?? (/shadow/iu.test(property) ? sets.effects.get(key) : undefined);
    const edge = owned ? undefined : bannerEdgeToken(element, pseudo, property, key, sets);
    const disc = owned || edge ? undefined : avatarDiscToken(element, pseudo, property, key, sets);
    const token = owned ?? edge ?? disc;
    // A Banner edge or an Avatar disc is accepted per element, so it never shares an entry with the same colour painted elsewhere.
    const id = `${property}|${key}|${sets.name}${edge ? '|banner-edge' : ''}${disc ? '|avatar-disc' : ''}`;
    const paint = paints.get(id) ?? { property, value, rgba: key, token, count: 0, examples: [] };
    paint.count += 1;
    if (paint.examples.length < 3) paint.examples.push(describe(element, pseudo));
    paints.set(id, paint);
  }

  function compound(element, pseudo, property, value, alpha = 1) {
    if (value === 'none') return;
    // Computed gradients and shadows serialize their colour stops as functions.
    const start = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\(/gu;
    let found = 0;
    for (let match; (match = start.exec(value));) {
      let depth = 1;
      let end = start.lastIndex;
      while (end < value.length && depth > 0) {
        if (value[end] === '(') depth += 1;
        if (value[end] === ')') depth -= 1;
        end += 1;
      }
      add(element, pseudo, property, value.slice(match.index, end), alpha);
      found += 1;
      start.lastIndex = end;
    }
    if (/url\(/u.test(value)) media.add(value);
    if (!found && !/url\(/u.test(value)) {
      problems.push({ element: describe(element, pseudo), property, value, reason: 'Unparsed paint expression' });
    }
  }

  function filter(element, pseudo, property, value) {
    if (value === 'none') return;
    if (/drop-shadow\(/u.test(value)) compound(element, pseudo, `${property}-shadow`, value);
    // Blur moves existing paint; other filters manufacture new colours.
    if (/\b(?:brightness|contrast|grayscale|hue-rotate|invert|opacity|saturate|sepia|url)\(/u.test(value)) {
      problems.push({ element: describe(element, pseudo), property, value, reason: 'Colour-transforming filter requires a token-owned effect' });
    }
  }

  function svgPaint(element, property, value, alpha = 1, seen = new Set()) {
    const reference = value.match(/^url\(["']?([^"')]+)["']?\)/u);
    if (!reference) { add(element, '', property, value, alpha); return; }
    const id = reference[1].split('#')[1];
    const server = id && document.getElementById(id);
    if (!server || seen.has(server)) {
      problems.push({ element: describe(element, ''), property, value, reason: 'Unresolved or cyclic SVG paint server' });
      return;
    }
    seen.add(server);
    if (server.matches('linearGradient,radialGradient')) {
      const stops = server.querySelectorAll('stop');
      if (!stops.length) {
        const href = server.getAttribute('href') ?? server.getAttribute('xlink:href');
        if (href) svgPaint(element, property, `url(${href})`, alpha, seen);
        else problems.push({ element: describe(element, ''), property, value, reason: 'SVG gradient has no resolvable stops' });
      }
      for (const stop of stops) {
        const style = getComputedStyle(stop);
        add(element, '', `${property}-stop-color`, style.stopColor, alpha * Number(style.stopOpacity));
      }
    } else {
      problems.push({ element: describe(element, ''), property, value, reason: `Unsupported SVG paint server: ${server.localName}` });
    }
  }

  function visible(element) {
    if (element === probe || element.closest('script,style,template,defs,symbol,clipPath,mask')) return false;
    if (scope === 'docs' && element.closest('.muxui-storybook-surface')) return false;
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    for (let parent = element; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
      if (style.clip === 'rect(0px, 0px, 0px, 0px)' || style.clipPath === 'inset(50%)') return false;
    }
    return true;
  }

  // The largest decoded image the audit reads pixel by pixel. A bigger one stays unverified.
  const maxAuditedImagePixels = 4096;

  // The distinct opaque pixel colours of a small decoded image, or null when its pixels cannot be read. A fully
  // transparent image has none, so it paints nothing. naturalWidth and naturalHeight are corrected for the density of
  // a srcset or picture candidate, or of a served image's Content-DPR header, so a canvas sized to them resamples the
  // bitmap and averages its real pixels into other colours. Only an img whose whole PNG is in its own data URL, with no
  // candidates, has no header or source choice that can change its size; every other image is left unverified.
  function decodedPixelColours(element) {
    if (element.localName !== 'img' || !element.complete || !element.naturalWidth || !element.naturalHeight) return null;
    if (!element.currentSrc.startsWith('data:image/png') || element.srcset || element.sizes || element.closest('picture')) return null;
    if (element.naturalWidth * element.naturalHeight > maxAuditedImagePixels) return null;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = element.naturalWidth;
      canvas.height = element.naturalHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) return null;
      context.drawImage(element, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      const colours = new Set();
      for (let index = 0; index < data.length; index += 4) {
        if (data[index + 3] !== 0) colours.add(`rgba(${data[index]}, ${data[index + 1]}, ${data[index + 2]}, ${data[index + 3] / 255})`);
      }
      return [...colours];
    } catch {
      return null;
    }
  }

  // An image is verified when every pixel of its decoded source is transparent or a canonical token colour, so its
  // paint is audited like any authored colour. Anything else, such as a photo, a large or cross-origin image, or an
  // antialiased edge, stays unverified in `media`. Display-time resampling is not audited, as for every other paint.
  function hasVerifiedPixels(element) {
    const colours = decodedPixelColours(element);
    if (colours === null || !colours.every((colour) => canonical.has(normalize(colour)))) return false;
    for (const colour of colours) add(element, '', 'image-pixel', colour);
    return true;
  }

  let elements = 0;
  function inspect(element, pseudo = '') {
    const style = getComputedStyle(element, pseudo);
    if (pseudo && (style.content === 'none' || style.content === 'normal' || style.display === 'none')) return;
    const text = pseudo ? style.content.replace(/^["']|["']$/gu, '').trim() && !style.content.startsWith('url(')
      : [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim());
    if (text || element.matches('input,textarea,select')) {
      add(element, pseudo, 'color', style.color);
      if (style.textDecorationLine !== 'none') add(element, pseudo, 'text-decoration-color', style.textDecorationColor);
      compound(element, pseudo, 'text-shadow', style.textShadow);
      add(element, pseudo, '-webkit-text-fill-color', style.webkitTextFillColor);
      if (parseFloat(style.webkitTextStrokeWidth)) add(element, pseudo, '-webkit-text-stroke-color', style.webkitTextStrokeColor);
    }
    add(element, pseudo, 'background-color', style.backgroundColor);
    compound(element, pseudo, 'background-image', style.backgroundImage);
    if (style.borderImageSource !== 'none') compound(element, pseudo, 'border-image-source', style.borderImageSource);
    if (style.listStyleImage !== 'none') media.add(style.listStyleImage);
    compound(element, pseudo, 'box-shadow', style.boxShadow);
    if (!pseudo && style.scrollbarColor !== 'auto'
      && (element.scrollHeight > element.clientHeight || element.scrollWidth > element.clientWidth)) {
      compound(element, '', 'scrollbar-color', style.scrollbarColor);
    }
    filter(element, pseudo, 'filter', style.filter);
    filter(element, pseudo, 'backdrop-filter', style.backdropFilter);
    for (const property of ['mix-blend-mode', 'background-blend-mode']) {
      const value = style.getPropertyValue(property);
      if (value.split(',').some((mode) => mode.trim() !== 'normal')
        && !(property === 'background-blend-mode' && ownsColorAreaBlend(element, pseudo, value))) {
        problems.push({ element: describe(element, pseudo), property, value, reason: 'Blending manufactures colours outside token paint values' });
      }
    }
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      if (parseFloat(style[`border${side}Width`]) > 0 && !['none', 'hidden'].includes(style[`border${side}Style`])) {
        add(element, pseudo, `border-${side.toLowerCase()}-color`, style[`border${side}Color`]);
      }
    }
    if (parseFloat(style.outlineWidth) > 0 && style.outlineStyle !== 'none') add(element, pseudo, 'outline-color', style.outlineColor);
    if (element.matches('input,textarea') && element === document.activeElement) add(element, pseudo, 'caret-color', style.caretColor);
    if (element.matches('input[type=checkbox],input[type=radio],input[type=range]') && style.appearance !== 'none') {
      if (style.accentColor === 'auto') problems.push({ element: describe(element, pseudo), property: 'accent-color', value: 'auto', reason: 'Native control has no authored accent colour' });
      else add(element, pseudo, 'accent-color', style.accentColor);
    }
    // SVG wrappers have unused default black fills. Only geometry paints them.
    if (!pseudo && element.matches('path,circle,ellipse,rect,line,polyline,polygon,text')) {
      if (style.fill !== 'none' && style.fillOpacity !== '0') svgPaint(element, 'fill', style.fill, Number(style.fillOpacity));
      if (style.stroke !== 'none' && style.strokeOpacity !== '0' && parseFloat(style.strokeWidth)) svgPaint(element, 'stroke', style.stroke, Number(style.strokeOpacity));
    }
    if (!pseudo && element.localName === 'use') {
      const href = element.getAttribute('href') ?? element.getAttribute('xlink:href');
      const target = href?.startsWith('#') ? document.getElementById(href.slice(1)) : null;
      if (!target) problems.push({ element: describe(element, ''), property: 'svg-use', value: href, reason: 'Unresolved SVG paint source' });
      else for (const shape of [target, ...target.querySelectorAll('path,circle,ellipse,rect,line,polyline,polygon,text')].filter((node) => node.matches('path,circle,ellipse,rect,line,polyline,polygon,text'))) {
        function inherited(property) {
          for (let ancestor = shape; ancestor; ancestor = ancestor.parentElement) {
            const value = ancestor.style.getPropertyValue(property) || ancestor.getAttribute(property);
            if (value) return value;
            if (ancestor === target) break;
          }
          return style.getPropertyValue(property);
        }
        for (const property of ['fill', 'stroke']) {
          const value = inherited(property);
          const opacity = Number(inherited(`${property}-opacity`));
          if (value === 'none' || opacity === 0 || (property === 'stroke' && !parseFloat(inherited('stroke-width')))) continue;
          svgPaint(element, property, value === 'currentColor' ? style.color : value, opacity);
        }
      }
    }
  }

  for (const element of [document.documentElement, document.body, ...document.body.querySelectorAll('*')]) {
    if (!visible(element)) continue;
    elements += 1;
    inspect(element);
    if (element.matches('img,video,object,embed,input[type="image"],svg image')) {
      if (!hasVerifiedPixels(element)) {
        media.add(`${element.localName}: ${element.currentSrc || element.src || element.data || element.getAttribute('href') || element.getAttribute('xlink:href') || '(unresolved source)'}`);
      }
    }
    if (element.localName === 'canvas') {
      const recorded = canvasPaints.filter((paint) => paint.id === element.id);
      if (!recorded.length) problems.push({ element: describe(element, ''), property: 'canvas', reason: 'Canvas drawing colours were not recorded' });
      for (const paint of recorded) {
        add(element, '', `canvas-${paint.property}`, paint.value, paint.alpha);
        if (paint.composite !== 'source-over') problems.push({ element: describe(element, ''), property: 'canvas-composite', value: paint.composite });
      }
    }
    inspect(element, '::before');
    inspect(element, '::after');
    if (element.matches('input[placeholder],textarea[placeholder]') && !element.value) {
      add(element, '::placeholder', 'color', getComputedStyle(element, '::placeholder').color);
    }
    if (getComputedStyle(element).display === 'list-item' && getComputedStyle(element).listStyleType !== 'none') {
      add(element, '::marker', 'color', getComputedStyle(element, '::marker').color);
    }
    const selection = document.getSelection();
    if (selection?.rangeCount && !selection.isCollapsed && selection.containsNode(element, true)
      && [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim())) {
      const style = getComputedStyle(element, '::selection');
      add(element, '::selection', 'color', style.color);
      add(element, '::selection', 'background-color', style.backgroundColor);
      compound(element, '::selection', 'text-shadow', style.textShadow);
    }
  }
  probe.remove();
  const values = [...paints.values()];
  return { elements, paintValues: values.length, paintOccurrences: values.reduce((sum, paint) => sum + paint.count, 0),
    nonToken: values.filter((paint) => !paint.token), problems, media: [...media], paints: values };
}
