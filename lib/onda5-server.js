import { getSafeCloudflareEnv } from "@/lib/cloudflare-env";
import { getReadyDb, listInfraCosts } from "@/lib/db";
import { calculateMonthlyInfraCents } from "@/lib/metrics";
import {
  computeFeedbacksStats,
  computeIdeasStats,
  listCompetitors,
  listFeedbacks,
  listIdeas,
  listPricingScenarios,
} from "@/lib/cortex-engine";
import { resolveGeminiConfig } from "@/lib/gumo-ia";

export async function getOnda5Context() {
  const cfEnv = await getSafeCloudflareEnv();

  try {
    const db = await getReadyDb();
    if (!db) {
      return {
        db: null,
        cfEnv,
        dbError:
          "Binding D1 (DB) não encontrado neste ambiente. Verifique database_id em wrangler.jsonc.",
      };
    }
    return { db, cfEnv, dbError: null };
  } catch (error) {
    return {
      db: null,
      cfEnv,
      dbError: error?.message || "Erro ao inicializar banco D1.",
    };
  }
}

export async function getGeminiRuntimeStatus() {
  const cfEnv = await getSafeCloudflareEnv();
  const { configured, model } = await resolveGeminiConfig({
    GEMINI_API_KEY: cfEnv?.GEMINI_API_KEY ?? process.env?.GEMINI_API_KEY ?? "",
    GEMINI_MODEL: cfEnv?.GEMINI_MODEL ?? process.env?.GEMINI_MODEL ?? "",
  });
  return { configured, model };
}

export async function loadCortexPageData() {
  const { db, dbError } = await getOnda5Context();

  if (!db) {
    return {
      dbReady: false,
      dbError,
      ideas: [],
      ideasStats: computeIdeasStats([]),
      feedbacks: [],
      feedbacksStats: computeFeedbacksStats([]),
      competitors: [],
      pricingScenarios: [],
      monthlyInfraCents: 9699,
    };
  }

  const [ideasRes, feedbacksRes, competitorsRes, pricingRes, infraCosts] = await Promise.all([
    listIdeas(db),
    listFeedbacks(db),
    listCompetitors(db),
    listPricingScenarios(db),
    listInfraCosts(db),
  ]);

  const monthlyInfraCents = calculateMonthlyInfraCents(infraCosts);

  return {
    dbReady: true,
    dbError: null,
    ideas: ideasRes.allIdeas,
    ideasStats: ideasRes.stats,
    feedbacks: feedbacksRes.allFeedbacks,
    feedbacksStats: feedbacksRes.stats,
    competitors: competitorsRes.allCompetitors,
    pricingScenarios: pricingRes.allScenarios,
    monthlyInfraCents,
  };
}
