/**
 * Conservative cleanup of OCR text from a messenger screenshot. Removes lines
 * that are only app chrome (times, dates, delivery receipts, the status bar,
 * "Text Message" labels, stray symbols) and re-flows lines wrapped by the
 * chat bubble. Anything that might be part of the message is kept: a line is
 * dropped only when the whole line matches a noise pattern.
 */

const AMPM = String.raw`(?:AM|PM|a\.?\s?m\.?|p\.?\s?m\.?)`;
const TIME = String.raw`\d{1,2}:\d{2}`;
const EN_DAY = String.raw`(?:Today|Yesterday|Mon(?:day)?|Tue(?:s|sday)?|Wed(?:nesday)?|Thu(?:rs|rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?)`;
const ES_DAY = String.raw`(?:Hoy|Ayer|lun(?:es)?|mar(?:tes)?|mi[eé](?:rcoles)?|jue(?:ves)?|vie(?:rnes)?|s[aá]b(?:ado)?|dom(?:ingo)?)`;
const EN_MONTH = String.raw`(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?`;
const ES_MONTH = String.raw`(?:ene|feb|mar|abr|may|jun|jul|ago|sep|sept|oct|nov|dic)[a-z]*\.?`;
const KO_DATE = String.raw`(?:\d{4}\s?년\s?)?\d{1,2}\s?월\s?\d{1,2}\s?일(?:\s?\(?[월화수목금토일](?:요일)?\)?)?`;

const NOISE_LINES: readonly RegExp[] = [
  // Times, optionally with a day or date: "3:12 PM", "Today 3:12 PM", "Hoy, 15:12", "Mon, Dec 15, 3:12 PM".
  new RegExp(String.raw`^(?:${EN_DAY},?\s*)?(?:${EN_MONTH}\s\d{1,2},?\s*(?:\d{4},?\s*)?)?(?:at\s)?${TIME}\s?${AMPM}?$`, 'i'),
  new RegExp(String.raw`^(?:${ES_DAY},?\s*)?(?:\d{1,2}\s(?:de\s)?${ES_MONTH}(?:\s(?:de\s)?\d{4})?,?\s*)?${TIME}\s?${AMPM}?$`, 'i'),
  // Korean: "오후 3:12", "오늘 오후 3:12", "1 오후 3:12" (KakaoTalk unread count), "2026년 12월 16일 수요일".
  new RegExp(String.raw`^(?:\d\s)?(?:오늘|어제|${KO_DATE})?\s?(?:오전|오후)?\s?${TIME}$`),
  new RegExp(String.raw`^${KO_DATE}$`),
  // Date-only separators: "Today", "Yesterday", "Hoy", "Mon, Dec 15", "15 de diciembre de 2026".
  new RegExp(String.raw`^(?:${EN_DAY}|${ES_DAY}|오늘|어제)$`, 'i'),
  new RegExp(String.raw`^(?:${EN_DAY},?\s)?${EN_MONTH}\s\d{1,2}(?:,?\s\d{4})?$`, 'i'),
  new RegExp(String.raw`^(?:${ES_DAY},?\s)?\d{1,2}\s(?:de\s)?${ES_MONTH}(?:\s(?:de\s)?\d{4})?$`, 'i'),
  // Delivery receipts: "Delivered", "Read 3:12 PM", "읽음", "Leído".
  new RegExp(String.raw`^(?:Delivered|Read|Seen|Sent|Not Delivered|Entregado|Le[ií]do|Visto|Enviado|읽음|전송됨|전송 완료)(?:\s(?:at\s)?${TIME}\s?${AMPM}?)?$`, 'i'),
  // Conversation labels.
  new RegExp(String.raw`^(?:Text Message|iMessage|SMS|MMS|RCS|Mensaje de texto|문자 메시지|문자메시지)(?:\s*[•·]\s*(?:SMS|MMS|RCS|.*${TIME}.*))?$`, 'i'),
  // Status bar: "9:41", "9:41 5G 87%", or with the network type misread ("9:41 56 87%").
  /^\d{1,2}:\d{2}(?:\s+(?:LTE|Wi-?Fi|[A-Z0-9]{1,3}\+?|\d{1,3}\s?%|[^\p{L}\p{N}\s]+))*$/u,
];

/** True when a whole line is messenger chrome rather than message text. */
export function isNoiseLine(line: string): boolean {
  const s = line.trim();
  if (s === '') return false;
  // Bubble edges and icons come out as stray symbols, an avatar circle as one Latin letter.
  if (!/[\p{L}\p{N}]/u.test(s) || /^[A-Za-z][^\p{L}\p{N}]*$/u.test(s)) return true;
  return NOISE_LINES.some((re) => re.test(s));
}

/** Times glued to the end of a bubble line ("…확인하세요 오후 3:12"); an AM/PM marker is required. */
const TRAILING_TIME = new RegExp(String.raw`\s+(?:(?:\d\s)?(?:오전|오후)\s?${TIME}|${TIME}\s?${AMPM})$`, 'i');

/** A line that ends inside a link wrapped by the bubble ("https://usps-" + "redeliver…"): join without a space. */
const URL_WRAP = /(?:^|\s)(?:https?:|www\.)\S*[-/._=?&#]$/i;

/** Clean raw OCR output. Returns the message text with paragraphs separated by a blank line. */
export function cleanOcrText(raw: string): string {
  const paragraphs: string[][] = [[]];
  for (const rawLine of raw.replace(/\r\n?/g, '\n').split('\n')) {
    let line = rawLine.replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/[ \t]+/g, ' ').trim();
    if (line === '') {
      if (paragraphs[paragraphs.length - 1].length > 0) paragraphs.push([]);
      continue;
    }
    if (isNoiseLine(line)) continue;
    line = line
      .replace(TRAILING_TIME, '')
      // A lone Korean jamo after the text is an unread counter or icon, not a word.
      .replace(/\s+[ㄱ-ㅎㅏ-ㅣ]$/u, '')
      // A bubble edge read as a bar at either end of a line; a back arrow before the sender.
      .replace(/^[|¦<‹←]\s+(?=\S)/, '')
      .replace(/\s+[|¦]$/, '')
      // The pronoun "I" read as a bar: "| need" → "I need".
      .replace(/(^|\s)\|(?=\s+[a-z])/g, '$1I');
    if (line) paragraphs[paragraphs.length - 1].push(line);
  }
  const joinLine = (text: string, line: string) => (URL_WRAP.test(text) ? text + line : `${text} ${line}`);
  const blocks: string[] = [];
  for (const p of paragraphs) {
    if (p.length === 0) continue;
    const text = p.reduce(joinLine);
    const prev = blocks.at(-1);
    // A blank line inside a link or a sentence (next block starts in lower case) is a layout gap, not a new bubble.
    if (prev !== undefined && (URL_WRAP.test(prev) || (/[^.!?:。]$/u.test(prev) && /^\p{Ll}/u.test(text)))) {
      blocks[blocks.length - 1] = joinLine(prev, text);
    } else blocks.push(text);
  }
  return blocks.join('\n\n');
}
