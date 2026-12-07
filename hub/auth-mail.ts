// Sign-in emails (docs/decisions/hub.md#sign-in-email): WorkOS keeps the codes, links and invitations of signing in
// (an email code, verifying an address, resetting a password, joining an organization) and the Hub sends the email
// itself, through Cloudflare Email Service (the EMAIL send_email binding) from AUTH_MAIL_FROM on trymoga.app, with
// WorkOS's own emails for those kinds turned off in its dashboard. WorkOS's event names only the object, never its code
// or token; the Hub reads it with its key (WORKOS_API_KEY) and mails it. A send that fails answers WorkOS 500, so it
// sends the event again.
import type { Env } from "./base.ts";

/** Reads an object from WorkOS's API with the Hub's key (workos.ts's workos). */
export type Read = <T>(path: string) => Promise<T>;

/** The events whose emails the Hub sends. */
export const MAIL_EVENTS = [
  "magic_auth.created",
  "email_verification.created",
  "password_reset.created",
  "invitation.created",
  "invitation.resent",
];

type Lang = "zh" | "en" | "both";
type Mail = { subject: string; text: string; html: string };

/** Which language a person reads: their WorkOS locale when it has one, both Chinese and English otherwise. */
export function langOf(locale: string | null | undefined): Lang {
  if (!locale) return "both";
  if (locale.toLowerCase().startsWith("zh")) return "zh";
  return "en";
}

const escape = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const minutes = (expires: string | undefined, fallback: number) => {
  const left = expires
    ? Math.round((Date.parse(expires) - Date.now()) / 60_000)
    : NaN;
  return Number.isFinite(left) && left > 0 ? left : fallback;
};

const P = "margin:0 0 16px";
const CODE =
  "font-family:ui-monospace,Menlo,monospace;font-size:28px;font-weight:600;letter-spacing:.2em;margin:0 0 16px";
const BUTTON =
  "display:inline-block;padding:10px 20px;border-radius:20px;background:#4e5e8c;color:#ffffff;text-decoration:none;font-weight:600";
const wrap = (parts: string[]) =>
  `<div style="font-family:system-ui,-apple-system,'Segoe UI',sans-serif;font-size:16px;line-height:1.6;color:#30323b;max-width:560px">${parts.join("")}</div>`;
const rule =
  '<hr style="border:none;border-top:1px solid #e2e2e9;margin:24px 0">';

/** One email in one or both languages: each language's lines, then the code or the link between them. */
function compose(
  lang: Lang,
  words: {
    zh: { subject: string; lines: string[] };
    en: { subject: string; lines: string[] };
  },
  show: { code?: string; link?: { url: string; zh: string; en: string } },
): Mail {
  const langs: ("zh" | "en")[] = lang === "both" ? ["zh", "en"] : [lang];
  const subject =
    lang === "both"
      ? `${words.zh.subject} / ${words.en.subject}`
      : words[lang].subject;
  const block = (l: "zh" | "en") => {
    const [lead, ...rest] = words[l].lines;
    const shown = show.code
      ? `<p style="${CODE}">${escape(show.code)}</p>`
      : show.link
        ? `<p style="${P}"><a href="${escape(show.link.url)}" style="${BUTTON}">${escape(show.link[l])}</a></p><p style="${P};font-size:13px;color:#5d5f6a;word-break:break-all">${escape(show.link.url)}</p>`
        : "";
    return [
      `<p style="${P}">${escape(lead!)}</p>`,
      shown,
      ...rest.map(
        (r) => `<p style="${P};font-size:14px;color:#5d5f6a">${escape(r)}</p>`,
      ),
    ].join("");
  };
  const plain = (l: "zh" | "en") => {
    const [lead, ...rest] = words[l].lines;
    return [lead, show.code ?? (show.link ? show.link.url : ""), ...rest]
      .filter(Boolean)
      .join("\n\n");
  };
  return {
    subject,
    text: langs.map(plain).join("\n\n———\n\n"),
    html: wrap([langs.map(block).join(rule)]),
  };
}

/** The email code that signs a person in (Magic Auth). */
export function codeMail(
  code: string,
  expires: string | undefined,
  lang: Lang,
): Mail {
  const m = minutes(expires, 10);
  return compose(
    lang,
    {
      zh: {
        subject: `MOGA 登录验证码：${code}`,
        lines: [
          "你的 MOGA 登录验证码：",
          `${m} 分钟内有效。如果不是你在登录，忽略这封邮件即可。`,
        ],
      },
      en: {
        subject: `Your MOGA sign-in code: ${code}`,
        lines: [
          "Your MOGA sign-in code:",
          `It works for ${m} minutes. If you didn't try to sign in, you can ignore this email.`,
        ],
      },
    },
    { code },
  );
}

/** The code that verifies a person's email address after signing up. */
export function verifyMail(
  code: string,
  expires: string | undefined,
  lang: Lang,
): Mail {
  const m = minutes(expires, 10);
  return compose(
    lang,
    {
      zh: {
        subject: `验证你的 MOGA 邮箱：${code}`,
        lines: [
          "用这个验证码确认这是你的邮箱：",
          `${m} 分钟内有效。如果你没有注册 MOGA，忽略这封邮件即可。`,
        ],
      },
      en: {
        subject: `Verify your MOGA email: ${code}`,
        lines: [
          "Use this code to confirm this is your email:",
          `It works for ${m} minutes. If you didn't sign up for MOGA, you can ignore this email.`,
        ],
      },
    },
    { code },
  );
}

