import React from 'react';
import { hydrateRoot } from 'react-dom/client';
import { ToggleButtonGroupFocusFixture } from './toggle-button-group-focus-fixture.mjs';

hydrateRoot(document.getElementById('root'), React.createElement(ToggleButtonGroupFocusFixture));
