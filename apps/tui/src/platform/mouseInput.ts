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

export interface SpecialKeyBus {
  readonly subscribe: (listener: (fnKey: string) => void) => () => void;
}

const SGR_MOUSE_RE = /\x1b\[<(\d+);(\d+);(\d+)([Mm])/g;
const MODIFY_OTHER_KEYS_ENTER_RE = /\x1b\[27;(\d+);(?:13|57414)~/g;
const KITTY_NUMPAD_RE =
  /\x1b\[(57399|5740[0-9]|5741[0-6])(?::[\d:]*)?(?:;(\d*)(?::(\d+))?(?:;[\d:]+)?)?u/g;
const SS3_NUMPAD_RE = /\x1bO([j-yMX])/g;
const FN_KEY_RE =
  /\x1bO([PQRS])|\x1b\[\[([A-E])|\x1b\[1(?:;(\d*)(?::(\d+))?)?([PQRS])|\x1b\[(11|12|13|14|15|17|18|19|20|21|23|24)(?:;(\d*)(?::(\d+))?)?~/g;
const INCOMPLETE_SGR_TAIL_RE =
  /\x1b\[(?:<[\d;]*|27(?:;[\d;]*)?|57(?:[34]\d*(?:[:;\d]*)?)?)$/;

const SS3_FN_KEY_MAP: Readonly<Record<string, string>> = {
  P: "f1",
  Q: "f2",
  R: "f3",
  S: "f4",
};

const CYGWIN_FN_KEY_MAP: Readonly<Record<string, string>> = {
  A: "f1",
  B: "f2",
  C: "f3",
  D: "f4",
  E: "f5",
};

const TILDE_FN_KEY_MAP: Readonly<Record<string, string>> = {
  "11": "f1",
  "12": "f2",
  "13": "f3",
  "14": "f4",
  "15": "f5",
  "17": "f6",
  "18": "f7",
  "19": "f8",
  "20": "f9",
  "21": "f10",
  "23": "f11",
  "24": "f12",
};

export function extractFunctionKeys(input: string): readonly string[] {
  const keys: string[] = [];
  FN_KEY_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = FN_KEY_RE.exec(input)) !== null) {
    if (match[1]) {
      const k = SS3_FN_KEY_MAP[match[1]];
      if (k) keys.push(k);
    } else if (match[2]) {
      const k = CYGWIN_FN_KEY_MAP[match[2]];
      if (k) keys.push(k);
    } else if (match[5]) {
      if (match[4] === "3") continue;
      const rawMods = match[3] ? Math.max(0, Number(match[3]) - 1) : 0;
      const activeMods = rawMods & ~(64 | 128);
      if (activeMods !== 0) continue;
      const k = SS3_FN_KEY_MAP[match[5]];
      if (k) keys.push(k);
    } else if (match[6]) {
      if (match[8] === "3") continue;
      const rawMods = match[7] ? Math.max(0, Number(match[7]) - 1) : 0;
      const activeMods = rawMods & ~(64 | 128);
      if (activeMods !== 0) continue;
      const k = TILDE_FN_KEY_MAP[match[6]];
      if (k) keys.push(k);
    }
  }
  return keys;
}

const KITTY_NUMPAD_CHAR: Readonly<Record<number, string>> = {
  57399: "0",
  57400: "1",
  57401: "2",
  57402: "3",
  57403: "4",
  57404: "5",
  57405: "6",
  57406: "7",
  57407: "8",
  57408: "9",
  57409: ".",
  57410: "/",
  57411: "*",
  57412: "-",
  57413: "+",
  57415: "=",
  57416: ",",
};

const SS3_NUMPAD_MAP: Readonly<Record<string, string>> = {
  p: "0",
  q: "1",
  r: "2",
  s: "3",
  t: "4",
  u: "5",
  v: "6",
  w: "7",
  x: "8",
  y: "9",
  n: ".",
  o: "/",
  j: "*",
  m: "-",
  k: "+",
  l: ",",
  X: "=",
  M: "\r",
};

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
    .replace(MODIFY_OTHER_KEYS_ENTER_RE, "\x1b[13;$1u")
    .replace(KITTY_NUMPAD_RE, (_full, codeStr: string, modStr?: string, eventTypeStr?: string) => {
      if (eventTypeStr === "3") return "";
      const code = Number(codeStr);
      const rawMods = modStr ? Math.max(0, Number(modStr) - 1) : 0;
      const activeMods = rawMods & ~(64 | 128);
      if (code === 57414) {
        return activeMods === 0 ? "\r" : `\x1b[13;${activeMods + 1}u`;
      }
      const ch = KITTY_NUMPAD_CHAR[code];
      if (!ch) return "";
      return activeMods === 0 ? ch : `\x1b[${ch.charCodeAt(0)};${activeMods + 1}u`;
    })
    .replace(SS3_NUMPAD_RE, (_full, key: string) => SS3_NUMPAD_MAP[key] ?? "");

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
  readonly specialKeyBus: SpecialKeyBus;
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
  const specialKeyListeners = new Set<(fnKey: string) => void>();
  const mouseBus: MouseEventBus = {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  const specialKeyBus: SpecialKeyBus = {
    subscribe: (listener) => {
      specialKeyListeners.add(listener);
      return () => {
        specialKeyListeners.delete(listener);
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
      const fnKeys = extractFunctionKeys(parsed.passthrough);
      stdin.write(parsed.passthrough);
      for (const fnKey of fnKeys) {
        for (const listener of specialKeyListeners) {
          listener(fnKey);
        }
      }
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
    specialKeyListeners.clear();
    stdin.end();
  };

  source.on("data", onData);
  source.on("end", onEnd);
  process.once("exit", onExit);

  return { stdin, mouseBus, specialKeyBus, dispose };
}
