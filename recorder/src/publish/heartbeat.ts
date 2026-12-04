export interface Heartbeat {
  report(m: { publishedOk: 0 | 1; recorderIdleSec: number }): Promise<void>;
}

export const noHeartbeat: Heartbeat = { report: async () => {} };

export interface MetricInput {
  Namespace: string;
  MetricData: Array<{ MetricName: string; Value: number; Unit: 'Count' | 'Seconds'; Timestamp: Date }>;
}

/** Namespace "SOLarSystem", metrics "PublishedOk" (Count) and "RecorderIdleSec" (Seconds), no dimensions. */
export function cloudWatchHeartbeat(send: (input: MetricInput) => Promise<unknown>): Heartbeat {
  return {
    async report(m) {
      const Timestamp = new Date();
      await send({
        Namespace: 'SOLarSystem',
        MetricData: [
          { MetricName: 'PublishedOk', Value: m.publishedOk, Unit: 'Count', Timestamp },
          { MetricName: 'RecorderIdleSec', Value: m.recorderIdleSec, Unit: 'Seconds', Timestamp },
        ],
      });
    },
  };
}
