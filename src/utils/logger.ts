const formatter = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "short",
  timeStyle: "medium",
  timeZone: "Europe/Istanbul"
});

function line(level: string, message: string): string {
  return `[${formatter.format(new Date())}] [${level}] ${message}`;
}

type ErrorListener = (message: string, error?: unknown) => void;
let errorListener: ErrorListener | null = null;
/** Lets the error reporter see every logged error without logger depending on it. */
export function setErrorListener(listener: ErrorListener | null): void { errorListener = listener; }

export const logger = {
  info(message: string): void {
    console.log(line("INFO", message));
  },
  warn(message: string): void {
    console.warn(line("WARN", message));
  },
  error(message: string, error?: unknown): void {
    console.error(line("ERROR", message), error ?? "");
    try { errorListener?.(message, error); } catch { /* Reporting must never break logging. */ }
  }
};