/** The link that sets a new password. */
export function resetMail(
  url: string,
  expires: string | undefined,
  lang: Lang,
): Mail {
  const m = minutes(expires, 30);
  return compose(
    lang,
    {
      zh: {
        subject: "重设你的 MOGA 密码",
        lines: [
          "有人请求重设你的 MOGA 密码。点下面的按钮设置新密码：",
          `链接 ${m} 分钟内有效。如果不是你，忽略这封邮件即可，密码不会改变。`,
        ],
      },
      en: {
        subject: "Reset your MOGA password",
        lines: [
          "Someone asked to reset your MOGA password. Use the button below to set a new one:",
          `The link works for ${m} minutes. If it wasn't you, ignore this email and your password stays the same.`,
        ],
      },
    },
    { link: { url, zh: "设置新密码", en: "Set a new password" } },
  );
}

/** An invitation to join an organization (or MOGA itself when it names none), in both languages: whoever it goes to
 * may have no account yet, so no locale. */
export function inviteMail(
  url: string,
  org: string | null,
  inviter: string | null,
  lang: Lang,
): Mail {
  const who = inviter ?? "";
  return compose(
    lang,
    {
      zh: {
        subject: org ? `加入 MOGA 上的「${org}」` : "你被邀请加入 MOGA",
        lines: [
          org
            ? `${who ? `${who} ` : ""}邀请你加入 MOGA 上的组织「${org}」。`
            : `${who ? `${who} ` : ""}邀请你加入 MOGA。`,
          "用收到这封邮件的邮箱登录或注册，邀请就会生效。",
        ],
      },
      en: {
        subject: org ? `Join ${org} on MOGA` : "You're invited to MOGA",
        lines: [
          org
            ? `${who || "Someone"} invited you to join ${org} on MOGA.`
            : `${who || "Someone"} invited you to MOGA.`,
          "Sign in or sign up with the address this email came to and the invitation takes effect.",
        ],
      },
    },
    { link: { url, zh: "接受邀请", en: "Accept the invitation" } },
  );
}

type Coded = {
  id: string;
  email: string;
  user_id?: string | null;
  code: string;
  expires_at?: string;
};
type Reset = {
  id: string;
  email: string;
  user_id?: string | null;
  password_reset_url: string;
  expires_at?: string;
};
type Invitation = {
  id: string;
  email: string;
  accept_invitation_url: string;
  organization_id?: string | null;
  inviter_user_id?: string | null;
  state?: string;
};
type User = {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  email?: string;
  locale?: string | null;
};

async function userOf(
  read: Read,
  id: string | null | undefined,
): Promise<User | null> {
  if (!id) return null;
  return read<User>(`/user_management/users/${encodeURIComponent(id)}`).catch(
    () => null,
  );
}
const nameOf = (u: User | null) =>
  u
    ? [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email || null
    : null;

/** The email an event asks for, read from WorkOS; null when the event is not one the Hub mails (or is no longer due). */
export async function mailFor(
  read: Read,
  event: string,
  id: string,
): Promise<{ to: string; mail: Mail } | null> {
  const at = (p: string) => read<Record<string, unknown>>(p);
  if (
    event === "magic_auth.created" ||
    event === "email_verification.created"
  ) {
    const path =
      event === "magic_auth.created" ? "magic_auth" : "email_verification";
    const o = (await at(
      `/user_management/${path}/${encodeURIComponent(id)}`,
    )) as Coded;
    const lang = langOf((await userOf(read, o.user_id))?.locale);
    return {
      to: o.email,
      mail: (event === "magic_auth.created" ? codeMail : verifyMail)(
        o.code,
        o.expires_at,
        lang,
      ),
    };
  }
  if (event === "password_reset.created") {
    const o = (await at(
      `/user_management/password_reset/${encodeURIComponent(id)}`,
    )) as Reset;
    const lang = langOf((await userOf(read, o.user_id))?.locale);
    return {
      to: o.email,
      mail: resetMail(o.password_reset_url, o.expires_at, lang),
    };
  }
  if (event === "invitation.created" || event === "invitation.resent") {
    const o = (await at(
      `/user_management/invitations/${encodeURIComponent(id)}`,
    )) as Invitation;
    if (o.state && o.state !== "pending") return null;
    const org = o.organization_id
      ? await read<{ name?: string }>(
          `/organizations/${encodeURIComponent(o.organization_id)}`,
        )
          .then((x) => x.name ?? null)
          .catch(() => null)
      : null;
    const inviter = await userOf(read, o.inviter_user_id);
    return {
      to: o.email,
      mail: inviteMail(o.accept_invitation_url, org, nameOf(inviter), "both"),
    };
  }
  return null;
}

/** Sends the email an event asks for. Throws when it could not be sent, so WorkOS sends the event again. */
export async function sendAuthMail(
  env: Env,
  read: Read,
  event: string,
  id: string,
): Promise<boolean> {
  if (!MAIL_EVENTS.includes(event)) return false;
  if (!env.EMAIL || !env.AUTH_MAIL_FROM)
    throw new Error(
      "sign-in email is not set up on this hub (EMAIL, AUTH_MAIL_FROM)",
    );
  const m = await mailFor(read, event, id);
  if (!m) return false;
  const from = env.AUTH_MAIL_FROM.match(/^\s*(.+?)\s*<([^>]+)>\s*$/);
  await env.EMAIL.send({
    to: m.to,
    from: from ? { name: from[1]!, email: from[2]! } : env.AUTH_MAIL_FROM,
    ...m.mail,
  });
  return true;
}
