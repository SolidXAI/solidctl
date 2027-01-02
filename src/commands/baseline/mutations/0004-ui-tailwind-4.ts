import { uiSecurityMutation } from './ui-security';

export default uiSecurityMutation({
  id: 4,
  title: 'Tailwind 4',
  why: 'Moves the PostCSS plugin, the CSS entry and renamed classes to Tailwind 4; autoprefixer is no longer needed.',
  retest: [
    'Every screen in light and dark theme at 576, 768, 992 and 1200 px',
    "The project's own custom CSS",
  ],
});
