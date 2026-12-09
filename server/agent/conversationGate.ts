/**
 * Deterministic application-level conversation gating helpers for JARVIS.
 *
 * Strictly responsible for deterministic controls (explicit stop commands,
 * standalone standby endings, deliberate wake phrases, empty/invalid transcripts,
 * and unambiguous isolated acknowledgements). Natural conversational judgement
 * is intentionally delegated to PolyAI's semantic context.
 */

const EXPLICIT_STOP_PATTERNS: RegExp[] = [
  /^(?:jarvis[,.!\s]+)?(?:go quiet|stand ?by|stop talking|be quiet|quiet now|shut up|stop speaking)(?:[,.!\s]+(?:please|jarvis|now))*[.!?]*$/i,
  // Multilingual explicit stop commands (ES, FR, DE, NL, PT)
  /^(?:jarvis[,.!\s]+)?(?:para de hablar|deja de hablar|cállate|callate|silencio|arrête de parler|arrete de parler|tais-toi|silence|hör auf zu reden|sei leise|stop met praten|pare de falar|fique quieto)(?:[,.!\s]+(?:por favor|s'il te plaît|bitte|jarvis))*[.!?]*$/i,
];

const STANDBY_ENDING_PATTERNS: RegExp[] = [
  /^(?:thank you|thanks)[,.!\s]+(?:that'?s all|jarvis[,.!\s]+that'?s all)[.!?]*$/i,
  /^that'?s all(?:[,.!\s]+(?:thank you|thanks|for now|jarvis))*[.!?]*$/i,
  /^that will be all(?:[,.!\s]+(?:thank you|thanks|for now|jarvis))*[.!?]*$/i,
  /^i'?m good for now(?:[,.!\s]+(?:thank you|thanks|jarvis))*[.!?]*$/i,
  /^all good[,.!\s]+(?:thank you|thanks|that'?s all)(?:[,.!\s]+(?:for now|jarvis))*[.!?]*$/i,
  /^that'?s enough(?:[,.!\s]+(?:thank you|thanks|jarvis))*[.!?]*$/i,
  // Multilingual standalone conversation endings (ES, FR, DE, NL, PT)
  /^(?:gracias[,.!\s]+)?(?:eso es todo|nada más|nada mas)(?:[,.!\s]+(?:gracias|por ahora|jarvis))*[.!?]*$/i,
  /^(?:merci[,.!\s]+)?c'?est tout(?:[,.!\s]+(?:merci|pour l'instant|jarvis))*[.!?]*$/i,
  /^(?:danke[,.!\s]+)?das war'?s(?:[,.!\s]+(?:danke|für jetzt|jarvis))*[.!?]*$/i,
  /^(?:bedankt[,.!\s]+)?dat was het(?:[,.!\s]+(?:bedankt|voor nu|jarvis))*[.!?]*$/i,
  /^(?:obrigado[,.!\s]+|obrigada[,.!\s]+)?(?:só isso|so isso|é só isso)(?:[,.!\s]+(?:obrigado|obrigada|jarvis))*[.!?]*$/i,
];

/**
 * Unambiguous, isolated conversational acknowledgements carrying no new thought.
 * Intentionally excludes expressions of surprise/curiosity ("wow", "interesting",
 * "that's crazy") and any utterance followed by a substantive remark.
 */
const CASUAL_ACK_PATTERNS: RegExp[] = [
  /^(?:okay|ok|cool|yeah|yep|yup|got it|alright|all right|fair enough|sure|right|uh huh|mm ?hmm|makes sense)[.!?]*$/i,
];

function normaliseUtterance(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

/**
 * Returns true if the transcript is empty or contains only punctuation/noise.
 */
export function isEmptyOrInvalidTranscript(transcript: string): boolean {
  const clean = normaliseUtterance(transcript);
  return !clean || !/[a-z0-9]/i.test(clean);
}

/**
 * Explicit commands to stop speaking immediately. Always take silent priority.
 */
export function isExplicitStopCommand(transcript: string): boolean {
  const clean = normaliseUtterance(transcript);
  if (!clean || clean.length > 60) return false;
  return EXPLICIT_STOP_PATTERNS.some((re) => re.test(clean));
}

/**
 * Explicit standalone conversation-ending or stop commands that deterministically
 * enter silent standby. Never matches meaningful sentences that merely contain
 * words like "all good", "okay", or "thanks".
 */
export function isStandbyPhrase(transcript: string): boolean {
  const clean = normaliseUtterance(transcript);
  if (!clean || clean.length > 80) return false;
  return (
    EXPLICIT_STOP_PATTERNS.some((re) => re.test(clean)) ||
    STANDBY_ENDING_PATTERNS.some((re) => re.test(clean))
  );
}

export function isCasualAcknowledgement(transcript: string): boolean {
  const clean = normaliseUtterance(transcript);
  if (!clean || clean.length > 30) return false;
  return CASUAL_ACK_PATTERNS.some((re) => re.test(clean));
}

/**
 * Matches ONLY deliberate wake phrases anchored at the start of an utterance:
 * - "Hey JARVIS" / "Hi JARVIS" / "OK JARVIS" (standalone or followed by a question)
 * - "JARVIS, <question/instruction>" (start-anchored with an explicit request following)
 *
 * Intentionally rejects casual mentions of "Jarvis" buried inside background sentences
 * (e.g. "I was telling him about Jarvis yesterday" or "Jarvis is a great AI").
 */
export function extractWakeCommand(transcript: string): {
  woke: boolean;
  prompt: string | null;
} {
  const clean = normaliseUtterance(transcript);
  if (!clean) return { woke: false, prompt: null };

  // Pattern 1: Explicit greeting + wake word at the start ("Hey JARVIS", "OK JARVIS, what's ...")
  const explicitWake = clean.match(
    /^(?:hey|hi|ok|okay)\s+jarv(?:is|as|es)\b[,.:!?\s]*(.*)$/i
  );
  if (explicitWake) {
    const remainder = (explicitWake[1] ?? "").trim();
    return {
      woke: true,
      prompt: remainder.length >= 3 ? remainder : null,
    };
  }

  // Pattern 2: Direct address at the very start followed by a request ("JARVIS, what's happening with Nvidia?")
  // Bare "Jarvis" alone is ignored to prevent accidental activation from casual mentions.
  const directAddress = clean.match(/^jarv(?:is|as|es)[,.:!?\s]+(.+)$/i);
  if (directAddress) {
    const remainder = (directAddress[1] ?? "").trim();
    if (/^(?:is|was|are|were|has|had|looks|seems|sounds)\b/i.test(remainder)) {
      return { woke: false, prompt: null };
    }
    if (remainder.length >= 3) {
      return {
        woke: true,
        prompt: remainder,
      };
    }
  }

  return { woke: false, prompt: null };
}
