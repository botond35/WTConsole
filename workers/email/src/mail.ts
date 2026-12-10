/** Sending mail through Resend (https://resend.com/docs/api-reference/emails/send-email). */

export interface Mail {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  /** One-click unsubscribe (RFC 8058): shown as "Unsubscribe" by Gmail, Outlook, Apple Mail. */
  unsubscribeUrl?: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

export class MailError extends Error {}

export class ResendMailer implements Mailer {
  constructor(
    private apiKey: string,
    private from: string,
  ) {}

  async send(m: Mail): Promise<void> {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${this.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: this.from,
        to: [m.to],
        subject: m.subject,
        html: m.html,
        text: m.text,
        ...(m.replyTo ? { reply_to: m.replyTo } : {}),
        ...(m.unsubscribeUrl ? { headers: { "List-Unsubscribe": `<${m.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
      }),
    });
    if (!res.ok) throw new MailError(`resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

/** DRY_RUN: logs instead of sending. */
export class LogMailer implements Mailer {
  async send(m: Mail): Promise<void> {
    console.log(`[dry-run] to=${m.to} subject=${JSON.stringify(m.subject)}\n${m.text}`);
  }
}
