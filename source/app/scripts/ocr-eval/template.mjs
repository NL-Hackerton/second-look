// HTML templates for synthetic phone-message screenshots. Each screenshot has
// the messenger chrome a real one has (status bar, header, date line, time
// stamps, unread counter) around one incoming message bubble.

export const THEMES = ['light', 'dark', 'chat'];

/** Fictional senders (reserved 555-01xx and 0000 blocks). */
const SENDER = { en: '+1 (555) 010-0147', ko: '010-0000-4821', es: '+34 600 000 147' };

const LABELS = {
  en: { thread: 'Text Message', today: 'Today 3:12 PM', time: '3:12 PM', placeholder: 'Text Message' },
  ko: { thread: '문자 메시지', today: '오늘 오후 3:12', time: '오후 3:12', placeholder: '문자 메시지' },
  es: { thread: 'Mensaje de texto', today: 'Hoy 15:12', time: '15:12', placeholder: 'Mensaje de texto' },
};

const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const FONT = `-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", "Segoe UI", Roboto, sans-serif`;

/** Text that is not messenger chrome and should survive cleanup: the sender line and the message. */
export function expectedText(lang, message) {
  return `${SENDER[lang]}\n\n${message}`;
}

export function screenshotHtml(lang, message, theme) {
  const l = LABELS[lang];
  const sender = escape(SENDER[lang]);
  const body = escape(message).replace(/\n/g, '<br>');
  const statusBar = `<div class="status"><span>9:41</span><span>5G 87%</span></div>`;

  if (theme === 'chat') {
    // Messenger style: tinted background, sender name above a white bubble, time and unread count beside it.
    return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>
      html,body{margin:0;background:#b2c7d9;font-family:${FONT};color:#111}
      .status{display:flex;justify-content:space-between;padding:12px 24px 6px;font-weight:600;font-size:15px}
      .head{padding:8px 16px 12px;font-size:18px;font-weight:600}
      .date{margin:8px auto 14px;width:max-content;padding:3px 12px;border-radius:12px;background:rgba(0,0,0,.18);color:#fff;font-size:12px}
      .row{display:flex;align-items:flex-end;gap:6px;padding:0 12px}
      .name{font-size:13px;margin:0 0 4px 12px}
      .bubble{max-width:72%;background:#fff;border-radius:4px 16px 16px 16px;padding:9px 12px;font-size:16px;line-height:1.4;word-break:keep-all;overflow-wrap:anywhere}
      .meta{font-size:11px;color:#444;white-space:nowrap}
      .meta b{display:block;color:#e8b400;font-weight:700}
    </style></head><body>${statusBar}
      <div class="head">&lt; ${sender}</div>
      <div class="date">${escape(l.today)}</div>
      <div class="row"><div class="bubble">${body}</div><div class="meta"><b>1</b>${escape(l.time)}</div></div>
    </body></html>`;
  }

  const dark = theme === 'dark';
  const c = dark
    ? { bg: '#000', text: '#fff', muted: '#8e8e93', bubble: '#26252a', bubbleText: '#fff', bar: '#1c1c1e' }
    : { bg: '#fff', text: '#000', muted: '#8e8e93', bubble: '#e9e9eb', bubbleText: '#000', bar: '#f6f6f6' };
  // iOS Messages style: header with the sender, centered date line, gray incoming bubble.
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>
    html,body{margin:0;background:${c.bg};color:${c.text};font-family:${FONT}}
    .status{display:flex;justify-content:space-between;padding:12px 24px 6px;font-weight:600;font-size:15px}
    .head{background:${c.bar};text-align:center;padding:6px 0 10px;border-bottom:1px solid ${dark ? '#333' : '#ddd'}}
    .avatar{width:44px;height:44px;border-radius:50%;margin:0 auto 4px;background:linear-gradient(#a5abb8,#858994)}
    .sender{font-size:12px}
    .date{text-align:center;color:${c.muted};font-size:11px;margin:14px 0 8px}
    .bubble{margin:0 0 0 12px;max-width:72%;background:${c.bubble};color:${c.bubbleText};border-radius:18px;padding:8px 13px;font-size:17px;line-height:1.3;word-break:keep-all;overflow-wrap:anywhere}
    .compose{position:fixed;left:12px;right:12px;bottom:28px;border:1px solid ${dark ? '#3a3a3c' : '#ccc'};border-radius:18px;padding:7px 14px;color:${c.muted};font-size:16px}
  </style></head><body>${statusBar}
    <div class="head"><div class="avatar"></div><div class="sender">${sender}</div></div>
    <div class="date">${escape(l.thread)}<br>${escape(l.today)}</div>
    <div class="bubble">${body}</div>
    <div class="compose">${escape(l.placeholder)}</div>
  </body></html>`;
}
