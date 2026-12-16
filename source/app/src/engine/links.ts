import { find as linkifyFind } from 'linkifyjs';
import { parse as parseDomain } from 'tldts';

export type LinkFlag =
  | 'url_shortener'
  | 'punycode'
  | 'idn_homograph'
  | 'lookalike_domain'
  | 'brand_impersonation'
  | 'ip_host'
  | 'suspicious_tld'
  | 'no_tls'
  | 'credential_path'
  | 'apk_download'
  | 'official_brand_domain';

/** Which flags raise risk. `official_brand_domain` is informational only. */
export const SUSPICIOUS_LINK_FLAGS: Readonly<Record<LinkFlag, boolean>> = {
  url_shortener: true,
  punycode: true,
  idn_homograph: true,
  lookalike_domain: true,
  brand_impersonation: true,
  ip_host: true,
  suspicious_tld: true,
  no_tls: true,
  credential_path: true,
  apk_download: true,
  official_brand_domain: false,
};

export interface LinkInfo {
  /** The URL as written in the message. */
  url: string;
  /** Hostname (lower case), e.g. `secure.paypal.com.example.top`. */
  domain: string;
  /** Registrable domain (eTLD+1), e.g. `example.top`; empty for IP hosts. */
  registrable: string;
  flags: LinkFlag[];
  /** Brand the link imitates, when `lookalike_domain` or `brand_impersonation` is set. */
  brand?: string;
  /** UTF-16 offsets of `url` in the analyzed text. */
  start: number;
  end: number;
}

interface Brand {
  name: string;
  /** Tokens that identify the brand inside a hostname label. */
  tokens: string[];
  /** Registrable domains the brand actually uses. */
  domains: string[];
}

