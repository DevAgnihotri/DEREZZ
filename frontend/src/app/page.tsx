import { useEffect, useState } from "react";
import { Home } from "@/components/home/home";
import { modelWithProvider } from "@/lib/review/present";
import { getAiStatus } from "@/lib/strategic-context/api-client";

export default function HomePage() {
  const [model, setModel] = useState<string | null>(null);
  useEffect(() => { void getAiStatus().then((ai) => setModel(ai.ok && ai.data.model ? modelWithProvider(ai.data.model, ai.data.provider) : null)); }, []);
  return <Home model={model} />;
}
