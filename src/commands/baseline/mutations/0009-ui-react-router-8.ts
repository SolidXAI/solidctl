import { uiSecurityMutation } from './ui-security';

export default uiSecurityMutation({
  id: 9,
  title: 'react-router 8',
  why: "react-router-dom no longer exists in v8; keeping it loads a second router next to core-ui's (blank pages).",
  retest: [
    'Every route, and a deep link opened in a new tab',
    'Back and forward, login redirect, logout and a 404 URL',
  ],
});
