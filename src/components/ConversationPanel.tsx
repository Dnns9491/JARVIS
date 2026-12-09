import { useEffect, useRef } from "react";
import { AlertTriangle, CheckCircle2, Clock, Database, ExternalLink, Loader2 } from "lucide-react";
import type { ConversationMessage, DataFreshness } from "../types/jarvis";

interface ConversationPanelProps {
  messages: ConversationMessage[];
}

const FRESHNESS_STYLE: Record<DataFreshness, { label: string; className: string }> = {
  live: {
    label: "LIVE",
    className: "border-emerald-500/35 bg-emerald-500/10 text-emerald-300",
  },
  delayed: {
    label: "DELAYED / LAST SESSION",
    className: "border-amber-500/35 bg-amber-500/10 text-amber-300",
  },
  historical: {
    label: "HISTORICAL",
    className: "border-slate-500/35 bg-slate-500/10 text-slate-300",
  },
  scheduled: {
    label: "SCHEDULED",
    className: "border-sky-500/35 bg-sky-500/10 text-sky-300",
  },
  unavailable: {
    label: "UNAVAILABLE",
    className: "border-rose-500/35 bg-rose-500/10 text-rose-300",
  },
};

export function ConversationPanel({ messages }: ConversationPanelProps) {
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const prevCountRef = useRef(0);

  // Only follow new messages if the user is ALREADY scrolled down near the bottom of the page.
  // Never yank the user away from the visualiser when JARVIS responds.
  useEffect(() => {
    const hasNewContent = messages.length >= prevCountRef.current && messages.length > 0;
    prevCountRef.current = messages.length;
    if (!hasNewContent) return;

    const scrollBottom = window.scrollY + window.innerHeight;
    const docHeight = document.documentElement.scrollHeight;
    const userIsViewingLogBottom = window.scrollY > 180 && docHeight - scrollBottom < 220;

    if (userIsViewingLogBottom) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages]);

  return (
    <section
      id="intelligence-log"
      aria-label="Intelligence Log"
      className="w-full rounded-2xl border border-cyan-500/15 bg-[#060e1f]/75 backdrop-blur-md overflow-hidden flex flex-col scroll-mt-20"
    >
      <div className="px-4 py-3 border-b border-cyan-500/10 flex items-center justify-between">
        <span className="font-mono text-[11px] tracking-[0.2em] uppercase text-cyan-300/80">
          Intelligence Log
        </span>
        <span className="font-mono text-[10px] text-slate-500">
          {messages.length} {messages.length === 1 ? "entry" : "entries"}
        </span>
      </div>

      {messages.length === 0 ? (
        <div className="px-5 py-10 text-center text-xs text-slate-500">
          Conversation history and Finnhub data provenance will appear here once you speak or send
          a query.
        </div>
      ) : (
        <div className="p-4 sm:p-6 space-y-4">
          {messages.map((msg) => {
            const isUser = msg.role === "user";
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
              >
                <div className="flex items-center gap-2 mb-1 px-1">
                  <span
                    className={`font-mono text-[10px] tracking-[0.18em] uppercase ${
                      isUser ? "text-slate-400" : "text-cyan-400"
                    }`}
                  >
                    {isUser ? "You" : "J.A.R.V.I.S."}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">{msg.timestamp}</span>
                </div>

                <div
                  className={`max-w-[92%] sm:max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    isUser
                      ? "bg-blue-600/20 border border-blue-400/25 text-slate-100 rounded-tr-sm"
                      : "bg-[#0a162e]/90 border border-cyan-500/20 text-slate-100 rounded-tl-sm shadow-[0_0_20px_rgba(6,182,212,0.06)]"
                  }`}
                >
                  {msg.text}
                  {msg.isStreaming && (
                    <span className="inline-block w-1.5 h-4 ml-1 align-middle bg-cyan-400/80 animate-pulse" />
                  )}

                  {/* Native PolyAI cited sources (`poly_cited_topics`) */}
                  {!isUser && msg.citations && msg.citations.length > 0 && (
                    <div className="mt-2.5 pt-2 border-t border-cyan-500/15 flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[9px] tracking-[0.14em] uppercase text-emerald-300/90">
                        Cited:
                      </span>
                      {msg.citations.map((src, idx) => (
                        <a
                          key={`${msg.id}-cit-${idx}`}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 max-w-[260px] px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-[10px] text-emerald-200 hover:bg-emerald-500/20 transition-colors"
                          title={src.title}
                        >
                          <ExternalLink className="h-2.5 w-2.5 shrink-0 text-emerald-300/80" />
                          <span className="truncate">{src.title}</span>
                        </a>
                      ))}
                    </div>
                  )}

                  {/* Grounded financial/research data provenance badges */}
                  {!isUser && msg.tools && msg.tools.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-cyan-500/15 space-y-1.5">
                      {msg.tools.map((tool) => {
                        const freshness = tool.dataFreshness
                          ? FRESHNESS_STYLE[tool.dataFreshness]
                          : null;
                        return (
                          <div
                            key={tool.callId}
                            className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400"
                          >
                            {tool.status === "running" ? (
                              <Loader2 className="h-3 w-3 text-cyan-400 animate-spin" />
                            ) : tool.status === "error" ? (
                              <AlertTriangle className="h-3 w-3 text-rose-400" />
                            ) : (
                              <CheckCircle2 className="h-3 w-3 text-cyan-400/80" />
                            )}

                            <span className="font-mono text-slate-200">{tool.label}</span>

                            {tool.source && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800/80 border border-slate-700/70 text-[10px] text-slate-300">
                                <Database className="h-2.5 w-2.5 text-cyan-400/80" />
                                {tool.source}
                              </span>
                            )}

                            {freshness && (
                              <span
                                title={tool.freshnessNote}
                                className={`px-1.5 py-0.5 rounded border font-mono text-[9px] tracking-wider ${freshness.className}`}
                              >
                                {freshness.label}
                              </span>
                            )}

                            {tool.retrievedAtLondon && (
                              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-500">
                                <Clock className="h-2.5 w-2.5" />
                                {tool.retrievedAtLondon}
                              </span>
                            )}

                            {tool.errorMessage && (
                              <p className="w-full text-[11px] text-rose-300/90 mt-0.5">
                                {tool.errorMessage}
                              </p>
                            )}

                            {tool.sources && tool.sources.length > 0 && (
                              <div className="w-full flex flex-wrap gap-1.5 mt-1">
                                {tool.sources.map((src, idx) => (
                                  <a
                                    key={`${tool.callId}-src-${idx}`}
                                    href={src.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 max-w-[260px] px-2 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/25 text-[10px] text-cyan-200 hover:bg-cyan-500/20 hover:border-cyan-400/50 transition-colors"
                                    title={src.title}
                                  >
                                    <ExternalLink className="h-2.5 w-2.5 shrink-0 text-cyan-300/80" />
                                    <span className="truncate">{src.title}</span>
                                  </a>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>
      )}
    </section>
  );
}
