import { W, words, wordSignal, type Lexicon, type Signal } from './types.ts';

/**
 * Language-independent tokens that appear verbatim in scam messages in every
 * language: remote-control apps, crypto rails, and Android package files.
 */
export const SHARED_LEXICON: Lexicon = [
  words(
    'link_or_app_install',
    W.strong,
    'any ?desk',
    'team ?viewer',
    'ultra ?viewer',
    'rust ?desk',
    'quick ?support',
    'log ?me ?in',
    'zoho assist',
    'splashtop',
    // Not bare "supremo": Spanish "Tribunal Supremo" is a court.
    'supremo (?:remote|control|app)',
    'screen ?connect',
    'air ?droid',
    'quick ?assist',
    'chrome remote desktop',
    'remote ?pc',
    'remote ?utilities',
  ),
  words('link_or_app_install', W.high, '[\\p{L}\\p{N}_-]+\\.apk'),
  words('payment_request', W.high, 'bitcoin', 'btc', 'usdt', 'tether', 'ethereum', 'binance'),
  words('payment_request', W.strong, 'crypto ?atm', 'bitcoin ?atm', 'btc ?atm', 'coin ?atm', 'bitcoin (?:depot|kiosk)', 'coinflip', 'athena bitcoin'),
  words('payment_request', W.strong, 'western union', 'moneygram'),
];

/**
 * Premium-SMS fine print written in English abbreviations, which also
 * survives in translated and mixed-language messages: per-message or
 * per-minute charges, age gates, PO boxes and T&C notes.
 */
export const SHARED_SIGNALS: readonly Signal[] = [
  wordSignal(
    'premium_charge',
    0.3,
    '\\d+(?:\\.\\d+)? ?p ?(?:/|per|a|each|@) ?(?:msgs?|messages?|min(?:ute)?s?|wk|week|txts?|texts?|sms|tones?|calls?|day|mth|month|logo|pic)',
    '\\d+ ?pp?(?:m|w|msg|min|ppm)(?:sg)?',
    '(?:cost|costs|charged|just|only|for)(?: at)? (?:£|gbp ?)?\\d+(?:\\.\\d+)? ?(?:p|gbp)',
    '\\d+(?:\\.\\d+)? ?gbp',
    '(?:£|gbp ?)?\\d+(?:\\.\\d+)?p? (?:per|a|each) (?:msg|message|min|minute|txt|text|week|wk|tone)',
    '(?:£|gbp ?)\\s?\\d+(?:\\.\\d+)? ?(?:/|per|a|p/?) ?(?:msgs?|min(?:ute)?s?|wk|week|txts?|texts?|sms|tones?|month|mth|day)',
    '(?:msgs?|txts?) ?(?:rcvd|recd|rcd)',
  ),
  wordSignal(
    'fine_print',
    0.15,
    '(?:16|18) ?\\+',
    '\\+ ?18',
    '(?:16|18) ?(?:only|yrs|years)',
    'po ?box ?\\d+[a-z0-9]*',
    'pobox ?[a-z0-9]*',
    'std (?:txt |text )?(?:rates?|chgs?)', 't ?& ?c\\s?\'?s?', 'tncs?'),
  wordSignal(
    'opt_out',
    0.15,
    '(?:reply|txt|text|send|sms|rply|respond) (?:with )?(?:the word )?["\']?stop',
    'stop (?:to|2) \\d{4,6}',
    '(?:2|to) ?(?:stop|opt ?out|unsub(?:scribe)?)(?: (?:texts?|txts?|msgs?|sms))?',
    'opt[- ]?out',
    'unsubscribe',
    'call ?2 ?opt ?out',
  ),
];
