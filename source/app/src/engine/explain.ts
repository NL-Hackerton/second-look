import type { LinkFlag } from './links.ts';
import type { PhoneFlag } from './phones.ts';
import { TAXONOMY, type Lang, type Localized, type TacticId } from './taxonomy.ts';

const MAX_QUOTE = 70;

/** Lead sentence per tactic; `{q}` is replaced by the quoted evidence span. */
const LEADS: Record<TacticId, Localized> = {
  urgency: {
    en: 'It says “{q}” to rush you.',
    ko: '“{q}”: 지금 당장 움직이라고 재촉하는 말입니다.',
    es: 'Dice “{q}” para meterte prisa.',
  },
  authority_impersonation: {
    en: 'It claims to come from an official source: “{q}”.',
    ko: '“{q}”: 믿을 만한 기관이나 회사인 척합니다.',
    es: 'Dice venir de una fuente oficial: “{q}”.',
  },
  payment_request: {
    en: 'It asks for money: “{q}”.',
    ko: '“{q}”: 돈을 보내거나 결제하게 만들려는 말입니다.',
    es: 'Pide dinero: “{q}”.',
  },
  secrecy_isolation: {
    en: 'It tells you to keep this to yourself: “{q}”.',
    ko: '“{q}”: 다른 사람에게 알리지 못하게 합니다.',
    es: 'Te pide que no se lo cuentes a nadie: “{q}”.',
  },
  link_or_app_install: {
    en: 'It wants you to tap, install, or call: “{q}”.',
    ko: '“{q}”: 링크를 누르거나 앱을 설치하거나 전화하게 만듭니다.',
    es: 'Quiere que abras un enlace, instales algo o llames: “{q}”.',
  },
  credential_request: {
    en: 'It asks for private information: “{q}”.',
    ko: '“{q}”: 인증번호나 비밀번호 같은 개인정보를 노립니다.',
    es: 'Pide información privada: “{q}”.',
  },
  prize_or_too_good: {
    en: 'It dangles a reward: “{q}”.',
    ko: '“{q}”: 당첨이나 이득을 미끼로 씁니다.',
    es: 'Ofrece una recompensa como cebo: “{q}”.',
  },
  emotional_hook: {
    en: 'It plays on your feelings: “{q}”.',
    ko: '“{q}”: 걱정과 정을 건드립니다.',
    es: 'Juega con tus emociones: “{q}”.',
  },
};

export const LINK_FLAG_TEXT: Record<LinkFlag, Localized> = {
  url_shortener: {
    en: 'The link is shortened, which hides where it really goes.',
    ko: '단축 주소라서 실제로 어디로 가는지 숨겨져 있습니다.',
    es: 'El enlace está acortado y oculta adónde lleva realmente.',
  },
  punycode: {
    en: 'The address uses special characters that can imitate normal letters.',
    ko: '주소에 일반 글자처럼 보이는 특수 문자가 섞여 있습니다.',
    es: 'La dirección usa caracteres especiales que imitan letras normales.',
  },
  idn_homograph: {
    en: 'Some letters in the address are look-alikes from another alphabet.',
    ko: '주소 일부가 다른 문자로 된 닮은꼴 글자입니다.',
    es: 'Algunas letras de la dirección son imitaciones de otro alfabeto.',
  },
  lookalike_domain: {
    en: 'The address looks like {brand} but is spelled differently.',
    ko: '주소가 {brand}와 비슷해 보이지만 철자가 다릅니다.',
    es: 'La dirección se parece a la de {brand}, pero está escrita distinto.',
  },
  brand_impersonation: {
    en: 'The address contains the name {brand}, but it is not {brand}’s website.',
    ko: '주소에 {brand} 이름이 들어 있지만 {brand}의 공식 사이트가 아닙니다.',
    es: 'La dirección contiene el nombre {brand}, pero no es la web de {brand}.',
  },
  ip_host: {
    en: 'The link points to a bare number address instead of a company website.',
    ko: '회사 사이트가 아니라 숫자로 된 주소로 연결됩니다.',
    es: 'El enlace lleva a una dirección numérica en lugar de una web de empresa.',
  },
  suspicious_tld: {
    en: 'The address ends in a domain ending that is cheap and often abused.',
    ko: '주소 끝부분이 값싸서 자주 악용되는 도메인입니다.',
    es: 'La dirección termina en un dominio barato y muy usado en estafas.',
  },
  no_tls: {
    en: 'The link is not secure (http instead of https).',
    ko: '보안 연결(https)이 아닌 주소입니다.',
    es: 'El enlace no es seguro (http en lugar de https).',
  },
  credential_path: {
    en: 'The address contains words like “login” or “verify” to look official.',
    ko: '공식처럼 보이려고 주소에 “로그인”, “인증” 같은 단어를 넣었습니다.',
    es: 'La dirección incluye palabras como “login” o “verificar” para parecer oficial.',
  },
  apk_download: {
    en: 'The link downloads an Android app file directly, outside the app store.',
    ko: '앱 마켓이 아닌 곳에서 설치 파일(APK)을 바로 내려받게 합니다.',
    es: 'El enlace descarga una app de Android directamente, fuera de la tienda oficial.',
  },
  official_brand_domain: {
    en: 'The address matches an official website.',
    ko: '주소가 공식 사이트와 일치합니다.',
    es: 'La dirección coincide con una web oficial.',
  },
};

