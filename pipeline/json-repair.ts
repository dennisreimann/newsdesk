/**
 * Nachsichtiger JSON-Parser für LLM-Ausgaben: JSON.parse ist bei häufigen
 * LLM-Fehlern zu streng (unescapte Anführungszeichen in Strings — gerade bei
 * deutschen Zitaten, hängende Kommas, Code-Fences, rohe Steuerzeichen,
 * max_tokens-Schnitt). Der Repair probiert mehrere Strategien der Reihe nach;
 * die Zod-Validierung der Pipe fängt semantischen Müll trotzdem ab.
 */

interface WalkOptions {
  /** Truncations-Modus: String-Ende am Textende zählt als Schluss. */
  forClose?: boolean
}

function valueStartsAt(text: string, idx: number): boolean {
  while (idx < text.length && /\s/.test(text[idx]!)) idx++
  const ch = text[idx]
  return ch !== undefined && /^["\d\-{[\]tfn]/.test(ch)
}

/**
 * Scannt JSON-Text zeichenweise, trackt String-Kontext und escapet innere
 * `"`-Anführungszeichen heuristisch: Ein Quote beendet den String nur, wenn
 * das nächste Nicht-Whitespace-Zeichen auf eine Strukturgrenze deutet —
 * `,`/`}`/`]` direkt, oder `:` mit Wert-Anfang dahinter (Property-Grenze,
 * sonst würden schliessende Key-Quotes escapet). Bereits escapte Sequenzen
 * (\\") bleiben unangetastet; rohe Steuerzeichen in Strings werden ersetzt.
 */
function walkEscapeInnerQuotes(text: string, opts: WalkOptions = {}): string {
  let out = ''
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (!inString) {
      if (ch === '"') inString = true
      out += ch
      continue
    }
    if (ch === '\\') {
      out += ch + (text[i + 1] ?? '')
      i++
      continue
    }
    if (ch === '"') {
      let j = i + 1
      while (j < text.length && /\s/.test(text[j]!)) j++
      const next = text[j] ?? ''
      const closes =
        next === ',' || next === '}' || next === ']' ||
        (next === ':' && valueStartsAt(text, j + 1)) ||
        (opts.forClose && j >= text.length)
      if (closes) inString = false
      out += closes ? ch : '\\"'
      continue
    }
    if (ch === '\n') out += '\\n'
    else if (ch === '\r') out += '\\r'
    else if (ch === '\t') out += '\\t'
    else out += ch
  }
  return out
}

/** Truncations-Fix: String- und Bracket-Zustand am Schnitt restaurieren. */
function walkCloseTruncated(text: string): string {
  let out = ''
  let inString = false
  const stack: string[] = []
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (inString) {
      if (ch === '\\') {
        out += ch + (text[i + 1] ?? '')
        i++
        continue
      }
      if (ch === '"') {
        inString = false
        out += ch
        continue
      }
      out += ch
      continue
    }
    if (ch === '"') {
      inString = true
      out += ch
      continue
    }
    if (ch === '{') { stack.push('}'); out += ch; continue }
    if (ch === '[') { stack.push(']'); out += ch; continue }
    if (ch === '}' || ch === ']') stack.pop()
    out += ch
  }
  // Hängenden Backslash am Schnitt fallen lassen, String schließen, Brackets schließen.
  if (out.endsWith('\\')) out = out.slice(0, -1)
  if (inString) out += '"'
  while (stack.length > 0) out += stack.pop()
  return out
}

export function parseJsonLenient(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    // Reparatur-Strategien folgen
  }

  // Basis: Code-Fences und hängende Kommas
  const base = raw
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .replace(/,\s*([}\]])/g, '$1')
  try {
    return JSON.parse(base)
  } catch {
    // nächste Strategie
  }

  const attempts: string[] = [
    walkEscapeInnerQuotes(base),
    walkCloseTruncated(base)
  ]
  for (const attempt of attempts) {
    try {
      return JSON.parse(attempt)
    } catch {
      // nächste Strategie
    }
  }

  // Letzter Versuch: Walk mit Truncations-Schluss (String-Ende am Textende = Schluss-Quote)
  const lastTry = walkEscapeInnerQuotes(walkCloseTruncated(base), { forClose: true })
  try {
    return JSON.parse(lastTry)
  } catch (err) {
    throw new SyntaxError(`JSON-Reparatur fehlgeschlagen: ${(err as Error).message}`)
  }
}
