import React from 'react';
import { createRoot } from 'react-dom/client';
import '/generated/styles.css';
import { OverlayTabStopFixture } from './overlay-tab-stop-fixture.mjs';

// The page picks the Popover's content with ?content=text|text-short|link|textarea|disabled, makes it modal with
// ?modal=true, and sets its colorScheme with ?colorScheme=light|dark|inherit.
const params = new URLSearchParams(location.search);
const element = React.createElement(OverlayTabStopFixture, { content: params.get('content') ?? 'text', modal: params.get('modal') === 'true', colorScheme: params.get('colorScheme') ?? undefined });
createRoot(document.getElementById('root')).render(element);
