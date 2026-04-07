import { BotStatus } from "@workspace/api-client-react/src/generated/api.schemas";
import { Card, CardContent } from "@/components/ui/card";
import { Activity, Zap, BarChart3, Clock } from "lucide-react";

export default function GlobalStats({ bots }: { bots: BotStatus[] }) {
  const activeBotsCount = bots.filter(b => b.running).length;
  const totalVolume = bots.reduce((acc, bot) => acc + bot.totalVolume, 0);
  const totalSuccess = bots.reduce((acc, bot) => acc + bot.swapSuccessCount, 0);
  const totalFails = bots.reduce((acc, bot) => acc + bot.swapFailCount, 0);

  const successRate = totalSuccess + totalFails > 0 
    ? ((totalSuccess / (totalSuccess + totalFails)) * 100).toFixed(1) 
    : "0.0";

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      <Card className="bg-card border-card-border shadow-none rounded-sm">
        <CardContent className="p-4 flex items-center gap-4">
          <div className="h-10 w-10 rounded-sm bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
            <Zap className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">Active Bots</p>
            <p className="text-xl font-mono font-medium mt-0.5">
              <span className="text-primary">{activeBotsCount}</span>
              <span className="text-muted-foreground text-sm">/{bots.length}</span>
            </p>
          </div>
        </CardContent>
      </Card>

      <Card className="bg-card border-card-border shadow-none rounded-sm">
        <CardContent className="p-4 flex items-center gap-4">
          <div className="h-10 w-10 rounded-sm bg-success/10 border border-success/20 flex items-center justify-center text-success shrink-0">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">Success Rate</p>
            <p className="text-xl font-mono font-medium mt-0.5 text-foreground">
              {successRate}%
            </p>
          </div>
        </CardContent>
      </Card>

      <Card className="bg-card border-card-border shadow-none rounded-sm">
        <CardContent className="p-4 flex items-center gap-4">
          <div className="h-10 w-10 rounded-sm bg-log-swap/10 border border-log-swap/20 flex items-center justify-center text-log-swap shrink-0">
            <BarChart3 className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">Total Volume</p>
            <p className="text-xl font-mono font-medium mt-0.5 text-foreground">
              ${totalVolume.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card className="bg-card border-card-border shadow-none rounded-sm">
        <CardContent className="p-4 flex items-center gap-4">
          <div className="h-10 w-10 rounded-sm bg-info/10 border border-info/20 flex items-center justify-center text-info shrink-0">
            <Clock className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">Total Swaps</p>
            <p className="text-xl font-mono font-medium mt-0.5 text-foreground flex items-center gap-2">
              {totalSuccess + totalFails}
              <span className="text-xs text-muted-foreground">({totalSuccess} OK)</span>
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}