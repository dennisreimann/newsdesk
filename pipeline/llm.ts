export class LlmConfigError extends Error {
  constructor(message = 'OPENCODE_API_KEY fehlt') {
    super(message)
    this.name = 'LlmConfigError'
  }
}

export interface LlmInput {
  system: string
  user: string
}

export interface LlmEnv {
  apiKey?: string
  baseUrl?: string
  model?: string
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  /** OpenCode-Go verlangt eine Session-ID im Header; Default: pro Aufruf generiert. */
  sessionId?: string
}

const DEFAULT_BASE_URL = 'https://opencode.ai/inference/go/v1'
const DEFAULT_MODEL = 'glm-5.3-flash'

const sleepMs = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

export async function callLlm(input: LlmInput, env: LlmEnv = {}): Promise<string> {
  if (!env.apiKey) throw new LlmConfigError()
  const baseUrl = env.baseUrl ?? DEFAULT_BASE_URL
  const model = env.model ?? DEFAULT_MODEL
  const fetchImpl = env.fetchImpl ?? fetch
  const doSleep = env.sleep ?? sleepMs
  const session = env.sessionId ?? `newsdesk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

  const request = (): Promise<string> =>
    fetchImpl(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.apiKey}`,
        // OpenCode-Go: Session-Header Pflicht (vgl. alles-okai postprod lib/common.sh)
        'x-opencode-session': session,
        'User-Agent': 'newsdesk/1.0'
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: input.system },
          { role: 'user', content: input.user }
        ],
        temperature: 0.2,
        max_tokens: 8000
      })
    }).then(res => {
      if (!res.ok) throw new Error(`LLM HTTP ${res.status}`)
      return res.json()
    }).then((data: unknown) => {
      const content = (data as { choices?: Array<{ message?: { content?: string } }> }).choices?.[0]?.message?.content
      if (typeof content !== 'string') throw new Error('LLM-Antwort ohne content')
      return content
    })

  try {
    return await request()
  } catch {
    await doSleep(2000)
    return request()
  }
}
