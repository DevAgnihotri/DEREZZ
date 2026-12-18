import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import type { InitiativeValues, Recommendation, Verdict } from "@/lib/demo/scenario";
import { challenge, recommendationFor, type ChallengeResult } from "@/lib/demo/simulate";

export type Decision = { chosen: Verdict; recommended: Verdict; reason: string };

type DemoContext = {
  initiative: InitiativeValues | null;
  /** The challenge the sample recommendation currently reflects, if any. */
  challengeResult: ChallengeResult | null;
  recommendation: Recommendation;
  decision: Decision | null;
  submitInitiative: (values: InitiativeValues) => void;
  /** Returns this attempt's result; a revision, once made, is kept. */
  submitChallenge: (text: string) => ChallengeResult;
  decide: (decision: Decision) => void;
  reset: () => void;
};

const Context = createContext<DemoContext | null>(null);

/**
 * The prototype's whole state, in memory for this tab only. Nothing is sent to the API
 * or stored: synthetic sample decisions must never become founder records.
 */
export function DemoProvider({ children }: { children: ReactNode }) {
  const [initiative, setInitiative] = useState<InitiativeValues | null>(null);
  const [challengeResult, setChallengeResult] = useState<ChallengeResult | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);

  const submitInitiative = useCallback((values: InitiativeValues) => {
    setInitiative(values);
    setChallengeResult(null);
    setDecision(null);
  }, []);

  const submitChallenge = useCallback((text: string) => {
    const result = challenge(text);
    setChallengeResult((current) => (current?.outcome === "revised" ? current : result));
    return result;
  }, []);

  const reset = useCallback(() => {
    setInitiative(null);
    setChallengeResult(null);
    setDecision(null);
  }, []);

  const value = useMemo<DemoContext>(
    () => ({
      initiative,
      challengeResult,
      recommendation: recommendationFor(challengeResult),
      decision,
      submitInitiative,
      submitChallenge,
      decide: setDecision,
      reset,
    }),
    [initiative, challengeResult, decision, submitInitiative, submitChallenge, reset],
  );

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useDemo(): DemoContext {
  const context = useContext(Context);
  if (!context) throw new Error("useDemo must be used inside DemoProvider");
  return context;
}
