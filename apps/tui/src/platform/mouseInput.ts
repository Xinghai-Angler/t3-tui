import { PassThrough } from "node:stream";
import { StringDecoder } from "node:string_decoder";

export type MouseButton = "left" | "middle" | "right";

export type TerminalMouseEvent =
  | {
      readonly kind: "wheel";
      readonly direction: "up" | "down";
      readonly col: number;
      readonly row: number;
    }
  | {
      readonly kind: "press";
      readonly button: MouseButton;
      readonly col: number;
      readonly row: number;
    }
  | {
      readonly kind: "drag";
      readonly button: MouseButton;
      readonly col: number;
      readonly row: number;
    }
  | {
      readonly kind: "release";
      readonly button: MouseButton;
      readonly col: number;
      readonly row: number;
    }
  | {
      readonly kind: "click";
      readonly button: MouseButton;
      readonly col: number;
      readonly row: number;
    };

export interface MouseEventBus {
  readonly subscribe: (listener: (event: TerminalMouseEvent) => void) => () => void;
}

const SGR_MOUSE_RE = /\x1b\[<(\d+);(\d+);(\d+)([Mm])/g;
const MODIFY_OTHER_KEYS_ENTER_RE = /\x1b\[27;(\d+);13~/g;
const INCOMPLETE_SGR_TAIL_RE = /\x1b\[(?:<[\d;]*|27(?:;[\d;]*)?)$/;

function decodeButton(btn: number): MouseButton {
  const code = btn & 3;
  return code === 0 ? "left" : code === 1 ? "middle" : "right";
}

export function extractSgrMouseEvents(input: string): {
  readonly events: readonly TerminalMouseEvent[];
  readonly passthrough: string;
  readonly pending: string;
} {
  let working = input;
  let pending = "";

  const tailMatch = working.match(INCOMPLETE_SGR_TAIL_RE);
  if (tailMatch && tailMatch.index !== undefined) {
    pending = tailMatch[0];
    working = working.slice(0, tailMatch.index);
  }

  const events: TerminalMouseEvent[] = [];
  const passthrough = working
    .replace(
      SGR_MOUSE_RE,
      (_full, btnStr: string, colStr: string, rowStr: string, action: string) => {
        const btn = Number(btnStr);
        const col = Number(colStr);
        const row = Number(rowStr);
        if ((btn & 64) !== 0) {
          events.push({
            kind: "wheel",
            direction: (btn & 1) === 0 ? "up" : "down",
            col,
            row,
          });
        } else if (action === "m") {
          events.push({ kind: "release", button: decodeButton(btn), col, row });
        } else if ((btn & 32) !== 0) {
          events.push({ kind: "drag", button: decodeButton(btn), col, row });
        } else {
          events.push({ kind: "press", button: decodeButton(btn), col, row });
        }
        return "";
      },
    )
    .replace(MODIFY_OTHER_KEYS_ENTER_RE, "\x1b[13;$1u");

  return { events, passthrough, pending };
}

export interface MouseAwareStdin {
  readonly stdin: PassThrough & {
    isTTY?: boolean;
    isRaw?: boolean;
    setRawMode?: (mode: boolean) => NodeJS.ReadStream | PassThrough;
    ref?: () => PassThrough;
    unref?: () => PassThrough;
  };
  readonly mouseBus: MouseEventBus;
  readonly dispose: () => void;
}

export function createMouseAwareStdin(
  source: NodeJS.ReadStream,
  stdout: NodeJS.WriteStream,
): MouseAwareStdin {
  const stdin = new PassThrough() as MouseAwareStdin["stdin"];
  stdin.isTTY = source.isTTY;
  stdin.isRaw = Boolean(source.isRaw);
  stdin.setRawMode = (mode: boolean) => {
    if (typeof source.setRawMode === "function") {
      source.setRawMode(mode);
    }
    stdin.isRaw = mode;
    return stdin;
  };
  stdin.ref = () => {
    source.ref?.();
    return stdin;
  };
  stdin.unref = () => {
    source.unref?.();
    return stdin;
  };

  const listeners = new Set<(event: TerminalMouseEvent) => void>();
  const mouseBus: MouseEventBus = {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  const decoder = new StringDecoder("utf8");
  let pending = "";
  let disposed = false;

  const enableMouse = Boolean(source.isTTY && stdout.isTTY);
  if (enableMouse) {
    // 1000=buttons, 1002=button-event drag, 1006=SGR coords, >4;1m=xterm modifyOtherKeys.
    stdout.write("\x1b[?1000h\x1b[?1002h\x1b[?1006h\x1b[>4;1m");
  }

  const onData = (chunk: Buffer | string) => {
    if (disposed) return;
    const text = typeof chunk === "string" ? chunk : decoder.write(chunk);
    if (!text) return;
    const parsed = extractSgrMouseEvents(pending + text);
    pending = parsed.pending;
    if (parsed.passthrough) {
      stdin.write(parsed.passthrough);
    }
    for (const ev of parsed.events) {
      for (const listener of listeners) {
        listener(ev);
      }
    }
  };

  const onEnd = () => {
    if (disposed) return;
    const rest = decoder.end();
    if (pending || rest) {
      stdin.write(pending + rest);
      pending = "";
    }
    stdin.end();
  };

  const disableMouse = () => {
    if (enableMouse) {
      try {
        stdout.write("\x1b[>4;0m\x1b[?1006l\x1b[?1002l\x1b[?1000l");
      } catch {
        // Ignore stream write failures during process exit.
      }
    }
  };

  const onExit = () => {
    disableMouse();
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    process.removeListener("exit", onExit);
    source.removeListener("data", onData);
    source.removeListener("end", onEnd);
    disableMouse();
    listeners.clear();
    stdin.end();
  };

  source.on("data", onData);
  source.on("end", onEnd);
  process.once("exit", onExit);

  return { stdin, mouseBus, dispose };
}
