import { notFound } from "next/navigation";
import { getProposalBySlug, toPublicProposalView } from "@/lib/clients-engine";
import { getClientsDbContext } from "@/lib/clients-server";
import { getEnvVar } from "@/lib/cloudflare-env";
import { buildProposalContact } from "@/lib/proposal-response";
import { PublicProposalClient } from "@/components/public-proposal-client";
import { trackPublicProposalView } from "@/lib/proposal-tracking-server";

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

  // Abertura real do prospect: conta visualização (debounce 60 s por IP-hash) e avisa via ntfy.
  await trackPublicProposalView(db, proposal);

  const contact = buildProposalContact(proposal, await getEnvVar("COMMERCIAL_WHATSAPP"));
  return <PublicProposalClient initialProposal={toPublicProposalView(proposal)} contact={contact} />;
}
