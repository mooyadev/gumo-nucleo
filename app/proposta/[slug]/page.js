import { notFound } from "next/navigation";
import { getProposalBySlug, toPublicProposalView } from "@/lib/clients-engine";
import { getClientsDbContext } from "@/lib/clients-server";
import { PublicProposalClient } from "@/components/public-proposal-client";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const { db } = await getClientsDbContext();
  if (!db) {
    return { title: "Proposta Comercial · Gumô Vibe Tech" };
  }
  const proposal = await getProposalBySlug(db, slug);
  if (!proposal || proposal.status === "draft") {
    return { title: "Proposta não encontrada · Gumô Vibe Tech" };
  }
  return {
    title: `${proposal.title} · Gumô Vibe Tech`,
    description: proposal.summary,
  };
}

export default async function PublicProposalPage({ params }) {
  const { slug } = await params;
  const { db } = await getClientsDbContext();
  if (!db) {
    notFound();
  }

  const proposal = await getProposalBySlug(db, slug);
  if (!proposal || proposal.status === "draft") {
    notFound();
  }

  return <PublicProposalClient initialProposal={toPublicProposalView(proposal)} />;
}