export const PHONE_FLAG_TEXT: Record<PhoneFlag, Localized> = {
  international_premium: {
    en: 'Calling this number may be billed at expensive international rates.',
    ko: '이 번호로 걸면 비싼 국제전화 요금이 나올 수 있습니다.',
    es: 'Llamar a este número puede costar tarifas internacionales caras.',
  },
  premium_rate: {
    en: 'This is a premium-rate number that charges extra.',
    ko: '추가 요금이 붙는 유료 번호입니다.',
    es: 'Es un número de tarificación adicional.',
  },
  unexpected_country: {
    en: 'The number belongs to another country.',
    ko: '해외 번호입니다.',
    es: 'El número es de otro país.',
  },
  voip: {
    en: 'This is an internet phone number that anyone can get.',
    ko: '누구나 만들 수 있는 인터넷 전화번호입니다.',
    es: 'Es un número de telefonía por internet que cualquiera puede conseguir.',
  },
  kr_internet_phone_070: {
    en: 'It is a Korean 070 internet phone number, often used by call centers that hide their location.',
    ko: '070 인터넷 전화번호입니다. 위치를 숨기려는 사기 콜센터가 자주 씁니다.',
    es: 'Es un número coreano 070 de internet, usado a menudo para ocultar la ubicación.',
  },
  kr_international_prefix: {
    en: 'The number is dialed through an international prefix, so the call goes abroad.',
    ko: '국제전화 식별번호가 붙어 있어 해외로 연결됩니다.',
    es: 'El número usa un prefijo internacional, así que la llamada sale al extranjero.',
  },
};

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '');
}

/** Shorten long evidence to a readable quote. */
export function quote(text: string): string {
  const compact = text.replace(/\s+/g, ' ').trim();
  return compact.length <= MAX_QUOTE ? compact : `${compact.slice(0, MAX_QUOTE - 1).trimEnd()}…`;
}

/** Plain-language explanation of one tactic, quoting its evidence. */
export function explainTactic(tactic: TacticId, lang: Lang, evidence: string): string {
  return `${fill(LEADS[tactic][lang], { q: quote(evidence) })} ${TAXONOMY[tactic].whyItWorks[lang]}`;
}

export function describeLinkFlag(flag: LinkFlag, lang: Lang, brand = ''): string {
  return fill(LINK_FLAG_TEXT[flag][lang], { brand });
}

export function describePhoneFlag(flag: PhoneFlag, lang: Lang): string {
  return PHONE_FLAG_TEXT[flag][lang];
}

const LOW_RISK_ACTION: Localized = {
  en: 'No strong warning signs found. If you are still unsure, contact the sender through a number or website you already trust.',
  ko: '뚜렷한 위험 신호는 없습니다. 그래도 미심쩍다면 원래 알고 있던 번호나 공식 사이트로 직접 확인하세요.',
  es: 'No hay señales claras de estafa. Si aún dudas, contacta con el remitente por un número o web que ya conozcas.',
};

/**
 * One "Do this now" action: the safe action for the strongest tactic, or a
 * general check when risk is low.
 */
export function doThisNow(tactics: readonly TacticId[], risk: 'low' | 'medium' | 'high', lang: Lang): string {
  if (risk === 'low' || tactics.length === 0) return LOW_RISK_ACTION[lang];
  // Money and codes are irreversible, so they outrank the top-weighted tactic.
  const priority: TacticId[] = ['payment_request', 'credential_request', 'link_or_app_install'];
  const chosen = priority.find((t) => tactics.includes(t)) ?? tactics[0];
  return TAXONOMY[chosen].safeAction[lang];
}

export type Country = 'US' | 'KR' | 'ES' | 'MX' | 'OTHER';

export interface ReportingResource {
  name: string;
  phone?: string;
  url?: string;
  description: string;
}

interface ResourceDef {
  name: string;
  phone?: string;
  url?: string;
  description: Localized;
}

/*
 * Verification (2026-12-16) against official pages:
 * - reportfraud.ftc.gov: FTC site title "ReportFraud.ftc.gov".
 * - ic3.gov: FBI Internet Crime Complaint Center home page.
 * - AARP helpline 877-908-3360: aarp.org/money/scams-fraud/helpline.
 * - National Elder Fraud Hotline 833-372-8311: justice.gov/stopelderfraud.
 * - 112 / 1332: fss.or.kr "피싱피해시 주요 연락처" (112 피싱사기 피해신고, 1332 상담).
 * - KISA 118: kisa.or.kr/118.
 * - INCIBE 017: incibe.es/linea-de-ayuda-en-ciberseguridad/faq.
 * - SSPC 088: gob.mx/sspc press release on online scams.
 * - CONDUSEF 55 5340 0999: condusef.gob.mx contact page.
 */
