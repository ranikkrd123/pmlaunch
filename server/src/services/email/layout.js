// One description of a message becomes both the HTML and the plain-text version, so they can never say different things.
// HTML uses tables and inline styles because many mail programs ignore anything newer.
import { readFileSync } from 'node:fs';

/** The logo travels inside the message, so it shows without loading anything from the internet. */
export const LOGO = { filename: 'logo.png', cid: 'logo@pmlaunch', contentType: 'image/png', contentDisposition: 'inline', content: readFileSync(new URL('./logo.png', import.meta.url)) };
/** A browser cannot show parts of a message, so the preview gets the picture itself. */
export const withLogoData = (page) => page.replaceAll(`cid:${LOGO.cid}`, `data:image/png;base64,${LOGO.content.toString('base64')}`);

const NAVY = '#172f3d'; const ORANGE = '#f2841e'; const INK = '#22343d'; const MUTED = '#5b6b72'; const LINE = '#e8e4dc'; const CREAM = '#fbf6ee';
const FONT = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const TONES = { good: ['#e2f3e4', '#126120'], warn: ['#fdf0d2', '#7a4d00'], bad: ['#fbe5e5', '#9d2323'], info: ['#e5effb', '#1b549b'] };

export const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const multiline = (v) => escapeHtml(v).replace(/\r?\n/g, '<br>');

// ---- blocks ----
export const p = (text) => ({ kind: 'p', text });
export const small = (text) => ({ kind: 'small', text });
export const button = (label, url) => ({ kind: 'button', label, url });
export const label = (text, tone = 'info') => ({ kind: 'label', text, tone });
/** Rows of [name, value]; empty values are left out. */
export const table = (rows) => ({ kind: 'table', rows: rows.filter(([, v]) => v !== null && v !== undefined && v !== '') });
export const list = (title, items) => ({ kind: 'list', title, items });
/** A titled block of text written by a person, for example feedback. */
export const quote = (title, text) => ({ kind: 'quote', title, text });

const html = {
  p: (b) => `<p style="margin:0 0 16px;${FONT};font-size:16px;line-height:1.6;color:${INK}">${multiline(b.text)}</p>`,
  small: (b) => `<p style="margin:0 0 16px;${FONT};font-size:14px;line-height:1.55;color:${MUTED}">${multiline(b.text)}</p>`,
  label: (b) => `<p style="margin:0 0 16px"><span style="display:inline-block;padding:4px 12px;border-radius:14px;background:${TONES[b.tone][0]};color:${TONES[b.tone][1]};${FONT};font-size:14px;font-weight:600">${escapeHtml(b.text)}</span></p>`,
  button: (b) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px"><tr><td style="border-radius:10px;background:${ORANGE}"><a href="${escapeHtml(b.url)}" style="display:inline-block;padding:13px 26px;${FONT};font-size:16px;font-weight:700;color:#1b1206;text-decoration:none;border-radius:10px">${escapeHtml(b.label)}</a></td></tr></table>`,
  table: (b) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;border-collapse:collapse">${b.rows.map(([k, v]) => `<tr><td valign="top" style="padding:9px 12px 9px 0;border-bottom:1px solid ${LINE};${FONT};font-size:14px;color:${MUTED};width:42%">${escapeHtml(k)}</td><td valign="top" style="padding:9px 0;border-bottom:1px solid ${LINE};${FONT};font-size:15px;color:${INK};font-weight:600;word-break:break-word">${multiline(v)}</td></tr>`).join('')}</table>`,
  list: (b) => `<p style="margin:0 0 6px;${FONT};font-size:15px;font-weight:700;color:${INK}">${escapeHtml(b.title)}</p><ul style="margin:0 0 18px;padding-left:22px">${b.items.map((i) => `<li style="${FONT};font-size:15px;line-height:1.6;color:${INK}">${escapeHtml(i)}</li>`).join('')}</ul>`,
  quote: (b) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px"><tr><td style="padding:12px 16px;background:${CREAM};border-radius:10px"><p style="margin:0 0 4px;${FONT};font-size:14px;font-weight:700;color:${INK}">${escapeHtml(b.title)}</p><p style="margin:0;${FONT};font-size:15px;line-height:1.6;color:${INK}">${multiline(b.text)}</p></td></tr></table>`,
};
const text = {
  p: (b) => b.text, small: (b) => b.text, label: (b) => `[${b.text}]`, button: (b) => `${b.label}:\n${b.url}`,
  table: (b) => b.rows.map(([k, v]) => `${k}: ${v}`).join('\n'), list: (b) => `${b.title}\n${b.items.map((i) => `- ${i}`).join('\n')}`, quote: (b) => `${b.title}:\n${b.text}`,
};

export function renderLayout({ title, greeting, blocks, footer, preheader }) {
  const signOff = 'PMLaunch Training';
  return {
    text: `PMLaunch\n\n${title}\n\n${[greeting, ...blocks.map((b) => text[b.kind](b)), signOff].filter(Boolean).join('\n\n')}\n\n--\n${footer}\n`,
    html: `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(title)}</title>
<style>@media (max-width:480px){.pad{padding-left:20px!important;padding-right:20px!important}.title{font-size:22px!important}}</style></head>
<body style="margin:0;padding:0;background:${CREAM}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader ?? title)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${CREAM}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td class="pad" style="padding:16px 32px;background:${NAVY}"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding-right:14px"><img src="cid:${LOGO.cid}" width="56" height="56" alt="" style="display:block;border:0"></td><td style="${FONT};font-size:22px;font-weight:700;color:#ffffff">PM<span style="color:#ffb057">Launch</span></td></tr></table></td></tr>
<tr><td class="pad" style="padding:30px 32px 14px">
<h1 class="title" style="margin:0 0 18px;${FONT};font-size:25px;line-height:1.3;font-weight:700;color:${NAVY}">${escapeHtml(title)}</h1>
${[greeting && p(greeting), ...blocks].filter(Boolean).map((b) => html[b.kind](b)).join('\n')}
<p style="margin:8px 0 16px;${FONT};font-size:15px;color:${INK}">${signOff}</p>
</td></tr>
<tr><td class="pad" style="padding:18px 32px 24px;border-top:1px solid ${LINE};${FONT};font-size:13px;line-height:1.55;color:${MUTED}">${multiline(footer)}</td></tr>
</table></td></tr></table></body></html>`,
  };
}
