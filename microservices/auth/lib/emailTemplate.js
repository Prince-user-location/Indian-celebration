'use strict';
/* ==========================================================
   EMAIL DESIGN (Amazon / Flipkart jaisa)
   Logo, optional banner image, bada OTP box, security note, footer.
   Email me CSS inline aur table layout hi sab jagah chalta hai, isliye wahi use kiya hai.
   Images email me tabhi dikhti hain jab unka link PUBLIC https ho (localhost nahi chalega).
   ========================================================== */

const DEFAULTS = {
    brand: 'PremSagar',
    logoUrl: 'https://i.ibb.co/LDhp1nTj/33605.png',
    bannerUrl: '',            // 600 x 200 jaisi image ka public https link (Cloudinary)
    siteUrl: '',              // public shop link. Khali ya localhost ho to "Shop now" button nahi dikhega
    supportEmail: '',
    color: '#0b7a3e',
    accent: '#ffd814'
};

const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const httpsUrl = u => (/^https:\/\/[^\s"'<>]+$/i.test(String(u || '')) ? String(u) : '');
const publicSite = u => { const s = httpsUrl(u); return s && !/^https:\/\/(localhost|127\.|10\.|192\.168\.)/i.test(s) ? s : ''; };
const hex = (c, d) => (/^#[0-9a-f]{6}$/i.test(String(c || '')) ? c : d);
const isReset = p => /reset|forgot|password/i.test(String(p || ''));

function renderOtpEmail(input) {
    const i = input || {};
    const b = Object.assign({}, DEFAULTS, i.brand || {});
    const brand = esc(b.brand);
    const color = hex(b.color, DEFAULTS.color), accent = hex(b.accent, DEFAULTS.accent);
    const logo = httpsUrl(b.logoUrl), banner = httpsUrl(b.bannerUrl), site = publicSite(b.siteUrl);
    const name = String(i.name || '').trim().split(/\s+/)[0] || 'Customer';
    const otp = String(i.otp || '').replace(/\D/g, '').slice(0, 8);
    const ttl = Number(i.ttlMin) > 0 ? Math.round(Number(i.ttlMin)) : 5;
    const reset = isReset(i.purpose);

    const heading = reset ? 'Reset your password' : 'Verify your email address';
    const leadFor = brandName => (reset
        ? 'password badalne ke liye neeche ka OTP daalo.'
        : 'aapka ' + brandName + ' account banane ke liye neeche ka OTP daalo.');
    const lead = leadFor(b.brand), leadHtml = leadFor(brand);
    const subject = reset ? b.brand + ': password reset ka OTP' : b.brand + ': email verify karo';
    const year = new Date().getFullYear();

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="light">
<title>${esc(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#eef1ef;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#eef1ef;">${brand} verification code ${esc(otp)}. Ye ${ttl} minute me expire ho jayega.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#eef1ef;">
<tr><td align="center" style="padding:20px 10px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #dfe4e1;">
    <tr><td style="height:5px;line-height:5px;font-size:0;background:${color};">&nbsp;</td></tr>
    <tr><td align="center" style="padding:20px 24px 14px;">
      ${logo ? `<img src="${esc(logo)}" alt="${brand}" height="52" style="display:block;height:52px;width:auto;max-width:200px;border:0;">`
             : `<div style="font:700 26px Arial,Helvetica,sans-serif;color:${color};">${brand}</div>`}
    </td></tr>
    ${banner ? `<tr><td style="padding:0;line-height:0;font-size:0;"><img src="${esc(banner)}" alt="" width="600" style="display:block;width:100%;height:auto;border:0;"></td></tr>` : ''}
    <tr><td style="padding:26px 28px 8px;font-family:Arial,Helvetica,sans-serif;color:#0f1111;">
      <div style="font-size:22px;font-weight:700;line-height:1.3;">${heading}</div>
      <p style="margin:14px 0 0;font-size:16px;line-height:1.5;">Namaste ${esc(name)}, ${leadHtml}</p>
    </td></tr>
    <tr><td align="center" style="padding:14px 28px 6px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:340px;">
        <tr><td align="center" style="background:#f4f7f5;border:1px solid #cfd8d3;border-radius:10px;padding:18px 10px;font-family:Consolas,'Courier New',monospace;font-size:36px;font-weight:700;letter-spacing:10px;color:#0f1111;">${esc(otp)}</td></tr>
      </table>
    </td></tr>
    <tr><td align="center" style="padding:6px 28px 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#565959;">Ye OTP <b>${ttl} minute</b> me expire ho jayega.</td></tr>
    <tr><td style="padding:20px 28px 6px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr>
          <td width="4" style="background:${color};font-size:0;line-height:0;">&nbsp;</td>
          <td style="background:#f6f8f7;padding:12px 14px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#333;">
            <b>Kisi ko ye OTP mat batana.</b> ${brand} ki team aapse kabhi OTP, password ya card details nahi maangti.
          </td>
        </tr>
      </table>
    </td></tr>
    ${site ? `<tr><td align="center" style="padding:22px 28px 4px;">
      <a href="${esc(site)}" style="display:inline-block;background:${accent};border:1px solid #e6c200;border-radius:999px;padding:12px 30px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:700;color:#0f1111;text-decoration:none;">Shop now on ${brand}</a>
    </td></tr>` : ''}
    <tr><td style="padding:22px 28px 26px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#565959;">
      Agar aapne ye request nahi ki, to is email ko ignore karo. Aapka account safe hai.
    </td></tr>
    <tr><td align="center" style="background:#f2f4f4;padding:16px 20px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#6b7173;border-top:1px solid #e3e6e6;">
      &copy; ${year} ${brand}. All rights reserved.${b.supportEmail ? `<br>Help chahiye? <a href="mailto:${esc(b.supportEmail)}" style="color:#0a5a8f;">${esc(b.supportEmail)}</a>` : ''}<br>Ye ek automatic email hai, isse reply mat karo.
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;

    const text = [
        heading,
        '',
        'Namaste ' + name + ', ' + lead,
        '',
        'Aapka OTP: ' + otp,
        'Ye OTP ' + ttl + ' minute me expire ho jayega.',
        '',
        'Kisi ko ye OTP mat batana. ' + b.brand + ' ki team aapse kabhi OTP, password ya card details nahi maangti.',
        'Agar aapne ye request nahi ki, to is email ko ignore karo.',
        '',
        '(c) ' + year + ' ' + b.brand
    ].join('\n');

    return { subject, html, text };
}

module.exports = { renderOtpEmail, DEFAULTS };
