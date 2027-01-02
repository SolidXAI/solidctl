import { uiSecurityMutation } from './ui-security';

export default uiSecurityMutation({
  id: 6,
  title: 'core-ui peer upgrades',
  why: 'core-ui moved to react-markdown 10, react-datepicker 9, react-dropzone 20 and others, so declared older ranges would stop npm install.',
  retest: [
    'AI chat markdown, chatter and the audit log diff',
    'Every date field and date filter, and file uploads',
    'Dashboard edit mode, workflow designer and icons',
  ],
});
