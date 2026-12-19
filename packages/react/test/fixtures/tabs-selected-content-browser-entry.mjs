import React from 'react';
import { hydrateRoot } from 'react-dom/client';
import { SelectedContentFixture } from './tabs-selected-content-fixture.mjs';

hydrateRoot(document.getElementById('root'), React.createElement(SelectedContentFixture));
