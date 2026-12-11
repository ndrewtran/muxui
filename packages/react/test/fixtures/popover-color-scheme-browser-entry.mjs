import React from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import '/generated/styles.css';
import '/generated/themes.css';
import { PopoverColorSchemeFixture } from './popover-color-scheme-fixture.mjs';

// The page picks the Popover's scheme with ?cs=, opens it with ?open=1, and hydrates server markup with ?hydrate=1.
// ?around= takes JSON attributes for the trigger's scope, and ?anchor= JSON attributes for a scope holding an anchor,
// which ?late=1 mounts only when the page calls showAnchor().
const params = new URLSearchParams(location.search);
const json = (name) => params.has(name) ? JSON.parse(params.get(name)) : undefined;
const element = React.createElement(PopoverColorSchemeFixture, { colorScheme: params.get('cs') ?? undefined, defaultOpen: params.get('open') === '1', triggerScope: json('around'), anchorScope: json('anchor'), lateAnchor: params.get('late') === '1' });
const host = document.getElementById('root');
if (params.get('hydrate') === '1') hydrateRoot(host, element);
else createRoot(host).render(element);
