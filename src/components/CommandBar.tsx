import { FormEvent, useState } from "react";
import { SendHorizontal } from "lucide-react";

interface CommandBarProps {
  isMicLive: boolean;
  onSendText: (text: string) => void;
}

export function CommandBar({ isMicLive, onSendText }: CommandBarProps) {
  const [input, setInput] = useState("");

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;
    onSendText(trimmed);
    setInput("");
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="w-full rounded-2xl border border-cyan-500/25 bg-[#071124]/90 backdrop-blur-md p-2 flex items-center gap-2 shadow-[0_0_30px_rgba(6,182,212,0.08)] focus-within:border-cyan-400/55 transition-colors"
    >
      <input
        type="text"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder={
          isMicLive
            ? "Listening via microphone… or type a question here"
            : 'Ask JARVIS anything — e.g. "Why is Nvidia moving today?"'
        }
        className="flex-1 bg-transparent px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none min-w-0"
      />

      <button
        type="submit"
        disabled={!input.trim()}
        aria-label="Send message"
        className="h-10 px-4 shrink-0 rounded-xl bg-cyan-500/20 border border-cyan-400/45 text-cyan-100 hover:bg-cyan-500/30 hover:border-cyan-300/70 disabled:opacity-35 disabled:hover:bg-cyan-500/20 text-xs font-medium inline-flex items-center gap-1.5 transition-all cursor-pointer disabled:cursor-not-allowed"
      >
        <SendHorizontal className="h-4 w-4" />
        <span className="hidden sm:inline">Send</span>
      </button>
    </form>
  );
}
