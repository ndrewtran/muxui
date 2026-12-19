import React from 'react';
import { hydrateRoot } from 'react-dom/client';
import { TabsUnderlineLabelFixture } from './tabs-underline-label-fixture.mjs';

hydrateRoot(document.getElementById('root'), React.createElement(TabsUnderlineLabelFixture));
