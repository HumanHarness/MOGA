// How a model its service refuses for now is said: in the reply that stopped (chat-message.tsx) and beside the model in
// the picker (model-menu.tsx). A rate limit says when it can be tried again when the service said; a used-up quota says
// where to top up. The time is the person's clock, with the day when it is not today, in the Studio's language.
import { t as tr } from 'nsh/i18n';
import type { ModelLimit, ModelGroup } from '../api';
import { agentModels, chat, error, loadAgentModels, uiLocale } from '../store';
import { bareModel, bareName } from './model-picker';

/** The time a limit ends, as the person's clock says it: "21:45", or "Dec 4 09:00" on another day. */
export function limitTime(until: number, locale: string, now = Date.now()) {
  const at = new Date(until);
  const sameDay = at.toDateString() === new Date(now).toDateString();
  return sameDay
    ? at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    : at.toLocaleString(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** A limit still holding: a time that has passed holds no more. */
export const holding = (l: ModelLimit | undefined, now = Date.now()) => !!l && (!l.until || l.until > now);

/** The picker's tag for a model under a limit: "Rate limited", "Until 21:45", "Quota used up". */
export function limitTag(l: ModelLimit, locale: string) {
  if (l.kind === 'quota') return tr('chat.limit_quota_tag');
  return l.until ? tr('chat.limit_until_tag', { time: limitTime(l.until, locale) }) : tr('chat.limit_rate_tag');
}

/** A reply's limit said in full: its title and what to do. */
export function limitText(l: ModelLimit & { provider: string; model: string }, groups: ModelGroup[] | null, locale: string) {
  const g = groups?.find((x) => x.provider === l.provider);
  const m = g?.models.find((x) => x.id === l.model);
  const model = m?.name ? bareName(m.name) : bareModel(l.model);
  const service = g?.label ?? l.provider;
  const title = tr(l.kind === 'quota' ? 'chat.limit_quota' : 'chat.limit_rate', { model });
  const hint = l.until
    ? tr('chat.limit_retry_at', { time: limitTime(l.until, locale) })
    : l.kind === 'quota'
      ? tr('chat.limit_quota_wait', { service })
      : tr('chat.limit_rate_wait');
  return { title, hint, service };
}

/** After a send: a reply its service refused says so plainly in the error notification too (instead of the service's
 * raw words), and the picker's list is read again so the model shows its limit at once. */
export function sayLimit() {
  const l = chat()?.messages.at(-1)?.limit;
  if (!l) return;
  const said = limitText(l, agentModels(), uiLocale());
  error.set(`${said.title}. ${said.hint}${l.detail ? `\n${said.service}: ${l.detail}` : ''}`);
  void loadAgentModels(true);
}
