// A model's maker's mark, wherever a model or a provider is named: the model picker, the Agent settings, and setting up
// an API key or a subscription. The marks and the way a name finds its maker are Tobs' own, so both apps agree.
import { Image, token } from 'nsh';
import { BRANDS, type Brand } from './brands';
import { PLATFORM_MARKS, type PlatformMark } from './platforms';
import { Icon, type Tone } from './icon';

export type { Brand };

// a model's name tells its family first (deepseek-v4 on OpenCode is DeepSeek's) ...
const FAMILIES: [Brand, RegExp][] = [
  ['deepseek', /deepseek/],
  ['claude', /claude|\b(opus|sonnet|haiku)\b/],
  ['gemma', /gemma/],
  ['gemini', /gemini/],
  ['openai', /\b(chat)?gpt|\bo[1-9](\b|-)|dall-e|whisper/],
  ['qwen', /qwen|qwq|qvq/],
  ['kimi', /kimi|moonshot/],
  ['glm', /\b(chat)?glm|zhipu/],
  ['grok', /grok/],
  ['mistral', /mistral|mixtral|codestral|devstral|magistral|pixtral/],
  ['llama', /llama/],
  ['minimax', /minimax|abab/],
  ['doubao', /doubao|\bseed-/],
  ['hunyuan', /hunyuan/],
  ['ernie', /ernie|wenxin/],
  ['step', /\bstep-/],
  ['yi', /\byi-/],
  ['baichuan', /baichuan/],
  ['cohere', /\bcommand-|\baya\b|cohere/],
  ['perplexity', /\bsonar\b|perplexity/],
  ['nvidia', /nemotron/],
  ['phi', /\bphi-?[0-9]/],
  ['internlm', /internlm|intern-s/],
  ['longcat', /longcat/],
  ['spark', /\bspark\b/],
];
// ... and a provider (where the key or the subscription is) its own
const PROVIDERS: [Brand, RegExp][] = [
  ['claudecode', /claude[\s-]?code/],
  ['codex', /\bcodex\b/],
  ['cursor', /\bcursor\b/],
  ['xiaomimimo', /xiaomi|\bmimo\b/],
  ['groq', /\bgroq\b/],
  ['opencode', /opencode(?:-go)?/],
  ['deepseek', /deepseek/],
  ['openai', /openai|azure/],
  ['claude', /anthropic|claude/],
  ['gemini', /google|gemini|vertex/],
  ['qwen', /qwen|dashscope|alibaba|aliyun|bailian/],
  ['kimi', /moonshot|kimi/],
  ['glm', /zhipu|bigmodel|z\.?ai/],
  ['grok', /\bx\.?ai\b|grok/],
  ['mistral', /mistral/],
  ['minimax', /minimax/],
  ['doubao', /doubao|volcengine|\bark\b/],
  ['openrouter', /openrouter/],
  ['ollama', /ollama/],
  ['siliconflow', /silicon/],
];

/** The maker of a provider (a coding agent such as Claude Code or Codex, or where an API key is from). */
export const providerBrand = (provider?: string): Brand | undefined => {
  const p = provider?.toLowerCase();
  return p ? PROVIDERS.find(([, re]) => re.test(p))?.[0] : undefined;
};
/** The maker of a model: its family by its name, else its provider's. */
export const brandOf = (m: { model?: string; provider?: string }): Brand | undefined => {
  const name = m.model?.toLowerCase();
  return (name ? FAMILIES.find(([, re]) => re.test(name))?.[0] : undefined) ?? providerBrand(m.provider);
};
/** An agent's mark: a coding agent's own (Claude Code, Codex), else its model's maker's (DeepSeek on OpenCode Go). */
export const engineBrand = (e: { id: string; label: string }): Brand | undefined =>
  e.id === 'claude' ? 'claudecode' : e.id === 'codex' ? 'codex' : brandOf({ model: e.label, provider: e.id });
export const brandTitle = (b: Brand) => BRANDS[b].title;

