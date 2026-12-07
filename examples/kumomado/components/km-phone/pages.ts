// Pictures of real-looking pages for <km-phone>, drawn as SVG and shown as images: a phone-sized thumbnail of a page
// or a whole desktop is far too small to read, which is the point, so it is a picture, not live text.
const F = `font-family="-apple-system, 'SF Pro Text', 'Helvetica Neue', 'PingFang SC', 'Noto Sans SC', sans-serif"`;
const url = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const lines = (x: number, y: number, ws: number[], gap: number, h: number, c: string) =>
  ws.map((w, i) => `<rect x="${x}" y="${y + i * gap}" width="${w}" height="${h}" rx="${h / 2}" fill="${c}"/>`).join('');
const OCTO =
  'M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2 0 1.9 1.2 1.9 1.2 1 1.8 2.8 1.3 3.5 1 0-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.2.5-2.3 1.3-3.1-.2-.4-.6-1.6 0-3.2 0 0 1-.3 3.4 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.6.2 2.8 0 3.2.9.8 1.3 1.9 1.3 3.2 0 4.6-2.8 5.6-5.5 5.9.5.4.9 1 .9 2.2v3.3c0 .3.1.7.8.6A12 12 0 0 0 12 .3';
export const GH_MARK = OCTO;

/** GitHub: a repository page. */
export const githubThumb = url(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 300" ${F}>
<rect width="360" height="300" fill="#fff"/><rect width="360" height="44" fill="#f6f8fa"/><rect y="44" width="360" height="1" fill="#d0d7de"/>
<g transform="translate(14 10) scale(1)"><path d="${OCTO}" fill="#1f2328"/></g>
<rect x="48" y="14" width="200" height="18" rx="6" fill="#fff" stroke="#d0d7de"/><text x="58" y="27" font-size="11" fill="#59636e">Type / to search</text>
<circle cx="336" cy="22" r="10" fill="#8250df"/>
<text x="16" y="72" font-size="15" fill="#0969da">kumomado</text><text x="88" y="72" font-size="15" fill="#59636e">/</text><text x="98" y="72" font-size="15" font-weight="600" fill="#0969da">agent-browser</text>
<rect x="232" y="58" width="44" height="20" rx="6" fill="#f6f8fa" stroke="#d0d7de"/><text x="242" y="72" font-size="10" fill="#1f2328">☆ Star</text>
<rect x="282" y="58" width="62" height="20" rx="6" fill="#1f883d"/><text x="292" y="72" font-size="10" font-weight="600" fill="#fff">&lt;&gt; Code</text>
<g font-size="11" fill="#59636e"><text x="16" y="100">Code</text><text x="58" y="100">Issues 12</text><text x="118" y="100">Pull requests 3</text><text x="210" y="100">Actions</text></g>
<rect x="16" y="106" width="30" height="2" fill="#fd8c73"/><rect y="110" width="360" height="1" fill="#d0d7de"/>
<rect x="16" y="122" width="328" height="160" rx="6" fill="#fff" stroke="#d0d7de"/><rect x="16" y="122" width="328" height="30" rx="6" fill="#f6f8fa"/>
<circle cx="32" cy="137" r="7" fill="#bf8700"/><text x="44" y="141" font-size="10" fill="#1f2328" font-weight="600">claude-code</text><text x="118" y="141" font-size="10" fill="#59636e">sign in once, use everywhere</text>
${['src', 'docs', '.github', 'README.md', 'package.json'].map((n, i) => `<text x="40" y="${172 + i * 22}" font-size="11" fill="#1f2328">${n}</text><rect x="26" y="${164 + i * 22}" width="9" height="8" rx="1.5" fill="${i < 3 ? '#54aeff' : '#8c959f'}"/><text x="200" y="${172 + i * 22}" font-size="10" fill="#59636e">${['Add session sync', 'Update guide', 'CI on push', 'Initial commit', 'v1.0.0'][i]}</text>`).join('')}
</svg>`);

/** Stripe: a payments dashboard. */
export const stripeThumb = url(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 300" ${F}>
<rect width="360" height="300" fill="#f6f9fc"/><rect width="84" height="300" fill="#fff"/><rect x="84" width="1" height="300" fill="#e3e8ee"/>
<rect x="12" y="14" width="22" height="22" rx="6" fill="#635bff"/><text x="40" y="30" font-size="12" font-weight="700" fill="#1a1f36">Acme</text>
<g font-size="10" fill="#4f566b">${['Home', 'Balances', 'Payments', 'Customers', 'Products', 'Reports'].map((n, i) => `<text x="16" y="${64 + i * 22}" ${i === 2 ? 'fill="#635bff" font-weight="600"' : ''}>${n}</text>`).join('')}</g>
<text x="100" y="34" font-size="15" font-weight="700" fill="#1a1f36">Today</text>
<text x="100" y="58" font-size="10" fill="#697386">Gross volume</text><text x="100" y="78" font-size="17" font-weight="600" fill="#1a1f36">$12,480.20</text>
<text x="240" y="58" font-size="10" fill="#697386">Yesterday</text><text x="240" y="78" font-size="13" fill="#697386">$9,912.75</text>
<path d="M100 150 C130 140 140 120 165 124 S205 98 225 110 S265 70 290 84 S330 60 344 56" fill="none" stroke="#635bff" stroke-width="2.4"/>
<path d="M100 150 C130 140 140 120 165 124 S205 98 225 110 S265 70 290 84 S330 60 344 56 V160 H100 Z" fill="#635bff" opacity=".08"/>
<rect x="100" y="160" width="244" height="1" fill="#e3e8ee"/>
${[['Succeeded', '$240.00', 'ada@acme.dev'], ['Succeeded', '$89.00', 'lin@kumo.app'], ['Refunded', '$19.99', 'sam@mail.io'], ['Succeeded', '$1,200.00', 'ops@team.co']].map(([s, a, e], i) => `<rect x="100" y="${176 + i * 28}" width="${s === 'Refunded' ? 50 : 54}" height="15" rx="4" fill="${s === 'Refunded' ? '#ebeef1' : '#d7f7c2'}"/><text x="105" y="${187 + i * 28}" font-size="9" fill="${s === 'Refunded' ? '#4f566b' : '#05690d'}">${s}</text><text x="166" y="${187 + i * 28}" font-size="10" font-weight="600" fill="#1a1f36">${a}</text><text x="236" y="${187 + i * 28}" font-size="10" fill="#697386">${e}</text>`).join('')}
</svg>`);

