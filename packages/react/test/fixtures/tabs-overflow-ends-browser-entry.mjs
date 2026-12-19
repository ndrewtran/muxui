import React from 'react';
import { hydrateRoot } from 'react-dom/client';
import { OverflowEndsFixture } from './tabs-overflow-ends-fixture.mjs';

hydrateRoot(document.getElementById('root'), React.createElement(OverflowEndsFixture));
