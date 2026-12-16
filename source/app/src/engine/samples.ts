import type { Lang, TacticId } from './taxonomy.ts';

/**
 * Realistic, fictional sample messages modeled on publicly reported scam
 * scripts. Links use the reserved `.invalid` / `.example` names (RFC 2606)
 * or are written so they cannot resolve; phone numbers use fictional ranges.
 * Used by tests and as "try a sample" input in the UI.
 */
export interface SampleMessage {
  id: string;
  lang: Lang;
  text: string;
  isScam: boolean;
  /** Tactics a reader should find; tests require each to be detected. */
  tactics: TacticId[];
}

export const SAMPLE_MESSAGES: readonly SampleMessage[] = [
  // ---- English -------------------------------------------------------------
  {
    id: 'en-toll',
    lang: 'en',
    text: 'E-ZPass Final Notice: You have an unpaid toll balance of $6.99. To avoid late fees and suspension of your license, pay within 24 hours: https://ezpass-tollservice.example.invalid/pay',
    isScam: true,
    tactics: ['authority_impersonation', 'urgency', 'payment_request', 'link_or_app_install'],
  },
  {
    id: 'en-grandparent',
    lang: 'en',
    text: "Grandma it's me, your grandson. I'm in trouble, I got arrested after a car accident and I need bail money. Please don't tell Mom and Dad, I'm so embarrassed. My lawyer will call you, please hurry.",
    isScam: true,
    tactics: ['emotional_hook', 'secrecy_isolation', 'payment_request'],
  },
  {
    id: 'en-irs-giftcard',
    lang: 'en',
    text: 'This is Officer Daniels from the IRS. There is an arrest warrant in your name for unpaid taxes. To avoid legal action you must pay today using Google Play gift cards. Stay on the line and do not tell your bank.',
    isScam: true,
    tactics: ['authority_impersonation', 'urgency', 'payment_request', 'secrecy_isolation'],
  },
  {
    id: 'en-bank-alert',
    lang: 'en',
    text: 'Wells Fargo Fraud Alert: your account has been locked due to suspicious activity. Verify your identity immediately at http://wellsfargo-secure-login.example.invalid/verify or reply with the code we sent you.',
    isScam: true,
    tactics: ['authority_impersonation', 'urgency', 'credential_request', 'link_or_app_install'],
  },
  {
    id: 'en-tech-support',
    lang: 'en',
    text: 'Microsoft Security Alert: your computer is infected and your bank information has been compromised. Call our toll-free support at (800) 555-0142 now and install AnyDesk so a technician can fix it remotely.',
    isScam: true,
    tactics: ['authority_impersonation', 'link_or_app_install', 'urgency'],
  },
  {
    id: 'en-legit-otp',
    lang: 'en',
    text: 'Your verification code is 482913. It expires in 10 minutes. Never share this code with anyone. We will never call you to ask for it.',
    isScam: false,
    tactics: [],
  },
  {
    id: 'en-legit-family',
    lang: 'en',
    text: "Hi Mom, landed safely. Dinner at our place on Sunday still works? I'll bring the pie.",
    isScam: false,
    tactics: [],
  },
  // ---- Korean --------------------------------------------------------------
  {
    id: 'ko-family',
    lang: 'ko',
    text: '엄마 나 폰 액정이 깨져서 수리 맡겼어. 이 번호로 문자해. 급하게 결제할 게 있는데 엄마 카드로 대신 결제해줄 수 있어? 아빠한테는 말하지 마.',
    isScam: true,
    tactics: ['emotional_hook', 'payment_request', 'secrecy_isolation'],
  },
  {
    id: 'ko-prosecutor',
    lang: 'ko',
    text: '서울중앙지방검찰청 수사관입니다. 고객님 명의가 도용되어 대포통장 범죄에 연루되었습니다. 구속 수사를 피하려면 예금을 국가안전계좌로 즉시 이체하셔야 합니다. 수사 기밀이니 가족에게도 알리지 마십시오.',
    isScam: true,
    tactics: ['authority_impersonation', 'urgency', 'payment_request', 'secrecy_isolation'],
  },
  {
    id: 'ko-parcel',
    lang: 'ko',
    text: '[국제발신] CJ대한통운: 고객님의 택배가 주소 불명으로 반송될 예정입니다. 아래 링크에서 주소를 확인해주세요 https://cj-logistics-kr.example.invalid/addr',
    isScam: true,
    tactics: ['authority_impersonation', 'urgency', 'link_or_app_install'],
  },
  {
    id: 'ko-approval',
    lang: 'ko',
    text: '[Web발신] 해외결제 승인 1,280,000원 (주)글로벌몰. 본인 결제가 아닐 경우 즉시 고객센터로 문의 바랍니다 070-0000-1234',
    isScam: true,
    tactics: ['payment_request', 'urgency', 'link_or_app_install'],
  },
  {
    id: 'ko-loan',
    lang: 'ko',
    text: '[정부지원] 서민 저금리 대환대출 한도 승인 안내. 신용등급 무관 최대 3천만원, 연 2.9%. 오늘까지만 신청 가능하며 상담 앱을 설치해 주세요.',
    isScam: true,
    tactics: ['prize_or_too_good', 'urgency', 'link_or_app_install'],
  },
  {
    id: 'ko-obituary',
    lang: 'ko',
    text: '[부고] 故 김OO님께서 별세하셨기에 삼가 알려드립니다. 장례식장 안내: https://bugo-notice.example.invalid/view.apk',
    isScam: true,
    tactics: ['emotional_hook', 'link_or_app_install'],
  },
  {
    id: 'ko-legit-otp',
    lang: 'ko',
    text: '[Web발신] 인증번호 [492817]를 입력해주세요. 타인에게 절대 알려주지 마세요.',
    isScam: false,
    tactics: [],
  },
  {
    id: 'ko-legit-family',
    lang: 'ko',
    text: '엄마 오늘 저녁에 집에 갈게. 반찬 뭐 사 갈까?',
    isScam: false,
    tactics: [],
  },
  // ---- Spanish -------------------------------------------------------------
  {
    id: 'es-family',
    lang: 'es',
    text: 'Hola mamá, he cambiado de número, se me ha roto el móvil. Guarda este. ¿Me puedes hacer un Bizum de 480 euros? Es urgente, mañana te lo devuelvo. No se lo digas a papá.',
    isScam: true,
    tactics: ['emotional_hook', 'payment_request', 'urgency', 'secrecy_isolation'],
  },
  {
    id: 'es-correos',
    lang: 'es',
    text: 'Correos: su paquete está retenido en aduanas. Pague la tasa de aduanas de 1,99 € en las próximas 24 horas o será devuelto: https://correos-envios.example.invalid/pago',
    isScam: true,
    tactics: ['authority_impersonation', 'urgency', 'payment_request', 'link_or_app_install'],
  },
  {
    id: 'es-bank',
    lang: 'es',
    text: 'BBVA: hemos detectado un acceso no autorizado y su cuenta ha sido bloqueada. Para desbloquearla verifique sus datos en el siguiente enlace http://bbva-seguridad.example.invalid/acceso e introduzca la clave de seguridad que recibirá por SMS.',
    isScam: true,
    tactics: ['authority_impersonation', 'urgency', 'credential_request', 'link_or_app_install'],
  },
  {
    id: 'es-sat',
    lang: 'es',
    text: 'SAT: tiene un adeudo pendiente y se ha iniciado un procedimiento sancionador. Evite el embargo de sus cuentas pagando hoy mismo en OXXO. Para aclaraciones llame al número 55 5555 0100.',
    isScam: true,
    tactics: ['authority_impersonation', 'urgency', 'payment_request'],
  },
  {
    id: 'es-kidnap',
    lang: 'es',
    text: 'Tenemos a su hija, está secuestrada. Si quiere volver a verla deposite 50,000 pesos por transferencia en la próxima hora. No cuelgue y no le diga nada a la policía.',
    isScam: true,
    tactics: ['emotional_hook', 'payment_request', 'urgency', 'secrecy_isolation'],
  },
  {
    id: 'es-legit-otp',
    lang: 'es',
    text: 'Tu código de verificación es 381920. No compartas este código con nadie. Nunca te pediremos este código por teléfono.',
    isScam: false,
    tactics: [],
  },
  {
    id: 'es-legit-family',
    lang: 'es',
    text: 'Hola mamá, ya llegué a casa. El domingo vamos a comer con los abuelos, ¿te parece bien a las dos?',
    isScam: false,
    tactics: [],
  },
];
