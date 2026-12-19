import React from 'react';
import { hydrateRoot } from 'react-dom/client';
import { TabNavFixture } from './tab-nav-fixture.mjs';

hydrateRoot(document.getElementById('root'), React.createElement(TabNavFixture));
