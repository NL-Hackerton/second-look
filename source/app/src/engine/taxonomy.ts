/**
 * Tactic taxonomy (AD-1). Single source of truth for tactic IDs used by the
 * rule engine, lexicons, explanations, the drill bank, and evaluation.
 * Add a new tactic here first, then extend lexicons, drills, and tests.
 */

export const LANGS = ['en', 'ko', 'es'] as const;
export type Lang = (typeof LANGS)[number];

export const TACTIC_IDS = [
  'urgency',
  'authority_impersonation',
  'payment_request',
  'secrecy_isolation',
  'link_or_app_install',
  'credential_request',
  'prize_or_too_good',
  'emotional_hook',
] as const;
export type TacticId = (typeof TACTIC_IDS)[number];

export type Localized = Record<Lang, string>;

export interface TacticInfo {
  id: TacticId;
  /** Short display name. */
  name: Localized;
  /** One-line definition of the tactic. */
  definition: Localized;
  /** Why the tactic works on people (psychology), one or two sentences. */
  whyItWorks: Localized;
  /** One concrete safe action when this tactic is present. */
  safeAction: Localized;
}

export const TAXONOMY: Record<TacticId, TacticInfo> = {
  urgency: {
    id: 'urgency',
    name: { en: 'Urgency', ko: '긴급성 압박', es: 'Urgencia' },
    definition: {
      en: 'A deadline or threat that pushes you to act right now.',
      ko: '지금 당장 행동하라고 마감이나 불이익으로 몰아붙입니다.',
      es: 'Un plazo o una amenaza que te empuja a actuar ya.',
    },
    whyItWorks: {
      en: 'Time pressure narrows attention, so people skip the checks they would normally make.',
      ko: '시간에 쫓기면 주의가 좁아져 평소 하던 확인을 건너뛰게 됩니다.',
      es: 'La prisa estrecha la atención y hace que te saltes las comprobaciones habituales.',
    },
    safeAction: {
      en: 'Slow down. A real organization will still be there after you check.',
      ko: '서두르지 마세요. 진짜 기관이라면 확인한 뒤에도 기다려 줍니다.',
      es: 'Tómate tu tiempo. Una entidad real seguirá ahí cuando lo compruebes.',
    },
  },
  authority_impersonation: {
    id: 'authority_impersonation',
    name: { en: 'Pretending to be an authority', ko: '기관·회사 사칭', es: 'Suplantación de autoridad' },
    definition: {
      en: 'The sender claims to be a government agency, bank, delivery company, or tech support.',
      ko: '검찰·경찰·금감원·은행·택배사·카드사 등 믿을 만한 기관인 척합니다.',
      es: 'El remitente dice ser un organismo público, un banco, una paquetería o soporte técnico.',
    },
    whyItWorks: {
      en: 'People are taught to cooperate with officials and trusted brands, so they question them less.',
      ko: '사람은 공공기관과 익숙한 회사의 요청에 협조하도록 배워 왔기 때문에 덜 의심합니다.',
      es: 'Nos enseñan a cooperar con autoridades y marcas conocidas, así que dudamos menos.',
    },
    safeAction: {
      en: 'Contact the organization yourself using the number on its official website or your card.',
      ko: '문자 속 번호 말고 공식 홈페이지나 카드 뒷면의 번호로 직접 확인하세요.',
      es: 'Contacta tú con la entidad usando el número de su web oficial o de tu tarjeta.',
    },
  },
  payment_request: {
    id: 'payment_request',
    name: { en: 'Request for money', ko: '송금·결제 요구', es: 'Petición de dinero' },
    definition: {
      en: 'Asks you to pay, transfer, or buy gift cards, crypto, or wire money.',
      ko: '계좌이체, 상품권, 가상자산, 현금 전달 등으로 돈을 보내라고 합니다.',
      es: 'Te pide pagar, transferir o comprar tarjetas regalo, criptomonedas o enviar dinero.',
    },
    whyItWorks: {
      en: 'Gift cards, crypto, and instant transfers are hard to reverse, so scammers prefer them.',
      ko: '상품권·가상자산·즉시이체는 되돌리기 어려워서 사기범이 선호합니다.',
      es: 'Las tarjetas regalo, las criptomonedas y las transferencias inmediatas casi no se pueden recuperar.',
    },
    safeAction: {
      en: 'Do not pay. No real agency or company asks for gift cards, crypto, or a wire to stay safe.',
      ko: '돈을 보내지 마세요. 진짜 기관은 상품권·코인·안전계좌 이체를 요구하지 않습니다.',
      es: 'No pagues. Ninguna entidad real pide tarjetas regalo, criptomonedas ni transferencias para protegerte.',
    },
  },
  secrecy_isolation: {
    id: 'secrecy_isolation',
    name: { en: 'Keep it secret', ko: '비밀 유지·고립', es: 'Secreto y aislamiento' },
    definition: {
      en: 'Tells you not to tell family, the bank, or anyone else.',
      ko: '가족이나 은행 직원에게 말하지 말라고 하거나 혼자 있게 만듭니다.',
      es: 'Te dice que no lo cuentes a tu familia, al banco ni a nadie.',
    },
    whyItWorks: {
      en: 'Cutting you off from others removes the people most likely to spot the scam.',
      ko: '다른 사람과 떼어 놓으면 사기를 알아챌 사람이 사라집니다.',
      es: 'Aislarte elimina a las personas que más probablemente detectarían el engaño.',
    },
    safeAction: {
      en: 'Tell someone you trust before doing anything. Requests for secrecy are a warning sign.',
      ko: '무엇이든 하기 전에 믿을 수 있는 사람에게 먼저 알리세요. 비밀로 하라는 말 자체가 경고 신호입니다.',
      es: 'Cuéntaselo a alguien de confianza antes de actuar. Pedir secreto es una señal de alarma.',
    },
  },
  link_or_app_install: {
    id: 'link_or_app_install',
    name: { en: 'Link or app install', ko: '링크 클릭·앱 설치 유도', es: 'Enlace o instalar app' },
    definition: {
      en: 'Pushes you to tap a link, install an app, or let someone control your device.',
      ko: '링크를 누르거나 앱을 설치하게 하거나 원격제어를 허락하게 합니다.',
      es: 'Te empuja a abrir un enlace, instalar una app o dejar que controlen tu dispositivo.',
    },
    whyItWorks: {
      en: 'One tap feels harmless, but fake pages and remote-control apps can steal everything on the device.',
      ko: '한 번 누르는 건 사소해 보이지만, 가짜 사이트와 원격제어 앱은 휴대폰 속 정보를 모두 빼낼 수 있습니다.',
      es: 'Un toque parece inofensivo, pero las páginas falsas y las apps de control remoto pueden robarlo todo.',
    },
    safeAction: {
      en: 'Do not tap the link or install anything. Type the official address yourself.',
      ko: '링크를 누르거나 앱을 설치하지 마세요. 공식 주소를 직접 입력해 확인하세요.',
      es: 'No abras el enlace ni instales nada. Escribe tú la dirección oficial.',
    },
  },
  credential_request: {
    id: 'credential_request',
    name: { en: 'Asking for codes or passwords', ko: '개인정보·인증번호 요구', es: 'Pide claves o códigos' },
    definition: {
      en: 'Asks for a password, PIN, verification code, card number, or ID number.',
      ko: '비밀번호, 인증번호, 카드번호, 주민등록번호, 신분증 사진 등을 요구합니다.',
      es: 'Pide una contraseña, PIN, código de verificación, número de tarjeta o de identidad.',
    },
    whyItWorks: {
      en: 'A code or password is the key to your account; with it, the scammer becomes you.',
      ko: '인증번호와 비밀번호는 계좌의 열쇠입니다. 넘겨주면 사기범이 곧 내가 됩니다.',
      es: 'Un código o una contraseña es la llave de tu cuenta: con ella, el estafador se hace pasar por ti.',
    },
    safeAction: {
      en: 'Never share codes or passwords. Real staff will never ask for them.',
      ko: '인증번호와 비밀번호는 누구에게도 알려 주지 마세요. 진짜 직원은 묻지 않습니다.',
      es: 'Nunca compartas códigos ni contraseñas. El personal real nunca te los pedirá.',
    },
  },
  prize_or_too_good: {
    id: 'prize_or_too_good',
    name: { en: 'Too good to be true', ko: '당첨·고수익 미끼', es: 'Demasiado bueno para ser verdad' },
    definition: {
      en: 'Promises a prize, refund, low-interest loan, or easy profit.',
      ko: '당첨, 환급금, 저금리 대출, 고수익 투자 같은 이득을 약속합니다.',
      es: 'Promete un premio, un reembolso, un préstamo barato o ganancias fáciles.',
    },
    whyItWorks: {
      en: 'Hope of a gain makes people overlook risks, especially when money is tight.',
      ko: '이득에 대한 기대가 위험을 가립니다. 형편이 어려울 때 특히 그렇습니다.',
      es: 'La ilusión de ganar hace que pasemos por alto los riesgos, sobre todo si hay apuros.',
    },
    safeAction: {
      en: 'If you did not enter, you did not win. Never pay a fee to receive money.',
      ko: '응모한 적이 없다면 당첨도 없습니다. 돈을 받으려고 수수료를 내지 마세요.',
      es: 'Si no participaste, no ganaste. Nunca pagues una comisión para recibir dinero.',
    },
  },
  emotional_hook: {
    id: 'emotional_hook',
    name: { en: 'Emotional hook', ko: '감정 자극·가족 사칭', es: 'Gancho emocional' },
    definition: {
      en: 'Uses fear, love, or sympathy, such as a family member in trouble or a romance.',
      ko: '가족이 곤란하다거나 부고·청첩장, 연애 감정처럼 두려움과 정을 건드립니다.',
      es: 'Usa el miedo, el cariño o la compasión: un familiar en apuros o un romance.',
    },
    whyItWorks: {
      en: 'Strong emotions override careful thinking, and love makes us want to help immediately.',
      ko: '강한 감정은 차분한 판단을 누르고, 가족을 돕고 싶은 마음이 확인을 건너뛰게 합니다.',
      es: 'Las emociones fuertes anulan el razonamiento y el cariño nos hace querer ayudar al instante.',
    },
    safeAction: {
      en: 'Call the person back on the number you already have for them before doing anything.',
      ko: '무엇이든 하기 전에 원래 알고 있던 번호로 그 사람에게 직접 전화해 보세요.',
      es: 'Llama a esa persona al número que ya tenías antes de hacer nada.',
    },
  },
};

export function isTacticId(value: unknown): value is TacticId {
  return typeof value === 'string' && (TACTIC_IDS as readonly string[]).includes(value);
}

export function isLang(value: unknown): value is Lang {
  return typeof value === 'string' && (LANGS as readonly string[]).includes(value);
}
