import { describe, expect, it, vi } from 'vitest'
import { callLlm, LlmConfigError } from './llm.js'

const input = { system: 'sys', user: 'usr' }
const okResponse = () => new Response(JSON.stringify({ choices: [{ message: { content: 'ERGEBNIS' } }] }), { status: 200 })
const sleep = () => Promise.resolve()

describe('callLlm', () => {
  it('200 mit content → String', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okResponse())
    const out = await callLlm(input, { apiKey: 'k', fetchImpl, sleep })
    expect(out).toBe('ERGEBNIS')
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://opencode.ai/inference/go/v1/chat/completions',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer k',
          'x-opencode-session': expect.stringMatching(/^newsdesk-/),
          'User-Agent': 'newsdesk/1.0'
        })
      })
    )
  })

  it('Default-Modell glm-5.3-flash im Body', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okResponse())
    await callLlm(input, { apiKey: 'k', fetchImpl, sleep })
    const body = JSON.parse((fetchImpl.mock.calls[0][1] as any).body)
    expect(body.model).toBe('glm-5.3-flash')
  })

  it('sessionId überschreibbar und über Retry stabil', async () => {
    const fetchImpl = vi.fn()
      .mockRejectedValueOnce(new Error('flaky'))
      .mockResolvedValueOnce(okResponse())
    await callLlm(input, { apiKey: 'k', fetchImpl, sleep, sessionId: 'newsdesk-test-123' })
    const h1 = (fetchImpl.mock.calls[0][1] as any).headers
    const h2 = (fetchImpl.mock.calls[1][1] as any).headers
    expect(h1['x-opencode-session']).toBe('newsdesk-test-123')
    expect(h2['x-opencode-session']).toBe('newsdesk-test-123')
  })

  it('erst 500 dann 200 → Retry mit injiziertem sleep', async () => {
    const fetchImpl = vi.fn()
      .mockRejectedValueOnce(new Error('netz weg'))
      .mockResolvedValueOnce(okResponse())
    const out = await callLlm(input, { apiKey: 'k', fetchImpl, sleep })
    expect(out).toBe('ERGEBNIS')
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('zweimal 500 → throw', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('immer weg'))
    await expect(callLlm(input, { apiKey: 'k', fetchImpl, sleep })).rejects.toThrow()
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('kein Key → LlmConfigError', async () => {
    await expect(callLlm(input, { fetchImpl: vi.fn(), sleep })).rejects.toThrow(LlmConfigError)
  })
})
