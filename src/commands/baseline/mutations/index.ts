import type { Mutation } from '../types';
import baseline0001 from './0001-ui-legacy-packages';
import baseline0002 from './0002-ui-cve-bumps';
import baseline0003 from './0003-ui-eslint-10-typescript-6';
import baseline0004 from './0004-ui-tailwind-4';
import baseline0005 from './0005-ui-vite-8';
import baseline0006 from './0006-ui-core-ui-peers';
import baseline0007 from './0007-ui-redux-toolkit-2';
import baseline0008 from './0008-ui-react-19';
import baseline0009 from './0009-ui-react-router-8';
import baseline0010 from './0010-api-security';

/** Every baseline, in order. Append only. How to add one: docs/BASELINE_MUTATIONS.md */
export const mutations: readonly Mutation[] = [
  baseline0001,
  baseline0002,
  baseline0003,
  baseline0004,
  baseline0005,
  baseline0006,
  baseline0007,
  baseline0008,
  baseline0009,
  baseline0010,
];

export const latestBaseline = mutations[mutations.length - 1].id;
