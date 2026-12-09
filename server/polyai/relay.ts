import type { IncomingMessage } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import type { Server as HttpServer } from "node:http";
import type { AppConfig } from "../config.js";
import type { FinancialToolResult } from "../services/financialTools.js";
import { buildJarvisInstructions } from "../agent/persona.js";
import type { ToolRegistry } from "../agent/toolRegistry.js";
import { isExplicitStopCommand, isStandbyPhrase } from "../agent/conversationGate.js";
import {
  normaliseUserSettings,
  resolveLanguageOption,
  resolvePolyResponseLanguage,
  type JarvisUserSettings,
} from "../agent/settings.js";

const ALLOWED_LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

interface PendingToolCall {
  callId: string;
  name: string;
  arguments: string;
  promise: Promise<FinancialToolResult>;
}

export function describePolyHandshakeError(statusCode: number | undefined, body?: string): string {
  switch (statusCode) {
    case 401:
      return "PolyAI authentication failed (401 Unauthorized). Check POLY_API_KEY and verify DIALOG_REALTIME_URL matches the Studio region that issued your key.";
    case 402:
      return "PolyAI account has insufficient credits or billing is not enrolled (402 Payment Required). Top up your balance at studio.poly.ai.";
    case 403:
      return "PolyAI rejected the connection (403 Forbidden). Ensure you are using an API Key from studio.poly.ai (not a personal access token).";
    case 429:
      return "PolyAI rate limit or concurrent session limit reached (429). Close any other open sessions or wait a moment before reconnecting.";
    case 503:
      return "PolyAI service is temporarily at capacity or unavailable (503). Please retry shortly.";
    default:
      return `PolyAI handshake failed (${statusCode ?? "unknown"})${body ? `: ${body.slice(0, 160)}` : ""}`;
  }
}

export function describePolyCloseCode(code: number): string | null {
  switch (code) {
    case 4401:
      return "PolyAI authentication failed (4401). Verify POLY_API_KEY and regional DIALOG_REALTIME_URL.";
    case 4402:
      return "PolyAI account has no remaining credit (4402). Add funds at studio.poly.ai.";
    case 4403:
      return "PolyAI rejected the credential (4403). Use an API key from studio.poly.ai.";
    case 4408:
      return "Session closed after 5 minutes of inactivity (4408).";
    case 4410:
      return "Session reached its 60-minute maximum duration (4410). Reconnect to continue.";
    case 4429:
      return "Concurrent PolyAI session limit reached (4429). Close another session and retry.";
    case 4503:
    case 1013:
      return "PolyAI is temporarily at capacity. Please retry shortly.";
    case 1009:
      return "Audio or message frame exceeded 256 KiB limit (1009).";
    default:
      return null;
  }
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  return ALLOWED_LOCAL_ORIGIN.test(origin);
}

