import React from 'react';
import { hydrateRoot } from 'react-dom/client';
import { TreeTrailingFixture } from './tree-trailing-fixture.mjs';
import '../../generated/styles.css';

hydrateRoot(document.getElementById('root'), React.createElement(TreeTrailingFixture));
