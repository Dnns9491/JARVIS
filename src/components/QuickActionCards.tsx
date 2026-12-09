import { Activity, CalendarClock, Newspaper, TrendingUp } from "lucide-react";

interface QuickActionCardsProps {
  onSelectPrompt: (prompt: string) => void;
  disabled?: boolean;
}

const QUICK_ACTIONS = [
  {
    id: "market-briefing",
    title: "Market Briefing",
    subtitle: "US indices, macro tone & key developments",
    icon: Activity,
    prompt:
      "Good day, JARVIS. Give me a concise market briefing covering the major US indices, top developments, and anything noteworthy on my watchlist.",
  },
  {
    id: "earnings-radar",
    title: "Earnings Radar",
    subtitle: "Today's & upcoming corporate reports",
    icon: CalendarClock,
    prompt:
      "Who has earnings today and over the next few days, particularly any companies on my watchlist?",
  },
  {
    id: "breaking-news",
    title: "Breaking News",
    subtitle: "Latest market-moving financial headlines",
    icon: Newspaper,
    prompt:
      "What is the latest breaking financial and market news right now, and what are the wider implications?",
  },
  {
    id: "market-movers",
    title: "Market Movers",
    subtitle: "Biggest price swings across your watchlist",
    icon: TrendingUp,
    prompt:
      "Which stocks on my watchlist are moving the most right now, and what is driving the sharpest moves?",
  },
] as const;

export function QuickActionCards({ onSelectPrompt, disabled }: QuickActionCardsProps) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 w-full">
      {QUICK_ACTIONS.map((action) => {
        const Icon = action.icon;
        return (
          <button
            key={action.id}
            type="button"
            disabled={disabled}
            onClick={() => onSelectPrompt(action.prompt)}
            className="group text-left p-4 rounded-xl border border-cyan-500/15 bg-[#081226]/70 hover:bg-[#0c1a35]/90 hover:border-cyan-400/45 transition-all duration-200 shadow-[0_0_0_1px_rgba(34,211,238,0.03)] hover:shadow-[0_0_24px_rgba(6,182,212,0.14)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <div className="flex items-center justify-between mb-2.5">
              <div className="h-8 w-8 rounded-lg border border-cyan-400/20 bg-cyan-500/10 flex items-center justify-center text-cyan-300 group-hover:border-cyan-300/45 group-hover:text-cyan-200 transition-colors">
                <Icon className="h-4 w-4" />
              </div>
              <span className="font-mono text-[10px] tracking-widest uppercase text-slate-500 group-hover:text-cyan-400/80 transition-colors">
                Execute →
              </span>
            </div>
            <h3 className="text-sm font-medium text-slate-100 group-hover:text-cyan-100 transition-colors">
              {action.title}
            </h3>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">{action.subtitle}</p>
          </button>
        );
      })}
    </div>
  );
}