export function attachPolyAiRelay(
  server: HttpServer,
  config: AppConfig,
  toolRegistry: ToolRegistry
): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    if (url.pathname !== "/realtime-relay") {
      socket.destroy();
      return;
    }

    const origin = req.headers.origin;
    if (!isAllowedOrigin(origin)) {
      socket.write("HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\n\r\nOrigin not allowed");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  wss.on("connection", (client: WebSocket, req: IncomingMessage) => {
    if (!config.polyApiKey) {
      sendJson(client, {
        type: "jarvis.error",
        code: "missing_poly_api_key",
        message:
          "POLY_API_KEY is not configured on the backend server. Add it to your .env file and restart the server.",
      });
      client.close(4001, "POLY_API_KEY not configured");
      return;
    }

    const reqUrl = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const sampleRateParam = Number.parseInt(reqUrl.searchParams.get("sampleRate") ?? "48000", 10);
    const inputSampleRate =
      Number.isFinite(sampleRateParam) && sampleRateParam >= 8000 && sampleRateParam <= 96000
        ? sampleRateParam
        : 48000;
    const clientSupportsLocalWake = reqUrl.searchParams.get("localWake") === "1";

    let currentSettings: JarvisUserSettings = normaliseUserSettings({
      voiceId: reqUrl.searchParams.get("voice") ?? undefined,
      language: reqUrl.searchParams.get("lang") ?? undefined,
      autoLanguageSwitch:
        reqUrl.searchParams.get("autoLang") !== null
          ? reqUrl.searchParams.get("autoLang") === "1"
          : undefined,
      expressiveSpeech:
        reqUrl.searchParams.get("expressive") !== null
          ? reqUrl.searchParams.get("expressive") === "1"
          : undefined,
      responseDetail: (reqUrl.searchParams.get("detail") as JarvisUserSettings["responseDetail"]) ?? undefined,
      humourLevel: (reqUrl.searchParams.get("humour") as JarvisUserSettings["humourLevel"]) ?? undefined,
    });
    let lastWorkingVoiceId: string = currentSettings.voiceId;

    interface MappedKnowledgeSource {
      title: string;
      url: string;
      domain: string;
      publishedDate: string | null;
      retrievedAtLondon: string;
    }
    const knowledgeTopicSources = new Map<string, MappedKnowledgeSource>();
    let knowledgeTopicCounter = 0;

    console.log(
      `[relay] Client connected (inputSampleRate=${inputSampleRate}Hz, localWake=${clientSupportsLocalWake}, lang=${currentSettings.language}, voice=${currentSettings.voiceId}), opening PolyAI upstream`
    );

    const upstream = new WebSocket(config.dialogRealtimeUrl, {
      headers: {
        "X-API-KEY": config.polyApiKey,
        // Dialog-RSN-1 rejects handshakes without a User-Agent (403 Forbidden).
        "User-Agent": "jarvis-financial-assistant/1.0",
      },
    });

    const upstreamBacklog: string[] = [];
    const isDev = process.env.NODE_ENV !== "production";
    let sessionReady = false;
    let inStandby = false;
    let activeResponseId: string | null = null;
    let pendingToolCall: PendingToolCall | null = null;
    let queuedUserText: string | null = null;
    let abandonGraceUntilMs = 0;
    const abandonedItemIds = new Set<string>();
    const suppressedResponseIds = new Set<string>();
    let responseCreatedAtMs: number | null = null;
    let firstAudioDeltaLogged = false;

    const sendToUpstream = (event: unknown) => {
      const frame = typeof event === "string" ? event : JSON.stringify(event);
      if (upstream.readyState === WebSocket.OPEN) {
        upstream.send(frame);
      } else if (upstream.readyState === WebSocket.CONNECTING) {
        upstreamBacklog.push(frame);
      }
    };

    const dispatchTextTurn = (text: string) => {
      sendToUpstream({
        type: "conversation.item.create",
        item: {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text }],
        },
      });
      sendToUpstream({ type: "response.create" });
    };

    const setTurnDetectionAutoResponse = (createResponse: boolean) => {
      sendToUpstream({
        type: "session.update",
        session: {
          audio: {
            input: {
              turn_detection: { type: "server_vad", create_response: createResponse },
            },
          },
        },
      });
    };

    /**
     * Enforces silent standby at the application & protocol level:
     * - Cancels any active response and suppresses stray deltas for it.
     * - Discards any in-flight financial tool calls so delayed results cannot trigger speech.
     * - Clears uncommitted server-side audio buffer.
     * - Disables automatic PolyAI response generation (`create_response: false`) when
     *   local wake-word listening is available, preventing background noise from triggering replies.
     */
    const activateStandby = (reason: string) => {
      inStandby = true;
      queuedUserText = null;

      if (pendingToolCall) {
        sendJson(client, {
          type: "jarvis.tool_cancelled",
          callId: pendingToolCall.callId,
          name: pendingToolCall.name,
        });
        pendingToolCall = null;
      }

      if (activeResponseId) {
        suppressedResponseIds.add(activeResponseId);
        sendToUpstream({ type: "response.cancel" });
      }

      sendToUpstream({ type: "input_audio_buffer.clear" });

      if (clientSupportsLocalWake && sessionReady) {
        setTurnDetectionAutoResponse(false);
      }

      sendJson(client, { type: "jarvis.standby_entered", reason });
      if (isDev) {
        console.log(`[relay] Entered silent standby (reason=${reason}, localWake=${clientSupportsLocalWake})`);
      }
    };

    const exitStandby = (prompt?: string | null) => {
      const wasStandby = inStandby;
      inStandby = false;
      abandonGraceUntilMs = 0;

      if (wasStandby && clientSupportsLocalWake && sessionReady) {
        setTurnDetectionAutoResponse(true);
      }
      sendToUpstream({ type: "input_audio_buffer.clear" });
      sendJson(client, { type: "jarvis.standby_exited" });

      if (prompt && prompt.trim()) {
        if (activeResponseId) {
          queuedUserText = prompt.trim();
          sendToUpstream({ type: "response.cancel" });
        } else {
          dispatchTextTurn(prompt.trim());
        }
      }
    };

    const resolveEffectiveVoice = (voiceId: string): string | undefined => {
      if (voiceId && voiceId !== "default") return voiceId;
      return config.polyVoiceId || undefined;
    };

    const buildSessionPayload = (includeFullAudioInput = false): Record<string, unknown> => {
      const effectiveVoice = resolveEffectiveVoice(currentSettings.voiceId);
      const polyLang = resolvePolyResponseLanguage(currentSettings);
      const registeredTools = toolRegistry.getPolyTools();

      const audioConfig: Record<string, unknown> = {};
      if (includeFullAudioInput) {
        audioConfig.input = {
          format: { type: "audio/pcm", rate: inputSampleRate },
          turn_detection: { type: "server_vad", create_response: true },
        };
      }
      if (effectiveVoice) {
        audioConfig.output = { voice: effectiveVoice };
      } else if (!includeFullAudioInput) {
        // Explicit reset to deployment default when switching back mid-session
        audioConfig.output = { voice: null };
      }

      return {
        type: "realtime",
        instructions: buildJarvisInstructions({
          watchlist: config.watchlist,
          availableCapabilities: toolRegistry.getAvailableCapabilities(),
          availableTools: toolRegistry.getToolNames(),
          defaultLocation: config.defaultLocation,
          timezone: config.defaultTimezone,
          settings: currentSettings,
          now: new Date(),
        }),
        poly_response_language: polyLang,
        ...(includeFullAudioInput ? { output_modalities: ["audio"] } : {}),
        ...(Object.keys(audioConfig).length > 0 ? { audio: audioConfig } : {}),
        ...(includeFullAudioInput ? { tools: registeredTools, tool_choice: "auto" } : {}),
      };
    };

    const configureSession = () => {
      sendToUpstream({
        type: "session.update",
        session: buildSessionPayload(true),
      });
    };

    const applySettingsUpdate = (
      partial: Partial<JarvisUserSettings>,
      options?: { updateInstructions?: boolean }
    ) => {
      const prev = currentSettings;
      currentSettings = normaliseUserSettings({ ...currentSettings, ...partial });

      const instructionsChanged =
        options?.updateInstructions ||
        prev.language !== currentSettings.language ||
        prev.autoLanguageSwitch !== currentSettings.autoLanguageSwitch ||
        prev.expressiveSpeech !== currentSettings.expressiveSpeech ||
        prev.responseDetail !== currentSettings.responseDetail ||
        prev.humourLevel !== currentSettings.humourLevel;

      const voiceChanged = prev.voiceId !== currentSettings.voiceId;

      if (!sessionReady) return;

      const patch: Record<string, unknown> = {
        poly_response_language: resolvePolyResponseLanguage(currentSettings),
      };

      if (instructionsChanged) {
        patch.instructions = buildJarvisInstructions({
          watchlist: config.watchlist,
          availableCapabilities: toolRegistry.getAvailableCapabilities(),
          availableTools: toolRegistry.getToolNames(),
          defaultLocation: config.defaultLocation,
          timezone: config.defaultTimezone,
          settings: currentSettings,
          now: new Date(),
        });
      }

      if (voiceChanged) {
        const effectiveVoice = resolveEffectiveVoice(currentSettings.voiceId);
        patch.audio = {
          output: { voice: effectiveVoice ?? null },
        };
      }

      sendToUpstream({ type: "session.update", session: patch });
      sendJson(client, { type: "jarvis.settings_synced", settings: currentSettings });
    };

    upstream.on("open", () => {
      console.log("[relay] Upstream PolyAI socket open");
      for (const frame of upstreamBacklog.splice(0)) {
        upstream.send(frame);
      }
    });

    upstream.on("unexpected-response", (_req, res) => {
      let body = "";
      res.on("data", (chunk) => {
        body += chunk.toString();
      });
      res.on("end", () => {
        const message = describePolyHandshakeError(res.statusCode, body);
        console.error(`[relay] Upstream handshake rejected (${res.statusCode})`);
        sendJson(client, {
          type: "jarvis.error",
          code: `poly_http_${res.statusCode ?? "error"}`,
          message,
        });
        client.close(4000, "Upstream handshake failed");
      });
    });

    upstream.on("message", async (raw) => {
      const text = raw.toString();
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(event.type ?? "");
      const eventResponseId =
        typeof event.response_id === "string"
          ? event.response_id
          : typeof (event.response as { id?: string } | undefined)?.id === "string"
            ? (event.response as { id: string }).id
            : null;

      // Suppress stray audio/transcript deltas from responses explicitly cancelled on standby/stop
      if (
        eventResponseId &&
        suppressedResponseIds.has(eventResponseId) &&
        (type === "response.output_audio.delta" ||
          type === "response.output_audio_transcript.delta" ||
          type === "response.output_text.delta")
      ) {
        return;
      }

      if (type === "session.created") {
        configureSession();
      } else if (type === "session.updated") {
        sessionReady = true;
        if (queuedUserText && !activeResponseId && !inStandby) {
          const next = queuedUserText;
          queuedUserText = null;
          dispatchTextTurn(next);
        }
      } else if (type === "input_audio_buffer.committed") {
        const itemId = String(event.item_id ?? "");
        if (Date.now() < abandonGraceUntilMs && itemId) {
          abandonedItemIds.add(itemId);
          sendToUpstream({ type: "conversation.item.delete", item_id: itemId });
          sendJson(client, { type: "jarvis.turn_abandoned", itemId });
          if (isDev) {
            console.log(`[relay] Abandoned late speech turn committed during mute: ${itemId}`);
          }
          return;
        }
      } else if (
        type === "conversation.item.input_audio_transcription.delta" ||
        type === "conversation.item.input_audio_transcription.completed"
      ) {
        const itemId = String(event.item_id ?? "");
        if (itemId && abandonedItemIds.has(itemId)) {
          return;
        }

        // Belt-and-suspenders standby detection on completed caller transcript
        // Only triggers on unambiguous standalone stop/ending phrases, never suppressing meaningful remarks
        if (type === "conversation.item.input_audio_transcription.completed") {
          const transcript = String(event.transcript ?? "").trim();
          if (transcript) {
            if (isExplicitStopCommand(transcript)) {
              sendJson(client, event);
              activateStandby("stop_talking");
              return;
            }
            if (isStandbyPhrase(transcript)) {
              sendJson(client, event);
              activateStandby("standby_phrase_detected");
              return;
            }
          }
        }
      } else if (type === "response.created") {
        const resp = event.response as { id?: string } | undefined;
        activeResponseId = resp?.id ?? "active";
        responseCreatedAtMs = Date.now();
        firstAudioDeltaLogged = false;

        if (Date.now() < abandonGraceUntilMs) {
          suppressedResponseIds.add(activeResponseId);
          sendToUpstream({ type: "response.cancel" });
          if (isDev) {
            console.log("[relay] Cancelled response triggered by abandoned muted speech");
          }
          return;
        }

        if (inStandby && clientSupportsLocalWake) {
          suppressedResponseIds.add(activeResponseId);
          sendToUpstream({ type: "response.cancel" });
          return;
        }
      } else if (type === "response.output_audio.delta") {
        if (isDev && responseCreatedAtMs !== null && !firstAudioDeltaLogged) {
          firstAudioDeltaLogged = true;
          console.log(
            `[relay:timing] PolyAI response.created -> first audio delta: ${
              Date.now() - responseCreatedAtMs
            }ms`
          );
        }
      } else if (type === "response.function_call_arguments.done") {
        const callId = String(event.call_id ?? "");
        const name = String(event.name ?? "");
        const args = String(event.arguments ?? "{}");

        // Handle silent conversational control tools directly (ZERO follow-up response.create!)
        if (name === "enter_standby") {
          let reason = "conversation_ended";
          try {
            const parsed = JSON.parse(args) as { reason?: string };
            if (parsed.reason) reason = parsed.reason;
          } catch {
            // Use default reason
          }
          sendToUpstream({
            type: "conversation.item.create",
            item: {
              type: "function_call_output",
              call_id: callId,
              output: JSON.stringify({ ok: true, mode: "standby", reason }),
            },
          });
          activateStandby(reason);
          return;
        }

        if (name === "stay_silent") {
          sendToUpstream({
            type: "conversation.item.create",
            item: {
              type: "function_call_output",
              call_id: callId,
              output: JSON.stringify({ ok: true, action: "stay_silent" }),
            },
          });
          // Intentionally do NOT send response.create so JARVIS remains completely silent
          if (isDev) {
            console.log(`[relay] JARVIS intentionally remained silent (${args})`);
          }
          return;
        }

        if (name === "set_language") {
          let targetLang = "en-GB";
          try {
            const parsed = JSON.parse(args) as { language?: string };
            const resolved = parsed.language ? resolveLanguageOption(parsed.language) : null;
            if (resolved) {
              targetLang = resolved.code;
            }
          } catch {
            // Keep default
          }

          applySettingsUpdate({ language: targetLang });
          sendToUpstream({
            type: "conversation.item.create",
            item: {
              type: "function_call_output",
              call_id: callId,
              output: JSON.stringify({ ok: true, activeLanguage: targetLang }),
            },
          });
          sendToUpstream({ type: "response.create" });
          return;
        }

        // Ignore financial tool requests if standby was just entered
        if (inStandby) {
          sendJson(client, { type: "jarvis.tool_cancelled", callId, name });
          return;
        }

        const toolStartedMs = Date.now();
        console.log(`[relay] Tool call requested: ${name} (${callId})`);
        sendJson(client, {
          type: "jarvis.tool_started",
          callId,
          name,
          arguments: args,
          startedAtIso: new Date().toISOString(),
        });

        // Start executing the registered backend tool immediately while any filler speech plays
        const promise = toolRegistry.executeTool(name, args).then((result) => {
          if (isDev) {
            console.log(
              `[relay:timing] Tool "${name}" completed in ${Date.now() - toolStartedMs}ms (ok=${result.ok})`
            );
          }
          return result;
        });
        pendingToolCall = { callId, name, arguments: args, promise };
      } else if (type === "error") {
        const errObj = event.error as { code?: string; message?: string } | undefined;
        // Graceful voice fallback: if Cartesia rejects an unsupported voice ID, revert to last working voice
        if (errObj?.code === "audio_synthesis_failed" && currentSettings.voiceId !== "default") {
          const failedVoice = currentSettings.voiceId;
          const fallbackVoice =
            lastWorkingVoiceId && lastWorkingVoiceId !== failedVoice
              ? lastWorkingVoiceId
              : "default";
          console.warn(
            `[relay] audio_synthesis_failed for voice "${failedVoice}"; reverting to "${fallbackVoice}"`
          );
          applySettingsUpdate({ voiceId: fallbackVoice });
          sendJson(client, {
            type: "jarvis.voice_fallback",
            failedVoiceId: failedVoice,
            fallbackVoiceId: fallbackVoice,
            message:
              "Selected voice is unavailable on this PolyAI deployment. Reverted to the previous working voice.",
          });
          return;
        }
      } else if (type === "response.done") {
        const finishedId = eventResponseId ?? activeResponseId;
        activeResponseId = null;
        responseCreatedAtMs = null;
        if (finishedId) {
          suppressedResponseIds.delete(finishedId);
        }

        const resp = event.response as
          | { status?: string; poly_cited_topics?: unknown }
          | undefined;
        const status = resp?.status ?? "completed";

        if (status === "completed") {
          lastWorkingVoiceId = currentSettings.voiceId;
        }

        // Native PolyAI citation attribution (`poly_cited_topics`) mapped back to real Tavily URLs
        if (Array.isArray(resp?.poly_cited_topics) && resp.poly_cited_topics.length > 0) {
          const citedSources = resp.poly_cited_topics
            .map((topicName) => knowledgeTopicSources.get(String(topicName)))
            .filter((s): s is MappedKnowledgeSource => Boolean(s))
            .map((s) => ({
              title: s.title,
              url: s.url,
              cited: true,
            }));

          if (citedSources.length > 0) {
            sendJson(client, {
              type: "jarvis.citations",
              responseId: finishedId,
              sources: citedSources,
            });
          }
        }

        sendJson(client, event);

        if (pendingToolCall) {
          const currentTool = pendingToolCall;
          pendingToolCall = null;

          if (status === "cancelled" || inStandby) {
            // User interrupted or entered standby: discard delayed tool result so it cannot trigger speech
            sendJson(client, {
              type: "jarvis.tool_cancelled",
              callId: currentTool.callId,
              name: currentTool.name,
            });
          } else {
            try {
              const result = await currentTool.promise;
              // Re-check standby after async tool call completes!
              if (inStandby) {
                sendJson(client, {
                  type: "jarvis.tool_cancelled",
                  callId: currentTool.callId,
                  name: currentTool.name,
                });
                return;
              }

              sendJson(client, {
                type: "jarvis.tool_completed",
                callId: currentTool.callId,
                name: currentTool.name,
                result,
              });

              if (upstream.readyState === WebSocket.OPEN) {
                // Attach validated `poly_knowledge` topics for Tavily web/news results so Dialog-RSN-1
                // returns native `poly_cited_topics` indicating which sources it actually used.
                let polyKnowledge: Array<{ name: string; content: string }> | undefined;
                if (
                  result.ok &&
                  (currentTool.name === "search_web" || currentTool.name === "search_news")
                ) {
                  const rawResults = (
                    result.data as {
                      results?: Array<{
                        title?: string;
                        url?: string;
                        domain?: string;
                        publishedDate?: string | null;
                        snippet?: string;
                      }>;
                    }
                  )?.results;

                  if (Array.isArray(rawResults) && rawResults.length > 0) {
                    polyKnowledge = [];
                    for (const item of rawResults.slice(0, 5)) {
                      if (!item?.url || !item.snippet) continue;
                      knowledgeTopicCounter += 1;
                      const topicName = `web_src_${knowledgeTopicCounter}`;
                      knowledgeTopicSources.set(topicName, {
                        title: String(item.title ?? item.domain ?? item.url),
                        url: String(item.url),
                        domain: String(item.domain ?? "web"),
                        publishedDate: item.publishedDate ?? null,
                        retrievedAtLondon: result.retrievedAtLondon,
                      });
                      polyKnowledge.push({
                        name: topicName,
                        content: `${item.title ?? "Source"} (${item.domain ?? "web"}${
                          item.publishedDate ? `, published ${item.publishedDate}` : ""
                        }): ${item.snippet}`,
                      });
                    }
                  }
                }

                sendToUpstream({
                  type: "conversation.item.create",
                  item: {
                    type: "function_call_output",
                    call_id: currentTool.callId,
                    output: JSON.stringify(result),
                    ...(polyKnowledge && polyKnowledge.length > 0
                      ? { poly_knowledge: polyKnowledge }
                      : {}),
                  },
                });
                sendToUpstream({ type: "response.create" });
              }
            } catch (err) {
              console.error(`[relay] Tool execution error (${currentTool.name}):`, err);
            }
          }
          return;
        }

        if (queuedUserText && sessionReady && !inStandby) {
          const next = queuedUserText;
          queuedUserText = null;
          dispatchTextTurn(next);
        }
        return;
      }

      // Forward all other PolyAI events transparently to the browser
      sendJson(client, event);
    });

    upstream.on("close", (code, reason) => {
      console.log(`[relay] Upstream closed (${code}) ${reason.toString()}`);
      const friendly = describePolyCloseCode(code);
      if (friendly && client.readyState === WebSocket.OPEN) {
        sendJson(client, {
          type: "jarvis.error",
          code: `poly_close_${code}`,
          message: friendly,
        });
      }
      if (client.readyState === WebSocket.OPEN) {
        client.close(1000, "Upstream closed");
      }
    });

    upstream.on("error", (err) => {
      console.error("[relay] Upstream socket error:", err.message);
      sendJson(client, {
        type: "jarvis.error",
        code: "upstream_socket_error",
        message: `Connection to PolyAI failed: ${err.message}`,
      });
      if (client.readyState === WebSocket.OPEN) {
        client.close(1011, "Upstream error");
      }
    });

    client.on("message", (raw) => {
      const text = raw.toString();
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type ?? "");

      if (type === "jarvis.text_message") {
        const userText = String(msg.text ?? "").trim();
        if (!userText) return;
        abandonGraceUntilMs = 0;

        if (inStandby) {
          exitStandby(userText);
          return;
        }

        if (!sessionReady) {
          queuedUserText = userText;
          return;
        }

        if (activeResponseId) {
          queuedUserText = userText;
          sendToUpstream({ type: "response.cancel" });
          return;
        }

        dispatchTextTurn(userText);
        return;
      }

      if (type === "jarvis.enter_standby") {
        activateStandby(String(msg.reason ?? "user_requested"));
        return;
      }

      if (type === "jarvis.exit_standby") {
        const prompt = typeof msg.prompt === "string" ? msg.prompt : null;
        exitStandby(prompt);
        return;
      }

      if (type === "jarvis.mic_muted") {
        sendToUpstream({ type: "input_audio_buffer.clear" });
        if (msg.abandonTurn) {
          abandonGraceUntilMs = Date.now() + 900;
        }
        return;
      }

      if (type === "jarvis.mic_unmuted") {
        abandonGraceUntilMs = 0;
        sendToUpstream({ type: "input_audio_buffer.clear" });
        return;
      }

      if (type === "jarvis.update_settings") {
        const incoming = (msg.settings ?? {}) as Partial<JarvisUserSettings>;
        applySettingsUpdate(incoming);
        return;
      }

      if (type === "jarvis.preview_voice") {
        const previewVoiceId =
          typeof msg.voiceId === "string" && msg.voiceId.trim()
            ? msg.voiceId.trim()
            : currentSettings.voiceId;

        applySettingsUpdate({ voiceId: previewVoiceId });
        if (activeResponseId) {
          suppressedResponseIds.add(activeResponseId);
          sendToUpstream({ type: "response.cancel" });
        }
        sendToUpstream({
          type: "response.create",
          response: {
            instructions:
              "Speak one brief, composed sentence introducing yourself as JARVIS to preview this voice. Keep it under 12 words.",
          },
        });
        return;
      }

      if (type === "jarvis.cancel_response") {
        if (pendingToolCall) {
          sendJson(client, {
            type: "jarvis.tool_cancelled",
            callId: pendingToolCall.callId,
            name: pendingToolCall.name,
          });
          pendingToolCall = null;
        }
        if (activeResponseId) {
          suppressedResponseIds.add(activeResponseId);
          sendToUpstream({ type: "response.cancel" });
        }
        return;
      }

      sendToUpstream(text);
    });

    client.on("close", () => {
      console.log("[relay] Client disconnected, closing PolyAI upstream");
      if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) {
        upstream.close(1000, "Client disconnected");
      }
    });

    client.on("error", () => {
      if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) {
        upstream.close();
      }
    });
  });

  return wss;
}
