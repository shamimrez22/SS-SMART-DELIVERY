export interface SafeJsonResult<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  data: T | null;
  isJson: boolean;
  rawText: string;
  error: string | null;
}

/**
 * Safely parses HTTP responses without ever throwing "Unexpected end of JSON input"
 * when an API endpoint returns an empty 404/405/502 response or HTML error page.
 */
export async function readJsonSafe<T = Record<string, unknown>>(
  res: Response
): Promise<SafeJsonResult<T>> {
  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return {
      ok: false,
      status: res.status,
      data: null,
      isJson: false,
      rawText: '',
      error: 'সার্ভারের সাথে সংযোগ করা যায়নি। আবার চেষ্টা করুন।',
    };
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: false,
      status: res.status,
      data: null,
      isJson: false,
      rawText: '',
      error: null,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    const msg =
      parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error?: unknown }).error === 'string'
        ? String((parsed as { error: string }).error)
        : null;
    return {
      ok: res.ok,
      status: res.status,
      data: parsed,
      isJson: true,
      rawText,
      error: res.ok ? null : msg,
    };
  } catch {
    return {
      ok: false,
      status: res.status,
      data: null,
      isJson: false,
      rawText,
      error: null,
    };
  }
}

export function isBackendUnavailable<T>(result: SafeJsonResult<T>): boolean {
  return !result.isJson && (result.status === 0 || result.status === 404 || result.status === 405 || result.status >= 500 || result.rawText.trim() === '');
}
