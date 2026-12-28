import { spawnSync } from "node:child_process";

/**
 * Writes text to the user's clipboard using OSC 52 (works over SSH / tmux / WSL)
 * with xclip as a best-effort local X11 fallback.
 */
export function copyToClipboard(text: string): { readonly ok: boolean; readonly method: "osc52" | "xclip" | "none" } {
  const b64 = Buffer.from(text, "utf8").toString("base64");
  const isTmux = Boolean(process.env.TMUX);
  const osc52 = `\x1b]52;c;${b64}\x07`;
  const seq = isTmux ? `\x1bPtmux;\x1b${osc52}\x1b\\` : osc52;

  try {
    if (process.stdout.isTTY) {
      process.stdout.write(seq);
      return { ok: true, method: "osc52" };
    }
  } catch {
    // Fall through to xclip.
  }

  try {
    const res = spawnSync("xclip", ["-selection", "clipboard"], {
      input: text,
      encoding: "utf8",
      stdio: ["pipe", "ignore", "ignore"],
      timeout: 2_000,
    });
    if (res.status === 0) {
      return { ok: true, method: "xclip" };
    }
  } catch {
    // xclip unavailable.
  }

  return { ok: false, method: "none" };
}
