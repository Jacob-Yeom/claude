import { config } from './config.js';

/** 로컬 Ollama에 지정 모델이 준비되어 있는지 확인한다. */
export async function llmStatus(): Promise<{ ok: boolean; note: string }> {
  try {
    const res = await fetch(`${config.ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return { ok: false, note: `Ollama 응답 오류 (HTTP ${res.status})` };
    const json: any = await res.json();
    const names: string[] = (json.models ?? []).map((m: any) => String(m.name));
    if (!names.some((n) => n === config.ollamaModel || n.startsWith(config.ollamaModel + ':')))
      return { ok: false, note: `Ollama에 모델 ${config.ollamaModel} 없음` };
    return { ok: true, note: config.ollamaModel };
  } catch {
    return { ok: false, note: 'Ollama 미실행' };
  }
}

/** 설정 화면용: Ollama에 설치된 모델 목록 */
export async function listModels(): Promise<string[]> {
  try {
    const res = await fetch(`${config.ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(3000) });
    const json: any = await res.json();
    return (json.models ?? []).map((m: any) => String(m.name));
  } catch { return []; }
}

/** JSON으로만 답하도록 요청한다. 실패하면 null. */
export async function chatJson(system: string, user: string): Promise<any | null> {
  try {
    const res = await fetch(`${config.ollamaUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.ollamaModel, stream: false, format: 'json', think: false,
        options: { temperature: 0.2, num_ctx: 8192 },
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      }),
      signal: AbortSignal.timeout(300_000),
    });
    if (!res.ok) return null;
    const json: any = await res.json();
    return JSON.parse(String(json?.message?.content ?? ''));
  } catch {
    return null;
  }
}
