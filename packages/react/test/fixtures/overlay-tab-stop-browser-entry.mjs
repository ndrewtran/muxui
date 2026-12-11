import React from 'react';
import { createRoot } from 'react-dom/client';
import '/generated/styles.css';
import { OverlayTabStopFixture } from './overlay-tab-stop-fixture.mjs';

// The page picks the Popover's content with ?content=text|text-short|link|textarea|disabled|button|inner|wide|wide-short|reverse|shadow|slotted, makes it
// modal with ?modal=true, sets its colorScheme with ?colorScheme=light|dark|inherit, and the wide line's dir with ?dir.
const params = new URLSearchParams(location.search);
const element = React.createElement(OverlayTabStopFixture, { content: params.get('content') ?? 'text', modal: params.get('modal') === 'true', colorScheme: params.get('colorScheme') ?? undefined, dir: params.get('dir') ?? undefined });
createRoot(document.getElementById('root')).render(element);
