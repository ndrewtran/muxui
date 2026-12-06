import React from 'react';
import { createRoot } from 'react-dom/client';
import '/generated/styles.css';
import { PopoverScrollFixture } from './popover-scroll-fixture.mjs';

// The page picks a Popover or a PreviewTrigger with ?kind=, sets the field count with ?fields=, puts the trigger at the bottom of the window with ?at=bottom, and sets the
// Popover's offset and containerPadding with ?offset= and ?padding=, and makes it non-modal with ?modal=false.
const params = new URLSearchParams(location.search);
const number = (name) => (params.has(name) ? Number(params.get(name)) : undefined);
const element = React.createElement(PopoverScrollFixture, { kind: params.get('kind') ?? 'popover', fields: number('fields'), at: params.get('at') ?? 'top', offset: number('offset'), containerPadding: number('padding'), modal: params.get('modal') !== 'false' });
createRoot(document.getElementById('root')).render(element);