const RESOURCES: Record<Country, ResourceDef[]> = {
  US: [
    {
      name: 'FTC ReportFraud',
      url: 'https://reportfraud.ftc.gov',
      description: {
        en: 'Report the scam to the Federal Trade Commission.',
        ko: '미국 연방거래위원회(FTC)에 사기를 신고합니다.',
        es: 'Denuncia la estafa ante la Comisión Federal de Comercio (FTC).',
      },
    },
    {
      name: 'FBI IC3',
      url: 'https://www.ic3.gov',
      description: {
        en: 'Report internet fraud to the FBI, especially if you lost money.',
        ko: '돈을 잃었다면 특히 FBI 인터넷 범죄 신고센터에 신고하세요.',
        es: 'Denuncia el fraude por internet ante el FBI, sobre todo si perdiste dinero.',
      },
    },
    {
      name: 'AARP Fraud Watch Network Helpline',
      phone: '877-908-3360',
      description: {
        en: 'Free helpline for scam victims and families, Monday to Friday, 8 a.m. to 8 p.m. ET.',
        ko: '사기 피해자와 가족을 위한 무료 상담 전화(동부시간 월~금 오전 8시~오후 8시).',
        es: 'Línea gratuita para víctimas y familias, de lunes a viernes de 8 a. m. a 8 p. m. (hora del Este).',
      },
    },
    {
      name: 'National Elder Fraud Hotline',
      phone: '833-372-8311',
      description: {
        en: 'U.S. Department of Justice hotline for people aged 60 and older.',
        ko: '미국 법무부의 60세 이상 사기 피해 상담 전화.',
        es: 'Línea del Departamento de Justicia para personas de 60 años o más.',
      },
    },
  ],
  KR: [
    {
      name: '경찰청 112',
      phone: '112',
      description: {
        en: 'Korean National Police: report phishing and request help if you sent money.',
        ko: '피싱 사기 피해 신고. 돈을 보냈다면 즉시 신고하세요.',
        es: 'Policía de Corea: denuncia el fraude y pide ayuda si enviaste dinero.',
      },
    },
    {
      name: '금융감독원 1332',
      phone: '1332',
      description: {
        en: 'Financial Supervisory Service: phishing consultation and account freeze guidance.',
        ko: '피싱 사기 상담과 지급정지 안내.',
        es: 'Servicio de Supervisión Financiera: asesoría sobre fraudes y bloqueo de cuentas.',
      },
    },
    {
      name: 'KISA 118',
      phone: '118',
      url: 'https://www.kisa.or.kr/118',
      description: {
        en: 'Korea Internet & Security Agency: report spam texts and get help with hacking or smishing.',
        ko: '불법 스팸·스미싱 신고와 해킹 피해 상담.',
        es: 'Agencia coreana de Internet y Seguridad: denuncia spam y smishing.',
      },
    },
  ],
  ES: [
    {
      name: 'INCIBE 017',
      phone: '017',
      url: 'https://www.incibe.es/linea-de-ayuda-en-ciberseguridad',
      description: {
        en: 'Spain’s free, confidential cybersecurity helpline.',
        ko: '스페인 국립사이버보안연구소의 무료 상담 전화.',
        es: 'Línea de ayuda en ciberseguridad gratuita y confidencial.',
      },
    },
    {
      name: 'Policía Nacional 091',
      phone: '091', // unverified
      description: {
        en: 'Spanish National Police: file a report if you lost money or data.',
        ko: '스페인 경찰: 돈이나 정보를 잃었다면 신고하세요.',
        es: 'Denuncia si perdiste dinero o datos.',
      },
    },
  ],
  MX: [
    {
      name: 'Policía Cibernética 088',
      phone: '088',
      description: {
        en: 'Mexico’s federal security line for reporting online fraud.',
        ko: '멕시코 온라인 사기 신고 전화.',
        es: 'Línea de la Guardia Nacional para denunciar fraudes en línea.',
      },
    },
    {
      name: 'CONDUSEF',
      phone: '55 5340 0999',
      url: 'https://www.condusef.gob.mx',
      description: {
        en: 'Mexico’s financial consumer protection agency, for bank or card fraud.',
        ko: '멕시코 금융소비자보호원: 은행·카드 사기 상담.',
        es: 'Protección al usuario de servicios financieros: fraudes con bancos o tarjetas.',
      },
    },
  ],
  OTHER: [
    {
      name: 'Local police',
      description: {
        en: 'Report the scam to your local police and call your bank using the number on your card.',
        ko: '현지 경찰에 신고하고, 카드 뒷면 번호로 은행에 연락하세요.',
        es: 'Denuncia ante la policía local y llama a tu banco al número de tu tarjeta.',
      },
    },
  ],
};

const DEFAULT_COUNTRY: Record<Lang, Country> = { en: 'US', ko: 'KR', es: 'ES' };

/** Where to report, localized; country defaults from the language. */
export function reportingResources(lang: Lang, country: Country = DEFAULT_COUNTRY[lang]): ReportingResource[] {
  return RESOURCES[country].map(({ description, ...rest }) => ({ ...rest, description: description[lang] }));
}
