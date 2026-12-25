/** Sends plain-text mail through an SMTP account (smtps://user:pass@host:465). */
import net from 'node:net';
import tls from 'node:tls';

const encodeHeader = (s) => `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`;

export function createMailer(smtpUrl, from) {
  const url = new URL(smtpUrl);
  const secure = url.protocol === 'smtps:';
  if (!secure && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error('SMTP_URL must use smtps:// (unencrypted smtp:// is only allowed for localhost)');
  }
  const port = Number(url.port) || (secure ? 465 : 25);
  const address = from.match(/<(.+)>/)?.[1] ?? from;

  return async function send(to, subject, body) {
    if (/[\r\n<>\s]/.test(to)) throw new Error('bad address');
    const socket = secure
      ? tls.connect({ host: url.hostname, port, servername: url.hostname })
      : net.connect({ host: url.hostname, port });
    socket.setTimeout(15000, () => socket.destroy(new Error('SMTP timeout')));
    socket.setEncoding('utf8');
    let pending = '';
    const replies = [];
    const waiting = [];
    let failure = null;
    socket.on('data', (d) => {
      pending += d;
      let m;
      // The last line of a reply has a space after the code
      while ((m = pending.match(/^(?:\d{3}-.*\r?\n)*(\d{3}) .*\r?\n/))) {
        pending = pending.slice(m[0].length);
        const code = Number(m[1]);
        if (waiting.length) waiting.shift().resolve(code);
        else replies.push(code);
      }
    });
    const stop = (err) => {
      failure = err ?? new Error('SMTP connection closed');
      for (const w of waiting.splice(0)) w.reject(failure);
    };
    socket.on('error', stop);
    socket.on('close', () => stop());
    const expect = async (wanted) => {
      const code = replies.length
        ? replies.shift()
        : await new Promise((resolve, reject) => (failure ? reject(failure) : waiting.push({ resolve, reject })));
      if (Math.floor(code / 100) !== wanted) throw new Error(`SMTP replied ${code}`);
    };
    const say = (line, wanted) => {
      socket.write(`${line}\r\n`);
      return expect(wanted);
    };
    try {
      await expect(2);
      await say('EHLO localhost', 2);
      if (url.username) {
        const login = `\0${decodeURIComponent(url.username)}\0${decodeURIComponent(url.password)}`;
        await say(`AUTH PLAIN ${Buffer.from(login).toString('base64')}`, 2);
      }
      await say(`MAIL FROM:<${address}>`, 2);
      await say(`RCPT TO:<${to}>`, 2);
      await say('DATA', 3);
      const content = Buffer.from(body).toString('base64').replace(/.{76}/g, '$&\r\n');
      await say(
        [
          `From: ${from}`,
          `To: <${to}>`,
          `Subject: ${encodeHeader(subject)}`,
          `Date: ${new Date().toUTCString()}`,
          'MIME-Version: 1.0',
          'Content-Type: text/plain; charset=utf-8',
          'Content-Transfer-Encoding: base64',
          '',
          content,
          '.',
        ].join('\r\n'),
        2
      );
      socket.write('QUIT\r\n');
    } finally {
      socket.end();
    }
  };
}
