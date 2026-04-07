import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useGetConfig, useUpdateConfig, getGetConfigQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Settings2, Save } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

const formSchema = z.object({
  minSwapCc: z.coerce.number().min(0),
  minSwapUsdc: z.coerce.number().min(0),
  swapAmountCc: z.coerce.number().min(0.0001),
  swapAmountUsdc: z.coerce.number().min(0.01),
  pollInterval: z.coerce.number().min(1).max(86400),
});

export default function ConfigEditor() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  
  const { data: config, isLoading } = useGetConfig();
  const updateConfig = useUpdateConfig();

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      minSwapCc: 0,
      minSwapUsdc: 0,
      swapAmountCc: 0,
      swapAmountUsdc: 0,
      pollInterval: 3,
    },
  });

  useEffect(() => {
    if (config) {
      form.reset(config);
    }
  }, [config, form]);

  const onSubmit = (values: z.infer<typeof formSchema>) => {
    updateConfig.mutate({ data: values }, {
      onSuccess: () => {
        toast({ title: "Configuration saved", description: "Bot settings have been updated globally." });
        queryClient.invalidateQueries({ queryKey: getGetConfigQueryKey() });
      },
      onError: (err) => {
        toast({ title: "Error", description: err.error?.error || "Failed to update configuration", variant: "destructive" });
      }
    });
  };

  if (isLoading) {
    return (
      <Card className="bg-card border-card-border rounded-sm max-w-3xl mx-auto">
        <CardContent className="p-6">
          <Skeleton className="h-8 w-1/3 mb-6 bg-border/20" />
          <div className="space-y-4">
            {[1, 2, 3, 4, 5].map(i => <Skeleton key={i} className="h-14 w-full bg-border/20" />)}
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="bg-card border-card-border rounded-sm max-w-3xl mx-auto">
      <CardHeader className="border-b border-border/50 pb-4">
        <CardTitle className="text-lg font-mono flex items-center gap-2">
          <Settings2 className="h-4 w-4 text-primary" /> Global Parameters
        </CardTitle>
        <CardDescription className="font-mono text-xs">These settings apply to all active bots.</CardDescription>
      </CardHeader>
      <CardContent className="p-6">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-4">
                <h3 className="text-xs font-mono font-bold uppercase tracking-widest text-primary border-b border-border/50 pb-2">Thresholds</h3>
                
                <FormField
                  control={form.control}
                  name="minSwapCc"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-mono text-xs uppercase text-muted-foreground flex justify-between">
                        Min CC Balance <span className="text-primary font-normal">CC</span>
                      </FormLabel>
                      <FormControl>
                        <Input type="number" step="any" className="font-mono text-sm bg-background/50 rounded-sm" {...field} data-testid="input-min-swap-cc" />
                      </FormControl>
                      <FormDescription className="text-[10px]">Below this balance, CC swaps halt.</FormDescription>
                      <FormMessage className="text-xs" />
                    </FormItem>
                  )}
                />
                
                <FormField
                  control={form.control}
                  name="minSwapUsdc"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-mono text-xs uppercase text-muted-foreground flex justify-between">
                        Min USDC Balance <span className="text-primary font-normal">USDC</span>
                      </FormLabel>
                      <FormControl>
                        <Input type="number" step="any" className="font-mono text-sm bg-background/50 rounded-sm" {...field} data-testid="input-min-swap-usdc" />
                      </FormControl>
                      <FormDescription className="text-[10px]">Below this balance, USDC swaps halt.</FormDescription>
                      <FormMessage className="text-xs" />
                    </FormItem>
                  )}
                />
              </div>

              <div className="space-y-4">
                <h3 className="text-xs font-mono font-bold uppercase tracking-widest text-primary border-b border-border/50 pb-2">Execution Sizes</h3>
                
                <FormField
                  control={form.control}
                  name="swapAmountCc"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-mono text-xs uppercase text-muted-foreground flex justify-between">
                        Swap Amount CC <span className="text-primary font-normal">CC</span>
                      </FormLabel>
                      <FormControl>
                        <Input type="number" step="any" className="font-mono text-sm bg-background/50 rounded-sm" {...field} data-testid="input-swap-amount-cc" />
                      </FormControl>
                      <FormDescription className="text-[10px]">Size of each CC to USDC swap.</FormDescription>
                      <FormMessage className="text-xs" />
                    </FormItem>
                  )}
                />
                
                <FormField
                  control={form.control}
                  name="swapAmountUsdc"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-mono text-xs uppercase text-muted-foreground flex justify-between">
                        Swap Amount USDC <span className="text-primary font-normal">USDC</span>
                      </FormLabel>
                      <FormControl>
                        <Input type="number" step="any" className="font-mono text-sm bg-background/50 rounded-sm" {...field} data-testid="input-swap-amount-usdc" />
                      </FormControl>
                      <FormDescription className="text-[10px]">Size of each USDC to CC swap.</FormDescription>
                      <FormMessage className="text-xs" />
                    </FormItem>
                  )}
                />
              </div>
            </div>

            <div className="border-t border-border/50 pt-6">
              <FormField
                control={form.control}
                name="pollInterval"
                render={({ field }) => (
                  <FormItem className="max-w-xs">
                    <FormLabel className="font-mono text-xs uppercase text-muted-foreground flex justify-between">
                      Poll Interval <span className="text-primary font-normal">Seconds</span>
                    </FormLabel>
                    <FormControl>
                      <Input type="number" min="1" max="86400" className="font-mono text-sm bg-background/50 rounded-sm" {...field} data-testid="input-poll-interval" />
                    </FormControl>
                    <FormDescription className="text-[10px]">
                      Jeda antar swap. Contoh: 3600 = 1 jam, 14400 = 4 jam, 86400 = 24 jam.
                      {field.value > 0 && (
                        <span className="ml-1 text-primary">
                          ({field.value >= 3600
                            ? `${(field.value / 3600).toFixed(1)} jam`
                            : field.value >= 60
                            ? `${Math.floor(field.value / 60)} menit ${field.value % 60}s`
                            : `${field.value} detik`})
                        </span>
                      )}
                    </FormDescription>
                    <FormMessage className="text-xs" />
                  </FormItem>
                )}
              />
            </div>

            <div className="flex justify-end pt-4 border-t border-border/50">
              <Button 
                type="submit" 
                className="font-mono uppercase tracking-wider rounded-sm text-xs px-8" 
                disabled={updateConfig.isPending || !form.formState.isDirty}
                data-testid="button-save-config"
              >
                <Save className="h-3 w-3 mr-2" />
                {updateConfig.isPending ? "Saving..." : "Save Parameters"}
              </Button>
            </div>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}