/** X: a timeline. */
export const xThumb = url(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 300" ${F}>
<rect width="360" height="300" fill="#000"/><text x="16" y="30" font-size="15" font-weight="700" fill="#e7e9ea">Home</text>
<g font-size="11" fill="#71767b"><text x="60" y="62">For you</text><text x="210" y="62" fill="#e7e9ea" font-weight="700">Following</text></g><rect x="206" y="70" width="58" height="3" rx="1.5" fill="#1d9bf0"/><rect y="74" width="360" height="1" fill="#2f3336"/>
${[['#ff7a59', 'Kumomado', 'Every agent gets its own browser, and you can take over from your phone.'], ['#7c5bff', 'Muse', 'Signed in once. Works in every agent. Wild.'], ['#30d158', 'Codex', 'Shipped the fix from a cloud browser in 2 min.']].map(([c, n, s], i) => `<circle cx="34" cy="${102 + i * 74}" r="15" fill="${c}"/><text x="58" y="${98 + i * 74}" font-size="11" font-weight="700" fill="#e7e9ea">${n}</text><text x="${62 + n.length * 7}" y="${98 + i * 74}" font-size="10" fill="#71767b">@${n.toLowerCase()} · ${i + 1}h</text><text x="58" y="${115 + i * 74}" font-size="10.5" fill="#e7e9ea">${s.slice(0, 44)}</text><text x="58" y="${130 + i * 74}" font-size="10.5" fill="#e7e9ea">${s.slice(44)}</text><g font-size="9" fill="#71767b"><text x="58" y="${150 + i * 74}">♡ ${120 * (i + 1)}</text><text x="120" y="${150 + i * 74}">↻ ${14 * (i + 2)}</text></g><rect y="${162 + i * 74}" width="360" height="1" fill="#2f3336"/>`).join('')}
</svg>`);

/** Notion: a doc page. */
export const notionThumb = url(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 300" ${F}>
<rect width="360" height="300" fill="#fff"/><rect width="360" height="70" fill="#f1eee9"/><circle cx="60" cy="70" r="20" fill="#fff"/><text x="47" y="78" font-size="22">☁</text>
<text x="24" y="122" font-size="20" font-weight="700" fill="#37352f">Launch plan</text>
<g font-size="10" fill="#787774"><text x="24" y="144">Owner</text><text x="90" y="144" fill="#37352f">Vain</text><text x="24" y="162">Status</text></g><rect x="88" y="152" width="58" height="15" rx="3" fill="#dbeddb"/><text x="94" y="163" font-size="9" fill="#1c3829">In progress</text>
<rect x="24" y="176" width="312" height="1" fill="#ebeae7"/>
${['Record the launch film', 'Ship 1.0 to the App Store', 'Post on X and Product Hunt', 'Reply to every comment'].map((s, i) => `<rect x="24" y="${190 + i * 22}" width="11" height="11" rx="2" fill="${i < 2 ? '#2383e2' : '#fff'}" stroke="${i < 2 ? '#2383e2' : '#c4c4c2'}"/>${i < 2 ? `<path d="M26.5 ${196 + i * 22} l2.5 2.5 l4.5 -5" stroke="#fff" stroke-width="1.6" fill="none"/>` : ''}<text x="44" y="${200 + i * 22}" font-size="11" fill="${i < 2 ? '#9b9a97' : '#37352f'}" ${i < 2 ? 'text-decoration="line-through"' : ''}>${s}</text>`).join('')}
</svg>`);

