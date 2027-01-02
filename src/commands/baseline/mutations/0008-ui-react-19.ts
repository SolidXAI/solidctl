import { uiSecurityMutation } from './ui-security';

export default uiSecurityMutation({
  id: 8,
  title: 'React 19',
  why: 'Moves the UI to React 19 and updates the types it rejects.',
  retest: [
    'Forms, kanban drag and drop, dialogs, menus and tooltips',
    'The browser console stays free of React warnings',
  ],
});