/** Small reference list of brands frequently impersonated in en/ko/es scams. */
export const BRANDS: readonly Brand[] = [
  { name: 'USPS', tokens: ['usps'], domains: ['usps.com', 'usps.gov'] },
  { name: 'UPS', tokens: ['ups'], domains: ['ups.com'] },
  { name: 'FedEx', tokens: ['fedex'], domains: ['fedex.com'] },
  { name: 'DHL', tokens: ['dhl'], domains: ['dhl.com', 'dhl.de', 'dhl.es', 'dhl.com.mx'] },
  { name: 'Amazon', tokens: ['amazon'], domains: ['amazon.com', 'amazon.es', 'amazon.com.mx', 'amazon.co.uk'] },
  { name: 'PayPal', tokens: ['paypal'], domains: ['paypal.com', 'paypal.me'] },
  { name: 'Apple', tokens: ['apple', 'icloud'], domains: ['apple.com', 'icloud.com'] },
  { name: 'Microsoft', tokens: ['microsoft', 'outlook'], domains: ['microsoft.com', 'live.com', 'outlook.com', 'office.com'] },
  { name: 'Netflix', tokens: ['netflix'], domains: ['netflix.com'] },
  { name: 'IRS', tokens: ['irs'], domains: ['irs.gov'] },
  { name: 'SSA', tokens: ['ssa', 'socialsecurity'], domains: ['ssa.gov'] },
  { name: 'Medicare', tokens: ['medicare'], domains: ['medicare.gov', 'cms.gov'] },
  { name: 'Chase', tokens: ['chase'], domains: ['chase.com'] },
  { name: 'Bank of America', tokens: ['bankofamerica', 'bofa'], domains: ['bankofamerica.com'] },
  { name: 'Wells Fargo', tokens: ['wellsfargo'], domains: ['wellsfargo.com'] },
  { name: 'Zelle', tokens: ['zelle'], domains: ['zellepay.com', 'zelle.com'] },
  { name: 'Coinbase', tokens: ['coinbase'], domains: ['coinbase.com'] },
  { name: 'E-ZPass', tokens: ['ezpass'], domains: ['e-zpassny.com', 'ezpassnj.com', 'e-zpassiag.com', 'ezpassva.com'] },
  { name: 'SunPass', tokens: ['sunpass'], domains: ['sunpass.com'] },
  { name: 'KB Kookmin Bank', tokens: ['kbstar', 'kookmin'], domains: ['kbstar.com', 'kbcard.com'] },
  { name: 'Shinhan', tokens: ['shinhan'], domains: ['shinhan.com', 'shinhancard.com'] },
  { name: 'Woori Bank', tokens: ['wooribank', 'woori'], domains: ['wooribank.com', 'wooricard.com'] },
  { name: 'Hana Bank', tokens: ['hanabank', 'kebhana'], domains: ['hanabank.com', 'hanacard.co.kr'] },
  { name: 'IBK', tokens: ['ibk'], domains: ['ibk.co.kr'] },
  { name: 'NongHyup', tokens: ['nonghyup', 'nhbank'], domains: ['nonghyup.com', 'nhqv.com'] },
  { name: 'KakaoBank', tokens: ['kakaobank', 'kakao'], domains: ['kakaobank.com', 'kakao.com', 'kakaocorp.com'] },
  { name: 'Toss', tokens: ['toss', 'tossbank'], domains: ['toss.im', 'tossbank.com'] },
  { name: 'Korea Post', tokens: ['epost', 'koreapost'], domains: ['epost.go.kr', 'epost.kr'] },
  { name: 'CJ Logistics', tokens: ['cjlogistics', 'doortodoor', 'cjlogis'], domains: ['cjlogistics.com', 'doortodoor.co.kr'] },
  { name: 'Hanjin', tokens: ['hanjin'], domains: ['hanjin.com', 'hanjin.co.kr'] },
  { name: 'Lotte Global Logistics', tokens: ['lotteglogis'], domains: ['lotteglogis.com'] },
  { name: 'Logen', tokens: ['ilogen'], domains: ['ilogen.com'] },
  { name: 'Coinone', tokens: ['coinone'], domains: ['coinone.co.kr'] },
  { name: 'Bithumb', tokens: ['bithumb'], domains: ['bithumb.com'] },
  { name: 'Upbit', tokens: ['upbit'], domains: ['upbit.com'] },
  { name: 'Coupang', tokens: ['coupang'], domains: ['coupang.com'] },
  { name: 'Naver', tokens: ['naver'], domains: ['naver.com', 'naver.me'] },
  { name: 'FSS', tokens: ['fss'], domains: ['fss.or.kr'] },
  { name: 'Prosecution Service', tokens: ['spo'], domains: ['spo.go.kr'] },
  { name: 'Police', tokens: ['police'], domains: ['police.go.kr'] },
  { name: 'BBVA', tokens: ['bbva'], domains: ['bbva.es', 'bbva.com', 'bbva.mx'] },
  { name: 'Santander', tokens: ['santander'], domains: ['santander.com', 'bancosantander.es', 'santander.com.mx'] },
  { name: 'CaixaBank', tokens: ['caixabank', 'lacaixa'], domains: ['caixabank.es', 'caixabank.com'] },
  { name: 'Correos', tokens: ['correos'], domains: ['correos.es', 'correos.com'] },
  { name: 'SAT', tokens: ['sat'], domains: ['sat.gob.mx'] },
  { name: 'Agencia Tributaria', tokens: ['agenciatributaria', 'aeat'], domains: ['agenciatributaria.gob.es', 'agenciatributaria.es'] },
  { name: 'Bizum', tokens: ['bizum'], domains: ['bizum.es'] },
  { name: 'Banorte', tokens: ['banorte'], domains: ['banorte.com'] },
  { name: 'Mercado Libre', tokens: ['mercadolibre', 'mercadopago'], domains: ['mercadolibre.com', 'mercadolibre.com.mx', 'mercadopago.com', 'mercadopago.com.mx'] },
  { name: 'Estafeta', tokens: ['estafeta'], domains: ['estafeta.com'] },
];

const lookup = (items: readonly string[]): Readonly<Record<string, true>> =>
  Object.fromEntries(items.map((item) => [item, true] as const));

const SHORTENERS = lookup([
  'bit.ly', 'bitly.com', 'bitly.ws', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly', 'rebrand.ly',
  'cutt.ly', 'shorturl.at', 'rb.gy', 't.ly', 'tiny.cc', 'tiny.one', 'v.gd', 'qrco.de', 's.id', 'lnkd.in',
  'han.gl', 'me2.do', 'vo.la', 'url.kr', 'zrr.kr', 'c11.kr', 'buly.kr', 'abit.ly', 'muz.so', 'naver.me',
  'abre.ai', 'acortar.link', 'bit.do', 'alie.kr', 'iii.im', 'tuney.kr', 'xgo.kr', 'vvd.bz', 'han.gg', 'shorturl.asia',
]);