/** A desktop seen through a remote-desktop app: menu bar, a browser window with a desktop sign-in page, a dock. */
export const desktop = url(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 900" ${F}>
<defs><linearGradient id="w" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a3f7a"/><stop offset=".55" stop-color="#6a4fb8"/><stop offset="1" stop-color="#e08aa8"/></linearGradient></defs>
<rect width="1440" height="900" fill="url(#w)"/><rect width="1440" height="26" fill="rgba(255,255,255,.72)"/>
<g font-size="14" fill="#1d1d1f"><text x="40" y="18" font-weight="700">Safari</text><text x="110" y="18">File</text><text x="152" y="18">Edit</text><text x="196" y="18">View</text><text x="246" y="18">History</text><text x="1300" y="18">Mon 9:41 AM</text></g>
<rect x="190" y="70" width="1060" height="700" rx="12" fill="#fff"/><rect x="190" y="70" width="1060" height="52" rx="12" fill="#ececef"/><rect x="190" y="110" width="1060" height="12" fill="#ececef"/>
<circle cx="214" cy="96" r="7" fill="#ff5f57"/><circle cx="236" cy="96" r="7" fill="#febc2e"/><circle cx="258" cy="96" r="7" fill="#28c840"/>
<rect x="520" y="84" width="400" height="26" rx="7" fill="#fff"/><text x="650" y="102" font-size="13" fill="#3c3c43">🔒 github.com/login</text>
<g transform="translate(696 170) scale(2)"><path d="${OCTO}" fill="#1f2328"/></g>
<text x="720" y="250" font-size="24" text-anchor="middle" fill="#1f2328">Sign in to GitHub</text>
<rect x="580" y="275" width="280" height="250" rx="8" fill="#f6f8fa" stroke="#d0d7de"/>
<text x="598" y="306" font-size="13" fill="#1f2328">Username or email address</text><rect x="598" y="316" width="244" height="32" rx="6" fill="#fff" stroke="#d0d7de"/>
<text x="598" y="378" font-size="13" fill="#1f2328">Password</text><text x="760" y="378" font-size="12" fill="#0969da">Forgot password?</text><rect x="598" y="388" width="244" height="32" rx="6" fill="#fff" stroke="#d0d7de"/>
<rect x="598" y="444" width="244" height="32" rx="6" fill="#1f883d"/><text x="720" y="465" font-size="13" font-weight="600" text-anchor="middle" fill="#fff">Sign in</text>
<rect x="580" y="545" width="280" height="56" rx="8" fill="#fff" stroke="#d0d7de"/><text x="720" y="578" font-size="13" text-anchor="middle" fill="#1f2328">New to GitHub? <tspan fill="#0969da">Create an account</tspan></text>
<rect x="420" y="820" width="600" height="64" rx="18" fill="rgba(255,255,255,.35)"/>
${['#0a84ff', '#30d158', '#ff9f0a', '#ff453a', '#bf5af2', '#64d2ff', '#ffd60a', '#8e8e93'].map((c, i) => `<rect x="${440 + i * 72}" y="830" width="48" height="44" rx="11" fill="${c}"/>`).join('')}
</svg>`);

/** Google: a search page. */
export const googleThumb = url(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 300" ${F}>
<rect width="360" height="300" fill="#fff"/><g font-size="40" font-weight="500" text-anchor="middle"><text x="180" y="120"><tspan fill="#4285f4">G</tspan><tspan fill="#ea4335">o</tspan><tspan fill="#fbbc05">o</tspan><tspan fill="#4285f4">g</tspan><tspan fill="#34a853">l</tspan><tspan fill="#ea4335">e</tspan></text></g>
<rect x="50" y="146" width="260" height="34" rx="17" fill="#fff" stroke="#dadce0"/><circle cx="70" cy="163" r="6" fill="none" stroke="#9aa0a6" stroke-width="2"/><text x="84" y="168" font-size="12" fill="#202124">cloud browser for agents</text>
<rect x="96" y="204" width="80" height="26" rx="4" fill="#f8f9fa"/><text x="136" y="221" font-size="10" text-anchor="middle" fill="#3c4043">Google Search</text>
<rect x="184" y="204" width="84" height="26" rx="4" fill="#f8f9fa"/><text x="226" y="221" font-size="10" text-anchor="middle" fill="#3c4043">I'm Feeling Lucky</text>
<rect x="320" y="14" width="26" height="26" rx="13" fill="#7c5bff"/>
</svg>`);
