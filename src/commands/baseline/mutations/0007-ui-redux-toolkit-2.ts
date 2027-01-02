import { uiSecurityMutation } from './ui-security';

export default uiSecurityMutation({
  id: 7,
  title: 'Redux Toolkit 2 and react-redux 9',
  why: 'core-ui moved to Redux Toolkit 2; older ranges would stop npm install.',
  retest: [
    'Create a record and see it in the list',
    'Log out and in as another user: no stale data',
  ],
});
