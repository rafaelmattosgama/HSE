import { escapeHtml } from "@/lib/html";
import { sendViaSmtpGateway } from "@/lib/services/smtp-gateway-client";

export async function sendVerificationEmailViaGateway(input: {
  identifier: string;
  url: string;
}) {
  const host = new URL(input.url).host;

  await sendViaSmtpGateway({
    to: input.identifier,
    subject: `Sign in to ${host}`,
    text: `Sign in to ${host}\n${input.url}\n`,
    html: [
      "<body>",
      `<p>Sign in to <strong>${escapeHtml(host)}</strong></p>`,
      `<p><a href="${escapeHtml(input.url)}">Sign in</a></p>`,
      "</body>",
    ].join(""),
  });
}
