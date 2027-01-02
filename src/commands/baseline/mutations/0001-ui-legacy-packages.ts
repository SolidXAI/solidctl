import { uiSecurityMutation } from './ui-security';

export default uiSecurityMutation({
  id: 1,
  title: 'Legacy packages removed from core-ui',
  why: 'core-ui dropped moment, xlsx, mongoose and other unused packages with known CVEs.',
  retest: ['Relation-field fixed filters and CustomHtml widgets'],
});