/** A maker's mark: in its own colours, or tinted like an icon when it has one colour; a model with no known maker gets the bot icon. */
export function BrandIcon(props: { brand?: Brand; size?: 16 | 18 | 20 | 24; tone?: Tone }) {
  const size = () => props.size ?? 20;
  // read where it is drawn, so a mark follows its brand as that changes (a model picked in the setup card)
  const b = () => (props.brand ? BRANDS[props.brand] : undefined);
  return (
    <If when={b()} else={<Icon name="bot" size={size()} tone={props.tone ?? 'muted-foreground'} />}>
      <Image
        src={b()!.src}
        style={b()!.tint ? { width: size(), height: size(), tintColor: token(props.tone ?? 'foreground') } : { width: size(), height: size() }}
        testID={`brand-${props.brand}`}
      />
    </If>
  );
}

/** A platform's mark (YouTube, Bilibili, WeChat, …), as trymoga.app/join draws it: in its brand colour, or tinted like
 * an icon when it is near-black (X, TikTok). A platform with no mark (other) gets the globe icon. */
export function PlatformIcon(props: { name: string; size?: 16 | 18 | 20; tone?: Tone }) {
  const size = props.size ?? 16;
  const m = props.name in PLATFORM_MARKS ? PLATFORM_MARKS[props.name as PlatformMark] : undefined;
  if (!m) return <Icon name="globe" size={size} tone={props.tone ?? 'muted-foreground'} />;
  return (
    <Image
      src={m.src}
      style={m.tint ? { width: size, height: size, tintColor: token(props.tone ?? 'foreground') } : { width: size, height: size }}
      testID={`platform-${props.name}`}
    />
  );
}
export type { PlatformMark };

// a family's own name at the start of a model's, which its mark already says
const FAMILY_PREFIXES: Partial<Record<Brand, RegExp>> = {
  deepseek: /^deepseek/i,
  openai: /^(chat)?gpt/i,
  claude: /^claude/i,
  gemini: /^gemini/i,
  gemma: /^gemma/i,
  qwen: /^qwen/i,
  kimi: /^kimi/i,
  glm: /^(chat)?glm/i,
  grok: /^grok/i,
  mistral: /^mistral/i,
  llama: /^(meta[\s-]*)?llama/i,
  minimax: /^minimax/i,
  doubao: /^doubao/i,
  hunyuan: /^hunyuan/i,
  ernie: /^ernie/i,
  step: /^step/i,
  yi: /^yi/i,
  baichuan: /^baichuan/i,
  phi: /^phi/i,
  longcat: /^longcat/i,
};
// "DeepSeek: …" or "deepseek/…": the vendor before a model's name
const VENDOR_PREFIX = /^[^:/\s][^:/]{0,31}(?:: |\/)/;
const familyOf = (text: string) => FAMILIES.find(([, re]) => re.test(text.toLowerCase()))?.[0];

/** A model's name without what its maker's mark already says, as Tobs shows it beside the mark: "deepseek-v4.1-flash"
 * is "v4.1 flash", "anthropic/claude-sonnet-5.5" is "sonnet 5.5". A name that would be too short to read stays whole. */
export function shortModelName(name: string, brand = brandOf({ model: name })): string {
  const stripped = name.replace(VENDOR_PREFIX, '').trim();
  const unprefixed = stripped === '' || (name.includes('/') && familyOf(stripped) === undefined) ? name : stripped;
  const prefix = brand === undefined ? undefined : FAMILY_PREFIXES[brand];
  if (prefix === undefined || brand !== familyOf(unprefixed)) return unprefixed;
  const rest = unprefixed.replace(prefix, '').replace(/^[\s\-_.:]+/, '');
  if (!/[0-9a-z]/i.test(rest)) return unprefixed;
  const short = /\s/.test(rest) ? rest : rest.replaceAll(/[-_]+/g, ' ');
  return short.length > 3 && /^\p{L}/u.test(short) ? short : unprefixed;
}
