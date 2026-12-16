import { loadCortexPageData } from "@/lib/onda5-server";
import { CortexClient } from "@/components/cortex-client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Córtex & Pilotos",
};

export default async function CortexPage() {
  const {
    ideas,
    ideasStats,
    feedbacks,
    feedbacksStats,
    competitors,
    pricingScenarios,
    monthlyInfraCents,
    dbReady,
    dbError,
  } = await loadCortexPageData();

  return (
    <CortexClient
      initialIdeas={ideas}
      initialIdeasStats={ideasStats}
      initialFeedbacks={feedbacks}
      initialFeedbacksStats={feedbacksStats}
      initialCompetitors={competitors}
      initialPricingScenarios={pricingScenarios}
      cockpitMonthlyInfraCents={monthlyInfraCents}
      dbReady={dbReady}
      dbError={dbError}
    />
  );
}
