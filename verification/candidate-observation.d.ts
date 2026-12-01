export function candidateObservationSession(): {
  begin(enabled: boolean, receipt: { nonce: string }, prepare: () => Promise<void>): Promise<void>;
  snapshot(observation: object): object | null;
};
