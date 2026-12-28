import { useEffect, useState } from "react";
import { useStdout } from "ink";

export interface TerminalSize {
  readonly cols: number;
  readonly rows: number;
}

export function useTerminalSize(): TerminalSize {
  const { stdout } = useStdout();
  const stream = stdout as NodeJS.WriteStream;
  const [size, setSize] = useState<TerminalSize>(() => ({
    cols: Math.max(40, stream.columns || 100),
    rows: Math.max(12, stream.rows || 30),
  }));

  useEffect(() => {
    const onResize = () => {
      setSize({
        cols: Math.max(40, stream.columns || 100),
        rows: Math.max(12, stream.rows || 30),
      });
    };
    stream.on?.("resize", onResize);
    return () => {
      stream.off?.("resize", onResize);
    };
  }, [stream]);

  return size;
}
