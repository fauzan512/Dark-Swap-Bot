import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Play, Square, Activity, DollarSign, RefreshCw, AlertTriangle } from "lucide-react";
import { BotStatus } from "@workspace/api-client-react/src/generated/api.schemas";
import { useStartBot, useStopBot, getListBotsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";

interface BotCardProps {
  bot: BotStatus;
}

export default function BotCard({ bot }: BotCardProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const startBot = useStartBot();
  const stopBot = useStopBot();

  const handleStart = () => {
    startBot.mutate({ accountId: bot.accountId }, {
      onSuccess: () => {
        toast({ title: "Bot starting", description: `Starting bot for ${bot.label}` });
        queryClient.invalidateQueries({ queryKey: getListBotsQueryKey() });
      },
      onError: (err) => {
        toast({ title: "Failed to start bot", description: err.error?.error || "Unknown error", variant: "destructive" });
      }
    });
  };

  const handleStop = () => {
    stopBot.mutate({ accountId: bot.accountId }, {
      onSuccess: () => {
        toast({ title: "Bot stopping", description: `Stopping bot for ${bot.label}` });
        queryClient.invalidateQueries({ queryKey: getListBotsQueryKey() });
      },
      onError: (err) => {
        toast({ title: "Failed to stop bot", description: err.error?.error || "Unknown error", variant: "destructive" });
      }
    });
  };

  const isPending = startBot.isPending || stopBot.isPending;

  return (
    <Card className="bg-card border-card-border hover:border-primary/30 transition-colors shadow-none rounded-sm">
      <CardHeader className="p-4 pb-2 flex flex-row items-center justify-between space-y-0">
        <div className="flex items-center gap-2">
          <CardTitle className="text-base font-medium font-mono text-primary truncate max-w-[150px]" title={bot.label}>
            {bot.label}
          </CardTitle>
          <Badge 
            variant={bot.running ? "outline" : "outline"} 
            className={`font-mono text-[10px] uppercase tracking-wider ${bot.running ? 'text-success border-success/30 bg-success/10' : 'text-muted-foreground border-muted-foreground/30 bg-muted/10'}`}
            data-testid={`badge-bot-status-${bot.accountId}`}
          >
            {bot.running ? "ACTIVE" : "STOPPED"}
          </Badge>
        </div>
        <div className="flex gap-1">
          {bot.running ? (
            <Button 
              size="icon" 
              variant="outline" 
              className="h-7 w-7 border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={handleStop}
              disabled={isPending}
              data-testid={`button-stop-bot-${bot.accountId}`}
            >
              <Square className="h-3 w-3 fill-current" />
            </Button>
          ) : (
            <Button 
              size="icon" 
              variant="outline" 
              className="h-7 w-7 border-success/30 text-success hover:bg-success/10 hover:text-success"
              onClick={handleStart}
              disabled={isPending}
              data-testid={`button-start-bot-${bot.accountId}`}
            >
              <Play className="h-3 w-3 fill-current" />
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="p-4 pt-2">
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <div className="space-y-1">
            <div className="flex items-center text-[10px] uppercase tracking-wider text-muted-foreground font-mono">
              <DollarSign className="h-3 w-3 mr-1" /> Balance
            </div>
            <div className="flex flex-col text-sm font-mono">
              <span className="text-foreground">{bot.lastBalance.usdc.toFixed(2)} <span className="text-muted-foreground text-xs">USDC</span></span>
              <span className="text-foreground">{bot.lastBalance.cc.toFixed(4)} <span className="text-muted-foreground text-xs">CC</span></span>
            </div>
          </div>
          
          <div className="space-y-1">
            <div className="flex items-center text-[10px] uppercase tracking-wider text-muted-foreground font-mono">
              <RefreshCw className="h-3 w-3 mr-1" /> Swaps
            </div>
            <div className="flex items-center gap-2 text-sm font-mono mt-1">
              <span className="text-success font-medium flex items-center" title="Successful Swaps">
                {bot.swapSuccessCount}
              </span>
              <span className="text-muted-foreground">/</span>
              <span className="text-destructive font-medium flex items-center" title="Failed Swaps">
                {bot.swapFailCount}
              </span>
            </div>
          </div>

          <div className="col-span-2 bg-secondary/30 rounded p-2 border border-border/50 flex justify-between items-center mt-1">
            <div className="flex items-center text-xs font-mono text-muted-foreground">
              <Activity className="h-3 w-3 mr-1.5 text-primary" /> Vol 24h
            </div>
            <div className="font-mono text-sm text-primary">
              ${bot.totalVolume.toFixed(2)}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}