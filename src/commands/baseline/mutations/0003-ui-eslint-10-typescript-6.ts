import { uiSecurityMutation } from './ui-security';

export default uiSecurityMutation({
  id: 3,
  title: 'ESLint 10 and TypeScript 6',
  why: 'Same-major bumps, six unused core-ui packages removed, and the lint and type tooling moved to supported majors.',
  retest: [
    'npm run lint in solid-ui',
    'A 30 minute smoke test of the main screens',
  ],
});
