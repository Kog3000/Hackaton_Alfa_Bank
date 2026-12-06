import type { Evaluation, Loaded, Meta, Process, Scenario } from "./types";

type Startup = {
  meta: Meta;
  examples: { id: string; name: string }[];
  example_id: string;
  loaded: Loaded;
  result: Evaluation;
  teaching: Scenario | null;
};

async function request(url: string, body?: unknown): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, body === undefined ? undefined : {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Нет связи с сервером. Проверьте, что backend запущен.");
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(payload?.detail ?? `Ошибка сервера (${response.status}). Проверьте, что backend запущен.`);
  }
  return response;
}

const json = <T,>(url: string, body?: unknown) => request(url, body).then(response => response.json() as Promise<T>);

export const api = {
  startup: () => json<Startup>("/api/startup"),
  example: (id: string) => json<{ process: Process; scenario: Scenario | null }>(`/api/examples/${id}`),
  load: (process: unknown) => json<Loaded>("/api/process", process),
  evaluate: (process: Process, scenario: unknown) => json<Evaluation>("/api/evaluate", { process, scenario }),
  report: (process: Process, scenario: Scenario) =>
    request("/api/report", { process, scenario }).then(response => response.text()),
};

// JSON.parse keeps the last value of a repeated key. Walk the tokens of the
// already validated text so each object gets its own set of decoded keys.
function checkUniqueKeys(text: string, filename: string) {
  const keys: Set<string>[] = [];
  const tokens = /[{}]|("(?:[^"\\]|\\.)*")([ \t\r\n]*:)?/g;
  for (const match of text.matchAll(tokens)) {
    if (match[0] === "{") keys.push(new Set());
    else if (match[0] === "}") keys.pop();
    else if (match[2]) {
      const key: string = JSON.parse(match[1]);
      const current = keys[keys.length - 1];
      if (current.has(key)) throw new Error(`Файл «${filename}»: ключ «${key}» повторяется в одном объекте.`);
      current.add(key);
    }
  }
}

export async function readJsonFile(file: File): Promise<unknown> {
  const bytes = await file.arrayBuffer();
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`Файл «${file.name}»: повреждён текст или выбрана другая кодировка. Сохраните файл в UTF-8.`);
  }

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(`Файл «${file.name}» не читается как JSON. Проверьте запятые, кавычки и скобки. Подробности: ${(error as Error).message}`);
  }
  checkUniqueKeys(text, file.name);
  return data;
}

export function download(filename: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

const numbers = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
export const format = (value: number) => numbers.format(Math.abs(value) < 1e-9 ? 0 : value);
