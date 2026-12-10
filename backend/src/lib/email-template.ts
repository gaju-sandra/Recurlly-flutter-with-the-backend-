// Shared look for every Recurrly email (cream background, orange highlight box).

export const money = (cents: number, currency: string) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.trim() }).format(cents / 100);

export const longDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });

export const inDays = (days: number) => (days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`);

// Names and other text typed by users must be escaped before going into HTML.
export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export interface EmailContent {
  subject: string;
  hello: string;
  line: string;
  box: { label: string; value: string; caption: string };
  advice: string;
}

export function renderEmail(to: string, c: EmailContent) {
  const text = `${c.hello}\n\n${c.line}\n${c.advice}\n\n- Recurrly`;
  const html = `
  <div style="font-family:Arial,sans-serif;background:#fff9e3;padding:24px;color:#081126">
    <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;padding:24px">
      <p style="margin:0 0 4px;font-size:13px;color:#ea7a53;font-weight:bold;letter-spacing:1px">RECURRLY</p>
      <h2 style="margin:0 0 16px;font-size:20px">${escapeHtml(c.subject)}</h2>
      <p style="margin:0 0 12px">${escapeHtml(c.hello)}</p>
      <p style="margin:0 0 12px">${escapeHtml(c.line)}</p>
      <div style="background:#ea7a53;color:#ffffff;border-radius:12px;padding:16px;margin:16px 0">
        <div style="font-size:13px">${escapeHtml(c.box.label)}</div>
        <div style="font-size:26px;font-weight:bold">${escapeHtml(c.box.value)}</div>
        <div style="font-size:13px">${escapeHtml(c.box.caption)}</div>
      </div>
      <p style="margin:0;color:#555">${escapeHtml(c.advice)}</p>
    </div>
  </div>`;
  return { to, subject: c.subject, text, html };
}