const SUSPICIOUS_TLDS = lookup([
  'top', 'xyz', 'click', 'link', 'icu', 'buzz', 'cyou', 'rest', 'sbs', 'cfd', 'quest', 'gq', 'tk', 'ml', 'cf', 'ga',
  'zip', 'mov', 'win', 'loan', 'bid', 'kim', 'monster', 'country', 'work', 'support', 'vip', 'shop', 'online',
  'site', 'live', 'fun', 'cc', 'su', 'lat', 'bond', 'autos', 'motorcycles', 'hair', 'beauty', 'mom', 'pics',
  'pw', 'best', 'uno', 'fit', 'mba', 'pet', 'golf', 'wtf', 'cam', 'cn', 'ru',
]);

const CREDENTIAL_PATH = /(?:log-?in|sign-?in|verify|verification|account|update|secure|security|wallet|password|auth|confirm|unlock|suspend|billing|payment|pay|validate|banking|kyc|otp|refund|redeliver|reschedule|tracking-?update|validar|verificar|acceso|cuenta|pago|seguridad|desbloqueo)/i;

/** Map visually confusable characters to a canonical skeleton. */
const CONFUSABLES: Record<string, string> = {
  '0': 'o', '1': 'l', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '|': 'l', i: 'l',
  // Cyrillic and Greek look-alikes
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'l', ј: 'j', ѕ: 's', ԁ: 'd', ɡ: 'g', ո: 'n',
  α: 'a', ο: 'o', ρ: 'p', ν: 'v', τ: 't', κ: 'k', ι: 'l',
};

/** Confusable skeleton: lower-case, map look-alikes, fold rn→m and vv→w. */
export function skeleton(label: string): string {
  let out = '';
  for (const ch of label.normalize('NFKD').toLowerCase()) {
    if (/\p{M}/u.test(ch)) continue;
    out += CONFUSABLES[ch] ?? ch;
  }
  return out.replace(/rn/g, 'm').replace(/vv/g, 'w');
}

/** Levenshtein distance between two short labels. */
export function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/**
 * Decode `xn--` labels to Unicode for display and homograph checks. The
 * WHATWG URL parser only encodes, so a minimal RFC 3492 decoder is inlined.
 */
function decodePunycodeHost(host: string): string {
  if (!host.includes('xn--')) return host;
  return host
    .split('.')
    .map((label) => (label.startsWith('xn--') ? punycodeDecode(label.slice(4)) ?? label : label))
    .join('.');
}

function punycodeDecode(input: string): string | null {
  const base = 36, tMin = 1, tMax = 26, skew = 38, damp = 700;
  const output: number[] = [];
  let n = 128, i = 0, bias = 72;
  const basic = input.lastIndexOf('-');
  for (let j = 0; j < Math.max(basic, 0); j++) output.push(input.charCodeAt(j));
  let idx = basic > 0 ? basic + 1 : 0;
  const adapt = (delta: number, numPoints: number, first: boolean): number => {
    delta = first ? Math.floor(delta / damp) : delta >> 1;
    delta += Math.floor(delta / numPoints);
    let k = 0;
    while (delta > ((base - tMin) * tMax) >> 1) {
      delta = Math.floor(delta / (base - tMin));
      k += base;
    }
    return k + Math.floor(((base - tMin + 1) * delta) / (delta + skew));
  };
  while (idx < input.length) {
    const oldi = i;
    let w = 1;
    for (let k = base; ; k += base) {
      if (idx >= input.length) return null;
      const c = input.charCodeAt(idx++);
      const digit = c - 48 < 10 ? c - 22 : c - 65 < 26 ? c - 65 : c - 97 < 26 ? c - 97 : base;
      if (digit >= base) return null;
      i += digit * w;
      const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias;
      if (digit < t) break;
      w *= base - t;
    }
    bias = adapt(i - oldi, output.length + 1, oldi === 0);
    n += Math.floor(i / (output.length + 1));
    i %= output.length + 1;
    output.splice(i++, 0, n);
  }
  return String.fromCodePoint(...output);
}

function hasMixedScripts(label: string): boolean {
  const latin = /\p{Script=Latin}/u.test(label);
  const other = /[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Armenian}]/u.test(label);
  return latin && other;
}

