export type Mailer = ReturnType<typeof createMailer>;

export function createMailer(
  appUrl: string,
  from: string,
  apiKey: string,
  transport: typeof fetch = fetch,
) {
  async function send(to: string, subject: string, text: string) {
    const response = await transport("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ from, to: [to], subject, text }),
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error("MAIL_DELIVERY_FAILED");
  }
  function link(path: string, token: string) {
    const url = new URL(path, appUrl);
    url.hash = "token=" + encodeURIComponent(token);
    return url.href;
  }
  return {
    passwordReset: (email: string, token: string) =>
      send(
        email,
        "Reset your SignalForge password",
        `Use this link within 30 minutes to choose a new password. Changing it signs you out on all devices.\n\n${link("/recover", token)}\n\nIf you did not request this, ignore this message.`,
      ),
    invitation: (email: string, token: string) =>
      send(
        email,
        "Join a SignalForge workspace",
        `You have been invited to a SignalForge workspace. Sign in with this email address within seven days to accept.\n\n${link("/invite", token)}\n\nOnly accept invitations you recognize.`,
      ),
  };
}
