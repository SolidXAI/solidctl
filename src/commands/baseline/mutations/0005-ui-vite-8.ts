import { uiSecurityMutation } from './ui-security';

export default uiSecurityMutation({
  id: 5,
  title: 'Vite 8',
  why: 'Moves the UI build to Vite 8 (Rolldown).',
  retest: [
    'Dev server with hot reload and the API proxy',
    'Production build and preview, including lazy routes',
  ],
});