function brandCheck(host: string, registrable: string): { flag: LinkFlag; brand: string } | null {
  const labels = host.split('.').filter(Boolean);
  const suffixFree = registrable ? registrable.split('.')[0] : '';
  if (isOfficialBrandDomain(host, registrable)) return null;
  for (const brand of BRANDS) {
    for (const token of brand.tokens) {
      for (const label of labels) {
        const pieces = label.split('-');
        const sk = skeleton(label);
        const tokenSk = skeleton(token);
        // Brand token used verbatim on someone else's domain, also when the
        // attacker splits it with hyphens ("cj-logistics" for "cjlogistics").
        if (pieces.includes(token) || (token.length >= 5 && label.replace(/-/g, '').includes(token))) {
          return { flag: 'brand_impersonation', brand: brand.name };
        }
        // Visual look-alike (paypa1, rnicrosoft, аpple) or one typo away.
        const skPieces = sk.split('-');
        if (skPieces.includes(tokenSk) || (tokenSk.length >= 5 && sk.includes(tokenSk))) {
          return { flag: 'lookalike_domain', brand: brand.name };
        }
      }
      if (suffixFree && token.length >= 5) {
        const limit = token.length >= 8 ? 2 : 1;
        for (const piece of suffixFree.split('-')) {
          const d = editDistance(skeleton(piece), skeleton(token));
          if (d > 0 && d <= limit) return { flag: 'lookalike_domain', brand: brand.name };
        }
      }
    }
  }
  return null;
}

function isOfficialBrandDomain(host: string, registrable: string): boolean {
  return BRANDS.some((b) => b.domains.some((d) => registrable === d || host === d || host.endsWith(`.${d}`)));
}

/** Analyze one URL string (as written) and return its domain facts and flags. */
export function inspectUrl(raw: string, start = 0): LinkInfo {
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw);
  const href = hasScheme ? raw : `http://${raw}`;
  let host = '';
  let path = '';
  try {
    const u = new URL(href);
    host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    path = decodeURIComponent(u.pathname + u.search);
  } catch {
    host = raw.replace(/^[a-z]+:\/\//i, '').split(/[/?#]/)[0].toLowerCase();
  }
  const unicodeHost = decodePunycodeHost(host);
  const parsed = parseDomain(unicodeHost);
  const registrable = parsed.isIp ? '' : (parsed.domain ?? unicodeHost);
  const flags = new Set<LinkFlag>();
  let brand: string | undefined;

  if (SHORTENERS[registrable] || SHORTENERS[unicodeHost]) flags.add('url_shortener');
  if (parsed.isIp) flags.add('ip_host');
  if (host.includes('xn--') || /[^\p{ASCII}]/u.test(unicodeHost)) {
    flags.add('punycode');
    if (hasMixedScripts(unicodeHost) || /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(unicodeHost)) flags.add('idn_homograph');
  }
  if (parsed.publicSuffix && SUSPICIOUS_TLDS[parsed.publicSuffix]) flags.add('suspicious_tld');
  if (/^http:\/\//i.test(raw)) flags.add('no_tls');
  if (path && CREDENTIAL_PATH.test(path)) flags.add('credential_path');
  if (/\.apk(?:$|[?#])/i.test(path)) flags.add('apk_download');

  if (!parsed.isIp && unicodeHost) {
    const hit = brandCheck(unicodeHost, registrable);
    if (hit) {
      flags.add(hit.flag);
      brand = hit.brand;
      if (hit.flag === 'lookalike_domain' && flags.has('punycode')) flags.add('idn_homograph');
    } else if (isOfficialBrandDomain(unicodeHost, registrable) && !flags.has('url_shortener')) {
      flags.add('official_brand_domain');
      // Official domains are not flagged for path words or plain HTTP.
      flags.delete('credential_path');
    }
  }

  const info: LinkInfo = { url: raw, domain: unicodeHost, registrable, flags: [...flags], start, end: start + raw.length };
  if (brand) info.brand = brand;
  return info;
}

/** Extract every URL in `text` with UTF-16 offsets and risk flags. */
export function extractLinks(text: string): LinkInfo[] {
  const out: LinkInfo[] = [];
  for (const m of linkifyFind(text, 'url')) {
    // linkify sometimes swallows trailing punctuation used in prose.
    let value = m.value;
    while (/[.,;:!?)\]}'"’”。、]$/.test(value)) value = value.slice(0, -1);
    out.push(inspectUrl(value, m.start));
  }
  return out;
}

/** Email addresses with any TLD, including reserved ones such as `.invalid`. */
const EMAIL = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.[A-Za-z]{2,}(?![A-Za-z0-9-])/gu;

/** Extract email addresses with offsets. */
export function extractEmails(text: string): { value: string; start: number; end: number }[] {
  return [...text.matchAll(EMAIL)].map((m) => ({ value: m[0], start: m.index, end: m.index + m[0].length }));
}

export function suspiciousFlags(link: LinkInfo): LinkFlag[] {
  return link.flags.filter((f) => SUSPICIOUS_LINK_FLAGS[f]);
}
