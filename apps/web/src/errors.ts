import { ApiError } from './api';
import { config, region } from './config';
import type { Language } from '@happow/core';
import type { Translate } from './i18n';

/** A user-facing sentence for an /api failure. */
export function errorText(t: Translate, err: unknown, lang: Language): string {
  const code = err instanceof ApiError ? err.code : 'network';
  switch (code) {
    case 'network':
    case 'rate_limited':
    case 'not_configured':
    case 'unsafe_url':
    case 'page_unavailable':
    case 'invalid_input':
    case 'unknown_event':
    case 'account_required':
    case 'photo_unavailable':
    case 'photo_too_large':
    case 'too_many_feeds':
    case 'feed_stopped':
    case 'name_required':
    case 'blocked':
    case 'too_many_invitations':
    case 'too_many_groups':
    case 'too_many_contacts':
    case 'too_many_members':
    case 'too_many_deals':
    case 'too_many_chains':
    case 'not_tonight':
    case 'no_helpers':
    case 'already_claimed':
    case 'own_item':
    case 'activation_required':
    case 'photo_required':
      return t(`error.${code}`);
    case 'outside_region':
      return t('error.outside_region', { region: region.name[lang] });
    case 'too_far':
      return t('error.too_far', { m: config.app.places.closed.withinM });
    default:
      return t('error.generic');
  }
}
