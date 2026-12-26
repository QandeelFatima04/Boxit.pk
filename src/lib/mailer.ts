import net from "node:net";

// Outgoing mail. Two transports, both dependency-free:
//   1. Resend's HTTPS API, used whenever RESEND_API_KEY is set. The sending
//      domain must be verified in Resend first.
//   2. Otherwise a plaintext SMTP hop to a relay on the same machine
//      (127.0.0.1:25 by default), for a server that runs its own mail.

export type OutMail = {
  fromName: string;
  fromAddr: string; // envelope + From header address
  to: string; // single recipient address
  replyTo?: string;
  subject: string;
  text: string;
};

const HOST = process.env.SMTP_HOST || "127.0.0.1";
const PORT = Number(process.env.SMTP_PORT || 25);
const HELO = process.env.SMTP_HELO || "boxit.pk";

// Strip CR/LF from any value interpolated into a header (prevents header injection).
function headerSafe(v: string): string {
  return String(v ?? "").replace(/[\r\n]/g, " ").trim();
}

function rfc2822Date(d: Date): string {
  // "Fri, 25 Jul 2026 20:30:00 +0000"
  return d.toUTCString().replace(/GMT$/, "+0000");
}

function messageId(domain: string): string {
  const rand = Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `<${rand}@${domain}>`;
}

function buildMessage(mail: OutMail): string {
  const from = headerSafe(mail.fromAddr);
  const fromName = headerSafe(mail.fromName);
  const domain = from.includes("@") ? from.split("@")[1] : "boxit.pk";
  const headers =
    `Date: ${rfc2822Date(new Date())}\r\n` +
    `Message-ID: ${messageId(domain)}\r\n` +
    `From: ${fromName ? `${fromName} <${from}>` : from}\r\n` +
    `To: ${headerSafe(mail.to)}\r\n` +
    (mail.replyTo ? `Reply-To: ${headerSafe(mail.replyTo)}\r\n` : "") +
    `Subject: ${headerSafe(mail.subject)}\r\n` +
    `MIME-Version: 1.0\r\n` +
    `Content-Type: text/plain; charset=utf-8\r\n` +
    `Content-Transfer-Encoding: 8bit\r\n` +
    `X-Mailer: Boxit-Web\r\n` +
    `\r\n`;
  // Normalize newlines and dot-stuff lines that begin with "." per RFC 5321.
  const body = String(mail.text)
    .replace(/\r?\n/g, "\r\n")
    .split("\r\n")
    .map((line) => (line.startsWith(".") ? "." + line : line))
    .join("\r\n");
  return headers + body + "\r\n.\r\n";
}

async function sendViaResend(mail: OutMail, apiKey: string): Promise<void> {
  const fromName = headerSafe(mail.fromName);
  const from = headerSafe(mail.fromAddr);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: fromName ? `${fromName} <${from}>` : from,
      to: [headerSafe(mail.to)],
      ...(mail.replyTo ? { reply_to: headerSafe(mail.replyTo) } : {}),
      subject: headerSafe(mail.subject),
      text: mail.text,
    }),
    signal: AbortSignal.timeout(15000),
  });
  // Status only: the response body can repeat the recipient's address.
  if (!res.ok) throw new Error(`Resend refused the message (HTTP ${res.status})`);
}

/** Send one plain-text email. Rejects if the transport does not accept it. */
export function sendMailLocal(mail: OutMail): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  return apiKey ? sendViaResend(mail, apiKey) : sendViaSmtp(mail);
}

function sendViaSmtp(mail: OutMail): Promise<void> {
  return new Promise((resolve, reject) => {
    const from = headerSafe(mail.fromAddr);
    const to = headerSafe(mail.to);
    const message = buildMessage(mail);

    const socket = net.createConnection({ host: HOST, port: PORT });
    socket.setTimeout(15000);

    let buf = "";
    let step = 0;
    let done = false;

    const finish = (err?: Error) => {
      if (done) return;
      done = true;
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      if (err) reject(err);
      else resolve();
    };

    // command i is sent once the previous reply arrives with the expected code
    const script: Array<{ expect: string; send: string }> = [
      { expect: "220", send: `EHLO ${HELO}\r\n` },
      { expect: "250", send: `MAIL FROM:<${from}>\r\n` },
      { expect: "250", send: `RCPT TO:<${to}>\r\n` },
      { expect: "250", send: `DATA\r\n` },
      { expect: "354", send: message },
      { expect: "250", send: `QUIT\r\n` },
    ];

    const onReply = (line: string) => {
      const stage = script[step];
      if (!stage) return;
      if (!line.startsWith(stage.expect)) {
        finish(new Error(`SMTP unexpected reply at step ${step}: ${line}`));
        return;
      }
      socket.write(stage.send);
      step += 1;
      if (step === script.length) finish(); // QUIT sent; treat as success
    };

    socket.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      let idx: number;
      while ((idx = buf.indexOf("\r\n")) >= 0) {
        const line = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        // Multiline SMTP replies have "-" as the 4th char until the final line.
        if (line.length >= 4 && line[3] === "-") continue;
        onReply(line);
      }
    });

    socket.on("timeout", () => finish(new Error("SMTP timeout")));
    socket.on("error", (err) => finish(err));
  });
}
